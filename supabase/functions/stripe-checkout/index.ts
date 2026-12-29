import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type PlanTier = "hs_standard" | "hs_program" | "adult_starter" | "adult_pro";
type BillingInterval = "monthly" | "seasonal" | "annual";

const PRICE_MAP: Record<PlanTier, Record<BillingInterval, string>> = {
  hs_standard: {
    monthly: Deno.env.get("STRIPE_PRICE_HS_STANDARD_MONTHLY") ?? "price_1UlZ9o5SiKHoBOvdemAoOB3Q",
    seasonal: Deno.env.get("STRIPE_PRICE_HS_STANDARD_SEASONAL") ?? "price_1UlZ9p5SiKHoBOvdxNdQNlCh",
    annual: Deno.env.get("STRIPE_PRICE_HS_STANDARD_ANNUAL") ?? "price_1UlZ9p5SiKHoBOvd2P7UJmpp",
  },
  hs_program: {
    monthly: Deno.env.get("STRIPE_PRICE_HS_PROGRAM_MONTHLY") ?? "price_1UlZ9q5SiKHoBOvdryB5iCmW",
    seasonal: Deno.env.get("STRIPE_PRICE_HS_PROGRAM_SEASONAL") ?? "price_1UlZ9q5SiKHoBOvdLFTh0etk",
    annual: Deno.env.get("STRIPE_PRICE_HS_PROGRAM_ANNUAL") ?? "price_1UlZ9r5SiKHoBOvdhQggJUci",
  },
  adult_starter: {
    monthly: Deno.env.get("STRIPE_PRICE_ADULT_STARTER_MONTHLY") ?? "price_1UlZA05SiKHoBOvdbd9446hy",
    seasonal: Deno.env.get("STRIPE_PRICE_ADULT_STARTER_SEASONAL") ?? "price_1UlZA05SiKHoBOvdduC6wgu6",
    annual: Deno.env.get("STRIPE_PRICE_ADULT_STARTER_ANNUAL") ?? "price_1UlZA15SiKHoBOvdMgRW1M6D",
  },
  adult_pro: {
    monthly: Deno.env.get("STRIPE_PRICE_ADULT_PRO_MONTHLY") ?? "price_1UlZA15SiKHoBOvdURvB2Rcs",
    seasonal: Deno.env.get("STRIPE_PRICE_ADULT_PRO_SEASONAL") ?? "price_1UlZA25SiKHoBOvd0BqIyFR6",
    annual: Deno.env.get("STRIPE_PRICE_ADULT_PRO_ANNUAL") ?? "price_1UlZA25SiKHoBOvdr5rimdfX",
  },
};

const IHSAA_COUPON_BY_INTERVAL: Record<BillingInterval, string> = {
  monthly: "IHSAA_2027_MONTHLY",
  seasonal: "IHSAA_2027_SEASONAL",
  annual: "IHSAA_2027_ANNUAL",
};

const ATHLETE_LIMIT_BY_TIER: Record<PlanTier, number | null> = {
  hs_standard: 40,
  hs_program: null,
  adult_starter: 15,
  adult_pro: null,
};

const TEMPOHQ_PORTAL_CONFIG_ID = "bpc_1UlaBM5SiKHoBOvdyR8aosqH";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function isAllowedRedirectUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (
      u.protocol === "https:" &&
      (u.hostname === "app.tempohq.run" ||
        u.hostname === "tempohq.run" ||
        u.hostname === "coachtempohq.github.io" ||
        u.hostname === "tempohq.foundrylift.com" ||
        u.hostname === "foundrylift.com")
    ) {
      return true;
    }
    if (
      u.protocol === "http:" &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function mapStripeSubscriptionStatus(
  sub: Record<string, unknown> | null | undefined
): "trialing" | "active" | "grace" | "paused" | "expired" {
  if (!sub) return "active";
  if (sub.pause_collection && typeof sub.pause_collection === "object") {
    const behavior = (sub.pause_collection as { behavior?: unknown }).behavior;
    if (behavior) return "paused";
  }
  const st = String(sub.status ?? "");
  if (st === "trialing") return "trialing";
  if (st === "active") return "active";
  if (st === "past_due" || st === "unpaid") return "grace";
  return "expired";
}

function defaultBandsForMode(mode: "high_school" | "adult") {
  if (mode === "adult") {
    return [
      { id: "Marathon", name: "Marathon", color: "#2563EB" },
      { id: "HalfMarathon", name: "Half Marathon", color: "#7C3AED" },
      { id: "TenKFiveK", name: "10K / 5K", color: "#059669" },
      { id: "BaseFitness", name: "Base / Fitness", color: "#F97316" },
    ];
  }
  return [
    { id: "Blue", name: "Blue", color: "#2563EB" },
    { id: "Red", name: "Red", color: "#DC2626" },
    { id: "Gold", name: "Gold", color: "#C8A951" },
    { id: "Green", name: "Green", color: "#059669" },
    { id: "Orange", name: "Orange", color: "#F97316" },
  ];
}

function isPlanTier(v: string): v is PlanTier {
  return v === "hs_standard" || v === "hs_program" || v === "adult_starter" || v === "adult_pro";
}

function isBillingInterval(v: string): v is BillingInterval {
  return v === "monthly" || v === "seasonal" || v === "annual";
}

const DOMAIN_FQDN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

function normalizeDomains(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw.map((item) => String(item ?? ""))
    : typeof raw === "string"
      ? raw.split(/[\s,;]+/)
      : [];
  const out: string[] = [];
  for (const token of list) {
    let clean = token.trim().toLowerCase();
    if (clean.includes("@")) {
      clean = clean.slice(clean.lastIndexOf("@") + 1).trim();
    }
    clean = clean.replace(/^@+/, "");
    if (clean && DOMAIN_FQDN_RE.test(clean) && !out.includes(clean)) {
      out.push(clean);
      if (out.length >= 5) break;
    }
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Missing Authorization header" }, 401);
    }

    const token = authHeader.replace("Bearer ", "").trim();
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const apiKey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const userClient = createClient(supabaseUrl, apiKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authErr,
    } = await userClient.auth.getUser(token);

    if (authErr || !user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
    const payload = await req.json().catch(() => ({}));
    const action = String(payload?.action ?? "");

    if (action === "get_config") {
      return jsonResponse({
        configured: Boolean(stripeSecretKey),
        pricesConfigured: true,
        promoCode: "IHSAA-2027",
      });
    }

    if (!stripeSecretKey) {
      return jsonResponse(
        {
          error:
            "Stripe secret key not configured yet. Set STRIPE_SECRET_KEY in Supabase Edge Function Secrets.",
        },
        400
      );
    }

    if (!serviceRoleKey) {
      return jsonResponse({ error: "Service role configuration missing" }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerProfile } = await admin
      .from("user_profiles")
      .select("user_id, email, role, program_id, coach_id, athlete_id, display_name")
      .eq("user_id", user.id)
      .maybeSingle();

    if (action === "create_coach_checkout") {
      const planTierRaw = String(payload?.planTier ?? "hs_standard");
      const intervalRaw = String(payload?.billingInterval ?? "annual");
      if (!isPlanTier(planTierRaw) || !isBillingInterval(intervalRaw)) {
        return jsonResponse({ error: "Invalid plan tier or billing interval" }, 400);
      }

      const successUrl = String(payload?.successUrl ?? "");
      const cancelUrl = String(payload?.cancelUrl ?? "");
      if (!successUrl || !cancelUrl || !isAllowedRedirectUrl(successUrl) || !isAllowedRedirectUrl(cancelUrl)) {
        return jsonResponse({ error: "Invalid redirect URL" }, 400);
      }

      const requestedProgramId = payload?.programId ? String(payload.programId).trim() : "";
      if (requestedProgramId) {
        const isAllowedCoach =
          callerProfile?.role === "admin" ||
          (callerProfile?.role === "coach" && callerProfile?.program_id === requestedProgramId);
        if (!isAllowedCoach) {
          return jsonResponse({ error: "Coach access required for this program" }, 403);
        }
      } else if (
        callerProfile &&
        callerProfile.role !== "admin" &&
        (callerProfile.coach_id || callerProfile.athlete_id)
      ) {
        return jsonResponse(
          { error: "Your account is already linked to a roster. Upgrade from Settings → Billing." },
          400
        );
      }

      let existingCustomerId: string | null = null;
      let existingSubId: string | null = null;
      if (requestedProgramId) {
        const { data: existingSub } = await admin
          .from("program_subscriptions")
          .select("stripe_customer_id, stripe_subscription_id")
          .eq("program_id", requestedProgramId)
          .maybeSingle();
        existingCustomerId = existingSub?.stripe_customer_id ? String(existingSub.stripe_customer_id) : null;
        existingSubId = existingSub?.stripe_subscription_id ? String(existingSub.stripe_subscription_id) : null;
      }

      const priceId = PRICE_MAP[planTierRaw][intervalRaw];
      const coachingMode: "high_school" | "adult" = planTierRaw.startsWith("adult_")
        ? "adult"
        : "high_school";
      const cleanProgramName = String(payload?.programName ?? "").trim() || (coachingMode === "adult" ? "My Distance Coaching" : "My XC & Track Program");
      const cleanCoachName = String(payload?.coachName ?? "").trim() || String(callerProfile?.display_name ?? "") || "Head Coach";
      const cleanPromo = String(payload?.promoCode ?? "").trim().toUpperCase();
      const allowedDomains = coachingMode === "high_school" ? normalizeDomains(payload?.allowedJoinDomains) : [];
      const requireDomain = allowedDomains.length > 0 && payload?.requireStudentEmailDomain !== false;

      const successUrlObj = new URL(successUrl);
      if (!successUrlObj.searchParams.has("session_id")) {
        successUrlObj.searchParams.set("checkout", "success");
      }
      const sep = successUrlObj.toString().includes("?") ? "&" : "?";
      const finalSuccessUrl = `${successUrlObj.toString()}${sep}session_id={CHECKOUT_SESSION_ID}`;

      const form = new URLSearchParams({
        mode: "subscription",
        success_url: finalSuccessUrl,
        cancel_url: cancelUrl,
        client_reference_id: user.id,
        "line_items[0][price]": priceId,
        "line_items[0][quantity]": "1",
        "metadata[app]": "tempohq",
        "metadata[supabase_user_id]": user.id,
        "metadata[plan_tier]": planTierRaw,
        "metadata[billing_interval]": intervalRaw,
        "metadata[program_name]": cleanProgramName.slice(0, 120),
        "metadata[coaching_mode]": coachingMode,
        "metadata[coach_name]": cleanCoachName.slice(0, 80),
        "subscription_data[metadata][app]": "tempohq",
        "subscription_data[metadata][supabase_user_id]": user.id,
        "subscription_data[metadata][plan_tier]": planTierRaw,
        "subscription_data[metadata][billing_interval]": intervalRaw,
        "branding_settings[display_name]": "TempoHQ",
        "branding_settings[background_color]": "#F4F6FA",
        "branding_settings[button_color]": "#0B1D3A",
        "branding_settings[font_family]": "inter",
        "branding_settings[border_style]": "rounded",
        "branding_settings[icon][type]": "url",
        "branding_settings[icon][url]": "https://tempohq.run/icon-192.png",
        "custom_text[submit][message]":
          "TempoHQ is operated by Bebop Solutions LLC. Manage billing, pause off-season, or download receipts anytime in Settings → Billing & Plan.",
      });

      if (requestedProgramId) {
        form.set("metadata[program_id]", requestedProgramId);
        form.set("subscription_data[metadata][program_id]", requestedProgramId);
      }

      if (allowedDomains.length > 0) {
        const joinedDomains = allowedDomains.join(",");
        form.set("metadata[allowed_join_domains]", joinedDomains);
        form.set("metadata[require_student_email_domain]", requireDomain ? "true" : "false");
        form.set("subscription_data[metadata][allowed_join_domains]", joinedDomains);
        form.set("subscription_data[metadata][require_student_email_domain]", requireDomain ? "true" : "false");
      }

      if (existingCustomerId) {
        form.set("customer", existingCustomerId);
      } else if (user.email) {
        form.set("customer_email", user.email);
      }

      if ((intervalRaw === "seasonal" || intervalRaw === "annual") && !existingSubId) {
        form.set("subscription_data[trial_period_days]", "14");
      }

      if (cleanPromo === "IHSAA-2027" && planTierRaw.startsWith("hs_")) {
        form.set("discounts[0][coupon]", IHSAA_COUPON_BY_INTERVAL[intervalRaw]);
        form.set("metadata[promo_code]", "IHSAA-2027");
        form.set("subscription_data[metadata][promo_code]", "IHSAA-2027");
      } else {
        form.set("allow_promotion_codes", "true");
      }

      const sessionRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeSecretKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });

      const sessionJson = await sessionRes.json();
      if (!sessionRes.ok || !sessionJson?.url) {
        return jsonResponse(
          {
            error:
              sessionJson?.error?.message ??
              `Stripe Checkout creation failed (${sessionRes.status})`,
          },
          400
        );
      }

      return jsonResponse({ url: sessionJson.url, sessionId: sessionJson.id });
    }

    if (action === "verify_checkout_session") {
      const sessionId = String(payload?.sessionId ?? "").trim();
      if (!sessionId) {
        return jsonResponse({ error: "sessionId is required" }, 400);
      }

      const stripeRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription`,
        {
          headers: { Authorization: `Bearer ${stripeSecretKey}` },
        }
      );
      const sessionObj = await stripeRes.json();
      if (!stripeRes.ok) {
        return jsonResponse(
          { error: sessionObj?.error?.message ?? "Unable to verify Stripe session" },
          400
        );
      }

      const meta = (sessionObj.metadata ?? {}) as Record<string, string | undefined>;
      if (meta.app !== "tempohq") {
        return jsonResponse({ error: "Not a TempoHQ checkout session" }, 400);
      }

      const ownerUserId = meta.supabase_user_id || String(sessionObj.client_reference_id ?? "");
      if (ownerUserId !== user.id && callerProfile?.role !== "admin") {
        return jsonResponse({ error: "Checkout session belongs to another account" }, 403);
      }

      const subObj =
        sessionObj.subscription && typeof sessionObj.subscription === "object"
          ? (sessionObj.subscription as Record<string, unknown>)
          : null;
      const subId = subObj?.id
        ? String(subObj.id)
        : typeof sessionObj.subscription === "string"
          ? sessionObj.subscription
          : null;
      if (sessionObj.status !== "complete" || !subId) {
        return jsonResponse({ error: "Checkout session is not complete yet." }, 400);
      }
      const customerId = sessionObj.customer ? String(sessionObj.customer) : null;

      const planTier = isPlanTier(String(meta.plan_tier ?? "")) ? (meta.plan_tier as PlanTier) : "hs_standard";
      const billingInterval = isBillingInterval(String(meta.billing_interval ?? ""))
        ? (meta.billing_interval as BillingInterval)
        : "annual";
      const athleteLimit = ATHLETE_LIMIT_BY_TIER[planTier];
      const billingStatus = mapStripeSubscriptionStatus(subObj);
      const trialEndSec = Number(subObj?.trial_end ?? 0);
      const periodEndSec = Number(subObj?.current_period_end ?? 0);
      const trialEndsAt = Number.isFinite(trialEndSec) && trialEndSec > 0
        ? new Date(trialEndSec * 1000).toISOString()
        : null;
      const currentPeriodEnd = Number.isFinite(periodEndSec) && periodEndSec > 0
        ? new Date(periodEndSec * 1000).toISOString()
        : null;
      const priceId = PRICE_MAP[planTier][billingInterval];
      const nowIso = new Date().toISOString();

      let programId = meta.program_id ? String(meta.program_id).trim() : "";

      if (programId) {
        const { data: existingProg } = await admin
          .from("program_subscriptions")
          .select("billing_status")
          .eq("program_id", programId)
          .maybeSingle();
        if (existingProg?.billing_status === "comped") {
          return jsonResponse({ ok: true, programId, billingStatus: "comped" });
        }
      }

      if (!programId && subId) {
        const { data: existingBySub } = await admin
          .from("program_subscriptions")
          .select("program_id, billing_status")
          .eq("stripe_subscription_id", subId)
          .maybeSingle();
        if (existingBySub?.program_id) {
          programId = String(existingBySub.program_id);
          if (existingBySub.billing_status === "comped") {
            return jsonResponse({ ok: true, programId, billingStatus: "comped" });
          }
        }
      }

      if (!programId) {
        const coachingMode: "high_school" | "adult" =
          meta.coaching_mode === "adult" || planTier.startsWith("adult_")
            ? "adult"
            : "high_school";
        const programName = String(meta.program_name ?? "").trim() || (coachingMode === "adult" ? "My Distance Coaching" : "My XC & Track Program");
        const coachName = String(meta.coach_name ?? "").trim() || String(callerProfile?.display_name ?? "") || "Head Coach";

        const seedHash = await sha256Hex(`tempohq:${subId}`);
        programId = `PRG-${seedHash.slice(0, 32)}`;
        const coachId = `COACH-${seedHash.slice(0, 12).toUpperCase()}`;
        const seasonId = `SEA-${seedHash.slice(12, 24).toUpperCase()}`;
        const startDate = new Date().toISOString().slice(0, 10);
        const endDate = new Date(Date.now() + 365 * 86400 * 1000).toISOString().slice(0, 10);
        const yearStr = startDate.slice(0, 4);

        const allowedDomains = coachingMode === "high_school" ? normalizeDomains(meta.allowed_join_domains) : [];
        const requireDomain =
          allowedDomains.length > 0 && meta.require_student_email_domain !== "false";

        const { error: settingsErr } = await admin.from("team_settings").upsert(
          {
            program_id: programId,
            coaching_mode: coachingMode,
            team_name: programName,
            team_subtitle:
              coachingMode === "adult"
                ? "Private Distance Coaching"
                : "Cross Country & Distance Track",
            training_bands: defaultBandsForMode(coachingMode),
            weather_label: "",
            allowed_join_domains: allowedDomains,
            require_student_email_domain: requireDomain,
          },
          { onConflict: "program_id", ignoreDuplicates: true }
        );
        if (settingsErr) {
          return jsonResponse({ error: settingsErr.message }, 500);
        }

        await admin.from("seasons").upsert(
          {
            id: seasonId,
            program_id: programId,
            name: `${yearStr} Training Year`,
            sport: "XC",
            start_date: startDate,
            end_date: endDate,
            is_active: true,
          },
          { onConflict: "id", ignoreDuplicates: true }
        );

        const nameParts = coachName.split(/\s+/).filter(Boolean);
        const firstName = nameParts[0] || "Head";
        const lastName = nameParts.slice(1).join(" ") || "Coach";
        const coachEmail = (user.email ?? callerProfile?.email ?? `${coachId.toLowerCase()}@local.coach`).toLowerCase();

        await admin.from("coaches").upsert(
          {
            id: coachId,
            program_id: programId,
            first_name: firstName,
            last_name: lastName,
            display_name: coachName,
            email: coachEmail,
            role_title: coachingMode === "adult" ? "Private Coach" : "Head Coach",
            is_active: true,
          },
          { onConflict: "email" }
        );

        await admin.from("user_profiles").upsert(
          {
            user_id: user.id,
            email: coachEmail,
            role: callerProfile?.role === "admin" ? "admin" : "coach",
            program_id: programId,
            coach_id: coachId,
            athlete_id: null,
            display_name: coachName,
            updated_at: nowIso,
          },
          { onConflict: "user_id" }
        );
      }

      const { data: existingBeforeUpsert } = await admin
        .from("program_subscriptions")
        .select("billing_status")
        .eq("program_id", programId)
        .maybeSingle();
      if (existingBeforeUpsert?.billing_status === "comped") {
        return jsonResponse({ ok: true, programId, billingStatus: "comped" });
      }

      const { error: subErr } = await admin.from("program_subscriptions").upsert(
        {
          program_id: programId,
          owner_user_id: user.id,
          plan_tier: planTier,
          billing_interval: billingInterval,
          billing_status: billingStatus,
          athlete_limit: athleteLimit,
          promo_code: meta.promo_code ?? null,
          stripe_customer_id: customerId,
          stripe_subscription_id: subId,
          stripe_price_id: priceId,
          trial_ends_at: trialEndsAt,
          current_period_end: currentPeriodEnd,
          paused_at: billingStatus === "paused" ? nowIso : null,
          cancel_at_period_end: Boolean(subObj?.cancel_at_period_end),
          updated_at: nowIso,
        },
        { onConflict: "program_id" }
      );
      if (subErr) {
        return jsonResponse({ error: subErr.message }, 500);
      }

      return jsonResponse({ ok: true, programId, billingStatus });
    }

    if (action === "create_portal") {
      const programId = String(payload?.programId ?? callerProfile?.program_id ?? "").trim();
      const returnUrl = String(payload?.returnUrl ?? "");
      if (!programId || !returnUrl || !isAllowedRedirectUrl(returnUrl)) {
        return jsonResponse({ error: "Invalid program or redirect URL" }, 400);
      }

      const isAllowedCoach =
        callerProfile?.role === "admin" ||
        (callerProfile?.role === "coach" && callerProfile?.program_id === programId);
      if (!isAllowedCoach) {
        return jsonResponse({ error: "Coach access required" }, 403);
      }

      const { data: subRow } = await admin
        .from("program_subscriptions")
        .select("stripe_customer_id")
        .eq("program_id", programId)
        .maybeSingle();

      if (!subRow?.stripe_customer_id) {
        return jsonResponse(
          { error: "No Stripe billing profile is linked to this program yet." },
          400
        );
      }

      const form = new URLSearchParams({
        customer: String(subRow.stripe_customer_id),
        return_url: returnUrl,
        configuration: TEMPOHQ_PORTAL_CONFIG_ID,
      });

      const portalRes = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeSecretKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });

      const portalJson = await portalRes.json();
      if (!portalRes.ok || !portalJson?.url) {
        return jsonResponse(
          { error: portalJson?.error?.message ?? "Stripe billing portal error" },
          400
        );
      }

      return jsonResponse({ url: portalJson.url });
    }

    if (action === "pause_subscription" || action === "resume_subscription") {
      const programId = String(payload?.programId ?? callerProfile?.program_id ?? "").trim();
      const isAllowedCoach =
        callerProfile?.role === "admin" ||
        (callerProfile?.role === "coach" && callerProfile?.program_id === programId);
      if (!programId || !isAllowedCoach) {
        return jsonResponse({ error: "Coach access required" }, 403);
      }

      const { data: subRow } = await admin
        .from("program_subscriptions")
        .select("*")
        .eq("program_id", programId)
        .maybeSingle();

      if (!subRow) {
        return jsonResponse({ error: "Subscription record not found" }, 404);
      }
      if (subRow.billing_status === "comped") {
        return jsonResponse({ error: "Comped workspaces stay active and cannot be paused" }, 400);
      }

      const nowIso = new Date().toISOString();
      const stripeSubId = subRow.stripe_subscription_id ? String(subRow.stripe_subscription_id) : null;
      let nextStatus: "trialing" | "active" | "grace" | "paused" | "expired" =
        action === "pause_subscription" ? "paused" : "active";

      if (stripeSubId) {
        const body =
          action === "pause_subscription"
            ? new URLSearchParams({ "pause_collection[behavior]": "void" })
            : new URLSearchParams({ pause_collection: "" });

        const subRes = await fetch(
          `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(stripeSubId)}`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${stripeSecretKey}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: body.toString(),
          }
        );
        const subJson = await subRes.json();
        if (!subRes.ok) {
          return jsonResponse(
            { error: subJson?.error?.message ?? "Unable to update Stripe subscription" },
            400
          );
        }
        nextStatus = mapStripeSubscriptionStatus(subJson);
      }

      const { data: updated, error: updErr } = await admin
        .from("program_subscriptions")
        .update({
          billing_status: nextStatus,
          paused_at: nextStatus === "paused" ? nowIso : null,
          updated_at: nowIso,
        })
        .eq("program_id", programId)
        .select("*")
        .single();

      if (updErr) {
        return jsonResponse({ error: updErr.message }, 500);
      }

      return jsonResponse({ ok: true, subscription: updated });
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Stripe checkout error" },
      500
    );
  }
});

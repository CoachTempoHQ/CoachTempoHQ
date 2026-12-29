import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

type PlanTier = "hs_standard" | "hs_program" | "adult_starter" | "adult_pro";
type BillingInterval = "monthly" | "seasonal" | "annual";

const PRICE_TO_PLAN: Record<
  string,
  { tier: PlanTier; interval: BillingInterval; athleteLimit: number | null }
> = {
  price_1UlZ9o5SiKHoBOvdemAoOB3Q: { tier: "hs_standard", interval: "monthly", athleteLimit: 40 },
  price_1UlZ9p5SiKHoBOvdxNdQNlCh: { tier: "hs_standard", interval: "seasonal", athleteLimit: 40 },
  price_1UlZ9p5SiKHoBOvd2P7UJmpp: { tier: "hs_standard", interval: "annual", athleteLimit: 40 },
  price_1UlZ9q5SiKHoBOvdryB5iCmW: { tier: "hs_program", interval: "monthly", athleteLimit: null },
  price_1UlZ9q5SiKHoBOvdLFTh0etk: { tier: "hs_program", interval: "seasonal", athleteLimit: null },
  price_1UlZ9r5SiKHoBOvdhQggJUci: { tier: "hs_program", interval: "annual", athleteLimit: null },
  price_1UlZA05SiKHoBOvdbd9446hy: { tier: "adult_starter", interval: "monthly", athleteLimit: 15 },
  price_1UlZA05SiKHoBOvdduC6wgu6: { tier: "adult_starter", interval: "seasonal", athleteLimit: 15 },
  price_1UlZA15SiKHoBOvdMgRW1M6D: { tier: "adult_starter", interval: "annual", athleteLimit: 15 },
  price_1UlZA15SiKHoBOvdURvB2Rcs: { tier: "adult_pro", interval: "monthly", athleteLimit: null },
  price_1UlZA25SiKHoBOvd0BqIyFR6: { tier: "adult_pro", interval: "seasonal", athleteLimit: null },
  price_1UlZA25SiKHoBOvdr5rimdfX: { tier: "adult_pro", interval: "annual", athleteLimit: null },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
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

async function verifyStripeSignature(
  rawBody: string,
  sigHeader: string,
  secret: string
): Promise<boolean> {
  const parts = sigHeader.split(",").map((s) => s.trim());
  let timestamp = "";
  const signatures: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split("=");
    if (k === "t" && v) timestamp = v;
    if (k === "v1" && v) signatures.push(v);
  }

  if (!timestamp || signatures.length === 0) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signedPayload = `${timestamp}.${rawBody}`;
  const macBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedPayload)
  );
  const expectedHex = Array.from(new Uint8Array(macBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return signatures.some((sig) => constantTimeEqual(sig, expectedHex));
}

function mapStripeSubscriptionStatus(
  sub: Record<string, unknown>,
  eventType?: string
): "trialing" | "active" | "grace" | "paused" | "expired" {
  if (eventType === "customer.subscription.deleted") return "expired";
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
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  let recordedEventId: string | null = null;
  let adminRef: ReturnType<typeof createClient> | null = null;

  try {
    const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
    const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!webhookSecret || !supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Stripe webhook configuration missing" }, 500);
    }

    const sigHeader = req.headers.get("stripe-signature") ?? "";
    const rawBody = await req.text();
    const valid = await verifyStripeSignature(rawBody, sigHeader, webhookSecret);
    if (!valid) {
      return jsonResponse({ error: "Invalid Stripe signature" }, 400);
    }

    const event = JSON.parse(rawBody) as {
      id?: string;
      type: string;
      data?: { object?: Record<string, unknown> };
    };
    const obj = event.data?.object ?? {};
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    adminRef = admin;
    const nowIso = new Date().toISOString();

    if (event.id) {
      const { error: dedupErr } = await admin
        .from("stripe_webhook_events")
        .insert({
          event_id: String(event.id),
          event_type: event.type,
        });
      if (dedupErr) {
        if (dedupErr.code === "23505") {
          return jsonResponse({ received: true, duplicate: true });
        }
        return jsonResponse({ error: `Webhook idempotency check failed: ${dedupErr.message}` }, 500);
      }
      recordedEventId = String(event.id);
    }

    if (event.type === "checkout.session.completed") {
      const meta = (obj.metadata as Record<string, string | undefined> | undefined) ?? {};
      if (meta.app !== "tempohq") {
        return jsonResponse({ received: true, ignored: "not_tempohq" });
      }

      const ownerUserId = String(meta.supabase_user_id ?? obj.client_reference_id ?? "").trim();
      const customerId = obj.customer ? String(obj.customer) : null;
      const subId = typeof obj.subscription === "string" ? obj.subscription : null;

      let subObj: Record<string, unknown> | null = null;
      if (subId && stripeSecretKey) {
        const subRes = await fetch(
          `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subId)}`,
          { headers: { Authorization: `Bearer ${stripeSecretKey}` } }
        );
        if (subRes.ok) {
          subObj = await subRes.json();
        }
      }

      const planTier: PlanTier =
        meta.plan_tier === "hs_program" ||
        meta.plan_tier === "adult_starter" ||
        meta.plan_tier === "adult_pro"
          ? meta.plan_tier
          : "hs_standard";
      const billingInterval: BillingInterval =
        meta.billing_interval === "monthly" || meta.billing_interval === "seasonal"
          ? meta.billing_interval
          : "annual";
      const athleteLimit =
        planTier === "hs_standard" ? 40 : planTier === "adult_starter" ? 15 : null;
      const billingStatus = subObj ? mapStripeSubscriptionStatus(subObj) : "active";
      const trialEndSec = Number(subObj?.trial_end ?? 0);
      const periodEndSec = Number(subObj?.current_period_end ?? 0);

      let programId = meta.program_id ? String(meta.program_id).trim() : "";

      if (!programId && subId) {
        const { data: existingBySub } = await admin
          .from("program_subscriptions")
          .select("program_id")
          .eq("stripe_subscription_id", subId)
          .maybeSingle();
        if (existingBySub?.program_id) {
          programId = String(existingBySub.program_id);
        }
      }

      if (!programId && ownerUserId) {
        const coachingMode: "high_school" | "adult" =
          meta.coaching_mode === "adult" || planTier.startsWith("adult_")
            ? "adult"
            : "high_school";
        const programName = String(meta.program_name ?? "").trim() || (coachingMode === "adult" ? "My Distance Coaching" : "My XC & Track Program");
        const coachName = String(meta.coach_name ?? "").trim() || "Head Coach";

        const seedHash = await sha256Hex(
          `tempohq:${subId || String(obj.id ?? ownerUserId)}`
        );
        programId = `PRG-${seedHash.slice(0, 32)}`;
        const coachId = `COACH-${seedHash.slice(0, 12).toUpperCase()}`;
        const seasonId = `SEA-${seedHash.slice(12, 24).toUpperCase()}`;
        const startDate = new Date().toISOString().slice(0, 10);
        const endDate = new Date(Date.now() + 365 * 86400 * 1000).toISOString().slice(0, 10);
        const yearStr = startDate.slice(0, 4);

        const allowedDomains = coachingMode === "high_school" ? normalizeDomains(meta.allowed_join_domains) : [];
        const requireDomain =
          allowedDomains.length > 0 && meta.require_student_email_domain !== "false";

        await admin.from("team_settings").upsert(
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

        const { data: profile } = await admin
          .from("user_profiles")
          .select("email, role")
          .eq("user_id", ownerUserId)
          .maybeSingle();

        const coachEmail = (profile?.email ?? `${coachId.toLowerCase()}@local.coach`).toLowerCase();
        const nameParts = coachName.split(/\s+/).filter(Boolean);

        await admin.from("coaches").upsert(
          {
            id: coachId,
            program_id: programId,
            first_name: nameParts[0] || "Head",
            last_name: nameParts.slice(1).join(" ") || "Coach",
            display_name: coachName,
            email: coachEmail,
            role_title: coachingMode === "adult" ? "Private Coach" : "Head Coach",
            is_active: true,
          },
          { onConflict: "email" }
        );

        await admin.from("user_profiles").upsert(
          {
            user_id: ownerUserId,
            email: coachEmail,
            role: profile?.role === "admin" ? "admin" : "coach",
            program_id: programId,
            coach_id: coachId,
            athlete_id: null,
            display_name: coachName,
            updated_at: nowIso,
          },
          { onConflict: "user_id" }
        );
      }

      if (programId) {
        const { data: existingProg } = await admin
          .from("program_subscriptions")
          .select("billing_status")
          .eq("program_id", programId)
          .maybeSingle();

        if (existingProg?.billing_status === "comped") {
          return jsonResponse({ received: true, ignored: "comped_workspace", programId });
        }

        const subItems = (subObj?.items as { data?: Array<{ price?: { id?: string } }> } | undefined)?.data;
        const stripePriceId = subItems?.[0]?.price?.id ? String(subItems[0].price.id) : null;

        await admin.from("program_subscriptions").upsert(
          {
            program_id: programId,
            owner_user_id: ownerUserId || null,
            plan_tier: planTier,
            billing_interval: billingInterval,
            billing_status: billingStatus,
            athlete_limit: athleteLimit,
            promo_code: meta.promo_code ?? null,
            stripe_customer_id: customerId,
            stripe_subscription_id: subId,
            stripe_price_id: stripePriceId,
            trial_ends_at:
              Number.isFinite(trialEndSec) && trialEndSec > 0
                ? new Date(trialEndSec * 1000).toISOString()
                : null,
            current_period_end:
              Number.isFinite(periodEndSec) && periodEndSec > 0
                ? new Date(periodEndSec * 1000).toISOString()
                : null,
            paused_at: billingStatus === "paused" ? nowIso : null,
            cancel_at_period_end: Boolean(subObj?.cancel_at_period_end),
            updated_at: nowIso,
          },
          { onConflict: "program_id" }
        );
      }

      return jsonResponse({ received: true, event: event.type, programId });
    }

    if (
      event.type === "customer.subscription.created" ||
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      const subId = obj.id ? String(obj.id) : null;
      const customerId = obj.customer ? String(obj.customer) : null;
      const meta = (obj.metadata as Record<string, string | undefined> | undefined) ?? {};

      const { data: existingRow } = subId
        ? await admin
            .from("program_subscriptions")
            .select("*")
            .eq("stripe_subscription_id", subId)
            .maybeSingle()
        : { data: null };

      if (meta.app !== "tempohq" && !existingRow) {
        return jsonResponse({ received: true, ignored: "not_tempohq" });
      }

      if (existingRow?.billing_status === "comped") {
        return jsonResponse({ received: true, ignored: "comped_workspace" });
      }

      const items = (obj.items as { data?: Array<{ price?: { id?: string } }> } | undefined)?.data;
      const priceId = items?.[0]?.price?.id ? String(items[0].price.id) : null;
      const matchedPlan = priceId ? PRICE_TO_PLAN[priceId] : undefined;

      const nextStatus = mapStripeSubscriptionStatus(obj, event.type);
      const trialEndSec = Number(obj.trial_end ?? 0);
      const periodEndSec = Number(obj.current_period_end ?? 0);

      const updatePatch: Record<string, unknown> = {
        billing_status: nextStatus,
        stripe_customer_id: customerId ?? existingRow?.stripe_customer_id ?? null,
        stripe_subscription_id: subId,
        cancel_at_period_end: Boolean(obj.cancel_at_period_end),
        paused_at: nextStatus === "paused" ? existingRow?.paused_at ?? nowIso : null,
        trial_ends_at:
          Number.isFinite(trialEndSec) && trialEndSec > 0
            ? new Date(trialEndSec * 1000).toISOString()
            : null,
        current_period_end:
          Number.isFinite(periodEndSec) && periodEndSec > 0
            ? new Date(periodEndSec * 1000).toISOString()
            : null,
        updated_at: nowIso,
      };

      if (matchedPlan) {
        updatePatch.plan_tier = matchedPlan.tier;
        updatePatch.billing_interval = matchedPlan.interval;
        updatePatch.athlete_limit = matchedPlan.athleteLimit;
        updatePatch.stripe_price_id = priceId;
      }

      const targetProgramId = meta.program_id || existingRow?.program_id;
      if (targetProgramId) {
        await admin
          .from("program_subscriptions")
          .update(updatePatch)
          .eq("program_id", targetProgramId);
      } else if (subId) {
        await admin
          .from("program_subscriptions")
          .update(updatePatch)
          .eq("stripe_subscription_id", subId);
      }

      return jsonResponse({ received: true, event: event.type, status: nextStatus });
    }

    if (event.type === "invoice.payment_failed" || event.type === "invoice.paid") {
      const subId = obj.subscription ? String(obj.subscription) : null;
      if (!subId) {
        return jsonResponse({ received: true, ignored: "no_subscription" });
      }
      const { data: existingRow } = await admin
        .from("program_subscriptions")
        .select("program_id, billing_status")
        .eq("stripe_subscription_id", subId)
        .maybeSingle();

      if (!existingRow) {
        return jsonResponse({ received: true, ignored: "not_tempohq" });
      }

      if (event.type === "invoice.payment_failed" && existingRow.billing_status !== "comped") {
        await admin
          .from("program_subscriptions")
          .update({ billing_status: "grace", updated_at: nowIso })
          .eq("program_id", existingRow.program_id);
      } else if (
        event.type === "invoice.paid" &&
        existingRow.billing_status !== "comped" &&
        existingRow.billing_status !== "paused"
      ) {
        await admin
          .from("program_subscriptions")
          .update({ billing_status: "active", updated_at: nowIso })
          .eq("program_id", existingRow.program_id);
      }

      return jsonResponse({ received: true, event: event.type, programId: existingRow.program_id });
    }

    return jsonResponse({ received: true, ignored: event.type });
  } catch (err) {
    if (recordedEventId && adminRef) {
      await adminRef
        .from("stripe_webhook_events")
        .delete()
        .eq("event_id", recordedEventId)
        .catch(() => {});
    }
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Billing webhook error" },
      500
    );
  }
});

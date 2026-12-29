import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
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

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Server configuration error" }, 500);
    }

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

    const payload = await req.json().catch(() => ({}));
    if (payload?.confirm !== true) {
      return jsonResponse({ error: "Account deletion confirmation is required." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: profile } = await admin
      .from("user_profiles")
      .select("user_id, role, program_id, coach_id, athlete_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profile?.role === "admin") {
      return jsonResponse(
        { error: "Platform admin accounts cannot be self-deleted." },
        400
      );
    }

    if (profile?.coach_id) {
      await admin
        .from("coaches")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", String(profile.coach_id));
    }

    // Remove user-owned records and messages (messages.sender_user_id is ON DELETE RESTRICT)
    const { error: msgErr } = await admin
      .from("messages")
      .delete()
      .eq("sender_user_id", user.id);
    if (msgErr) {
      return jsonResponse({ error: `Unable to remove user messages: ${msgErr.message}` }, 500);
    }

    // Best-effort Stripe subscription cancellation for any non-comped program owned by this user
    try {
      const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
      const nowIso = new Date().toISOString();
      const { data: ownedSubs } = await admin
        .from("program_subscriptions")
        .select("program_id, billing_status, stripe_subscription_id, stripe_customer_id")
        .eq("owner_user_id", user.id);

      for (const sub of ownedSubs ?? []) {
        if (sub.billing_status === "comped") continue;

        const subId = sub.stripe_subscription_id ? String(sub.stripe_subscription_id) : "";
        const customerId = sub.stripe_customer_id ? String(sub.stripe_customer_id) : "";

        if (stripeSecretKey && subId) {
          await fetch(
            `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subId)}`,
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${stripeSecretKey}` },
            }
          ).catch(() => {});
        }

        if (stripeSecretKey && customerId) {
          const listRes = await fetch(
            `https://api.stripe.com/v1/subscriptions?customer=${encodeURIComponent(customerId)}&status=all&limit=20`,
            { headers: { Authorization: `Bearer ${stripeSecretKey}` } }
          ).catch(() => null);
          if (listRes?.ok) {
            const listJson = (await listRes.json().catch(() => ({ data: [] }))) as {
              data?: Array<{
                id?: string;
                status?: string;
                metadata?: Record<string, string | undefined>;
              }>;
            };
            for (const remoteSub of listJson?.data ?? []) {
              const isCancelable =
                remoteSub.status === "active" ||
                remoteSub.status === "trialing" ||
                remoteSub.status === "past_due" ||
                remoteSub.status === "unpaid";
              const belongsToTempo =
                remoteSub.id === subId || remoteSub.metadata?.app === "tempohq";
              if (remoteSub.id && isCancelable && belongsToTempo) {
                await fetch(
                  `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(remoteSub.id)}`,
                  {
                    method: "DELETE",
                    headers: { Authorization: `Bearer ${stripeSecretKey}` },
                  }
                ).catch(() => {});
              }
            }
          }
        }

        await admin
          .from("program_subscriptions")
          .update({
            billing_status: "expired",
            cancel_at_period_end: false,
            paused_at: null,
            updated_at: nowIso,
          })
          .eq("program_id", String(sub.program_id))
          .neq("billing_status", "comped");
      }
    } catch {
      // Non-blocking: always proceed with local account deletion
    }

    // Best-effort remote Garmin Connect deregistration before purging user rows
    try {
      const { data: garminConn } = await admin
        .from("garmin_connections")
        .select("access_token, refresh_token, expires_at")
        .eq("user_id", user.id)
        .maybeSingle();

      if (garminConn?.access_token) {
        let tokenToRevoke = String(garminConn.access_token);
        const nowSec = Math.floor(Date.now() / 1000);
        const clientId = Deno.env.get("GARMIN_CLIENT_ID") ?? "";
        const clientSecret = Deno.env.get("GARMIN_CLIENT_SECRET") ?? "";
        const tokenUrl =
          Deno.env.get("GARMIN_TOKEN_URL") ??
          "https://diauth.garmin.com/di-oauth2-service/oauth/token";
        const wellnessApiBase = (
          Deno.env.get("GARMIN_WELLNESS_API_BASE") ??
          "https://apis.garmin.com/wellness-api/rest"
        ).replace(/\/+$/, "");

        if (
          Number(garminConn.expires_at ?? 0) <= nowSec + 60 &&
          garminConn.refresh_token &&
          clientId &&
          clientSecret
        ) {
          const form = new URLSearchParams({
            grant_type: "refresh_token",
            refresh_token: String(garminConn.refresh_token),
            client_id: clientId,
            client_secret: clientSecret,
          });
          const refreshRes = await fetch(tokenUrl, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: form.toString(),
          });
          if (refreshRes.ok) {
            const refreshed = await refreshRes.json();
            if (refreshed?.access_token) {
              tokenToRevoke = String(refreshed.access_token);
            }
          }
        }

        await fetch(`${wellnessApiBase}/user/registration`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        });
      }
    } catch {
      // Non-blocking: always proceed with local account deletion
    }

    await Promise.all([
      admin.from("calendar_feed_tokens").delete().eq("user_id", user.id),
      admin.from("foundry_links").delete().eq("user_id", user.id),
      admin.from("garmin_pushed_workouts").delete().eq("user_id", user.id),
      admin.from("garmin_activities").delete().eq("user_id", user.id),
      admin.from("garmin_oauth_states").delete().eq("user_id", user.id),
      admin.from("garmin_connections").delete().eq("user_id", user.id),
      admin.from("parent_athlete_links").delete().eq("parent_user_id", user.id),
      admin.from("roster_join_requests").delete().eq("user_id", user.id),
      admin.from("message_reads").delete().eq("user_id", user.id),
      admin.from("announcement_reads").delete().eq("user_id", user.id),
    ]);

    const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
    if (delErr) {
      return jsonResponse({ error: `Unable to delete user account: ${delErr.message}` }, 500);
    }

    return jsonResponse({ ok: true, deletedUserId: user.id });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Failed to delete account" },
      500
    );
  }
});

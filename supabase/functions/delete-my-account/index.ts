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

    await Promise.all([
      admin.from("calendar_feed_tokens").delete().eq("user_id", user.id),
      admin.from("foundry_links").delete().eq("user_id", user.id),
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

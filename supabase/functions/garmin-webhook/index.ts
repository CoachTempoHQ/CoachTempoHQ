import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-garmin-webhook-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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

  if (req.method === "GET") {
    return jsonResponse({ ok: true, service: "garmin-webhook" });
  }

  try {
    const webhookSecret = Deno.env.get("GARMIN_WEBHOOK_SECRET") ?? "";
    if (webhookSecret) {
      const url = new URL(req.url);
      const provided =
        req.headers.get("x-garmin-webhook-secret") ??
        url.searchParams.get("secret") ??
        "";
      if (provided !== webhookSecret) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Server configuration missing" }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json().catch(() => ({}));
    let deregistered = 0;
    let permissionsUpdated = 0;
    let activitiesUpserted = 0;

    if (Array.isArray(body?.deregistrations)) {
      for (const item of body.deregistrations) {
        const gUserId = String(item?.userId ?? "").trim();
        if (!gUserId) continue;

        const { data: matchingConns } = await admin
          .from("garmin_connections")
          .select("user_id")
          .eq("garmin_user_id", gUserId);

        const matchedUserIds = (matchingConns ?? [])
          .map((c) => String(c.user_id ?? "").trim())
          .filter(Boolean);

        if (matchedUserIds.length > 0) {
          await admin
            .from("garmin_pushed_workouts")
            .delete()
            .in("user_id", matchedUserIds);
        }

        const { error } = await admin
          .from("garmin_connections")
          .delete()
          .eq("garmin_user_id", gUserId);
        if (!error) deregistered += 1;
      }
    }

    if (Array.isArray(body?.userPermissionsChange)) {
      for (const item of body.userPermissionsChange) {
        const gUserId = String(item?.userId ?? "").trim();
        if (!gUserId) continue;
        const perms = Array.isArray(item?.permissions)
          ? item.permissions.map(String)
          : [];
        const { error } = await admin
          .from("garmin_connections")
          .update({
            permissions: perms,
            updated_at: new Date().toISOString(),
          })
          .eq("garmin_user_id", gUserId);
        if (!error) permissionsUpdated += 1;
      }
    }

    const rawActivities: Array<Record<string, unknown>> = [
      ...(Array.isArray(body?.activities) ? body.activities : []),
      ...(Array.isArray(body?.activityDetails)
        ? body.activityDetails.map((d: Record<string, unknown>) =>
            (d?.summary as Record<string, unknown>) ?? d
          )
        : []),
    ];

    if (rawActivities.length > 0) {
      const garminUserIds = Array.from(
        new Set(
          rawActivities
            .map((a) => String(a?.userId ?? "").trim())
            .filter(Boolean)
        )
      );

      if (garminUserIds.length > 0) {
        const { data: conns } = await admin
          .from("garmin_connections")
          .select("user_id, garmin_user_id")
          .in("garmin_user_id", garminUserIds);

        const ownerMap = new Map<string, string>();
        for (const c of conns ?? []) {
          if (c.garmin_user_id && c.user_id) {
            ownerMap.set(String(c.garmin_user_id), String(c.user_id));
          }
        }

        const rows = rawActivities
          .map((act) => {
            const gUserId = String(act?.userId ?? "").trim();
            const ownerId = ownerMap.get(gUserId);
            const gActId = String(
              act?.activityId ?? act?.summaryId ?? ""
            ).trim();
            if (!ownerId || !gActId) return null;

            return {
              user_id: ownerId,
              garmin_activity_id: gActId,
              activity_type: String(act?.activityType ?? "RUNNING"),
              name: String(act?.activityName ?? ""),
              start_time_sec: Math.round(Number(act?.startTimeInSeconds ?? 0)),
              duration_sec: Math.round(Number(act?.durationInSeconds ?? 0)),
              distance_meters: Number(act?.distanceInMeters ?? 0),
              average_hr:
                act?.averageHeartRateInBeatsPerMinute != null
                  ? Math.round(Number(act.averageHeartRateInBeatsPerMinute))
                  : null,
              max_hr:
                act?.maxHeartRateInBeatsPerMinute != null
                  ? Math.round(Number(act.maxHeartRateInBeatsPerMinute))
                  : null,
              elevation_gain_meters:
                act?.totalElevationGainInMeters != null
                  ? Number(act.totalElevationGainInMeters)
                  : null,
              raw_summary: act,
            };
          })
          .filter((r): r is NonNullable<typeof r> => r !== null);

        if (rows.length > 0) {
          const { error } = await admin
            .from("garmin_activities")
            .upsert(rows, { onConflict: "user_id,garmin_activity_id" });
          if (!error) activitiesUpserted = rows.length;
        }
      }
    }

    return jsonResponse({
      received: true,
      deregistered,
      permissionsUpdated,
      activitiesUpserted,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Garmin webhook error" },
      500
    );
  }
});

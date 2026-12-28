import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const OAUTH_STATE_PREFIX = "tempohq_garmin:";
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

interface GarminConnectionRow {
  user_id: string;
  garmin_user_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: number;
  permissions: unknown;
  connected_at: string;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const msg = error.message ?? "";
  return msg.includes("Could not find the table") || msg.includes("does not exist");
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const verifier = toBase64Url(randomBytes);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  );
  const challenge = toBase64Url(new Uint8Array(digest));
  return { verifier, challenge };
}

function generateState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `${OAUTH_STATE_PREFIX}${toBase64Url(bytes)}`;
}

function normalizeWorkoutStepToV2(
  rawStep: Record<string, unknown>,
  fallbackOrder: number
): Record<string, unknown> {
  const rawType = String(rawStep.type ?? "WorkoutStep");
  const stepOrder = Number.isFinite(Number(rawStep.stepOrder))
    ? Math.max(1, Math.round(Number(rawStep.stepOrder)))
    : fallbackOrder;

  if (rawType === "RepeatGroupDTO" || rawType === "WorkoutRepeatStep") {
    const childStepsRaw = Array.isArray(rawStep.steps) ? rawStep.steps : [];
    const repeatValue = Math.max(
      2,
      Math.round(Number(rawStep.repeatValue ?? rawStep.numberOfIterations ?? 2))
    );
    return {
      type: "WorkoutRepeatStep",
      stepOrder,
      repeatType: String(rawStep.repeatType ?? "REPEAT_UNTIL_STEPS_CMPLT"),
      repeatValue,
      steps: childStepsRaw.map((child, idx) =>
        normalizeWorkoutStepToV2((child ?? {}) as Record<string, unknown>, idx + 1)
      ),
    };
  }

  const rawDurationType = String(
    rawStep.durationType ?? rawStep.endCondition ?? "OPEN"
  ).toUpperCase();
  const durationType =
    rawDurationType === "DISTANCE"
      ? "DISTANCE"
      : rawDurationType === "TIME"
        ? "TIME"
        : "OPEN";

  const rawDurationValue = rawStep.durationValue ?? rawStep.endConditionValue;
  const durationValue =
    durationType !== "OPEN" &&
    rawDurationValue != null &&
    Number.isFinite(Number(rawDurationValue))
      ? Math.max(1, Math.round(Number(rawDurationValue)))
      : undefined;

  const rawTargetType = String(rawStep.targetType ?? "OPEN").toUpperCase();
  let targetType = "OPEN";
  let targetValue: number | undefined;
  let targetValueLow: number | undefined;
  let targetValueHigh: number | undefined;

  if (rawTargetType === "HEART_RATE_ZONE") {
    targetType = "HEART_RATE";
    const zone = rawStep.targetValue ?? rawStep.targetValueOne;
    if (zone != null && Number.isFinite(Number(zone))) {
      targetValue = Math.max(1, Math.min(5, Math.round(Number(zone))));
    }
  } else if (rawTargetType === "POWER_ZONE") {
    targetType = "POWER";
    const zone = rawStep.targetValue ?? rawStep.targetValueOne;
    if (zone != null && Number.isFinite(Number(zone))) {
      targetValue = Math.max(1, Math.min(7, Math.round(Number(zone))));
    }
  } else if (
    rawTargetType === "PACE" ||
    rawTargetType === "POWER" ||
    rawTargetType === "HEART_RATE"
  ) {
    targetType = rawTargetType;
    const low = rawStep.targetValueLow ?? rawStep.targetValueOne;
    const high = rawStep.targetValueHigh ?? rawStep.targetValueTwo;
    if (
      low != null &&
      high != null &&
      Number.isFinite(Number(low)) &&
      Number.isFinite(Number(high))
    ) {
      targetValueLow = Number(low);
      targetValueHigh = Number(high);
    } else if (rawStep.targetValue != null && Number.isFinite(Number(rawStep.targetValue))) {
      targetValue = Math.round(Number(rawStep.targetValue));
    } else if (
      rawStep.targetValueOne != null &&
      Number.isFinite(Number(rawStep.targetValueOne))
    ) {
      targetValue = Math.round(Number(rawStep.targetValueOne));
    } else {
      targetType = "OPEN";
    }
  }

  const normalized: Record<string, unknown> = {
    type: "WorkoutStep",
    stepOrder,
    intensity: String(rawStep.intensity ?? "ACTIVE").toUpperCase(),
    durationType,
    targetType,
  };
  if (typeof rawStep.description === "string" && rawStep.description.trim()) {
    normalized.description = rawStep.description.trim();
  }
  if (durationValue !== undefined) {
    normalized.durationValue = durationValue;
  }
  if (targetValue !== undefined) {
    normalized.targetValue = targetValue;
  }
  if (targetValueLow !== undefined && targetValueHigh !== undefined) {
    normalized.targetValueLow = targetValueLow;
    normalized.targetValueHigh = targetValueHigh;
  }
  return normalized;
}

function normalizeGarminTrainingV2Payload(
  raw: unknown,
  defaultProvider = "TempoHQ"
): Record<string, unknown> {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sport = String(obj.sport ?? "RUNNING").toUpperCase();
  const workoutProvider =
    String(obj.workoutProvider ?? defaultProvider).trim() || defaultProvider;
  const workoutSourceId =
    String(obj.workoutSourceId ?? workoutProvider).trim() || workoutProvider;
  const segmentsRaw = Array.isArray(obj.segments) ? obj.segments : [];

  const segments = segmentsRaw.map((seg, segIdx) => {
    const segObj = (seg && typeof seg === "object" ? seg : {}) as Record<string, unknown>;
    const segSport = String(segObj.sport ?? sport).toUpperCase();
    const stepsRaw = Array.isArray(segObj.steps) ? segObj.steps : [];
    return {
      segmentOrder: Number.isFinite(Number(segObj.segmentOrder))
        ? Math.max(1, Math.round(Number(segObj.segmentOrder)))
        : segIdx + 1,
      sport: segSport,
      steps: stepsRaw.map((step, stepIdx) =>
        normalizeWorkoutStepToV2((step ?? {}) as Record<string, unknown>, stepIdx + 1)
      ),
    };
  });

  const normalized: Record<string, unknown> = {
    workoutName: String(obj.workoutName ?? `${defaultProvider} Run`).slice(0, 63),
    sport,
    workoutProvider,
    workoutSourceId,
    segments,
  };
  if (typeof obj.description === "string" && obj.description.trim()) {
    normalized.description = obj.description.trim();
  }
  return normalized;
}

function parseGarminPermissions(permJson: unknown): string[] {
  if (Array.isArray(permJson)) {
    return permJson.map(String);
  }
  if (permJson && typeof permJson === "object") {
    const record = permJson as Record<string, unknown>;
    if (Array.isArray(record.permissions)) {
      return record.permissions.map(String);
    }
    if (Array.isArray(record.userPermissions)) {
      return record.userPermissions.map(String);
    }
  }
  return [];
}

async function ensureFreshGarminToken(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  conn: GarminConnectionRow,
  clientId: string,
  clientSecret: string,
  tokenUrl: string
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (conn.expires_at > nowSec + 120) {
    return conn.access_token;
  }

  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: conn.refresh_token,
    client_id: clientId,
    client_secret: clientSecret,
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Garmin token refresh failed (${res.status}): ${text}`);
  }

  const refreshed = await res.json();
  const nextExpiresAt =
    nowSec + Math.max(60, Number(refreshed?.expires_in ?? 3600));
  const nextAccessToken = String(refreshed?.access_token ?? "");
  const nextRefreshToken = String(refreshed?.refresh_token ?? conn.refresh_token);

  const { error } = await supabase
    .from("garmin_connections")
    .update({
      access_token: nextAccessToken,
      refresh_token: nextRefreshToken,
      expires_at: nextExpiresAt,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);

  if (error) {
    throw new Error(`Failed saving refreshed Garmin token: ${error.message}`);
  }

  return nextAccessToken;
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
    const apiKey =
      req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    const supabase = createClient(supabaseUrl, apiKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser(token);

    if (authErr || !user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const clientId = Deno.env.get("GARMIN_CLIENT_ID") ?? "";
    const clientSecret = Deno.env.get("GARMIN_CLIENT_SECRET") ?? "";
    const configured = Boolean(clientId && clientSecret);

    const authUrl =
      Deno.env.get("GARMIN_AUTH_URL") ?? "https://connect.garmin.com/oauth2Confirm";
    const tokenUrl =
      Deno.env.get("GARMIN_TOKEN_URL") ??
      "https://diauth.garmin.com/di-oauth2-service/oauth/token";
    const wellnessApiBase = (
      Deno.env.get("GARMIN_WELLNESS_API_BASE") ??
      "https://apis.garmin.com/wellness-api/rest"
    ).replace(/\/+$/, "");
    const trainingApiBase = (
      Deno.env.get("GARMIN_TRAINING_API_BASE") ??
      "https://apis.garmin.com/training-api"
    ).replace(/\/+$/, "");

    const payload = await req.json().catch(() => ({}));
    const action = String(payload?.action ?? "");

    if (action === "get_status") {
      const { data: conn, error } = await supabase
        .from("garmin_connections")
        .select("garmin_user_id, permissions, connected_at")
        .eq("user_id", user.id)
        .maybeSingle();

      if (error && !isMissingRelationError(error)) {
        throw error;
      }

      const permissions = Array.isArray(conn?.permissions)
        ? conn.permissions.map(String)
        : [];

      return jsonResponse({
        configured,
        connected: Boolean(conn),
        garminUserId: conn?.garmin_user_id || null,
        permissions,
        connectedAt: conn?.connected_at ?? null,
      });
    }

    if (action === "get_recent_runs") {
      const days = Math.max(1, Math.min(90, Number(payload?.days ?? 30)));
      const cutoffSec = Math.floor(Date.now() / 1000) - days * 86400;
      const { data, error } = await supabase
        .from("garmin_activities")
        .select(
          "garmin_activity_id, activity_type, name, start_time_sec, duration_sec, distance_meters, average_hr, max_hr, elevation_gain_meters"
        )
        .eq("user_id", user.id)
        .gte("start_time_sec", cutoffSec)
        .order("start_time_sec", { ascending: false });

      if (error) {
        if (isMissingRelationError(error)) {
          return jsonResponse({ runs: [] });
        }
        throw error;
      }

      return jsonResponse({ runs: data ?? [] });
    }

    if (!configured) {
      return jsonResponse(
        {
          error:
            "Garmin secrets not configured yet. Set GARMIN_CLIENT_ID and GARMIN_CLIENT_SECRET in Supabase Edge Function Secrets.",
          configured: false,
        },
        400
      );
    }

    if (action === "get_authorize_url") {
      const redirectUri = String(payload?.redirectUri ?? "").trim();
      if (!redirectUri) {
        return jsonResponse({ error: "redirectUri is required" }, 400);
      }

      const { verifier, challenge } = await generatePkcePair();
      const state = generateState();

      const { error: stateErr } = await supabase
        .from("garmin_oauth_states")
        .insert({
          state,
          user_id: user.id,
          code_verifier: verifier,
          redirect_uri: redirectUri,
        });

      if (stateErr) throw stateErr;

      const url = new URL(authUrl);
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("code_challenge", challenge);
      url.searchParams.set("code_challenge_method", "S256");
      url.searchParams.set("state", state);

      return jsonResponse({ url: url.toString() });
    }

    if (action === "exchange_code") {
      const code = String(payload?.code ?? "").trim();
      const state = String(payload?.state ?? "").trim();
      if (!code || !state) {
        return jsonResponse({ error: "OAuth code and state are required" }, 400);
      }

      const { data: stateRow, error: stateErr } = await supabase
        .from("garmin_oauth_states")
        .select("state, user_id, code_verifier, redirect_uri, created_at")
        .eq("state", state)
        .eq("user_id", user.id)
        .maybeSingle();

      if (stateErr) throw stateErr;
      if (!stateRow) {
        return jsonResponse(
          { error: "Garmin OAuth state expired or invalid. Please try again." },
          400
        );
      }

      await supabase
        .from("garmin_oauth_states")
        .delete()
        .eq("state", state)
        .eq("user_id", user.id);

      const createdAtMs = new Date(stateRow.created_at).getTime();
      if (!Number.isFinite(createdAtMs) || Date.now() - createdAtMs > OAUTH_STATE_TTL_MS) {
        return jsonResponse(
          { error: "Garmin authorization window expired. Please try connecting again." },
          400
        );
      }

      const form = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: stateRow.code_verifier,
        redirect_uri: stateRow.redirect_uri,
      });

      const tokenRes = await fetch(tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });

      if (!tokenRes.ok) {
        const text = await tokenRes.text();
        return jsonResponse(
          { error: `Garmin token exchange failed (${tokenRes.status}): ${text}` },
          400
        );
      }

      const tokenData = await tokenRes.json();
      const accessToken = String(tokenData?.access_token ?? "");
      const refreshToken = String(tokenData?.refresh_token ?? "");
      const nowSec = Math.floor(Date.now() / 1000);
      const expiresAt = nowSec + Math.max(60, Number(tokenData?.expires_in ?? 3600));

      let garminUserId = "";
      try {
        const uidRes = await fetch(`${wellnessApiBase}/user/id`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (uidRes.ok) {
          const uidJson = await uidRes.json();
          garminUserId = String(uidJson?.userId ?? "");
        }
      } catch {
        // Non-fatal: webhook or subsequent sync can still resolve identity
      }

      let permissions: string[] = [];
      try {
        const permRes = await fetch(`${wellnessApiBase}/user/permissions`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (permRes.ok) {
          const permJson = await permRes.json();
          permissions = parseGarminPermissions(permJson);
        }
      } catch {
        // Non-fatal
      }

      const nowIso = new Date().toISOString();
      const { error: upsertErr } = await supabase.from("garmin_connections").upsert({
        user_id: user.id,
        garmin_user_id: garminUserId,
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_at: expiresAt,
        permissions,
        connected_at: nowIso,
        updated_at: nowIso,
      });

      if (upsertErr) throw upsertErr;

      return jsonResponse({
        configured: true,
        connected: true,
        garminUserId: garminUserId || null,
        permissions,
        connectedAt: nowIso,
      });
    }

    const { data: conn, error: connErr } = await supabase
      .from("garmin_connections")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    if (connErr) throw connErr;
    if (!conn) {
      return jsonResponse({ error: "Garmin Connect is not linked yet" }, 400);
    }

    const typedConn = conn as GarminConnectionRow;

    if (action === "disconnect") {
      try {
        const freshToken = await ensureFreshGarminToken(
          supabase,
          user.id,
          typedConn,
          clientId,
          clientSecret,
          tokenUrl
        );
        await fetch(`${wellnessApiBase}/user/registration`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${freshToken}` },
        });
      } catch {
        // Never block local disconnection on remote deregistration failures
      }

      await Promise.all([
        supabase.from("garmin_pushed_workouts").delete().eq("user_id", user.id),
        supabase.from("garmin_oauth_states").delete().eq("user_id", user.id),
        supabase.from("garmin_connections").delete().eq("user_id", user.id),
      ]);

      return jsonResponse({
        configured: true,
        connected: false,
        garminUserId: null,
        permissions: [],
        connectedAt: null,
      });
    }

    if (action === "push_workout") {
      const workoutId = String(payload?.workoutId ?? "").trim();
      const trainingGroup = String(payload?.trainingGroup ?? "Individual").trim() || "Individual";
      const scheduledDate = String(payload?.scheduledDate ?? "").trim();
      const workoutPayload = payload?.workoutPayload;
      const existingGarminScheduleId = payload?.existingGarminScheduleId
        ? String(payload.existingGarminScheduleId)
        : null;

      if (!workoutId || !scheduledDate || !workoutPayload) {
        return jsonResponse(
          { error: "workoutId, scheduledDate, and workoutPayload are required" },
          400
        );
      }

      const freshToken = await ensureFreshGarminToken(
        supabase,
        user.id,
        typedConn,
        clientId,
        clientSecret,
        tokenUrl
      );

      const { data: priorPush } = await supabase
        .from("garmin_pushed_workouts")
        .select("garmin_schedule_id")
        .eq("user_id", user.id)
        .eq("workout_id", workoutId)
        .eq("training_group", trainingGroup)
        .maybeSingle();

      const priorScheduleId = priorPush?.garmin_schedule_id
        ? String(priorPush.garmin_schedule_id)
        : existingGarminScheduleId;

      // Garmin does not update scheduled workouts in-place: unschedule previous instance first
      if (priorScheduleId) {
        try {
          await fetch(
            `${trainingApiBase}/schedule/${encodeURIComponent(priorScheduleId)}`,
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${freshToken}` },
            }
          );
        } catch {
          // Best-effort cleanup before creating replacement schedule
        }
      }

      const normalizedPayload = normalizeGarminTrainingV2Payload(
        workoutPayload,
        "TempoHQ"
      );
      const createRes = await fetch(`${trainingApiBase}/workout/v2`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${freshToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(normalizedPayload),
      });

      if (!createRes.ok) {
        const text = await createRes.text();
        console.error(
          "[garmin-bridge] workout upload failed",
          createRes.status,
          text
        );
        const hint =
          createRes.status === 403
            ? " Confirm Workouts/Training permission is enabled in Garmin Connect (try Disconnect -> Connect Garmin in Settings)."
            : "";
        return jsonResponse(
          { error: `Garmin workout upload failed (${createRes.status}): ${text}${hint}` },
          createRes.status >= 400 && createRes.status < 500 ? 400 : 502
        );
      }

      const createdWorkout = await createRes.json();
      const garminWorkoutId = createdWorkout?.workoutId
        ? String(createdWorkout.workoutId)
        : null;

      if (!garminWorkoutId) {
        console.error("[garmin-bridge] workout upload missing workoutId", createdWorkout);
        return jsonResponse(
          { error: "Garmin workout upload succeeded but returned no workoutId" },
          502
        );
      }

      const scheduleWorkoutId = /^\d+$/.test(garminWorkoutId)
        ? Number(garminWorkoutId)
        : garminWorkoutId;
      const scheduleBody = JSON.stringify({
        workoutId: scheduleWorkoutId,
        date: scheduledDate,
      });

      let scheduleRes = await fetch(`${trainingApiBase}/schedule`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${freshToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: scheduleBody,
      });

      if (scheduleRes.status === 404) {
        scheduleRes = await fetch(`${trainingApiBase}/schedule/`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${freshToken}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: scheduleBody,
        });
      }

      if (!scheduleRes.ok) {
        const text = await scheduleRes.text();
        console.error(
          "[garmin-bridge] schedule failed",
          scheduleRes.status,
          text
        );
        const hint =
          scheduleRes.status === 403
            ? " Confirm Workouts/Training permission is enabled in Garmin Connect (try Disconnect -> Connect Garmin in Settings)."
            : "";
        return jsonResponse(
          { error: `Garmin calendar schedule failed (${scheduleRes.status}): ${text}${hint}` },
          scheduleRes.status >= 400 && scheduleRes.status < 500 ? 400 : 502
        );
      }

      const scheduleJson = await scheduleRes.json();
      const garminScheduleId = scheduleJson?.scheduleId
        ? String(scheduleJson.scheduleId)
        : null;

      const nowIso = new Date().toISOString();
      const { error: upsertErr } = await supabase
        .from("garmin_pushed_workouts")
        .upsert(
          {
            user_id: user.id,
            workout_id: workoutId,
            training_group: trainingGroup,
            scheduled_date: scheduledDate,
            garmin_workout_id: garminWorkoutId,
            garmin_schedule_id: garminScheduleId,
            pushed_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: "user_id,workout_id,training_group" }
        );

      if (upsertErr) {
        throw new Error(`Saved on Garmin but failed recording sync state: ${upsertErr.message}`);
      }

      return jsonResponse({
        synced: true,
        garminWorkoutId,
        garminScheduleId,
      });
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    console.error("[garmin-bridge] unhandled error", err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Garmin bridge error" },
      500
    );
  }
});

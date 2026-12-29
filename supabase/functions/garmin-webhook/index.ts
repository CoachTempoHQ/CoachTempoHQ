import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { Decoder, Stream } from "npm:@garmin/fitsdk@^21.223.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-garmin-webhook-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const DEFAULT_TIMEZONE = "America/Indiana/Indianapolis";
const METERS_PER_MILE = 1609.344;
const MAX_WEBHOOK_BODY_BYTES = 2_000_000;
const MAX_BATCH_ITEMS = 50;
const MAX_FIT_BYTES = 5 * 1024 * 1024;

interface GarminConnectionRow {
  user_id: string;
  garmin_user_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: number;
  timezone?: string | null;
}

interface FitLapSplit {
  lapNumber: number;
  intensity: string;
  durationSec: number;
  distanceMeters: number;
  avgHr: number | null;
  maxHr: number | null;
  cadenceSpm: number | null;
  paceFormatted: string;
}

interface DecodedFitRun {
  sport: string;
  subSport: string;
  startTimeSec: number;
  localDate: string;
  durationSec: number;
  distanceMeters: number;
  avgHr: number | null;
  maxHr: number | null;
  elevationGainMeters: number | null;
  calories: number | null;
  cadenceSpm: number | null;
  laps: FitLapSplit[];
  formattedSplitsHit: string;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const msg = error.message ?? "";
  return msg.includes("does not exist") || msg.includes("Could not find the");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isAllowedGarminCallbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "apis.garmin.com" || host.endsWith(".garmin.com");
  } catch {
    return false;
  }
}

function formatClockSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "";
  const rounded = Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatPacePerMile(durationSec: number, distanceMeters: number): string {
  if (!(durationSec > 0) || !(distanceMeters >= 50)) return "";
  const miles = distanceMeters / METERS_PER_MILE;
  const secPerMile = durationSec / miles;
  if (!Number.isFinite(secPerMile) || secPerMile < 120 || secPerMile > 1800) return "";
  return `${formatClockSeconds(secPerMile)}/mi`;
}

function classifyCardioSport(rawType: string): "run" | "cross_train" | "other" {
  const upper = String(rawType ?? "").toUpperCase();
  if (
    upper.includes("RUN") ||
    upper.includes("TREADMILL") ||
    upper.includes("TRAIL_RUN") ||
    upper.includes("TRACK") ||
    upper.includes("JOG")
  ) {
    return "run";
  }
  if (
    upper.includes("CYCL") ||
    upper.includes("BIK") ||
    upper.includes("GRAVEL") ||
    upper.includes("MTB") ||
    upper.includes("SWIM") ||
    upper.includes("ELLIPTICAL") ||
    upper.includes("ROW") ||
    upper.includes("WALK") ||
    upper.includes("HIK") ||
    upper.includes("STAIR") ||
    upper.includes("CROSS_TRAIN")
  ) {
    return "cross_train";
  }
  return "other";
}

function getLocalIsoDateFromEpochSec(epochSec: number, timeZone: string): string {
  const dt = new Date(
    Number.isFinite(epochSec) && epochSec > 0 ? epochSec * 1000 : Date.now()
  );
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || DEFAULT_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(dt);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: DEFAULT_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(dt);
  }
}

function toEpochSec(raw: unknown, fallbackSec: number): number {
  if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    return Math.floor(raw.getTime() / 1000);
  }
  if (typeof raw === "string") {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  return fallbackSec;
}

function normalizeCadenceSpm(raw: unknown, isRunning: boolean): number | null {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  // FIT running cadence is recorded as strides/min (one foot); double to steps/min when < 130
  if (isRunning && num < 130) {
    return Math.round(num * 2);
  }
  return Math.round(num);
}

function formatFitSplitsHit(laps: FitLapSplit[]): string {
  if (laps.length < 2) return "";
  const activeLaps = laps.filter((l) => l.intensity === "active" && l.durationSec > 0);
  const nonActiveLaps = laps.filter((l) => l.intensity !== "active");

  if (activeLaps.length >= 2 && nonActiveLaps.length >= 1) {
    return activeLaps
      .slice(0, 24)
      .map((l) =>
        l.durationSec < 600 || !l.paceFormatted
          ? formatClockSeconds(l.durationSec)
          : l.paceFormatted
      )
      .filter(Boolean)
      .join(", ");
  }

  return laps
    .slice(0, 24)
    .map((l) => l.paceFormatted || formatClockSeconds(l.durationSec))
    .filter(Boolean)
    .join(", ");
}

function decodeFitBytesToRunSummary(
  fitBytes: Uint8Array,
  fallbackStartSec: number,
  timeZone: string
): DecodedFitRun | null {
  if (!fitBytes || fitBytes.length < 14) return null;
  const stream = Stream.fromByteArray(fitBytes);
  if (!Decoder.isFIT(stream)) return null;

  const { messages } = new Decoder(stream).read() as {
    messages?: {
      fileIdMesgs?: Array<Record<string, unknown>>;
      sessionMesgs?: Array<Record<string, unknown>>;
      lapMesgs?: Array<Record<string, unknown>>;
    };
  };

  const fileType = String(messages?.fileIdMesgs?.[0]?.type ?? "").toLowerCase();
  if (fileType && fileType !== "activity" && fileType !== "4") {
    return null;
  }

  const session = messages?.sessionMesgs?.[0];
  if (!session) return null;

  const sportRaw = String(session.sport ?? "running").toUpperCase();
  const subSportRaw = String(session.subSport ?? "").toUpperCase();
  const isRunning = classifyCardioSport(sportRaw) === "run";

  const startTimeSec = toEpochSec(session.startTime ?? session.timestamp, fallbackStartSec);
  const localDate = getLocalIsoDateFromEpochSec(startTimeSec, timeZone);

  const rawDuration = Number(session.totalTimerTime ?? session.totalElapsedTime ?? 0);
  const durationSec = rawDuration > 0 && Number.isFinite(rawDuration) ? Math.round(rawDuration) : 0;
  const rawDistance = Number(session.totalDistance ?? 0);
  const distanceMeters =
    rawDistance > 0 && Number.isFinite(rawDistance) ? Math.round(rawDistance * 100) / 100 : 0;

  const avgHr =
    session.avgHeartRate != null && Number(session.avgHeartRate) > 0
      ? Math.round(Number(session.avgHeartRate))
      : null;
  const maxHr =
    session.maxHeartRate != null && Number(session.maxHeartRate) > 0
      ? Math.round(Number(session.maxHeartRate))
      : null;
  const elevationGainMeters =
    session.totalAscent != null && Number(session.totalAscent) >= 0
      ? Math.round(Number(session.totalAscent) * 10) / 10
      : null;
  const calories =
    session.totalCalories != null && Number(session.totalCalories) > 0
      ? Math.round(Number(session.totalCalories))
      : null;
  const cadenceSpm = normalizeCadenceSpm(
    session.avgRunningCadence ?? session.avgCadence,
    isRunning
  );

  const lapMesgs = Array.isArray(messages?.lapMesgs) ? messages.lapMesgs : [];
  const laps: FitLapSplit[] = lapMesgs.map((lap, idx) => {
    const lapDur = Number(lap.totalTimerTime ?? lap.totalElapsedTime ?? 0);
    const lapDist = Number(lap.totalDistance ?? 0);
    const cleanDur = lapDur > 0 && Number.isFinite(lapDur) ? Math.round(lapDur * 10) / 10 : 0;
    const cleanDist =
      lapDist > 0 && Number.isFinite(lapDist) ? Math.round(lapDist * 100) / 100 : 0;
    return {
      lapNumber: idx + 1,
      intensity: String(lap.intensity ?? "active").toLowerCase(),
      durationSec: cleanDur,
      distanceMeters: cleanDist,
      avgHr:
        lap.avgHeartRate != null && Number(lap.avgHeartRate) > 0
          ? Math.round(Number(lap.avgHeartRate))
          : null,
      maxHr:
        lap.maxHeartRate != null && Number(lap.maxHeartRate) > 0
          ? Math.round(Number(lap.maxHeartRate))
          : null,
      cadenceSpm: normalizeCadenceSpm(
        lap.avgRunningCadence ?? lap.avgCadence,
        isRunning
      ),
      paceFormatted: formatPacePerMile(cleanDur, cleanDist),
    };
  });

  return {
    sport: sportRaw,
    subSport: subSportRaw,
    startTimeSec,
    localDate,
    durationSec,
    distanceMeters,
    avgHr,
    maxHr,
    elevationGainMeters,
    calories,
    cadenceSpm,
    laps,
    formattedSplitsHit: formatFitSplitsHit(laps),
  };
}

async function ensureFreshGarminToken(
  admin: ReturnType<typeof createClient>,
  conn: GarminConnectionRow,
  clientId: string,
  clientSecret: string,
  tokenUrl: string
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (conn.expires_at > nowSec + 120) {
    return conn.access_token;
  }
  if (!clientId || !clientSecret || !conn.refresh_token) {
    throw new Error("Garmin credentials missing for token refresh");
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
  const nextExpiresAt = nowSec + Math.max(60, Number(refreshed?.expires_in ?? 3600));
  const nextAccessToken = String(refreshed?.access_token ?? "");
  const nextRefreshToken = String(refreshed?.refresh_token ?? conn.refresh_token);

  await admin
    .from("garmin_connections")
    .update({
      access_token: nextAccessToken,
      refresh_token: nextRefreshToken,
      expires_at: nextExpiresAt,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", conn.user_id);

  conn.access_token = nextAccessToken;
  conn.refresh_token = nextRefreshToken;
  conn.expires_at = nextExpiresAt;
  return nextAccessToken;
}

async function syncGarminRunToAthleteWorkoutLog(
  admin: ReturnType<typeof createClient>,
  params: {
    userId: string;
    garminActivityId: string;
    activityType: string;
    localDate: string;
    durationSec: number;
    distanceMeters: number;
    avgHr: number | null;
    cadenceSpm: number | null;
    formattedSplitsHit: string;
    fitDecoded: boolean;
  }
): Promise<boolean> {
  const sport = classifyCardioSport(params.activityType);
  if (sport === "other") return false;

  const { data: profile } = await admin
    .from("user_profiles")
    .select("program_id, athlete_id, is_suspended")
    .eq("user_id", params.userId)
    .maybeSingle();

  if (!profile || profile.is_suspended || !profile.athlete_id || !profile.program_id) {
    return false;
  }

  const programId = String(profile.program_id);
  const athleteId = String(profile.athlete_id);

  const [{ data: athlete }, { data: teamSettings }, { data: seasons }, { data: dayWorkouts }] =
    await Promise.all([
      admin
        .from("athletes")
        .select("id, program_id, training_group, is_active")
        .eq("id", athleteId)
        .eq("program_id", programId)
        .maybeSingle(),
      admin
        .from("team_settings")
        .select("coaching_mode, is_suspended")
        .eq("program_id", programId)
        .maybeSingle(),
      admin
        .from("seasons")
        .select("id, is_active, start_date, end_date")
        .eq("program_id", programId)
        .order("start_date", { ascending: false }),
      admin
        .from("workouts")
        .select("id, is_oyo, athlete_id")
        .eq("program_id", programId)
        .eq("workout_date", params.localDate),
    ]);

  if (!athlete || athlete.is_active === false || teamSettings?.is_suspended) {
    return false;
  }

  const seasonList = (seasons ?? []) as Array<{
    id: string;
    is_active: boolean;
    start_date: string;
    end_date: string;
  }>;
  if (seasonList.length === 0) return false;

  const matchedSeason =
    seasonList.find(
      (s) => s.start_date <= params.localDate && s.end_date >= params.localDate
    ) ??
    seasonList.find((s) => s.is_active) ??
    seasonList[0];

  const matchedWorkout =
    (dayWorkouts ?? []).find((w) => w.athlete_id === athleteId) ??
    (dayWorkouts ?? []).find((w) => !w.athlete_id) ??
    null;

  const isAdult = String(teamSettings?.coaching_mode ?? "high_school") === "adult";
  const actualMiles =
    params.distanceMeters > 0
      ? Math.round((params.distanceMeters / METERS_PER_MILE) * 100) / 100
      : null;
  const actualMinutes =
    params.durationSec > 0
      ? Math.round((params.durationSec / 60) * 10) / 10
      : null;

  const noteParts = ["Synced from Garmin Watch"];
  if (params.avgHr) noteParts.push(`Avg HR ${params.avgHr} bpm`);
  if (params.cadenceSpm) noteParts.push(`${params.cadenceSpm} spm`);

  const logId = `log-${athleteId}-${params.localDate}`;
  const { data: existingLog } = await admin
    .from("workout_logs")
    .select(
      "id, source, external_activity_id, actual_miles, actual_minutes, splits_hit, notes"
    )
    .eq("athlete_id", athleteId)
    .eq("log_date", params.localDate)
    .maybeSingle();

  const nowIso = new Date().toISOString();

  if (!existingLog) {
    const completionStatus =
      sport === "cross_train"
        ? "Cross-Train"
        : !isAdult && matchedWorkout?.is_oyo
          ? "OYO Completed"
          : "Completed";

    const { error } = await admin.from("workout_logs").insert({
      id: logId,
      program_id: programId,
      log_date: params.localDate,
      season_id: matchedSeason.id,
      workout_id: matchedWorkout?.id ?? null,
      athlete_id: athleteId,
      training_group: String(athlete.training_group ?? "Blue"),
      completion_status: completionStatus,
      actual_miles: actualMiles,
      actual_minutes: actualMinutes,
      splits_hit: params.formattedSplitsHit,
      notes: noteParts.join(" · "),
      source: "garmin",
      external_activity_id: params.garminActivityId,
      check_in_pending: true,
      updated_at: nowIso,
    });
    return !error;
  }

  // Never overwrite athlete-entered RPE, feel, soreness, notes, or coach feedback
  if (
    existingLog.source === "garmin" &&
    existingLog.external_activity_id === params.garminActivityId
  ) {
    const patch: Record<string, unknown> = { updated_at: nowIso };
    let changed = false;
    if (actualMiles != null && (params.fitDecoded || existingLog.actual_miles == null)) {
      patch.actual_miles = actualMiles;
      changed = true;
    }
    if (actualMinutes != null && (params.fitDecoded || existingLog.actual_minutes == null)) {
      patch.actual_minutes = actualMinutes;
      changed = true;
    }
    if (
      params.formattedSplitsHit &&
      (params.fitDecoded || !String(existingLog.splits_hit ?? "").trim())
    ) {
      patch.splits_hit = params.formattedSplitsHit;
      changed = true;
    }
    if (changed) {
      const { error } = await admin
        .from("workout_logs")
        .update(patch)
        .eq("id", String(existingLog.id));
      return !error;
    }
    return false;
  }

  // Existing manual log: backfill only blank fields + link external_activity_id
  if (existingLog.source === "manual") {
    const patch: Record<string, unknown> = { updated_at: nowIso };
    let changed = false;
    if (!existingLog.external_activity_id) {
      patch.external_activity_id = params.garminActivityId;
      changed = true;
    }
    if (actualMiles != null && existingLog.actual_miles == null) {
      patch.actual_miles = actualMiles;
      changed = true;
    }
    if (actualMinutes != null && existingLog.actual_minutes == null) {
      patch.actual_minutes = actualMinutes;
      changed = true;
    }
    if (params.formattedSplitsHit && !String(existingLog.splits_hit ?? "").trim()) {
      patch.splits_hit = params.formattedSplitsHit;
      changed = true;
    }
    if (changed) {
      const { error } = await admin
        .from("workout_logs")
        .update(patch)
        .eq("id", String(existingLog.id));
      return !error;
    }
  }

  return false;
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
      if (!constantTimeEqual(provided, webhookSecret)) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }
    }

    const contentLengthHeader = Number(req.headers.get("content-length") ?? 0);
    if (
      Number.isFinite(contentLengthHeader) &&
      contentLengthHeader > MAX_WEBHOOK_BODY_BYTES
    ) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }

    const rawText = await req.text();
    if (rawText.length > MAX_WEBHOOK_BODY_BYTES) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Server configuration missing" }, 500);
    }

    const clientId = Deno.env.get("GARMIN_CLIENT_ID") ?? "";
    const clientSecret = Deno.env.get("GARMIN_CLIENT_SECRET") ?? "";
    const tokenUrl =
      Deno.env.get("GARMIN_TOKEN_URL") ??
      "https://diauth.garmin.com/di-oauth2-service/oauth/token";
    const wellnessApiBase = (
      Deno.env.get("GARMIN_WELLNESS_API_BASE") ??
      "https://apis.garmin.com/wellness-api/rest"
    ).replace(/\/+$/, "");

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = (() => {
      try {
        return JSON.parse(rawText);
      } catch {
        return {};
      }
    })();

    let deregistered = 0;
    let permissionsUpdated = 0;
    let activitiesUpserted = 0;
    let fitActivitiesDecoded = 0;
    let workoutLogsSynced = 0;

    const loadConnectionsMap = async (
      gUserIds: string[]
    ): Promise<Map<string, GarminConnectionRow>> => {
      const map = new Map<string, GarminConnectionRow>();
      if (gUserIds.length === 0) return map;

      let { data, error } = await admin
        .from("garmin_connections")
        .select(
          "user_id, garmin_user_id, access_token, refresh_token, expires_at, timezone"
        )
        .in("garmin_user_id", gUserIds);

      if (error && isMissingColumnError(error)) {
        const retry = await admin
          .from("garmin_connections")
          .select("user_id, garmin_user_id, access_token, refresh_token, expires_at")
          .in("garmin_user_id", gUserIds);
        data = retry.data as typeof data;
        error = retry.error;
      }

      if (!error) {
        for (const c of (data ?? []) as GarminConnectionRow[]) {
          if (c.garmin_user_id && c.user_id) {
            map.set(String(c.garmin_user_id), c);
          }
        }
      }
      return map;
    };

    const verifyGarminUserPermissions = async (
      conn: GarminConnectionRow
    ): Promise<{ status: number; permissions: string[] | null }> => {
      const freshToken = await ensureFreshGarminToken(
        admin,
        conn,
        clientId,
        clientSecret,
        tokenUrl
      );
      const permRes = await fetch(`${wellnessApiBase}/user/permissions`, {
        headers: { Authorization: `Bearer ${freshToken}` },
      });
      if (!permRes.ok) {
        return { status: permRes.status, permissions: null };
      }
      const permJson = await permRes.json().catch(() => null);
      const perms = Array.isArray(permJson)
        ? permJson.map(String)
        : Array.isArray((permJson as { permissions?: unknown } | null)?.permissions)
          ? ((permJson as { permissions: unknown[] }).permissions).map(String)
          : [];
      return { status: permRes.status, permissions: perms };
    };

    if (Array.isArray(body?.deregistrations)) {
      const deregItems = body.deregistrations.slice(0, MAX_BATCH_ITEMS);
      const deregIds = Array.from(
        new Set(
          deregItems
            .map((i: Record<string, unknown>) => String(i?.userId ?? "").trim())
            .filter(Boolean)
        )
      );
      const deregMap = webhookSecret
        ? new Map<string, GarminConnectionRow>()
        : await loadConnectionsMap(deregIds);

      for (const item of deregItems) {
        const gUserId = String(item?.userId ?? "").trim();
        if (!gUserId) continue;

        if (!webhookSecret) {
          const conn = deregMap.get(gUserId);
          if (!conn) continue;
          try {
            const check = await verifyGarminUserPermissions(conn);
            if (
              check.status !== 401 &&
              check.status !== 403 &&
              (check.permissions?.length ?? 0) > 0
            ) {
              continue; // Spoofed or stale deregistration; Garmin token still reports active permissions
            }
          } catch {
            continue;
          }
        }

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
      const permItems = body.userPermissionsChange.slice(0, MAX_BATCH_ITEMS);
      const permIds = Array.from(
        new Set(
          permItems
            .map((i: Record<string, unknown>) => String(i?.userId ?? "").trim())
            .filter(Boolean)
        )
      );
      const permMap = webhookSecret
        ? new Map<string, GarminConnectionRow>()
        : await loadConnectionsMap(permIds);

      for (const item of permItems) {
        const gUserId = String(item?.userId ?? "").trim();
        if (!gUserId) continue;
        let perms = Array.isArray(item?.permissions)
          ? item.permissions.map(String)
          : [];

        if (!webhookSecret) {
          const conn = permMap.get(gUserId);
          if (!conn) continue;
          try {
            const check = await verifyGarminUserPermissions(conn);
            if (check.permissions === null) continue;
            perms = check.permissions;
          } catch {
            continue;
          }
        }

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
        ? body.activityDetails.map(
            (d: Record<string, unknown>) =>
              (d?.summary as Record<string, unknown>) ?? d
          )
        : []),
    ].slice(0, MAX_BATCH_ITEMS);

    if (rawActivities.length > 0) {
      const garminUserIds = Array.from(
        new Set(
          rawActivities
            .map((a) => String(a?.userId ?? "").trim())
            .filter(Boolean)
        )
      );
      const connMap = await loadConnectionsMap(garminUserIds);

      for (const act of rawActivities) {
        const gUserId = String(act?.userId ?? "").trim();
        const conn = connMap.get(gUserId);
        const gActId = String(act?.activityId ?? act?.summaryId ?? "").trim();
        if (!conn || !gActId) continue;

        const tz = conn.timezone || DEFAULT_TIMEZONE;
        const startTimeSec = Math.round(Number(act?.startTimeInSeconds ?? 0));
        const durationSec = Math.round(Number(act?.durationInSeconds ?? 0));
        const distanceMeters = Number(act?.distanceInMeters ?? 0);
        const avgHr =
          act?.averageHeartRateInBeatsPerMinute != null
            ? Math.round(Number(act.averageHeartRateInBeatsPerMinute))
            : null;
        const maxHr =
          act?.maxHeartRateInBeatsPerMinute != null
            ? Math.round(Number(act.maxHeartRateInBeatsPerMinute))
            : null;
        const elevationGainMeters =
          act?.totalElevationGainInMeters != null
            ? Number(act.totalElevationGainInMeters)
            : null;
        const calories =
          act?.activeKilocalories != null && Number(act.activeKilocalories) > 0
            ? Math.round(Number(act.activeKilocalories))
            : null;
        const isRunning = classifyCardioSport(String(act?.activityType ?? "RUNNING")) === "run";
        const cadenceSpm = normalizeCadenceSpm(
          act?.averageRunCadenceInStepsPerMinute ??
            act?.averageBikeCadenceInRoundsPerMinute,
          isRunning
        );

        // Preserve .FIT decoded laps/metrics if activityFiles arrived first
        let { data: existingAct } = await admin
          .from("garmin_activities")
          .select(
            "duration_sec, distance_meters, cadence_spm, calories, laps_json, fit_decoded"
          )
          .eq("user_id", conn.user_id)
          .eq("garmin_activity_id", gActId)
          .maybeSingle();

        const hasFit = Boolean(existingAct?.fit_decoded);
        const upsertRow = {
          user_id: conn.user_id,
          garmin_activity_id: gActId,
          activity_type: String(act?.activityType ?? "RUNNING"),
          name: String(act?.activityName ?? ""),
          start_time_sec: startTimeSec,
          duration_sec:
            hasFit && Number(existingAct?.duration_sec ?? 0) > 0
              ? Number(existingAct!.duration_sec)
              : durationSec,
          distance_meters:
            hasFit && Number(existingAct?.distance_meters ?? 0) > 0
              ? Number(existingAct!.distance_meters)
              : distanceMeters,
          average_hr: avgHr,
          max_hr: maxHr,
          elevation_gain_meters: elevationGainMeters,
          cadence_spm:
            hasFit && existingAct?.cadence_spm != null
              ? Number(existingAct.cadence_spm)
              : cadenceSpm,
          calories:
            hasFit && existingAct?.calories != null
              ? Number(existingAct.calories)
              : calories,
          laps_json: hasFit ? existingAct?.laps_json ?? [] : [],
          fit_decoded: hasFit,
          raw_summary: act,
        };

        const { error } = await admin
          .from("garmin_activities")
          .upsert(upsertRow, { onConflict: "user_id,garmin_activity_id" });
        if (!error) activitiesUpserted += 1;

        if (startTimeSec > 0) {
          const synced = await syncGarminRunToAthleteWorkoutLog(admin, {
            userId: conn.user_id,
            garminActivityId: gActId,
            activityType: upsertRow.activity_type,
            localDate: getLocalIsoDateFromEpochSec(startTimeSec, tz),
            durationSec: upsertRow.duration_sec,
            distanceMeters: upsertRow.distance_meters,
            avgHr: upsertRow.average_hr,
            cadenceSpm: upsertRow.cadence_spm,
            formattedSplitsHit: "",
            fitDecoded: false,
          });
          if (synced) workoutLogsSynced += 1;
        }
      }
    }

    // Handle Garmin ACTIVITY - Activity Files (.FIT) Push notifications
    const activityFiles: Array<Record<string, unknown>> = Array.isArray(
      body?.activityFiles
    )
      ? body.activityFiles.slice(0, MAX_BATCH_ITEMS)
      : [];

    if (activityFiles.length > 0) {
      const fileUserIds = Array.from(
        new Set(
          activityFiles
            .map((f) => String(f?.userId ?? "").trim())
            .filter(Boolean)
        )
      );
      const connMap = await loadConnectionsMap(fileUserIds);

      for (const fileItem of activityFiles) {
        try {
          const fileType = String(fileItem?.fileType ?? "").toUpperCase();
          if (fileType !== "FIT") continue;

          const callbackUrl = String(fileItem?.callbackURL ?? "").trim();
          if (!callbackUrl || !isAllowedGarminCallbackUrl(callbackUrl)) continue;

          const gUserId = String(fileItem?.userId ?? "").trim();
          const gActId = String(
            fileItem?.activityId ?? fileItem?.summaryId ?? ""
          ).trim();
          const conn = connMap.get(gUserId);
          if (!conn || !gActId) continue;

          const freshToken = await ensureFreshGarminToken(
            admin,
            conn,
            clientId,
            clientSecret,
            tokenUrl
          );
          const fitRes = await fetch(callbackUrl, {
            headers: { Authorization: `Bearer ${freshToken}` },
          });
          if (!fitRes.ok) {
            console.warn("[garmin-webhook] FIT download failed", gActId, fitRes.status);
            continue;
          }

          const fitContentLen = Number(fitRes.headers.get("content-length") ?? 0);
          if (Number.isFinite(fitContentLen) && fitContentLen > MAX_FIT_BYTES) {
            console.warn("[garmin-webhook] FIT file exceeds cap", gActId, fitContentLen);
            continue;
          }

          const fitBytes = new Uint8Array(await fitRes.arrayBuffer());
          if (fitBytes.byteLength > MAX_FIT_BYTES) {
            console.warn("[garmin-webhook] FIT payload exceeds cap", gActId, fitBytes.byteLength);
            continue;
          }

          const tz = conn.timezone || DEFAULT_TIMEZONE;
          const fallbackStartSec = Math.round(
            Number(fileItem?.startTimeInSeconds ?? Math.floor(Date.now() / 1000))
          );

          const decoded = decodeFitBytesToRunSummary(fitBytes, fallbackStartSec, tz);
          if (!decoded) continue;

          // Preserve activity name & raw summary metadata if `activities` summary arrived first
          const { data: existingAct } = await admin
            .from("garmin_activities")
            .select("name, raw_summary, activity_type")
            .eq("user_id", conn.user_id)
            .eq("garmin_activity_id", gActId)
            .maybeSingle();

          const mergedName =
            typeof existingAct?.name === "string" && existingAct.name.trim()
              ? existingAct.name.trim()
              : String(fileItem?.activityName ?? decoded.sport);
          const mergedActivityType =
            typeof existingAct?.activity_type === "string" && existingAct.activity_type.trim()
              ? existingAct.activity_type.trim()
              : decoded.sport;
          const prevRaw =
            existingAct?.raw_summary && typeof existingAct.raw_summary === "object"
              ? (existingAct.raw_summary as Record<string, unknown>)
              : {};

          const { error: upsertErr } = await admin.from("garmin_activities").upsert(
            {
              user_id: conn.user_id,
              garmin_activity_id: gActId,
              activity_type: mergedActivityType,
              name: mergedName,
              start_time_sec: decoded.startTimeSec,
              duration_sec: decoded.durationSec,
              distance_meters: decoded.distanceMeters,
              average_hr: decoded.avgHr,
              max_hr: decoded.maxHr,
              elevation_gain_meters: decoded.elevationGainMeters,
              cadence_spm: decoded.cadenceSpm,
              calories: decoded.calories,
              laps_json: decoded.laps,
              fit_decoded: true,
              raw_summary: {
                ...prevRaw,
                fitFileType: "FIT",
                lapCount: decoded.laps.length,
                formattedSplitsHit: decoded.formattedSplitsHit,
              },
            },
            { onConflict: "user_id,garmin_activity_id" }
          );

          if (!upsertErr) fitActivitiesDecoded += 1;

          const synced = await syncGarminRunToAthleteWorkoutLog(admin, {
            userId: conn.user_id,
            garminActivityId: gActId,
            activityType: mergedActivityType,
            localDate: decoded.localDate,
            durationSec: decoded.durationSec,
            distanceMeters: decoded.distanceMeters,
            avgHr: decoded.avgHr,
            cadenceSpm: decoded.cadenceSpm,
            formattedSplitsHit: decoded.formattedSplitsHit,
            fitDecoded: true,
          });
          if (synced) workoutLogsSynced += 1;
        } catch (fileErr) {
          console.error(
            "[garmin-webhook] activityFile processing error",
            fileErr instanceof Error ? fileErr.message : String(fileErr)
          );
        }
      }
    }

    return jsonResponse({
      received: true,
      deregistered,
      permissionsUpdated,
      activitiesUpserted,
      fitActivitiesDecoded,
      workoutLogsSynced,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Garmin webhook error" },
      500
    );
  }
});

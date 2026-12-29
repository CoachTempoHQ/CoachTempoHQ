import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-garmin-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const OAUTH_STATE_PREFIX = "tempohq_garmin:";
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;
const MAX_SYNC_WINDOW_ITEMS = 12;
const METERS_PER_MILE = 1609.344;
const DEFAULT_TIMEZONE = "America/Indiana/Indianapolis";

interface GarminConnectionRow {
  user_id: string;
  garmin_user_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: number;
  permissions: unknown;
  connected_at: string;
  auto_sync?: boolean | null;
  timezone?: string | null;
  sync_training_group?: string | null;
}

interface GarminPushedRow {
  workout_id: string;
  training_group: string;
  scheduled_date: string;
  garmin_workout_id: string;
  garmin_schedule_id: string | null;
  garmin_synced_hash?: string | null;
  updated_at?: string | null;
}

interface SyncUploadResult {
  garminWorkoutId: string;
  garminScheduleId: string | null;
  garminSyncedHash: string;
}

interface VdotRow {
  vdot: number;
  easy_low_sec: number;
  easy_high_sec: number;
  tempo_low_sec: number;
  tempo_25_sec: number;
  tempo_30_sec: number;
  tempo_45_sec: number;
  tempo_high_sec: number;
  pace_5k_mile_sec: number;
  vvo2_mile_sec: number;
  pace_3200m_sec: number;
  pace_1600m_sec: number;
  pace_800m_sec: number;
  race_5k_sec: number;
  half_marathon_mile_sec?: number;
  marathon_mile_sec?: number;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isAllowedOAuthRedirectUri(raw: string): boolean {
  if (
    raw === "com.tempohq.app://auth-callback" ||
    raw === "tempohq://auth-callback"
  ) {
    return true;
  }
  try {
    const u = new URL(raw);
    if (
      u.protocol === "https:" &&
      (u.hostname === "app.tempohq.run" || u.hostname === "tempohq.run")
    ) {
      return true;
    }
    if (
      (u.protocol === "http:" || u.protocol === "https:") &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const msg = error.message ?? "";
  return msg.includes("Could not find the table") || msg.includes("does not exist");
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const msg = error.message ?? "";
  return msg.includes("does not exist") || msg.includes("Could not find the");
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

function fnv1aHash32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`)
    .join(",")}}`;
}

function computeGarminSyncHash(
  scheduledDate: string,
  trainingGroup: string,
  payload: Record<string, unknown>
): string {
  const canonical = canonicalJsonStringify({
    scheduledDate,
    trainingGroup,
    workoutName: String(payload.workoutName ?? ""),
    description: typeof payload.description === "string" ? payload.description : "",
    sport: String(payload.sport ?? "RUNNING"),
    segments: Array.isArray(payload.segments) ? payload.segments : [],
  });
  return `g1_${fnv1aHash32(canonical)}`;
}

function getLocalTodayIso(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: DEFAULT_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
}

function addDaysToIsoDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function isRateLimitError(err: unknown): boolean {
  if (
    err &&
    typeof err === "object" &&
    "status" in err &&
    Number((err as { status?: number }).status) === 429
  ) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes("(429)") || msg.toLowerCase().includes("too many request");
}

function extractGarminScheduleId(scheduleRes: Response, rawText: string): string | null {
  const trimmed = rawText.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === "number" && Number.isFinite(parsed) && parsed > 0) {
        return String(parsed);
      }
      if (typeof parsed === "string" && parsed.trim()) {
        return parsed.trim();
      }
      if (parsed && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        const candidate =
          obj.scheduleId ?? obj.workoutScheduleId ?? obj.calendarId ?? obj.id;
        if (candidate != null && String(candidate).trim()) {
          return String(candidate).trim();
        }
      }
    } catch {
      if (/^\d+$/.test(trimmed)) return trimmed;
    }
  }
  const loc = scheduleRes.headers.get("location");
  if (loc) {
    const match = loc.match(/\/([^/?#]+)\/?$/);
    if (match?.[1]) return match[1].trim();
  }
  return null;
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

function formatPushedRow(row: Record<string, unknown>) {
  return {
    workoutId: String(row.workout_id ?? ""),
    trainingGroup: String(row.training_group ?? "Individual"),
    scheduledDate: String(row.scheduled_date ?? ""),
    garminWorkoutId: String(row.garmin_workout_id ?? ""),
    garminScheduleId: row.garmin_schedule_id ? String(row.garmin_schedule_id) : null,
    garminSyncedHash: row.garmin_synced_hash ? String(row.garmin_synced_hash) : null,
    updatedAt: String(row.updated_at ?? row.pushed_at ?? ""),
  };
}

async function fetchPushedWorkouts(
  admin: ReturnType<typeof createClient>,
  userId: string,
  timeZone: string
) {
  const sinceDate = addDaysToIsoDate(getLocalTodayIso(timeZone), -1);
  let { data, error } = await admin
    .from("garmin_pushed_workouts")
    .select(
      "workout_id, training_group, scheduled_date, garmin_workout_id, garmin_schedule_id, garmin_synced_hash, updated_at"
    )
    .eq("user_id", userId)
    .gte("scheduled_date", sinceDate)
    .order("scheduled_date", { ascending: true });

  if (error && isMissingColumnError(error)) {
    const retry = await admin
      .from("garmin_pushed_workouts")
      .select(
        "workout_id, training_group, scheduled_date, garmin_workout_id, garmin_schedule_id, updated_at"
      )
      .eq("user_id", userId)
      .gte("scheduled_date", sinceDate)
      .order("scheduled_date", { ascending: true });
    data = retry.data as typeof data;
    error = retry.error;
  }

  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map(formatPushedRow);
}

async function buildStatusResponse(
  admin: ReturnType<typeof createClient>,
  userId: string,
  configured: boolean
) {
  let { data: conn, error } = await admin
    .from("garmin_connections")
    .select(
      "garmin_user_id, permissions, connected_at, auto_sync, timezone, sync_training_group"
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error && isMissingColumnError(error)) {
    const retry = await admin
      .from("garmin_connections")
      .select("garmin_user_id, permissions, connected_at")
      .eq("user_id", userId)
      .maybeSingle();
    conn = retry.data as typeof conn;
    error = retry.error;
  }

  if (error && !isMissingRelationError(error)) {
    throw error;
  }

  const permissions = Array.isArray(conn?.permissions)
    ? conn.permissions.map(String)
    : [];
  const timezone =
    typeof conn?.timezone === "string" && conn.timezone.trim()
      ? conn.timezone.trim()
      : DEFAULT_TIMEZONE;
  const pushedWorkouts = conn
    ? await fetchPushedWorkouts(admin, userId, timezone)
    : [];

  return {
    configured,
    connected: Boolean(conn),
    garminUserId: conn?.garmin_user_id || null,
    permissions,
    connectedAt: conn?.connected_at ?? null,
    autoSync: typeof conn?.auto_sync === "boolean" ? conn.auto_sync : true,
    timezone,
    syncTrainingGroup:
      typeof conn?.sync_training_group === "string" && conn.sync_training_group.trim()
        ? conn.sync_training_group.trim()
        : null,
    pushedWorkouts,
  };
}

async function ensureFreshGarminToken(
  admin: ReturnType<typeof createClient>,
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
    console.error("[garmin-bridge] token refresh failed", res.status, text);
    throw new Error(`Garmin token refresh failed (${res.status}): ${text}`);
  }

  const refreshed = await res.json();
  const nextExpiresAt =
    nowSec + Math.max(60, Number(refreshed?.expires_in ?? 3600));
  const nextAccessToken = String(refreshed?.access_token ?? "");
  const nextRefreshToken = String(refreshed?.refresh_token ?? conn.refresh_token);

  const { error } = await admin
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

  conn.access_token = nextAccessToken;
  conn.refresh_token = nextRefreshToken;
  conn.expires_at = nextExpiresAt;
  return nextAccessToken;
}

async function unscheduleOnGarmin(
  freshToken: string,
  trainingApiBase: string,
  scheduleId?: string | null,
  workoutId?: string | null
): Promise<void> {
  if (scheduleId) {
    try {
      const encodedId = encodeURIComponent(String(scheduleId));
      let schedRes = await fetch(`${trainingApiBase}/schedule/${encodedId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${freshToken}` },
      });
      if (
        !schedRes.ok &&
        schedRes.status !== 204 &&
        (schedRes.status === 404 || schedRes.status === 405)
      ) {
        schedRes = await fetch(
          `${trainingApiBase}/workout/schedule/${encodedId}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${freshToken}` },
          }
        );
      }
      if (!schedRes.ok && schedRes.status !== 204 && schedRes.status !== 404) {
        console.warn("[garmin-bridge] schedule delete non-2xx", schedRes.status, scheduleId);
      }
    } catch (err) {
      console.warn("[garmin-bridge] schedule delete failed", scheduleId, err);
    }
  }
  if (workoutId) {
    try {
      const encodedWid = encodeURIComponent(String(workoutId));
      let wkRes = await fetch(`${trainingApiBase}/workout/v2/${encodedWid}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${freshToken}` },
      });
      if (!wkRes.ok && wkRes.status !== 204) {
        wkRes = await fetch(`${trainingApiBase}/workout/${encodedWid}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${freshToken}` },
        });
      }
      if (!wkRes.ok && wkRes.status !== 204 && wkRes.status !== 404) {
        console.warn("[garmin-bridge] workout delete non-2xx", wkRes.status, workoutId);
      }
    } catch (err) {
      console.warn("[garmin-bridge] workout delete failed", workoutId, err);
    }
  }
}

async function uploadAndScheduleOnGarmin(
  freshToken: string,
  trainingApiBase: string,
  scheduledDate: string,
  trainingGroup: string,
  rawPayload: unknown,
  existingScheduleId?: string | null,
  existingWorkoutId?: string | null,
  providedSyncHash?: string | null
): Promise<SyncUploadResult> {
  if (existingScheduleId || existingWorkoutId) {
    await unscheduleOnGarmin(
      freshToken,
      trainingApiBase,
      existingScheduleId,
      existingWorkoutId
    );
  }

  const normalizedPayload = normalizeGarminTrainingV2Payload(rawPayload, "TempoHQ");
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
    console.error("[garmin-bridge] workout upload failed", createRes.status, text);
    const is429 = createRes.status === 429;
    const hint = is429
      ? " Garmin rate limit reached (200 requests/hour). Auto-sync will pause briefly until Garmin's hourly window resets."
      : createRes.status === 403
        ? " Confirm Workouts/Training permission is enabled in Garmin Connect (try Disconnect -> Connect Garmin in Settings)."
        : "";
    const err = new Error(
      `Garmin workout upload failed (${createRes.status}): ${text}${hint}`
    ) as Error & { status?: number };
    err.status = is429 ? 429 : createRes.status >= 400 && createRes.status < 500 ? 400 : 502;
    throw err;
  }

  const createdWorkout = await createRes.json();
  const garminWorkoutId = createdWorkout?.workoutId
    ? String(createdWorkout.workoutId)
    : null;

  if (!garminWorkoutId) {
    console.error("[garmin-bridge] workout upload missing workoutId", createdWorkout);
    const err = new Error(
      "Garmin workout upload succeeded but returned no workoutId"
    ) as Error & { status?: number };
    err.status = 502;
    throw err;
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
    console.error("[garmin-bridge] schedule failed", scheduleRes.status, text);
    const is429 = scheduleRes.status === 429;
    if (!is429) {
      await unscheduleOnGarmin(freshToken, trainingApiBase, null, garminWorkoutId);
    }
    const hint = is429
      ? " Garmin rate limit reached (200 requests/hour). Auto-sync will pause briefly until Garmin's hourly window resets."
      : scheduleRes.status === 403
        ? " Confirm Workouts/Training permission is enabled in Garmin Connect (try Disconnect -> Connect Garmin in Settings)."
        : "";
    const err = new Error(
      `Garmin calendar schedule failed (${scheduleRes.status}): ${text}${hint}`
    ) as Error & { status?: number };
    err.status = is429 ? 429 : scheduleRes.status >= 400 && scheduleRes.status < 500 ? 400 : 502;
    throw err;
  }

  const scheduleText = await scheduleRes.text();
  const garminScheduleId = extractGarminScheduleId(scheduleRes, scheduleText);
  const garminSyncedHash =
    providedSyncHash?.trim() ||
    computeGarminSyncHash(scheduledDate, trainingGroup, normalizedPayload);

  return { garminWorkoutId, garminScheduleId, garminSyncedHash };
}

async function upsertPushedWorkoutRow(
  admin: ReturnType<typeof createClient>,
  userId: string,
  row: {
    workoutId: string;
    trainingGroup: string;
    scheduledDate: string;
    garminWorkoutId: string;
    garminScheduleId: string | null;
    garminSyncedHash: string;
  }
) {
  const nowIso = new Date().toISOString();
  const { error } = await admin.from("garmin_pushed_workouts").upsert(
    {
      user_id: userId,
      workout_id: row.workoutId,
      training_group: row.trainingGroup,
      scheduled_date: row.scheduledDate,
      garmin_workout_id: row.garminWorkoutId,
      garmin_schedule_id: row.garminScheduleId,
      garmin_synced_hash: row.garminSyncedHash,
      pushed_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "user_id,workout_id,training_group" }
  );

  if (error && isMissingColumnError(error)) {
    const retry = await admin.from("garmin_pushed_workouts").upsert(
      {
        user_id: userId,
        workout_id: row.workoutId,
        training_group: row.trainingGroup,
        scheduled_date: row.scheduledDate,
        garmin_workout_id: row.garminWorkoutId,
        garmin_schedule_id: row.garminScheduleId,
        pushed_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "user_id,workout_id,training_group" }
    );
    if (retry.error) {
      throw new Error(`Saved on Garmin but failed recording sync state: ${retry.error.message}`);
    }
    return;
  }
  if (error) {
    throw new Error(`Saved on Garmin but failed recording sync state: ${error.message}`);
  }
}

// --- Server-side TempoHQ VDOT workout compiler for nightly cron_sync_all ---

function formatSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "—";
  const rounded = Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (secs === 60) return `${mins + 1}:00`;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

const VDOT_ZONE_LABELS: Record<string, string> = {
  Easy: "Easy",
  Tempo_Low: "Tempo Low",
  Tempo_25: "Tempo 25",
  Tempo_30: "Tempo 30",
  Tempo_45: "Tempo 45",
  Tempo_High: "Tempo High",
  "5K_Mile": "5K",
  "5K_1K": "5K",
  vVO2_Mile: "vVO2",
  vVO2_1K: "vVO2",
  "3200m": "3200m",
  "1600m": "1600m",
  "800m": "800m",
  Half_Marathon: "Half Marathon",
  Marathon: "Marathon",
};

function applyAthletePaceOverridesToVdotRow(
  base: VdotRow,
  rawOverrides: unknown
): VdotRow {
  if (!rawOverrides || typeof rawOverrides !== "object" || Array.isArray(rawOverrides)) {
    return base;
  }
  const obj = rawOverrides as Record<string, unknown>;
  const validSec = (k: string): number | null => {
    const v = obj[k];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    const rounded = Math.round(v);
    return rounded >= 180 && rounded <= 1500 ? rounded : null;
  };
  const next: VdotRow = { ...base };
  const eLow = validSec("easyLowSec");
  const eHigh = validSec("easyHighSec");
  if (eLow != null && eHigh != null) {
    next.easy_low_sec = Math.min(eLow, eHigh);
    next.easy_high_sec = Math.max(eLow, eHigh);
  } else if (eLow != null) {
    next.easy_low_sec = eLow;
    next.easy_high_sec = Math.max(base.easy_high_sec, eLow);
  } else if (eHigh != null) {
    next.easy_high_sec = eHigh;
    next.easy_low_sec = Math.min(base.easy_low_sec, eHigh);
  }
  const tLow = validSec("tempoLowSec"); if (tLow != null) next.tempo_low_sec = tLow;
  const t25 = validSec("tempo25Sec"); if (t25 != null) next.tempo_25_sec = t25;
  const t30 = validSec("tempo30Sec"); if (t30 != null) next.tempo_30_sec = t30;
  const t45 = validSec("tempo45Sec"); if (t45 != null) next.tempo_45_sec = t45;
  const tHigh = validSec("tempoHighSec"); if (tHigh != null) next.tempo_high_sec = tHigh;
  const p5k = validSec("pace5kMileSec"); if (p5k != null) next.pace_5k_mile_sec = p5k;
  const pvvo2 = validSec("vvo2MileSec"); if (pvvo2 != null) next.vvo2_mile_sec = pvvo2;
  const p3200 = validSec("pace3200mSec"); if (p3200 != null) next.pace_3200m_sec = p3200;
  const p1600 = validSec("pace1600mSec"); if (p1600 != null) next.pace_1600m_sec = p1600;
  const p800 = validSec("pace800mSec"); if (p800 != null) next.pace_800m_sec = p800;
  const pHalf = validSec("halfMarathonMileSec"); if (pHalf != null) next.half_marathon_mile_sec = pHalf;
  const pMara = validSec("marathonMileSec"); if (pMara != null) next.marathon_mile_sec = pMara;
  return next;
}

function resolvePaceBoundsSecPerKm(
  zone: string,
  row: VdotRow
): { fastSecPerKm: number; slowSecPerKm: number; displayRange: string } {
  const toSecPerKm = (secPerMile: number) => secPerMile / 1.609344;
  const pointWindow = (secPerMile: number, marginSec = 5) => ({
    fastSecPerKm: Math.max(120, toSecPerKm(secPerMile - marginSec)),
    slowSecPerKm: toSecPerKm(secPerMile + marginSec),
    displayRange: `${formatSeconds(secPerMile - marginSec)}-${formatSeconds(secPerMile + marginSec)}/mi`,
  });
  switch (zone) {
    case "Tempo_Low": return pointWindow(row.tempo_low_sec, 5);
    case "Tempo_25": return pointWindow(row.tempo_25_sec, 5);
    case "Tempo_30": return pointWindow(row.tempo_30_sec, 5);
    case "Tempo_45": return pointWindow(row.tempo_45_sec, 5);
    case "Tempo_High": return pointWindow(row.tempo_high_sec, 5);
    case "5K_Mile":
    case "5K_1K": return pointWindow(row.pace_5k_mile_sec, 5);
    case "vVO2_Mile":
    case "vVO2_1K": return pointWindow(row.vvo2_mile_sec, 5);
    case "3200m": return pointWindow(row.pace_3200m_sec, 4);
    case "1600m": return pointWindow(row.pace_1600m_sec, 4);
    case "800m": return pointWindow(row.pace_800m_sec, 4);
    case "Half_Marathon": {
      if (row.half_marathon_mile_sec != null && row.half_marathon_mile_sec > 0) {
        return pointWindow(row.half_marathon_mile_sec, 5);
      }
      const base5k = row.race_5k_sec > 0 ? row.race_5k_sec : row.pace_5k_mile_sec * 3.10686;
      const halfPace = Math.round((base5k * Math.pow(21.0975 / 5, 1.06)) / 13.109375);
      return pointWindow(halfPace, 5);
    }
    case "Marathon": {
      if (row.marathon_mile_sec != null && row.marathon_mile_sec > 0) {
        return pointWindow(row.marathon_mile_sec, 5);
      }
      const base5k = row.race_5k_sec > 0 ? row.race_5k_sec : row.pace_5k_mile_sec * 3.10686;
      const maraPace = Math.round((base5k * Math.pow(42.195 / 5, 1.06)) / 26.21875);
      return pointWindow(maraPace, 5);
    }
    case "Easy":
    default:
      return {
        fastSecPerKm: toSecPerKm(row.easy_low_sec),
        slowSecPerKm: toSecPerKm(row.easy_high_sec),
        displayRange: `${formatSeconds(row.easy_low_sec)}-${formatSeconds(row.easy_high_sec)}/mi`,
      };
  }
}

function defaultPaceZoneForCategory(cat: string): string {
  switch (cat) {
    case "Race / Meet":
    case "PPM":
    case "Fartlek": return "5K_1K";
    case "Tempo":
    case "Progression": return "Tempo_30";
    case "Intervals": return "vVO2_1K";
    default: return "Easy";
  }
}

function parseMinutes(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 60) : null;
}

function parseRepeatSpec(text: string): { count: number; meters: number } | null {
  const m = text.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(km|k|meters|meter|m|miles|mile|mi)\b/i);
  if (!m) return null;
  const count = Math.max(2, Math.min(30, Number(m[1])));
  const val = Number(m[2]);
  const unit = m[3].toLowerCase();
  let meters = val;
  if (unit.startsWith("k")) meters = val * 1000;
  else if (unit.startsWith("mi")) meters = val * METERS_PER_MILE;
  return { count, meters: Math.round(meters) };
}

function resolveGroupRxForRunner(
  groupPrescriptions: Record<string, Record<string, unknown>>,
  trainingGroup: string,
  postseasonGroup: string | null,
  trainingBands: Array<{ id: string }>
): Record<string, unknown> {
  const hasContent = (rx: Record<string, unknown> | undefined) =>
    Boolean(rx && (rx.title || rx.details || rx.structured));
  if (trainingGroup === "Individual" && hasContent(groupPrescriptions.Individual)) {
    return groupPrescriptions.Individual;
  }
  if (postseasonGroup && hasContent(groupPrescriptions[postseasonGroup])) {
    return groupPrescriptions[postseasonGroup];
  }
  if (hasContent(groupPrescriptions[trainingGroup])) {
    return groupPrescriptions[trainingGroup];
  }
  if (hasContent(groupPrescriptions.Individual)) {
    return groupPrescriptions.Individual;
  }
  const orderedIds = trainingBands.map((b) => b.id);
  for (const id of [orderedIds[0], "Blue", ...orderedIds]) {
    if (id && hasContent(groupPrescriptions[id])) return groupPrescriptions[id];
  }
  return {};
}

function isNonRunningXtWorkout(category: string, rx: Record<string, unknown>): boolean {
  if (category !== "Recovery / XT") return false;
  const s = (rx.structured && typeof rx.structured === "object"
    ? rx.structured
    : null) as Record<string, unknown> | null;
  const activityText = String(s?.mainWorkout ?? rx.title ?? "").trim().toLowerCase();
  return Boolean(activityText) && !/\brecovery\s+run\b|\beasy\s+run\b|\bshakeout\b/.test(activityText);
}

function makeGarminPaceStep(
  stepOrder: number,
  baseLabel: string,
  intensity: "WARMUP" | "ACTIVE" | "RECOVERY" | "REST" | "COOLDOWN",
  durationType: "TIME" | "DISTANCE" | "OPEN",
  durationValue: number | undefined,
  zone: string,
  vdotRow: VdotRow
): Record<string, unknown> {
  const step: Record<string, unknown> = {
    type: "WorkoutStep",
    stepOrder,
    intensity,
    durationType,
    targetType: "OPEN",
  };
  if (durationType !== "OPEN" && durationValue != null && durationValue > 0) {
    step.durationValue = Math.max(1, Math.round(durationValue));
  }
  if (intensity === "RECOVERY" || intensity === "REST") {
    if (baseLabel.trim()) step.description = baseLabel.trim();
    return step;
  }
  const bounds = resolvePaceBoundsSecPerKm(zone, vdotRow);
  const zoneName = VDOT_ZONE_LABELS[zone] ?? zone;
  const cleanBase = baseLabel.trim() || "Run";
  step.description = cleanBase.toLowerCase().includes(zoneName.toLowerCase())
    ? `${cleanBase} · ${bounds.displayRange}`
    : `${cleanBase} · ${zoneName} ${bounds.displayRange}`;
  step.targetType = "PACE";
  step.targetValueLow = Number((1000 / Math.max(bounds.fastSecPerKm, bounds.slowSecPerKm)).toFixed(3));
  step.targetValueHigh = Number((1000 / Math.min(bounds.fastSecPerKm, bounds.slowSecPerKm)).toFixed(3));
  return step;
}

function compileServerTempoWorkoutToGarmin(params: {
  workout: Record<string, unknown>;
  trainingGroup: string;
  postseasonGroup: string | null;
  trainingBands: Array<{ id: string }>;
  teamName: string;
  vdotRow: VdotRow;
}): Record<string, unknown> | null {
  const { workout: w, trainingGroup, postseasonGroup, trainingBands, teamName, vdotRow } = params;
  const dayCategory = String(w.workout_category ?? "Easy / Base Run");
  const groupRxMap = (w.group_prescriptions ?? {}) as Record<string, Record<string, unknown>>;
  const rx = resolveGroupRxForRunner(groupRxMap, trainingGroup, postseasonGroup, trainingBands);
  const category = String(rx.workoutCategory ?? dayCategory);
  const isOverriddenCategory = Boolean(rx.workoutCategory && String(rx.workoutCategory) !== dayCategory);
  if (category === "Off" || isNonRunningXtWorkout(category, rx)) return null;

  const primaryZone = String(
    rx.primaryPaceZone ??
      (isOverriddenCategory ? defaultPaceZoneForCategory(category) : w.primary_pace_zone ?? "Easy")
  );
  const rxTitle = String(rx.title ?? "").trim();
  const rxDetails = String(rx.details ?? "").trim();
  const combined = `${rxTitle} ${rxDetails}`.trim();
  const s = (rx.structured && typeof rx.structured === "object"
    ? rx.structured
    : null) as Record<string, unknown> | null;

  const steps: Record<string, unknown>[] = [];
  const rawStoredSteps = Array.isArray(w.structured_steps) ? w.structured_steps : [];
  let order = 1;

  const mapRawLeaf = (raw: Record<string, unknown>, innerOrder: number): Record<string, unknown> => {
    const rawInt = String(raw.intensity ?? raw.phase ?? "active").toUpperCase();
    const intensity: "WARMUP" | "ACTIVE" | "RECOVERY" | "REST" | "COOLDOWN" =
      rawInt === "WARMUP"
        ? "WARMUP"
        : rawInt === "RECOVERY"
          ? "RECOVERY"
          : rawInt === "REST"
            ? "REST"
            : rawInt === "COOLDOWN"
              ? "COOLDOWN"
              : "ACTIVE";
    const dTypeRaw = String(raw.durationType ?? "open").toUpperCase();
    const dType: "TIME" | "DISTANCE" | "OPEN" =
      dTypeRaw === "DISTANCE" ? "DISTANCE" : dTypeRaw === "TIME" ? "TIME" : "OPEN";
    const dValRaw = typeof raw.durationValue === "number" ? raw.durationValue : undefined;
    const dUnit = String(raw.durationUnit ?? "m").toLowerCase();
    const dVal =
      dType === "DISTANCE" && dValRaw != null
        ? dUnit === "mi"
          ? dValRaw * METERS_PER_MILE
          : dUnit === "km"
            ? dValRaw * 1000
            : dValRaw
        : dValRaw;
    const target = (raw.target && typeof raw.target === "object"
      ? raw.target
      : {}) as Record<string, unknown>;
    const zone =
      typeof target.vdotZone === "string"
        ? target.vdotZone
        : typeof raw.paceZone === "string"
          ? raw.paceZone
          : primaryZone;
    const label = String(raw.label ?? raw.phase ?? "Run");

    if (
      intensity !== "RECOVERY" &&
      intensity !== "REST" &&
      target.type === "pace_range" &&
      typeof target.fastSecPerKm === "number" &&
      typeof target.slowSecPerKm === "number"
    ) {
      return {
        type: "WorkoutStep",
        stepOrder: innerOrder,
        intensity,
        description: label,
        durationType: dType,
        ...(dType !== "OPEN" && dVal != null ? { durationValue: Math.max(1, Math.round(dVal)) } : {}),
        targetType: "PACE",
        targetValueLow: Number((1000 / Math.max(target.fastSecPerKm, target.slowSecPerKm)).toFixed(3)),
        targetValueHigh: Number((1000 / Math.min(target.fastSecPerKm, target.slowSecPerKm)).toFixed(3)),
      };
    }
    return makeGarminPaceStep(innerOrder, label, intensity, dType, dVal, zone, vdotRow);
  };

  if (!isOverriddenCategory && rawStoredSteps.length > 0) {
    for (const rawNode of rawStoredSteps) {
      if (!rawNode || typeof rawNode !== "object") continue;
      const node = rawNode as Record<string, unknown>;
      if (node.kind === "repeat") {
        const ch = Array.isArray(node.steps)
          ? node.steps
          : Array.isArray(node.children)
            ? node.children
            : [];
        if (ch.length === 0) continue;
        let inner = 1;
        steps.push({
          type: "WorkoutRepeatStep",
          stepOrder: order++,
          repeatType: "REPEAT_UNTIL_STEPS_CMPLT",
          repeatValue: Math.max(2, Math.round(Number(node.repeatCount ?? 2))),
          steps: ch
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
            .map((c) => mapRawLeaf(c, inner++)),
        });
      } else {
        steps.push(mapRawLeaf(node, order++));
      }
    }
  } else {
    const isQualityOrRace =
      category === "Intervals" ||
      category === "Fartlek" ||
      category === "Tempo" ||
      category === "Progression" ||
      category === "PPM" ||
      category === "Race / Meet";

    if (isQualityOrRace) {
      const wuMatch =
        combined.match(/\bWU\b[:\s]*(\d+)\s*(?:min|minutes|m)\b/i) ??
        combined.match(/(\d+)\s*min\s*WU/i);
      const wuMin =
        s?.warmupMin != null && Number(s.warmupMin) > 0
          ? Number(s.warmupMin)
          : wuMatch
            ? Number(wuMatch[1])
            : 10;
      if (wuMin > 0) {
        steps.push(makeGarminPaceStep(order++, "Warmup", "WARMUP", "TIME", wuMin * 60, "Easy", vdotRow));
      }

      if (category === "Fartlek" && Number(s?.reps ?? 0) >= 1 && Number(s?.workAmount ?? 0) > 0) {
        const workSec = s?.workUnit === "sec" ? Number(s.workAmount) : Number(s?.workAmount) * 60;
        const recSec =
          Number(s?.recoveryAmount ?? 0) > 0
            ? s?.recoveryUnit === "sec"
              ? Number(s.recoveryAmount)
              : Number(s.recoveryAmount) * 60
            : 60;
        steps.push({
          type: "WorkoutRepeatStep",
          stepOrder: order++,
          repeatType: "REPEAT_UNTIL_STEPS_CMPLT",
          repeatValue: Math.max(2, Math.round(Number(s?.reps))),
          steps: [
            makeGarminPaceStep(1, "Surge", "ACTIVE", "TIME", workSec, primaryZone, vdotRow),
            makeGarminPaceStep(2, "Recovery Jog", "RECOVERY", "TIME", recSec, "Easy", vdotRow),
          ],
        });
      } else if (category === "Intervals" && Number(s?.reps ?? 0) >= 1 && Number(s?.workAmount ?? 0) > 0) {
        const meters =
          s?.workUnit === "mi"
            ? Math.round(Number(s.workAmount) * METERS_PER_MILE)
            : Math.round(Number(s?.workAmount));
        const recType: "DISTANCE" | "TIME" = s?.recoveryUnit === "m" ? "DISTANCE" : "TIME";
        const recVal =
          Number(s?.recoveryAmount ?? 0) > 0
            ? s?.recoveryUnit === "sec" || s?.recoveryUnit === "m"
              ? Number(s.recoveryAmount)
              : Number(s.recoveryAmount) * 60
            : 120;
        steps.push({
          type: "WorkoutRepeatStep",
          stepOrder: order++,
          repeatType: "REPEAT_UNTIL_STEPS_CMPLT",
          repeatValue: Math.max(2, Math.round(Number(s?.reps))),
          steps: [
            makeGarminPaceStep(1, `${meters}m Rep`, "ACTIVE", "DISTANCE", meters, primaryZone, vdotRow),
            makeGarminPaceStep(2, "Recovery Jog", "RECOVERY", recType, recVal, "Easy", vdotRow),
          ],
        });
      } else if (s?.mainValue != null && Number(s.mainValue) > 0) {
        if (s.mainUnit === "mi") {
          steps.push(
            makeGarminPaceStep(
              order++,
              rxTitle || category,
              "ACTIVE",
              "DISTANCE",
              Number(s.mainValue) * METERS_PER_MILE,
              primaryZone,
              vdotRow
            )
          );
        } else {
          steps.push(
            makeGarminPaceStep(
              order++,
              rxTitle || category,
              "ACTIVE",
              "TIME",
              Number(s.mainValue) * 60,
              primaryZone,
              vdotRow
            )
          );
        }
      } else {
        const repeatSpec = parseRepeatSpec(combined);
        if (repeatSpec) {
          steps.push({
            type: "WorkoutRepeatStep",
            stepOrder: order++,
            repeatType: "REPEAT_UNTIL_STEPS_CMPLT",
            repeatValue: repeatSpec.count,
            steps: [
              makeGarminPaceStep(1, `${repeatSpec.meters}m Rep`, "ACTIVE", "DISTANCE", repeatSpec.meters, primaryZone, vdotRow),
              makeGarminPaceStep(2, "Recovery Jog", "RECOVERY", "TIME", 120, "Easy", vdotRow),
            ],
          });
        } else {
          const tempoMatch = combined.match(/(\d+)\s*min\s*(?:Cruise\s*)?(?:Tempo|Threshold|PPM)/i);
          const mainSec = tempoMatch ? Number(tempoMatch[1]) * 60 : parseMinutes(rxTitle) ?? 20 * 60;
          steps.push(makeGarminPaceStep(order++, rxTitle || category, "ACTIVE", "TIME", mainSec, primaryZone, vdotRow));
        }
      }

      const cdMatch =
        combined.match(/\bCD\b[:\s]*(\d+)\s*(?:min|minutes|m)\b/i) ??
        combined.match(/(\d+)\s*min\s*CD/i);
      const cdMin =
        s?.cooldownMin != null && Number(s.cooldownMin) > 0
          ? Number(s.cooldownMin)
          : cdMatch
            ? Number(cdMatch[1])
            : 10;
      if (cdMin > 0) {
        steps.push(makeGarminPaceStep(order++, "Cooldown", "COOLDOWN", "TIME", cdMin * 60, "Easy", vdotRow));
      }
    } else {
      if (s?.miles != null && Number(s.miles) > 0) {
        steps.push(
          makeGarminPaceStep(
            order++,
            rxTitle || category,
            "ACTIVE",
            "DISTANCE",
            Number(s.miles) * METERS_PER_MILE,
            primaryZone || "Easy",
            vdotRow
          )
        );
      } else {
        const mainSec =
          s?.minutes != null && Number(s.minutes) > 0
            ? Number(s.minutes) * 60
            : parseMinutes(rxTitle) ?? 35 * 60;
        steps.push(
          makeGarminPaceStep(order++, rxTitle || category, "ACTIVE", "TIME", mainSec, primaryZone || "Easy", vdotRow)
        );
      }
      const strides = String(w.strides_rx ?? "").trim();
      const strideSpec = strides.match(/(\d+)\s*x\s*(\d+)\s*(?:s|sec|seconds)/i);
      if (strideSpec) {
        steps.push({
          type: "WorkoutRepeatStep",
          stepOrder: order++,
          repeatType: "REPEAT_UNTIL_STEPS_CMPLT",
          repeatValue: Math.max(2, Number(strideSpec[1])),
          steps: [
            makeGarminPaceStep(1, "Stride", "ACTIVE", "TIME", Number(strideSpec[2]), "1600m", vdotRow),
            makeGarminPaceStep(2, "Walk/Jog Back", "RECOVERY", "TIME", 45, "Easy", vdotRow),
          ],
        });
      }
    }
  }

  if (steps.length === 0) return null;

  const titleCore = rxTitle || category || "Run";
  const workoutName = (teamName.trim() ? `${teamName.trim()} • ${titleCore}` : titleCore).slice(0, 63);
  const descParts = [rxDetails, String(w.coach_notes ?? "").trim()].filter(Boolean);
  const payload: Record<string, unknown> = {
    workoutName,
    sport: "RUNNING",
    workoutProvider: "TempoHQ",
    workoutSourceId: "TempoHQ",
    segments: [{ segmentOrder: 1, sport: "RUNNING", steps }],
  };
  if (descParts.length > 0) {
    payload.description = descParts.join(" — ");
  }
  return payload;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Server configuration missing" }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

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

    // Internal nightly pg_cron roll-forward handler
    const providedCronSecret = req.headers.get("x-garmin-cron-secret") ?? "";
    if (providedCronSecret || action === "cron_sync_all") {
      if (!providedCronSecret) {
        return jsonResponse({ error: "Missing cron secret" }, 401);
      }
      const { data: secretRow, error: secErr } = await admin
        .from("garmin_internal_cron_secrets")
        .select("secret")
        .eq("id", "default")
        .maybeSingle();

      if (
        secErr ||
        !secretRow?.secret ||
        !constantTimeEqual(providedCronSecret, String(secretRow.secret))
      ) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }
      if (!configured) {
        return jsonResponse({ ok: false, error: "Garmin credentials not configured" }, 400);
      }

      const days = Math.max(1, Math.min(7, Number(payload?.days ?? 4)));
      const { data: conns, error: connsErr } = await admin
        .from("garmin_connections")
        .select("*")
        .eq("auto_sync", true);
      if (connsErr) throw connsErr;

      const { data: vdotRaw } = await admin
        .from("vdot_table")
        .select("*")
        .order("vdot", { ascending: false });
      const vdotList = (vdotRaw ?? []) as VdotRow[];

      let usersChecked = 0;
      let pushedCount = 0;
      let unscheduledCount = 0;
      const errors: string[] = [];

      for (const rawConn of conns ?? []) {
        const conn = rawConn as GarminConnectionRow;
        usersChecked += 1;
        try {
          if (conn.auto_sync === false) continue;

          const { data: profile } = await admin
            .from("user_profiles")
            .select(
              "user_id, program_id, role, athlete_id, preferred_vdot_mode, custom_vdot, is_suspended"
            )
            .eq("user_id", conn.user_id)
            .maybeSingle();

          if (!profile || profile.is_suspended || profile.role === "parent") continue;
          const programId = String(profile.program_id ?? "").trim();
          if (!programId) continue;

          const [{ data: teamRow }, { data: athleteRow }, { data: seasonsRows }] =
            await Promise.all([
              admin
                .from("team_settings")
                .select("team_name, training_bands, is_suspended")
                .eq("program_id", programId)
                .maybeSingle(),
              profile.athlete_id
                ? admin
                    .from("athletes")
                    .select(
                      "id, training_group, postseason_group, manual_vdot, custom_pace_overrides, is_active"
                    )
                    .eq("id", profile.athlete_id)
                    .eq("program_id", programId)
                    .maybeSingle()
                : Promise.resolve({ data: null }),
              admin
                .from("seasons")
                .select("id, is_active")
                .eq("program_id", programId),
            ]);

          if (teamRow?.is_suspended) continue;

          const trainingBands = Array.isArray(teamRow?.training_bands)
            ? (teamRow.training_bands as Array<{ id: string }>)
            : [{ id: "Blue" }];
          const teamName = String(teamRow?.team_name ?? "TempoHQ");
          const isLinkedAthlete = Boolean(athleteRow && athleteRow.is_active !== false);
          const coachSyncGroup =
            typeof conn.sync_training_group === "string" && conn.sync_training_group.trim()
              ? conn.sync_training_group.trim()
              : null;

          // Multi-tenant safety: skip coaches without an athlete_id unless they explicitly picked a band
          if (!isLinkedAthlete && !coachSyncGroup) continue;

          const resolvedGroup = isLinkedAthlete
            ? String(athleteRow?.postseason_group || athleteRow?.training_group || trainingBands[0]?.id || "Blue")
            : coachSyncGroup!;
          const postseasonGroup =
            isLinkedAthlete && athleteRow?.postseason_group
              ? String(athleteRow.postseason_group)
              : null;

          // Resolve VDOT
          let resolvedVdot = 45;
          if (isLinkedAthlete && athleteRow?.manual_vdot != null) {
            resolvedVdot = Number(athleteRow.manual_vdot);
          } else if (
            profile.preferred_vdot_mode === "custom" &&
            profile.custom_vdot != null
          ) {
            resolvedVdot = Number(profile.custom_vdot);
          } else if (isLinkedAthlete && profile.athlete_id) {
            const activeSeason = (seasonsRows ?? []).find((s) => s.is_active) ?? null;
            const { data: resRows } = await admin
              .from("results")
              .select("calculated_vdot, race_date, season_id, count_for_vdot")
              .eq("athlete_id", profile.athlete_id)
              .eq("count_for_vdot", true)
              .not("calculated_vdot", "is", null)
              .order("race_date", { ascending: false })
              .limit(20);
            const valid = (resRows ?? []).filter((r) => r.calculated_vdot != null);
            if (valid.length > 0) {
              if (profile.preferred_vdot_mode === "season_best" && activeSeason) {
                const seasonRes = valid.filter((r) => r.season_id === activeSeason.id);
                const pool = seasonRes.length > 0 ? seasonRes : valid;
                resolvedVdot = Math.max(...pool.map((r) => Number(r.calculated_vdot)));
              } else {
                resolvedVdot = Number(valid[0].calculated_vdot);
              }
            } else if (profile.custom_vdot != null) {
              resolvedVdot = Number(profile.custom_vdot);
            }
          } else if (profile.custom_vdot != null) {
            resolvedVdot = Number(profile.custom_vdot);
          }

          const clampedVdot = Math.max(30, Math.min(85, Math.round(resolvedVdot)));
          const baseVdotEntry =
            vdotList.find((r) => r.vdot === clampedVdot) ??
            vdotList.find((r) => r.vdot === 45) ??
            vdotList[0];
          if (!baseVdotEntry) continue;

          const vdotRow = isLinkedAthlete
            ? applyAthletePaceOverridesToVdotRow(
                baseVdotEntry,
                athleteRow?.custom_pace_overrides
              )
            : baseVdotEntry;

          const tz = String(conn.timezone || DEFAULT_TIMEZONE);
          const todayStr = getLocalTodayIso(tz);
          const endDateStr = addDaysToIsoDate(todayStr, days - 1);

          const [{ data: workoutsRows }, { data: pushedRowsRaw }] = await Promise.all([
            admin
              .from("workouts")
              .select("*")
              .eq("program_id", programId)
              .gte("workout_date", todayStr)
              .lte("workout_date", endDateStr)
              .order("workout_date", { ascending: true }),
            admin
              .from("garmin_pushed_workouts")
              .select("*")
              .eq("user_id", conn.user_id)
              .gte("scheduled_date", todayStr),
          ]);

          const byDate = new Map<string, Record<string, unknown>>();
          for (const rawW of workoutsRows ?? []) {
            const w = rawW as Record<string, unknown>;
            const wDate = String(w.workout_date ?? "").slice(0, 10);
            if (!wDate) continue;
            if (w.athlete_id) {
              if (!isLinkedAthlete || String(w.athlete_id) !== String(profile.athlete_id)) {
                continue;
              }
              byDate.set(wDate, w);
            } else if (!byDate.has(wDate)) {
              byDate.set(wDate, w);
            }
          }

          const existingByKey = new Map<string, GarminPushedRow>();
          for (const pr of (pushedRowsRaw ?? []) as GarminPushedRow[]) {
            existingByKey.set(`${pr.workout_id}::${pr.training_group}`, pr);
          }

          const desiredKeys = new Set<string>();
          const toPush: Array<{
            workout: Record<string, unknown>;
            workoutId: string;
            scheduledDate: string;
            payload: Record<string, unknown>;
            syncHash: string;
            existing: GarminPushedRow | null;
          }> = [];

          for (const [wDate, w] of byDate.entries()) {
            const compiled = compileServerTempoWorkoutToGarmin({
              workout: w,
              trainingGroup: resolvedGroup,
              postseasonGroup,
              trainingBands,
              teamName,
              vdotRow,
            });
            if (!compiled) continue;

            const wId = String(w.id ?? "");
            const key = `${wId}::${resolvedGroup}`;
            desiredKeys.add(key);

            const existing = existingByKey.get(key) ?? null;
            const isSynced = Boolean(
              existing && (existing.garmin_workout_id || existing.garmin_schedule_id)
            );
            const workoutUpdatedMs = Date.parse(String(w.updated_at ?? "")) || 0;
            const pushedUpdatedMs =
              existing?.updated_at ? Date.parse(String(existing.updated_at)) || 0 : 0;

            // Foundry v2.48.1 lesson: skip re-pushing already-synced workouts on nightly cron
            // unless date shifted or the coach edited the workout after our last push.
            if (
              isSynced &&
              existing!.scheduled_date === wDate &&
              workoutUpdatedMs <= pushedUpdatedMs
            ) {
              continue;
            }

            const syncHash = computeGarminSyncHash(wDate, resolvedGroup, compiled);
            if (isSynced && existing!.garmin_synced_hash === syncHash) {
              continue;
            }

            toPush.push({
              workout: w,
              workoutId: wId,
              scheduledDate: wDate,
              payload: compiled,
              syncHash,
              existing,
            });
          }

          const toUnschedule: GarminPushedRow[] = [];
          for (const pr of (pushedRowsRaw ?? []) as GarminPushedRow[]) {
            const key = `${pr.workout_id}::${pr.training_group}`;
            if (
              pr.scheduled_date > endDateStr ||
              pr.training_group !== resolvedGroup ||
              !desiredKeys.has(key)
            ) {
              toUnschedule.push(pr);
            }
          }

          if (toPush.length === 0 && toUnschedule.length === 0) continue;

          const freshToken = await ensureFreshGarminToken(
            admin,
            conn.user_id,
            conn,
            clientId,
            clientSecret,
            tokenUrl
          );

          for (const pr of toUnschedule) {
            await unscheduleOnGarmin(
              freshToken,
              trainingApiBase,
              pr.garmin_schedule_id,
              pr.garmin_workout_id
            );
            await admin
              .from("garmin_pushed_workouts")
              .delete()
              .eq("user_id", conn.user_id)
              .eq("workout_id", pr.workout_id)
              .eq("training_group", pr.training_group);
            unscheduledCount += 1;
          }

          for (const item of toPush) {
            try {
              const res = await uploadAndScheduleOnGarmin(
                freshToken,
                trainingApiBase,
                item.scheduledDate,
                resolvedGroup,
                item.payload,
                item.existing?.garmin_schedule_id ?? null,
                item.existing?.garmin_workout_id ?? null,
                item.syncHash
              );
              await upsertPushedWorkoutRow(admin, conn.user_id, {
                workoutId: item.workoutId,
                trainingGroup: resolvedGroup,
                scheduledDate: item.scheduledDate,
                garminWorkoutId: res.garminWorkoutId,
                garminScheduleId: res.garminScheduleId,
                garminSyncedHash: res.garminSyncedHash,
              });
              pushedCount += 1;
            } catch (pushErr) {
              if (isRateLimitError(pushErr)) {
                errors.push(`${conn.user_id}: rate limited (429), stopped batch`);
                break;
              }
              throw pushErr;
            }
          }
        } catch (userErr) {
          const msg = userErr instanceof Error ? userErr.message : String(userErr);
          console.error("[garmin-bridge] cron user sync failed", conn.user_id, msg);
          errors.push(`${conn.user_id}: ${msg}`);
        }
      }

      return jsonResponse({
        ok: true,
        usersChecked,
        pushedCount,
        unscheduledCount,
        errors,
      });
    }

    // Browser / native JWT actions
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Missing Authorization header" }, 401);
    }

    const token = authHeader.replace("Bearer ", "").trim();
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

    if (action === "get_status") {
      return jsonResponse(await buildStatusResponse(admin, user.id, configured));
    }

    if (action === "get_recent_runs" || action === "get_recent_activities") {
      const days = Math.max(1, Math.min(90, Number(payload?.days ?? 30)));
      const cutoffSec = Math.floor(Date.now() / 1000) - days * 86400;
      let { data, error } = await admin
        .from("garmin_activities")
        .select(
          "garmin_activity_id, activity_type, name, start_time_sec, duration_sec, distance_meters, average_hr, max_hr, elevation_gain_meters, laps_json, cadence_spm, calories, fit_decoded, raw_summary"
        )
        .eq("user_id", user.id)
        .gte("start_time_sec", cutoffSec)
        .order("start_time_sec", { ascending: false });

      if (error && isMissingColumnError(error)) {
        const retry = await admin
          .from("garmin_activities")
          .select(
            "garmin_activity_id, activity_type, name, start_time_sec, duration_sec, distance_meters, average_hr, max_hr, elevation_gain_meters, raw_summary"
          )
          .eq("user_id", user.id)
          .gte("start_time_sec", cutoffSec)
          .order("start_time_sec", { ascending: false });
        data = retry.data as typeof data;
        error = retry.error;
      }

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
      if (!isAllowedOAuthRedirectUri(redirectUri)) {
        return jsonResponse({ error: "Invalid redirectUri" }, 400);
      }

      const { verifier, challenge } = await generatePkcePair();
      const state = generateState();

      const { error: stateErr } = await admin.from("garmin_oauth_states").insert({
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
      const timezone =
        typeof payload?.timezone === "string" && payload.timezone.trim()
          ? payload.timezone.trim()
          : DEFAULT_TIMEZONE;
      if (!code || !state) {
        return jsonResponse({ error: "OAuth code and state are required" }, 400);
      }

      const { data: stateRow, error: stateErr } = await admin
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

      await admin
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
        console.error("[garmin-bridge] token exchange failed", tokenRes.status, text);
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
        // Non-fatal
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
      const { error: upsertErr } = await admin.from("garmin_connections").upsert({
        user_id: user.id,
        garmin_user_id: garminUserId,
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_at: expiresAt,
        permissions,
        timezone,
        connected_at: nowIso,
        updated_at: nowIso,
      });

      if (upsertErr) throw upsertErr;

      return jsonResponse(await buildStatusResponse(admin, user.id, true));
    }

    const { data: conn, error: connErr } = await admin
      .from("garmin_connections")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    if (connErr) throw connErr;
    if (!conn) {
      return jsonResponse({ error: "Garmin Connect is not linked yet" }, 400);
    }

    const typedConn = conn as GarminConnectionRow;

    if (action === "set_preferences") {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof payload?.autoSync === "boolean") {
        patch.auto_sync = payload.autoSync;
      }
      if (typeof payload?.timezone === "string" && payload.timezone.trim()) {
        patch.timezone = payload.timezone.trim();
      }
      if (payload?.syncTrainingGroup === null || payload?.syncTrainingGroup === "") {
        patch.sync_training_group = null;
      } else if (typeof payload?.syncTrainingGroup === "string" && payload.syncTrainingGroup.trim()) {
        patch.sync_training_group = payload.syncTrainingGroup.trim();
      }

      const { error: updErr } = await admin
        .from("garmin_connections")
        .update(patch)
        .eq("user_id", user.id);

      if (updErr) throw updErr;
      return jsonResponse(await buildStatusResponse(admin, user.id, configured));
    }

    if (action === "disconnect") {
      try {
        const freshToken = await ensureFreshGarminToken(
          admin,
          user.id,
          typedConn,
          clientId,
          clientSecret,
          tokenUrl
        );
        const todayIso = getLocalTodayIso(String(typedConn.timezone || DEFAULT_TIMEZONE));
        const { data: upcomingPushes } = await admin
          .from("garmin_pushed_workouts")
          .select("garmin_schedule_id, garmin_workout_id")
          .eq("user_id", user.id)
          .gte("scheduled_date", todayIso)
          .limit(MAX_SYNC_WINDOW_ITEMS);

        for (const row of upcomingPushes ?? []) {
          await unscheduleOnGarmin(
            freshToken,
            trainingApiBase,
            row.garmin_schedule_id ? String(row.garmin_schedule_id) : null,
            row.garmin_workout_id ? String(row.garmin_workout_id) : null
          );
        }

        await fetch(`${wellnessApiBase}/user/registration`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${freshToken}` },
        });
      } catch {
        // Never block local disconnection on remote deregistration failures
      }

      await Promise.all([
        admin.from("garmin_pushed_workouts").delete().eq("user_id", user.id),
        admin.from("garmin_oauth_states").delete().eq("user_id", user.id),
        admin.from("garmin_connections").delete().eq("user_id", user.id),
      ]);

      return jsonResponse({
        configured: true,
        connected: false,
        garminUserId: null,
        permissions: [],
        connectedAt: null,
        autoSync: true,
        timezone: DEFAULT_TIMEZONE,
        syncTrainingGroup: null,
        pushedWorkouts: [],
      });
    }

    if (action === "unschedule_workout") {
      const workoutId = String(payload?.workoutId ?? "").trim();
      const trainingGroup = String(payload?.trainingGroup ?? "Individual").trim() || "Individual";
      let garminScheduleId = payload?.garminScheduleId
        ? String(payload.garminScheduleId).trim()
        : null;
      let garminWorkoutId = payload?.garminWorkoutId
        ? String(payload.garminWorkoutId).trim()
        : null;

      if (workoutId && (!garminScheduleId || !garminWorkoutId)) {
        const { data: existing } = await admin
          .from("garmin_pushed_workouts")
          .select("garmin_schedule_id, garmin_workout_id")
          .eq("user_id", user.id)
          .eq("workout_id", workoutId)
          .eq("training_group", trainingGroup)
          .maybeSingle();
        if (!garminScheduleId && existing?.garmin_schedule_id) {
          garminScheduleId = String(existing.garmin_schedule_id);
        }
        if (!garminWorkoutId && existing?.garmin_workout_id) {
          garminWorkoutId = String(existing.garmin_workout_id);
        }
      }

      const freshToken = await ensureFreshGarminToken(
        admin,
        user.id,
        typedConn,
        clientId,
        clientSecret,
        tokenUrl
      );

      await unscheduleOnGarmin(
        freshToken,
        trainingApiBase,
        garminScheduleId,
        garminWorkoutId
      );

      if (workoutId) {
        await admin
          .from("garmin_pushed_workouts")
          .delete()
          .eq("user_id", user.id)
          .eq("workout_id", workoutId)
          .eq("training_group", trainingGroup);
      }

      return jsonResponse({ unscheduled: true });
    }

    if (action === "sync_window") {
      const rawItems = Array.isArray(payload?.items) ? payload.items : [];
      const rawUnschedules = Array.isArray(payload?.unschedules) ? payload.unschedules : [];
      const timezone = typeof payload?.timezone === "string" ? payload.timezone.trim() : "";

      if (timezone) {
        const { error: tzErr } = await admin
          .from("garmin_connections")
          .update({ timezone, updated_at: new Date().toISOString() })
          .eq("user_id", user.id);
        if (tzErr && !isMissingColumnError(tzErr)) {
          console.error("[garmin-bridge] timezone update warning", tzErr.message);
        }
      }

      if (rawItems.length === 0 && rawUnschedules.length === 0) {
        return jsonResponse({ synced: true, results: [], unscheduledKeys: [] });
      }

      const freshToken = await ensureFreshGarminToken(
        admin,
        user.id,
        typedConn,
        clientId,
        clientSecret,
        tokenUrl
      );

      const unscheduledKeys: string[] = [];
      let rateLimited = false;

      for (const rawU of rawUnschedules.slice(0, MAX_SYNC_WINDOW_ITEMS)) {
        const u = (rawU && typeof rawU === "object" ? rawU : {}) as Record<string, unknown>;
        const wId = String(u.workoutId ?? "").trim();
        const group = String(u.trainingGroup ?? "Individual").trim() || "Individual";
        try {
          await unscheduleOnGarmin(
            freshToken,
            trainingApiBase,
            u.garminScheduleId ? String(u.garminScheduleId) : null,
            u.garminWorkoutId ? String(u.garminWorkoutId) : null
          );
          if (wId) {
            await admin
              .from("garmin_pushed_workouts")
              .delete()
              .eq("user_id", user.id)
              .eq("workout_id", wId)
              .eq("training_group", group);
            unscheduledKeys.push(`${wId}::${group}`);
          }
        } catch (uErr) {
          if (isRateLimitError(uErr)) {
            rateLimited = true;
            break;
          }
        }
      }

      const results: Array<{
        workoutId: string;
        trainingGroup: string;
        scheduledDate: string;
        garminWorkoutId: string | null;
        garminScheduleId: string | null;
        garminSyncedHash: string | null;
        error?: string;
      }> = [];

      if (!rateLimited) {
        for (const rawItem of rawItems.slice(0, MAX_SYNC_WINDOW_ITEMS)) {
          const item = (rawItem && typeof rawItem === "object" ? rawItem : {}) as Record<
            string,
            unknown
          >;
          const wId = String(item.workoutId ?? "").trim();
          const group = String(item.trainingGroup ?? "Individual").trim() || "Individual";
          const scheduledDate = String(item.scheduledDate ?? "").trim();
          if (!wId || !scheduledDate || !item.workoutPayload) continue;

          try {
            const uploaded = await uploadAndScheduleOnGarmin(
              freshToken,
              trainingApiBase,
              scheduledDate,
              group,
              item.workoutPayload,
              item.existingGarminScheduleId ? String(item.existingGarminScheduleId) : null,
              item.existingGarminWorkoutId ? String(item.existingGarminWorkoutId) : null,
              item.syncHash ? String(item.syncHash) : null
            );
            await upsertPushedWorkoutRow(admin, user.id, {
              workoutId: wId,
              trainingGroup: group,
              scheduledDate,
              garminWorkoutId: uploaded.garminWorkoutId,
              garminScheduleId: uploaded.garminScheduleId,
              garminSyncedHash: uploaded.garminSyncedHash,
            });
            results.push({
              workoutId: wId,
              trainingGroup: group,
              scheduledDate,
              garminWorkoutId: uploaded.garminWorkoutId,
              garminScheduleId: uploaded.garminScheduleId,
              garminSyncedHash: uploaded.garminSyncedHash,
            });
          } catch (itemErr) {
            const msg = itemErr instanceof Error ? itemErr.message : String(itemErr);
            results.push({
              workoutId: wId,
              trainingGroup: group,
              scheduledDate,
              garminWorkoutId: null,
              garminScheduleId: null,
              garminSyncedHash: null,
              error: msg,
            });
            if (isRateLimitError(itemErr)) {
              rateLimited = true;
              break;
            }
          }
        }
      }

      return jsonResponse({
        synced: !rateLimited,
        rateLimited,
        ...(rateLimited ? { retryAfterSec: 1800 } : {}),
        results,
        unscheduledKeys,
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
      const existingGarminWorkoutId = payload?.existingGarminWorkoutId
        ? String(payload.existingGarminWorkoutId)
        : null;
      const syncHash = payload?.syncHash ? String(payload.syncHash) : null;

      if (!workoutId || !scheduledDate || !workoutPayload) {
        return jsonResponse(
          { error: "workoutId, scheduledDate, and workoutPayload are required" },
          400
        );
      }

      const freshToken = await ensureFreshGarminToken(
        admin,
        user.id,
        typedConn,
        clientId,
        clientSecret,
        tokenUrl
      );

      const { data: priorPush } = await admin
        .from("garmin_pushed_workouts")
        .select("garmin_schedule_id, garmin_workout_id")
        .eq("user_id", user.id)
        .eq("workout_id", workoutId)
        .eq("training_group", trainingGroup)
        .maybeSingle();

      const priorScheduleId = priorPush?.garmin_schedule_id
        ? String(priorPush.garmin_schedule_id)
        : existingGarminScheduleId;
      const priorWorkoutId = priorPush?.garmin_workout_id
        ? String(priorPush.garmin_workout_id)
        : existingGarminWorkoutId;

      const uploaded = await uploadAndScheduleOnGarmin(
        freshToken,
        trainingApiBase,
        scheduledDate,
        trainingGroup,
        workoutPayload,
        priorScheduleId,
        priorWorkoutId,
        syncHash
      );

      await upsertPushedWorkoutRow(admin, user.id, {
        workoutId,
        trainingGroup,
        scheduledDate,
        garminWorkoutId: uploaded.garminWorkoutId,
        garminScheduleId: uploaded.garminScheduleId,
        garminSyncedHash: uploaded.garminSyncedHash,
      });

      return jsonResponse({
        synced: true,
        garminWorkoutId: uploaded.garminWorkoutId,
        garminScheduleId: uploaded.garminScheduleId,
        garminSyncedHash: uploaded.garminSyncedHash,
      });
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    const status =
      err &&
      typeof err === "object" &&
      "status" in err &&
      Number((err as { status?: number }).status)
        ? Number((err as { status?: number }).status)
        : 500;
    console.error("[garmin-bridge] unhandled error", err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Garmin bridge error" },
      status
    );
  }
});

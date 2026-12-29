import type { FitRunLapSplit } from '../engine/garminFitRunDecode';
import {
  compileRunWorkoutToGarminTrainingJson,
  type GarminTrainingWorkoutPayload,
} from '../engine/garminTraining';
import { resolveGroupPrescription } from '../engine/schedule';
import { buildWatchStepsForCathedralWorkout } from '../engine/watchExport';
import type {
  AnyTrainingGroup,
  TrainingBand,
  VdotEntry,
  Workout,
} from '../types/domain';
import { isNativePlatform } from './nativePlatform';
import { getSupabaseClient } from './supabase';

export const GARMIN_OAUTH_STATE_PREFIX = 'tempohq_garmin:';
export const TEMPOHQ_GARMIN_WEB_REDIRECT_URL = 'https://app.tempohq.run/';
export const DEFAULT_GARMIN_TIMEZONE = 'America/Indiana/Indianapolis';

export interface GarminPushedWorkoutState {
  workoutId: string;
  trainingGroup: string;
  scheduledDate: string;
  garminWorkoutId: string;
  garminScheduleId: string | null;
  garminSyncedHash: string | null;
  updatedAt: string;
}

export interface GarminStatus {
  configured: boolean;
  connected: boolean;
  garminUserId: string | null;
  permissions: string[];
  connectedAt: string | null;
  autoSync: boolean;
  timezone: string;
  syncTrainingGroup: string | null;
  pushedWorkouts: GarminPushedWorkoutState[];
}

export interface GarminActivitySummary {
  garmin_activity_id: string;
  activity_type: string;
  name: string;
  start_time_sec: number;
  duration_sec: number;
  distance_meters: number;
  average_hr: number | null;
  max_hr: number | null;
  elevation_gain_meters: number | null;
  laps_json?: FitRunLapSplit[];
  cadence_spm?: number | null;
  calories?: number | null;
  fit_decoded?: boolean;
  raw_summary?: Record<string, unknown>;
}

export interface GarminPushResult {
  synced: boolean;
  garminWorkoutId: string | null;
  garminScheduleId: string | null;
  garminSyncedHash?: string | null;
}

export interface GarminWindowSyncResultItem {
  workoutId: string;
  trainingGroup: string;
  scheduledDate: string;
  garminWorkoutId: string | null;
  garminScheduleId: string | null;
  garminSyncedHash: string | null;
  error?: string;
}

export const DEFAULT_GARMIN_STATUS: GarminStatus = {
  configured: false,
  connected: false,
  garminUserId: null,
  permissions: [],
  connectedAt: null,
  autoSync: true,
  timezone: DEFAULT_GARMIN_TIMEZONE,
  syncTrainingGroup: null,
  pushedWorkouts: [],
};

export function getBrowserTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz?.trim() || DEFAULT_GARMIN_TIMEZONE;
  } catch {
    return DEFAULT_GARMIN_TIMEZONE;
  }
}

export function isGarminOAuthState(state: string | null): boolean {
  return Boolean(state && state.startsWith(GARMIN_OAUTH_STATE_PREFIX));
}

export function buildGarminRedirectUri(
  isNative: boolean,
  origin: string,
  pathname: string
): string {
  if (isNative || !/^https?:\/\//i.test(origin)) {
    return TEMPOHQ_GARMIN_WEB_REDIRECT_URL;
  }
  return `${origin}${pathname}`;
}

function fnv1aHash32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`)
    .join(',')}}`;
}

/**
 * Deterministic key-order-independent content hash shared identically between
 * the browser planner and `garmin-bridge` Edge Function.
 */
export function computeGarminWorkoutSyncHash(
  scheduledDate: string,
  trainingGroup: string,
  payload: GarminTrainingWorkoutPayload
): string {
  const canonical = canonicalJsonStringify({
    scheduledDate,
    trainingGroup,
    workoutName: payload.workoutName,
    description: payload.description ?? '',
    sport: payload.sport,
    segments: payload.segments,
  });
  return `g1_${fnv1aHash32(canonical)}`;
}

function normalizePushedWorkouts(raw: unknown): GarminPushedWorkoutState[] {
  if (!Array.isArray(raw)) return [];
  const out: GarminPushedWorkoutState[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const workoutId = String(obj.workoutId ?? obj.workout_id ?? '').trim();
    const garminWorkoutId = String(
      obj.garminWorkoutId ?? obj.garmin_workout_id ?? ''
    ).trim();
    if (!workoutId || !garminWorkoutId) continue;
    out.push({
      workoutId,
      trainingGroup:
        String(obj.trainingGroup ?? obj.training_group ?? 'Individual').trim() ||
        'Individual',
      scheduledDate: String(obj.scheduledDate ?? obj.scheduled_date ?? '').slice(
        0,
        10
      ),
      garminWorkoutId,
      garminScheduleId:
        obj.garminScheduleId != null
          ? String(obj.garminScheduleId)
          : obj.garmin_schedule_id != null
            ? String(obj.garmin_schedule_id)
            : null,
      garminSyncedHash:
        obj.garminSyncedHash != null
          ? String(obj.garminSyncedHash)
          : obj.garmin_synced_hash != null
            ? String(obj.garmin_synced_hash)
            : null,
      updatedAt: String(obj.updatedAt ?? obj.updated_at ?? ''),
    });
  }
  return out;
}

export function normalizeGarminStatus(raw: unknown): GarminStatus {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GARMIN_STATUS, pushedWorkouts: [] };
  }
  const obj = raw as Record<string, unknown>;
  const permissions = Array.isArray(obj.permissions)
    ? obj.permissions.map(String)
    : [];
  const timezone =
    typeof obj.timezone === 'string' && obj.timezone.trim()
      ? obj.timezone.trim()
      : DEFAULT_GARMIN_TIMEZONE;
  const syncTrainingGroup =
    typeof obj.syncTrainingGroup === 'string' && obj.syncTrainingGroup.trim()
      ? obj.syncTrainingGroup.trim()
      : null;

  return {
    configured: Boolean(obj.configured),
    connected: Boolean(obj.connected),
    garminUserId: obj.garminUserId ? String(obj.garminUserId) : null,
    permissions,
    connectedAt: obj.connectedAt ? String(obj.connectedAt) : null,
    autoSync: typeof obj.autoSync === 'boolean' ? obj.autoSync : true,
    timezone,
    syncTrainingGroup,
    pushedWorkouts: normalizePushedWorkouts(obj.pushedWorkouts),
  };
}

export function buildGarminWorkoutPayloadForTempoWorkout(params: {
  workout: Workout;
  selectedGroup: AnyTrainingGroup;
  vdotEntry: VdotEntry;
  trainingBands?: TrainingBand[];
  teamName?: string;
}): GarminTrainingWorkoutPayload {
  const { workout, selectedGroup, vdotEntry, trainingBands, teamName } = params;
  const nodes = buildWatchStepsForCathedralWorkout(
    workout,
    selectedGroup,
    vdotEntry,
    trainingBands
  );
  const rx = resolveGroupPrescription(
    workout,
    selectedGroup,
    false,
    trainingBands
  );
  const titleCore = rx?.title?.trim() || workout.workoutCategory || 'Run';
  const workoutName = teamName?.trim()
    ? `${teamName.trim()} • ${titleCore}`
    : titleCore;
  const descriptionParts = [rx?.details?.trim(), workout.coachNotes?.trim()].filter(
    (part): part is string => Boolean(part)
  );
  const description =
    descriptionParts.length > 0 ? descriptionParts.join(' — ') : undefined;

  return compileRunWorkoutToGarminTrainingJson(
    workoutName,
    description,
    nodes,
    'TempoHQ'
  );
}

async function extractEdgeFunctionErrorMessage(error: unknown): Promise<string> {
  if (error && typeof error === 'object') {
    const context = (
      error as {
        context?: { json?: () => Promise<unknown> };
      }
    ).context;
    if (context && typeof context.json === 'function') {
      try {
        const body = await context.json();
        if (body && typeof body === 'object' && 'error' in body && body.error) {
          return String((body as { error: unknown }).error);
        }
      } catch {
        // Fall through to generic message
      }
    }
    if ('message' in error && (error as { message?: unknown }).message) {
      return String((error as { message: unknown }).message);
    }
  }
  return 'Garmin bridge request failed';
}

async function invokeGarminBridge<T>(body: Record<string, unknown>): Promise<T> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data: sessionData } = await sb.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Sign in to your TempoHQ account first to connect Garmin Connect.');
  }

  const { data, error } = await sb.functions.invoke('garmin-bridge', {
    body,
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (error) {
    throw new Error(await extractEdgeFunctionErrorMessage(error));
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}

export async function fetchGarminStatus(): Promise<GarminStatus> {
  try {
    const raw = await invokeGarminBridge<unknown>({ action: 'get_status' });
    return normalizeGarminStatus(raw);
  } catch {
    return { ...DEFAULT_GARMIN_STATUS, pushedWorkouts: [] };
  }
}

export async function updateGarminPreferences(prefs: {
  autoSync?: boolean;
  timezone?: string;
  syncTrainingGroup?: string | null;
}): Promise<GarminStatus> {
  const raw = await invokeGarminBridge<unknown>({
    action: 'set_preferences',
    ...prefs,
  });
  return normalizeGarminStatus(raw);
}

export async function getGarminAuthorizeUrl(
  redirectUri?: string
): Promise<string> {
  const resolvedRedirectUri =
    redirectUri ??
    (typeof window !== 'undefined'
      ? buildGarminRedirectUri(
          isNativePlatform(),
          window.location.origin,
          window.location.pathname
        )
      : TEMPOHQ_GARMIN_WEB_REDIRECT_URL);

  const res = await invokeGarminBridge<{ url: string }>({
    action: 'get_authorize_url',
    redirectUri: resolvedRedirectUri,
  });
  return res.url;
}

export async function exchangeGarminCode(
  code: string,
  state: string,
  timezone?: string
): Promise<GarminStatus> {
  const raw = await invokeGarminBridge<unknown>({
    action: 'exchange_code',
    code,
    state,
    timezone: timezone ?? getBrowserTimeZone(),
  });
  return normalizeGarminStatus(raw);
}

export async function disconnectGarmin(): Promise<GarminStatus> {
  const raw = await invokeGarminBridge<unknown>({ action: 'disconnect' });
  return normalizeGarminStatus(raw);
}

export async function fetchRecentGarminRuns(
  days = 30
): Promise<GarminActivitySummary[]> {
  const res = await invokeGarminBridge<{ runs?: GarminActivitySummary[] }>({
    action: 'get_recent_runs',
    days,
  });
  return Array.isArray(res?.runs) ? res.runs : [];
}

export async function pushTempoWorkoutToGarmin(params: {
  workout: Workout;
  selectedGroup: AnyTrainingGroup;
  vdotEntry: VdotEntry;
  trainingBands?: TrainingBand[];
  teamName?: string;
  existingGarminScheduleId?: string | null;
  existingGarminWorkoutId?: string | null;
}): Promise<GarminPushResult> {
  const workoutPayload = buildGarminWorkoutPayloadForTempoWorkout(params);
  if (workoutPayload.segments[0].steps.length === 0) {
    throw new Error(
      'This workout has no runnable watch steps to push to Garmin Connect.'
    );
  }
  const trainingGroup = String(params.selectedGroup);
  const syncHash = computeGarminWorkoutSyncHash(
    params.workout.workoutDate,
    trainingGroup,
    workoutPayload
  );

  return invokeGarminBridge<GarminPushResult>({
    action: 'push_workout',
    workoutId: params.workout.id,
    trainingGroup,
    scheduledDate: params.workout.workoutDate,
    workoutPayload,
    syncHash,
    existingGarminScheduleId: params.existingGarminScheduleId ?? null,
    existingGarminWorkoutId: params.existingGarminWorkoutId ?? null,
  });
}

export async function unscheduleGarminWorkout(params: {
  workoutId: string;
  trainingGroup: string;
  garminScheduleId?: string | null;
  garminWorkoutId?: string | null;
}): Promise<{ unscheduled: boolean }> {
  return invokeGarminBridge<{ unscheduled: boolean }>({
    action: 'unschedule_workout',
    workoutId: params.workoutId,
    trainingGroup: params.trainingGroup,
    garminScheduleId: params.garminScheduleId ?? null,
    garminWorkoutId: params.garminWorkoutId ?? null,
  });
}

export async function syncGarminWindowBatch(params: {
  items: Array<{
    workoutId: string;
    trainingGroup: string;
    scheduledDate: string;
    workoutPayload: GarminTrainingWorkoutPayload;
    syncHash: string;
    existingGarminScheduleId: string | null;
    existingGarminWorkoutId: string | null;
  }>;
  unschedules: Array<{
    workoutId: string;
    trainingGroup: string;
    garminScheduleId: string | null;
    garminWorkoutId: string | null;
  }>;
  timezone?: string;
}): Promise<{
  synced: boolean;
  rateLimited?: boolean;
  retryAfterSec?: number;
  results: GarminWindowSyncResultItem[];
  unscheduledKeys: string[];
}> {
  return invokeGarminBridge<{
    synced: boolean;
    rateLimited?: boolean;
    retryAfterSec?: number;
    results: GarminWindowSyncResultItem[];
    unscheduledKeys: string[];
  }>({
    action: 'sync_window',
    items: params.items,
    unschedules: params.unschedules,
    timezone: params.timezone ?? getBrowserTimeZone(),
  });
}

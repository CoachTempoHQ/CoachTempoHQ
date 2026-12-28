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
export const TEMPOHQ_GARMIN_WEB_REDIRECT_URL =
  'https://coachtempohq.github.io/CoachTempoHQ/';

export interface GarminStatus {
  configured: boolean;
  connected: boolean;
  garminUserId: string | null;
  permissions: string[];
  connectedAt: string | null;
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
}

export interface GarminPushResult {
  synced: boolean;
  garminWorkoutId: string | null;
  garminScheduleId: string | null;
}

export const DEFAULT_GARMIN_STATUS: GarminStatus = {
  configured: false,
  connected: false,
  garminUserId: null,
  permissions: [],
  connectedAt: null,
};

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

export function normalizeGarminStatus(raw: unknown): GarminStatus {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GARMIN_STATUS };
  }
  const obj = raw as Record<string, unknown>;
  const permissions = Array.isArray(obj.permissions)
    ? obj.permissions.map(String)
    : [];
  return {
    configured: Boolean(obj.configured),
    connected: Boolean(obj.connected),
    garminUserId: obj.garminUserId ? String(obj.garminUserId) : null,
    permissions,
    connectedAt: obj.connectedAt ? String(obj.connectedAt) : null,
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
    return { ...DEFAULT_GARMIN_STATUS };
  }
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
  state: string
): Promise<GarminStatus> {
  const raw = await invokeGarminBridge<unknown>({
    action: 'exchange_code',
    code,
    state,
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
}): Promise<GarminPushResult> {
  const workoutPayload = buildGarminWorkoutPayloadForTempoWorkout(params);
  if (workoutPayload.segments[0].steps.length === 0) {
    throw new Error(
      'This workout has no runnable watch steps to push to Garmin Connect.'
    );
  }

  return invokeGarminBridge<GarminPushResult>({
    action: 'push_workout',
    workoutId: params.workout.id,
    trainingGroup: String(params.selectedGroup),
    scheduledDate: params.workout.workoutDate,
    workoutPayload,
  });
}

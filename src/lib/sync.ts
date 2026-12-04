import { DEFAULT_ROUTINES } from '../data/routines';
import { VDOT_TABLE } from '../data/vdotTable';
import type {
  AnyTrainingGroup,
  AppDataset,
  Athlete,
  Coach,
  CompletionStatus,
  EventRsvp,
  GroupPrescription,
  InjuryFlag,
  PaceZone,
  PostseasonGroup,
  RaceResult,
  Routine,
  Season,
  TeamEvent,
  TrainingGroup,
  UserProfile,
  VdotEntry,
  Workout,
  WorkoutCategory,
  WorkoutLog,
} from '../types/domain';
import {
  loadCachedBundle,
  loadSyncQueue,
  saveCachedBundle,
  saveLastSyncedAt,
  saveSyncQueue,
  type SyncOp,
} from './storage';
import { getSupabaseClient } from './supabase';

export type SyncStatus = 'offline' | 'signed_out' | 'syncing' | 'synced' | 'error';

export function makeDailyLogId(athleteId: string, logDate: string): string {
  return `log-${athleteId}-${logDate}`;
}

export function enqueueSyncOp(op: Omit<SyncOp, 'id' | 'enqueuedAt'>): SyncOp[] {
  const queue = loadSyncQueue();
  const nextOp = {
    ...op,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    enqueuedAt: new Date().toISOString(),
  } as SyncOp;

  let filtered = queue.filter((existing) => {
    if (existing.type === 'upsert_workout_log' && nextOp.type === 'upsert_workout_log') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'delete_workout_log' && nextOp.type === 'delete_workout_log') {
      return existing.payload.logId !== nextOp.payload.logId;
    }
    if (existing.type === 'upsert_user_preferences' && nextOp.type === 'upsert_user_preferences') {
      return false;
    }
    return true;
  });

  if (nextOp.type === 'delete_workout_log') {
    filtered = filtered.filter(
      (item) =>
        !(item.type === 'upsert_workout_log' && item.payload.id === nextOp.payload.logId)
    );
  } else if (nextOp.type === 'upsert_workout_log') {
    filtered = filtered.filter(
      (item) =>
        !(item.type === 'delete_workout_log' && item.payload.logId === nextOp.payload.id)
    );
  }

  filtered.push(nextOp);
  saveSyncQueue(filtered);
  return filtered;
}

async function applyOpToCloud(op: SyncOp): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');

  if (op.type === 'upsert_workout_log') {
    const l = op.payload;
    const { error } = await sb.from('workout_logs').upsert({
      id: l.id,
      log_date: l.logDate,
      season_id: l.seasonId,
      workout_id: l.workoutId,
      athlete_id: l.athleteId,
      training_group: l.trainingGroup,
      completion_status: l.completionStatus,
      actual_minutes: l.actualMinutes,
      actual_miles: l.actualMiles,
      rpe: l.rpe,
      feel_rating: l.feelRating,
      splits_hit: l.splitsHit,
      routines_completed: l.routinesCompleted,
      injury_flag: l.injuryFlag,
      injury_body_parts: l.injuryBodyParts,
      notes: l.notes,
      source: l.source,
      external_activity_id: l.externalActivityId,
      check_in_pending: l.checkInPending,
      updated_at: l.updatedAt,
    });
    if (error) throw error;
    return;
  }

  if (op.type === 'delete_workout_log') {
    const { error } = await sb.from('workout_logs').delete().eq('id', op.payload.logId);
    if (error) throw error;
    return;
  }

  if (op.type === 'upsert_user_preferences') {
    const p = op.payload;
    const { error } = await sb
      .from('user_profiles')
      .update({
        theme: p.theme,
        preferred_vdot_mode: p.preferredVdotMode,
        custom_vdot: p.customVdot,
      })
      .eq('user_id', p.userId);
    if (error) throw error;
    return;
  }

  if (op.type === 'acknowledge_injuries') {
    const { error } = await sb.rpc('acknowledge_injury_alerts', {
      p_log_ids: op.payload.logIds,
    });
    if (error) throw error;
  }
}

export async function flushSyncQueue(): Promise<{
  flushed: number;
  remaining: number;
  error: string | null;
}> {
  const queue = loadSyncQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0, error: null };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { flushed: 0, remaining: queue.length, error: null };
  }

  let flushed = 0;
  for (let i = 0; i < queue.length; i++) {
    try {
      await applyOpToCloud(queue[i]);
      flushed++;
    } catch (err) {
      const remaining = queue.slice(i);
      saveSyncQueue(remaining);
      return {
        flushed,
        remaining: remaining.length,
        error: err instanceof Error ? err.message : 'Cloud sync failed',
      };
    }
  }

  saveSyncQueue([]);
  saveLastSyncedAt(new Date().toISOString());
  return { flushed, remaining: 0, error: null };
}

export async function pullCloudDataset(userId: string): Promise<{
  dataset: AppDataset;
  userProfile: UserProfile | null;
}> {
  const sb = getSupabaseClient();
  if (!sb) {
    const cached = loadCachedBundle();
    if (cached) return { dataset: cached.dataset, userProfile: cached.userProfile };
    throw new Error('Supabase not configured');
  }

  await flushSyncQueue();

  const [
    profileRes,
    seasonsRes,
    coachesRes,
    athletesRes,
    vdotRes,
    routinesRes,
    workoutsRes,
    resultsRes,
    logsRes,
    eventsRes,
    rsvpsRes,
  ] = await Promise.all([
    sb.from('user_profiles').select('*').eq('user_id', userId).maybeSingle(),
    sb.from('seasons').select('*').order('start_date', { ascending: false }),
    sb.from('coaches').select('*').eq('is_active', true),
    sb.from('athletes').select('*').order('last_name', { ascending: true }),
    sb.from('vdot_table').select('*').order('vdot', { ascending: false }),
    sb.from('routines').select('*').order('sort_order', { ascending: true }),
    sb.from('workouts').select('*').order('workout_date', { ascending: true }),
    sb.from('results').select('*').order('race_date', { ascending: false }),
    sb.from('workout_logs').select('*').order('log_date', { ascending: false }),
    sb.from('events').select('*').order('event_date', { ascending: true }),
    sb.from('event_rsvps').select('*'),
  ]);

  if (profileRes.error) throw profileRes.error;
  if (seasonsRes.error) throw seasonsRes.error;
  if (coachesRes.error) throw coachesRes.error;
  if (athletesRes.error) throw athletesRes.error;
  if (vdotRes.error) throw vdotRes.error;
  if (routinesRes.error) throw routinesRes.error;
  if (workoutsRes.error) throw workoutsRes.error;
  if (resultsRes.error) throw resultsRes.error;
  if (logsRes.error) throw logsRes.error;
  if (eventsRes.error) throw eventsRes.error;
  if (rsvpsRes.error) throw rsvpsRes.error;

  const pRow = profileRes.data;
  const userProfile: UserProfile | null = pRow
    ? {
        userId: pRow.user_id,
        email: pRow.email,
        role: pRow.role,
        athleteId: pRow.athlete_id ?? null,
        coachId: pRow.coach_id ?? null,
        displayName: pRow.display_name ?? '',
        theme: pRow.theme === 'dark' ? 'dark' : 'light',
        preferredVdotMode: pRow.preferred_vdot_mode ?? 'recent',
        customVdot: pRow.custom_vdot != null ? Number(pRow.custom_vdot) : null,
      }
    : null;

  const seasons: Season[] = (seasonsRes.data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    sport: r.sport,
    startDate: String(r.start_date).slice(0, 10),
    endDate: String(r.end_date).slice(0, 10),
    stateMeetDate: r.state_meet_date ? String(r.state_meet_date).slice(0, 10) : null,
    preseasonStart: r.preseason_start ? String(r.preseason_start).slice(0, 10) : null,
    inSeasonStart: r.in_season_start ? String(r.in_season_start).slice(0, 10) : null,
    compStartDate: r.comp_start_date ? String(r.comp_start_date).slice(0, 10) : null,
    postseasonStart: r.postseason_start ? String(r.postseason_start).slice(0, 10) : null,
    finishDate: r.finish_date ? String(r.finish_date).slice(0, 10) : null,
    isActive: Boolean(r.is_active),
  }));

  const coaches: Coach[] = (coachesRes.data ?? []).map((r) => ({
    id: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    displayName: r.display_name,
    email: r.email,
    roleTitle: r.role_title,
    isActive: Boolean(r.is_active),
  }));

  const athletes: Athlete[] = (athletesRes.data ?? []).map((r) => ({
    id: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    displayName: r.display_name,
    aliases: Array.isArray(r.aliases) ? r.aliases : [],
    gradYear: r.grad_year != null ? Number(r.grad_year) : null,
    gender: (r.gender as 'F' | 'M' | 'X') ?? 'X',
    trainingGroup: (r.training_group as TrainingGroup) ?? 'Blue',
    postseasonGroup: (r.postseason_group as PostseasonGroup | null) ?? null,
    manualVdot: r.manual_vdot != null ? Number(r.manual_vdot) : null,
    isActive: Boolean(r.is_active),
  }));

  const vdotTable: VdotEntry[] =
    (vdotRes.data ?? []).length > 0
      ? (vdotRes.data ?? []).map((r) => ({
          vdot: Number(r.vdot),
          easyLowSec: Number(r.easy_low_sec),
          easyHighSec: Number(r.easy_high_sec),
          tempoLowSec: Number(r.tempo_low_sec),
          tempo25Sec: Number(r.tempo_25_sec),
          tempo30Sec: Number(r.tempo_30_sec),
          tempo45Sec: Number(r.tempo_45_sec),
          tempoHighSec: Number(r.tempo_high_sec),
          pace5kMileSec: Number(r.pace_5k_mile_sec),
          pace5k1kSec: Number(r.pace_5k_1k_sec),
          vvo2MileSec: Number(r.vvo2_mile_sec),
          vvo21kSec: Number(r.vvo2_1k_sec),
          pace3200mSec: Number(r.pace_3200m_sec),
          pace1600mSec: Number(r.pace_1600m_sec),
          pace800mSec: Number(r.pace_800m_sec),
          race5kSec: Number(r.race_5k_sec),
          race3200mSec: Number(r.race_3200m_sec),
          race1600mSec: Number(r.race_1600m_sec),
          race800mSec: Number(r.race_800m_sec),
        }))
      : VDOT_TABLE;

  const routines: Routine[] =
    (routinesRes.data ?? []).length > 0
      ? (routinesRes.data ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          category: r.category,
          description: r.description ?? '',
          exercises: Array.isArray(r.exercises) ? r.exercises : [],
          sortOrder: Number(r.sort_order ?? 0),
        }))
      : DEFAULT_ROUTINES;

  const workouts: Workout[] = (workoutsRes.data ?? []).map((r) => ({
    id: r.id,
    workoutDate: String(r.workout_date).slice(0, 10),
    seasonId: r.season_id,
    weekNum: Number(r.week_num),
    phase: r.phase ?? 'In Season',
    practiceTime: r.practice_time ?? '',
    location: r.location ?? '',
    isOyo: Boolean(r.is_oyo),
    workoutCategory: (r.workout_category as WorkoutCategory) ?? 'Easy / Base Run',
    primaryPaceZone: (r.primary_pace_zone as PaceZone) ?? 'Easy',
    repDistanceM: r.rep_distance_m != null ? Number(r.rep_distance_m) : null,
    groupPrescriptions: (r.group_prescriptions ?? {}) as Partial<
      Record<AnyTrainingGroup, GroupPrescription>
    >,
    structuredSteps: Array.isArray(r.structured_steps) ? r.structured_steps : [],
    stridesRx: r.strides_rx ?? '',
    routines: Array.isArray(r.routines) ? r.routines : [],
    customAthletePaces: (r.custom_athlete_paces ?? {}) as Record<string, string>,
    coachNotes: r.coach_notes ?? '',
  }));

  const results: RaceResult[] = (resultsRes.data ?? []).map((r) => ({
    id: r.id,
    raceDate: String(r.race_date).slice(0, 10),
    seasonId: r.season_id,
    meetName: r.meet_name,
    distance: r.distance,
    athleteId: r.athlete_id,
    formattedTime: r.formatted_time,
    timeSeconds: Number(r.time_seconds),
    calculatedVdot: Number(r.calculated_vdot),
    teamPlace: r.team_place != null ? Number(r.team_place) : null,
    isPr: Boolean(r.is_pr),
    isSb: Boolean(r.is_sb),
    countForVdot: Boolean(r.count_for_vdot),
    notes: r.notes ?? '',
  }));

  const workoutLogs: WorkoutLog[] = (logsRes.data ?? []).map((r) => ({
    id: r.id,
    logDate: String(r.log_date).slice(0, 10),
    seasonId: r.season_id,
    workoutId: r.workout_id ?? null,
    athleteId: r.athlete_id,
    trainingGroup: r.training_group ?? 'Blue',
    completionStatus: (r.completion_status as CompletionStatus) ?? 'Completed',
    actualMinutes: r.actual_minutes != null ? Number(r.actual_minutes) : null,
    actualMiles: r.actual_miles != null ? Number(r.actual_miles) : null,
    rpe: r.rpe != null ? Number(r.rpe) : null,
    feelRating: r.feel_rating != null ? Number(r.feel_rating) : null,
    splitsHit: r.splits_hit ?? '',
    routinesCompleted: Array.isArray(r.routines_completed) ? r.routines_completed : [],
    injuryFlag: (r.injury_flag as InjuryFlag) ?? 'None',
    injuryBodyParts: Array.isArray(r.injury_body_parts) ? r.injury_body_parts : [],
    injuryAcknowledgedAt: r.injury_acknowledged_at ?? null,
    injuryAcknowledgedBy: r.injury_acknowledged_by ?? null,
    notes: r.notes ?? '',
    source: r.source ?? 'manual',
    externalActivityId: r.external_activity_id ?? null,
    checkInPending: Boolean(r.check_in_pending),
    updatedAt: r.updated_at,
  }));

  const events: TeamEvent[] = (eventsRes.data ?? []).map((r) => ({
    id: r.id,
    seasonId: r.season_id,
    eventDate: String(r.event_date).slice(0, 10),
    eventType: r.event_type,
    title: r.title,
    location: r.location ?? '',
    busTime: r.bus_time ?? '',
    raceSchedule: r.race_schedule ?? '',
    isIndoor: Boolean(r.is_indoor),
    eventsOffered: Array.isArray(r.events_offered) ? r.events_offered : [],
    notes: r.notes ?? '',
  }));

  const eventRsvps: EventRsvp[] = (rsvpsRes.data ?? []).map((r) => ({
    id: r.id,
    eventId: r.event_id,
    athleteId: r.athlete_id,
    rsvpStatus: r.rsvp_status,
    transportMode: r.transport_mode ?? '',
    registeredEvents: Array.isArray(r.registered_events) ? r.registered_events : [],
    guestCount: Number(r.guest_count ?? 0),
    notes: r.notes ?? '',
    updatedAt: r.updated_at,
  }));

  const dataset: AppDataset = {
    seasons,
    coaches,
    athletes,
    vdotTable,
    routines,
    workouts,
    results,
    workoutLogs,
    events,
    eventRsvps,
  };

  saveCachedBundle({ dataset, userProfile, savedAt: new Date().toISOString() });
  saveLastSyncedAt(new Date().toISOString());

  return { dataset, userProfile };
}

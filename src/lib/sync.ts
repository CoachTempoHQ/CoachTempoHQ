import { DEFAULT_ROUTINES } from '../data/routines';
import { VDOT_TABLE } from '../data/vdotTable';
import {
  resolveTransportPolicy,
  sanitizeEventAdditionalInfo,
  sanitizeEventTimeline,
} from '../engine/meets';
import { sanitizeAthletePaceOverrides } from '../engine/vdot';
import { normalizeStructuredSteps } from '../types/running';
import { normalizeDisciplineDetailsMap, normalizeWorkoutCategory } from './disciplines';
import type {
  AnnouncementPriority,
  AnnouncementRead,
  AnyTrainingGroup,
  AppDataset,
  Athlete,
  BillingInterval,
  BillingPlanTier,
  BillingStatus,
  Coach,
  CompletionStatus,
  DisciplineDayDetails,
  DisciplineId,
  DomainJoinEligibility,
  EventRsvp,
  GroupPrescription,
  InjuryFlag,
  InviteSignInHint,
  JoinRequestStatus,
  PaceZone,
  PlanTemplate,
  PlanTemplateDay,
  PostseasonGroup,
  PracticeFlowBlock,
  ProgramMemberProfile,
  ProgramSubscription,
  RaceResult,
  RosterJoinRequest,
  Routine,
  Season,
  TeamAnnouncement,
  TeamEvent,
  TeamInviteCode,
  TeamSettings,
  TrainingGroup,
  UserProfile,
  VdotEntry,
  WeatherLocationPreference,
  Workout,
  WorkoutLog,
} from '../types/domain';
import {
  loadCachedBundle,
  loadSyncQueue,
  loadTeamSettings,
  saveCachedBundle,
  saveLastSyncedAt,
  saveSyncQueue,
  saveTeamSettings,
  type SyncOp,
} from './storage';
import { sanitizeTeamSettings } from './teamSettings';
import { getSupabaseClient } from './supabase';
import { sanitizeWeatherLocation } from './weather';

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    ((msg.includes('does not exist') || msg.includes('could not find')) &&
      (msg.includes('team_settings') ||
        msg.includes('announcements') ||
        msg.includes('announcement_reads') ||
        msg.includes('roster_join_requests') ||
        msg.includes('program_subscriptions')))
  );
}

function isMissingColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') &&
      (msg.includes('does not exist') || msg.includes('could not find')))
  );
}

export type SyncStatus = 'offline' | 'signed_out' | 'syncing' | 'synced' | 'error';

export function formatSyncError(err: unknown, fallback = 'Cloud sync failed'): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const obj = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
    const code = typeof obj.code === 'string' && obj.code.trim() ? `[${obj.code.trim()}] ` : '';
    const msg = typeof obj.message === 'string' && obj.message.trim() ? obj.message.trim() : '';
    const details =
      typeof obj.details === 'string' && obj.details.trim() ? ` (${obj.details.trim()})` : '';
    if (msg) return `${code}${msg}${details}`;
    const hint = typeof obj.hint === 'string' && obj.hint.trim() ? obj.hint.trim() : '';
    if (hint) return `${code}${hint}`;
  }
  return fallback;
}

function isNetworkLikeError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = formatSyncError(err, '').toLowerCase();
  return (
    err instanceof TypeError ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('network request failed')
  );
}

function sanitizeAthleteForCloud(a: Athlete): Athlete {
  const validVdot =
    a.manualVdot != null && Number.isFinite(a.manualVdot)
      ? (() => {
          const rounded = Math.round(a.manualVdot);
          return rounded >= 30 && rounded <= 85 ? rounded : null;
        })()
      : null;
  const validGrad =
    a.gradYear != null && Number.isFinite(a.gradYear) ? Math.round(a.gradYear) : null;
  return {
    ...a,
    manualVdot: validVdot,
    gradYear: validGrad,
    ...(a.customPaceOverrides !== undefined
      ? { customPaceOverrides: sanitizeAthletePaceOverrides(a.customPaceOverrides) }
      : {}),
  };
}

function getEntityKeyForOp(op: SyncOp): string | null {
  switch (op.type) {
    case 'upsert_athlete':
    case 'update_athlete':
      return `athlete:${op.payload.id}`;
    case 'delete_athlete':
      return `athlete:${op.payload.athleteId}`;
    case 'upsert_workout':
      return `workout:${op.payload.id}`;
    case 'upsert_event':
      return `event:${op.payload.id}`;
    case 'upsert_event_rsvp':
      return `rsvp:${op.payload.eventId}:${op.payload.athleteId}`;
    case 'upsert_workout_log':
      return `log:${op.payload.id}`;
    case 'delete_workout_log':
    case 'save_coach_feedback':
      return `log:${op.payload.logId}`;
    case 'upsert_season':
      return `season:${op.payload.id}`;
    case 'upsert_invite_code':
      return `invite:${op.payload.code}`;
    case 'upsert_plan_template':
      return `template:${op.payload.id}`;
    case 'upsert_team_settings':
      return `settings:${op.payload.programId ?? 'cathedral'}`;
    case 'upsert_user_preferences':
      return `prefs:${op.payload.userId}`;
    case 'upsert_announcement':
      return `announcement:${op.payload.id}`;
    case 'delete_announcement':
      return `announcement:${op.payload.announcementId}`;
    case 'upsert_announcement_read':
      return `announcement_read:${op.payload.announcementId}:${op.payload.userId}`;
    case 'upsert_coach':
      return `coach:${op.payload.id}`;
    default:
      return null;
  }
}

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

  if (nextOp.type === 'update_athlete') {
    const existingUpsertIdx = queue.findIndex(
      (existing) =>
        existing.type === 'upsert_athlete' && existing.payload.id === nextOp.payload.id
    );
    if (existingUpsertIdx !== -1) {
      const existingUpsert = queue[existingUpsertIdx] as Extract<SyncOp, { type: 'upsert_athlete' }>;
      const mergedQueue = queue.map((item, idx) =>
        idx === existingUpsertIdx
          ? {
              ...existingUpsert,
              enqueuedAt: nextOp.enqueuedAt,
              payload: { ...existingUpsert.payload, ...nextOp.payload },
            }
          : item
      );
      saveSyncQueue(mergedQueue);
      return mergedQueue;
    }
  }

  let filtered = queue.filter((existing) => {
    if (existing.type === 'upsert_workout_log' && nextOp.type === 'upsert_workout_log') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'delete_workout_log' && nextOp.type === 'delete_workout_log') {
      return existing.payload.logId !== nextOp.payload.logId;
    }
    if (existing.type === 'save_coach_feedback' && nextOp.type === 'save_coach_feedback') {
      return existing.payload.logId !== nextOp.payload.logId;
    }
    if (existing.type === 'upsert_user_preferences' && nextOp.type === 'upsert_user_preferences') {
      return false;
    }
    if (existing.type === 'upsert_workout' && nextOp.type === 'upsert_workout') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'upsert_event' && nextOp.type === 'upsert_event') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'upsert_event_rsvp' && nextOp.type === 'upsert_event_rsvp') {
      return (
        existing.payload.eventId !== nextOp.payload.eventId ||
        existing.payload.athleteId !== nextOp.payload.athleteId
      );
    }
    if (existing.type === 'update_athlete' && nextOp.type === 'update_athlete') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'upsert_athlete' && nextOp.type === 'upsert_athlete') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'delete_athlete' && nextOp.type === 'delete_athlete') {
      return existing.payload.athleteId !== nextOp.payload.athleteId;
    }
    if (existing.type === 'upsert_season' && nextOp.type === 'upsert_season') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'upsert_plan_template' && nextOp.type === 'upsert_plan_template') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'upsert_invite_code' && nextOp.type === 'upsert_invite_code') {
      return existing.payload.code !== nextOp.payload.code;
    }
    if (existing.type === 'upsert_team_settings' && nextOp.type === 'upsert_team_settings') {
      return false;
    }
    if (existing.type === 'upsert_announcement' && nextOp.type === 'upsert_announcement') {
      return existing.payload.id !== nextOp.payload.id;
    }
    if (existing.type === 'delete_announcement' && nextOp.type === 'delete_announcement') {
      return existing.payload.announcementId !== nextOp.payload.announcementId;
    }
    if (existing.type === 'upsert_announcement_read' && nextOp.type === 'upsert_announcement_read') {
      return (
        existing.payload.announcementId !== nextOp.payload.announcementId ||
        existing.payload.userId !== nextOp.payload.userId
      );
    }
    if (existing.type === 'upsert_coach' && nextOp.type === 'upsert_coach') {
      return existing.payload.id !== nextOp.payload.id;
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
  } else if (nextOp.type === 'delete_announcement') {
    filtered = filtered.filter(
      (item) =>
        !(item.type === 'upsert_announcement' && item.payload.id === nextOp.payload.announcementId)
    );
  } else if (nextOp.type === 'upsert_announcement') {
    filtered = filtered.filter(
      (item) =>
        !(item.type === 'delete_announcement' && item.payload.announcementId === nextOp.payload.id)
    );
  } else if (nextOp.type === 'delete_athlete') {
    const aid = nextOp.payload.athleteId;
    filtered = filtered.filter((item) => {
      if (
        (item.type === 'upsert_athlete' || item.type === 'update_athlete') &&
        item.payload.id === aid
      ) {
        return false;
      }
      if (item.type === 'upsert_workout' && item.payload.athleteId === aid) return false;
      if (item.type === 'upsert_workout_log' && item.payload.athleteId === aid) return false;
      if (item.type === 'upsert_event_rsvp' && item.payload.athleteId === aid) return false;
      return true;
    });
  } else if (nextOp.type === 'upsert_athlete') {
    filtered = filtered.filter(
      (item) =>
        !(item.type === 'delete_athlete' && item.payload.athleteId === nextOp.payload.id)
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
    const baseLog = {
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
      ...(l.programId ? { program_id: l.programId } : {}),
    };
    const fullLog = {
      ...baseLog,
      actual_meters: l.actualMeters ?? null,
      high_intensity_meters: l.highIntensityMeters ?? null,
      ...(l.coachFeedback !== undefined ? { coach_feedback: l.coachFeedback } : {}),
      ...(l.coachFeedbackAt !== undefined ? { coach_feedback_at: l.coachFeedbackAt } : {}),
    };
    const { error } = await sb
      .from('workout_logs')
      .upsert(fullLog, { onConflict: 'id' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb
          .from('workout_logs')
          .upsert(baseLog, { onConflict: 'id' });
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'save_coach_feedback') {
    const { logId, coachFeedback, coachFeedbackAt } = op.payload;
    const { error } = await sb
      .from('workout_logs')
      .update({
        coach_feedback: coachFeedback,
        coach_feedback_at: coachFeedbackAt,
      })
      .eq('id', logId);
    if (error && !isMissingColumnError(error)) {
      throw error;
    }
    return;
  }

  if (op.type === 'delete_workout_log') {
    const { error } = await sb.from('workout_logs').delete().eq('id', op.payload.logId);
    if (error) throw error;
    return;
  }

  if (op.type === 'upsert_user_preferences') {
    const p = op.payload;
    const basePrefs = {
      theme: p.theme,
      preferred_vdot_mode: p.preferredVdotMode,
      custom_vdot: p.customVdot,
    };
    const fullPrefs =
      p.weatherOverride !== undefined
        ? { ...basePrefs, weather_override: p.weatherOverride }
        : basePrefs;
    const { error } = await sb
      .from('user_profiles')
      .update(fullPrefs)
      .eq('user_id', p.userId);
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb
          .from('user_profiles')
          .update(basePrefs)
          .eq('user_id', p.userId);
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'acknowledge_injuries') {
    const { error } = await sb.rpc('acknowledge_injury_alerts', {
      p_log_ids: op.payload.logIds,
    });
    if (error) throw error;
    return;
  }

  if (op.type === 'upsert_workout') {
    const w = op.payload;
    const baseRow = {
      id: w.id,
      workout_date: w.workoutDate,
      season_id: w.seasonId,
      week_num: w.weekNum,
      phase: w.phase,
      practice_time: w.practiceTime,
      location: w.location,
      is_oyo: w.isOyo,
      workout_category: w.workoutCategory,
      primary_pace_zone: w.primaryPaceZone,
      rep_distance_m: w.repDistanceM,
      group_prescriptions: w.groupPrescriptions,
      structured_steps: w.structuredSteps,
      strides_rx: w.stridesRx,
      routines: w.routines,
      custom_athlete_paces: w.customAthletePaces,
      coach_notes: w.coachNotes,
      athlete_id: w.athleteId ?? null,
      ...(w.programId ? { program_id: w.programId } : {}),
    };
    const extendedRow = {
      ...baseRow,
      practice_flow: w.practiceFlow ?? null,
      discipline_details: w.disciplineDetails ?? {},
    };

    const { error } = await sb.from('workouts').upsert(extendedRow, { onConflict: 'id' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb
          .from('workouts')
          .upsert(baseRow, { onConflict: 'id' });
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'upsert_event') {
    const e = op.payload;
    const baseEventRow = {
      id: e.id,
      season_id: e.seasonId,
      event_date: e.eventDate,
      event_type: e.eventType,
      title: e.title,
      location: e.location,
      bus_time: e.busTime,
      race_schedule: e.raceSchedule,
      is_indoor: e.isIndoor,
      events_offered: e.eventsOffered,
      relay_rosters: e.relayRosters ?? {},
      notes: e.notes,
      athlete_id: e.athleteId ?? null,
      race_distance: e.raceDistance ?? '',
      goal_time: e.goalTime ?? '',
      meet_type: e.meetType ?? null,
      ...(e.programId ? { program_id: e.programId } : {}),
    };
    const fullEventRow = {
      ...baseEventRow,
      event_category: e.eventCategory ?? '',
      start_time: e.startTime ?? '',
      end_time: e.endTime ?? '',
      include_parents: Boolean(e.includeParents),
      rsvp_enabled: e.rsvpEnabled !== false,
      rsvp_deadline: e.rsvpDeadline || null,
      transport_policy: e.transportPolicy ?? (e.eventType === 'Meet' ? 'bus_optional' : 'none'),
      transport_details: e.transportDetails ?? '',
      timeline: sanitizeEventTimeline(e.timeline),
      additional_info: sanitizeEventAdditionalInfo(e.additionalInfo),
    };
    const { error } = await sb.from('events').upsert(fullEventRow, { onConflict: 'id' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb
          .from('events')
          .upsert(baseEventRow, { onConflict: 'id' });
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'upsert_event_rsvp') {
    const r = op.payload;
    const { error } = await sb.from('event_rsvps').upsert(
      {
        id: r.id,
        event_id: r.eventId,
        athlete_id: r.athleteId,
        rsvp_status: r.rsvpStatus,
        transport_mode: r.transportMode,
        registered_events: r.registeredEvents,
        guest_count: r.guestCount,
        notes: r.notes,
        updated_at: r.updatedAt,
      },
      { onConflict: 'event_id,athlete_id' }
    );
    if (error) throw error;
    return;
  }

  if (op.type === 'upsert_results_batch') {
    if (op.payload.length === 0) return;
    const baseRows = op.payload.map((r) => ({
      id: r.id,
      race_date: r.raceDate,
      season_id: r.seasonId,
      meet_name: r.meetName,
      distance: r.distance,
      athlete_id: r.athleteId,
      formatted_time: r.formattedTime,
      time_seconds: r.timeSeconds,
      calculated_vdot: r.calculatedVdot,
      team_place: r.teamPlace,
      is_pr: r.isPr,
      is_sb: r.isSb,
      count_for_vdot: r.countForVdot,
      notes: r.notes,
      ...(r.programId ? { program_id: r.programId } : {}),
    }));
    const fullRows = baseRows;
    const { error } = await sb.from('results').upsert(fullRows, { onConflict: 'id' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb
          .from('results')
          .upsert(baseRows, { onConflict: 'id' });
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'update_athlete') {
    const a = sanitizeAthleteForCloud(op.payload);
    const baseUpdate = {
      training_group: a.trainingGroup,
      postseason_group: a.postseasonGroup,
      manual_vdot: a.manualVdot,
      is_active: a.isActive,
    };
    const fullUpdate = {
      ...baseUpdate,
      ...(a.disciplines !== undefined ? { disciplines: a.disciplines } : {}),
      ...(a.customPaceOverrides !== undefined
        ? { custom_pace_overrides: a.customPaceOverrides }
        : {}),
    };
    const { error } = await sb.from('athletes').update(fullUpdate).eq('id', a.id);
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb.from('athletes').update(baseUpdate).eq('id', a.id);
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'upsert_athlete') {
    const a = sanitizeAthleteForCloud(op.payload);
    const baseAth = {
      id: a.id,
      first_name: a.firstName,
      last_name: a.lastName,
      display_name: a.displayName,
      aliases: a.aliases,
      grad_year: a.gradYear,
      gender: a.gender,
      training_group: a.trainingGroup,
      postseason_group: a.postseasonGroup,
      manual_vdot: a.manualVdot,
      is_active: a.isActive,
      ...(a.programId ? { program_id: a.programId } : {}),
    };
    const fullAth = {
      ...baseAth,
      ...(a.disciplines !== undefined ? { disciplines: a.disciplines } : {}),
      ...(a.customPaceOverrides !== undefined
        ? { custom_pace_overrides: a.customPaceOverrides }
        : {}),
    };
    const { error } = await sb.from('athletes').upsert(fullAth, { onConflict: 'id' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb
          .from('athletes')
          .upsert(baseAth, { onConflict: 'id' });
        if (retryErr) throw retryErr;
      } else {
        throw error;
      }
    }
    if (a.email?.trim()) {
      try {
        await sb
          .from('athlete_contacts')
          .upsert(
            { athlete_id: a.id, email: a.email.trim().toLowerCase() },
            { onConflict: 'athlete_id' }
          );
      } catch {
        // Best-effort contact link; do not fail athlete roster sync if email conflicts
      }
    }
    return;
  }

  if (op.type === 'delete_athlete') {
    const { error } = await sb.from('athletes').delete().eq('id', op.payload.athleteId);
    if (error) throw error;
    return;
  }

  if (op.type === 'upsert_plan_template') {
    const t = op.payload;
    const baseTpl = {
      id: t.id,
      name: t.name,
      sport: t.sport,
      duration_weeks: t.durationWeeks,
      days: t.days,
      ...(t.programId ? { program_id: t.programId } : {}),
    };
    const fullTpl = baseTpl;
    const { error } = await sb.from('plan_templates').upsert(fullTpl, { onConflict: 'id' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb
          .from('plan_templates')
          .upsert(baseTpl, { onConflict: 'id' });
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'upsert_invite_code') {
    const c = op.payload;
    const baseCode = {
      code: c.code,
      target_role: c.targetRole,
      season_id: c.seasonId,
      max_uses: c.maxUses,
      uses_count: c.usesCount,
      expires_at: c.expiresAt,
      is_active: c.isActive,
      ...(c.programId ? { program_id: c.programId } : {}),
    };
    const fullCode = {
      ...baseCode,
      ...(c.targetAthleteId !== undefined ? { target_athlete_id: c.targetAthleteId } : {}),
    };
    const { error } = await sb.from('team_invite_codes').upsert(fullCode, { onConflict: 'code' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb
          .from('team_invite_codes')
          .upsert(baseCode, { onConflict: 'code' });
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'upsert_season') {
    const s = op.payload;
    const baseSeason = {
      id: s.id,
      name: s.name,
      sport: s.sport,
      start_date: s.startDate,
      end_date: s.endDate,
      state_meet_date: s.stateMeetDate,
      preseason_start: s.preseasonStart,
      in_season_start: s.inSeasonStart,
      comp_start_date: s.compStartDate,
      postseason_start: s.postseasonStart,
      finish_date: s.finishDate,
      is_active: s.isActive,
    };
    const programSeason = s.programId ? { ...baseSeason, program_id: s.programId } : baseSeason;
    const fullSeason = {
      ...programSeason,
      call_out_meeting_date: s.callOutMeetingDate ?? null,
      boys_state_meet_date: s.boysStateMeetDate ?? null,
      girls_state_meet_date: s.girlsStateMeetDate ?? null,
      banquet_date: s.banquetDate ?? null,
    };
    const { error } = await sb.from('seasons').upsert(fullSeason, { onConflict: 'id' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: programErr } = await sb
          .from('seasons')
          .upsert(programSeason, { onConflict: 'id' });
        if (programErr && isMissingColumnError(programErr)) {
          const { error: retryErr } = await sb
            .from('seasons')
            .upsert(baseSeason, { onConflict: 'id' });
          if (retryErr) throw retryErr;
          return;
        }
        if (programErr) throw programErr;
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'upsert_team_settings') {
    const s = sanitizeTeamSettings(op.payload);
    const coreSettingsRow = {
      program_id: s.programId ?? 'cathedral',
      coaching_mode: s.coachingMode,
      team_name: s.teamName,
      team_subtitle: s.teamSubtitle,
      primary_color: s.primaryColor,
      accent_color: s.accentColor,
      logo_type: s.logoType,
      logo_icon: s.logoIcon,
      logo_data_url: s.logoDataUrl,
      training_bands: s.trainingBands,
      updated_at: s.updatedAt ?? new Date().toISOString(),
    };
    const extendedSettingsRow = {
      ...coreSettingsRow,
      weather_label: s.weatherLabel ?? '',
      weather_lat: s.weatherLat ?? null,
      weather_lon: s.weatherLon ?? null,
      practice_locations: s.practiceLocations ?? null,
      practice_times: s.practiceTimes ?? null,
      enabled_disciplines: s.enabledDisciplines ?? null,
      enabled_events: s.enabledEvents ?? null,
      meet_event_defaults: s.meetEventDefaults ?? null,
      workout_types: s.workoutTypes ?? null,
      custom_routines: s.customRoutines ?? null,
      hidden_routine_ids: s.hiddenRoutineIds ?? null,
    };
    const fullSettingsRow = {
      ...extendedSettingsRow,
      team_short_name: s.teamShortName ?? '',
      default_volume_unit: s.defaultVolumeUnit ?? null,
      show_foundry_link: s.showFoundryLink !== false,
      team_level: s.teamLevel ?? null,
      messaging_enabled: Boolean(s.messagingEnabled),
      allowed_join_domains: s.coachingMode === 'adult' ? [] : (s.allowedJoinDomains ?? []),
      require_student_email_domain:
        s.coachingMode !== 'adult' &&
        Boolean(s.requireStudentEmailDomain) &&
        (s.allowedJoinDomains?.length ?? 0) > 0,
    };
    const { error } = await sb
      .from('team_settings')
      .upsert(fullSettingsRow, { onConflict: 'program_id' });
    if (error && !isMissingTableError(error)) {
      if (isMissingColumnError(error)) {
        const { error: extErr } = await sb
          .from('team_settings')
          .upsert(extendedSettingsRow, { onConflict: 'program_id' });
        if (extErr && isMissingColumnError(extErr)) {
          const { error: retryErr } = await sb
            .from('team_settings')
            .upsert(coreSettingsRow, { onConflict: 'program_id' });
          if (retryErr && !isMissingTableError(retryErr) && !isMissingColumnError(retryErr)) {
            throw retryErr;
          }
          return;
        }
        if (extErr && !isMissingTableError(extErr)) {
          throw extErr;
        }
        return;
      }
      throw error;
    }
    return;
  }

  if (op.type === 'upsert_announcement') {
    const a = op.payload;
    const row = {
      id: a.id,
      ...(a.programId ? { program_id: a.programId } : {}),
      title: a.title,
      body: a.body,
      priority: a.priority,
      is_pinned: a.isPinned,
      notify_athletes: a.notifyAthletes,
      target_groups: a.targetGroups,
      author_name: a.authorName,
      expires_at: a.expiresAt,
      ...(a.createdBy ? { created_by: a.createdBy } : {}),
      updated_at: a.updatedAt,
    };
    const { error } = await sb.from('announcements').upsert(row, { onConflict: 'id' });
    if (error && !isMissingTableError(error)) throw error;
    return;
  }

  if (op.type === 'delete_announcement') {
    const { error } = await sb
      .from('announcements')
      .delete()
      .eq('id', op.payload.announcementId);
    if (error && !isMissingTableError(error)) throw error;
    return;
  }

  if (op.type === 'upsert_announcement_read') {
    const r = op.payload;
    const row = {
      announcement_id: r.announcementId,
      user_id: r.userId,
      ...(r.programId ? { program_id: r.programId } : {}),
      opened_at: r.openedAt,
      dismissed_at: r.dismissedAt,
    };
    const { error } = await sb
      .from('announcement_reads')
      .upsert(row, { onConflict: 'announcement_id,user_id' });
    if (error && !isMissingTableError(error)) throw error;
    return;
  }

  if (op.type === 'upsert_coach') {
    const c = op.payload;
    const fallbackEmail = `coach-${c.id.toLowerCase().replace(/[^a-z0-9_-]/g, '')}@local.coach`;
    const baseRow = {
      id: c.id,
      ...(c.programId ? { program_id: c.programId } : {}),
      first_name: c.firstName,
      last_name: c.lastName,
      display_name: c.displayName,
      email: (c.email ?? '').trim().toLowerCase() || fallbackEmail,
      role_title: c.roleTitle || 'Coach',
      is_active: c.isActive,
    };
    const fullRow = {
      ...baseRow,
      ...(c.disciplines !== undefined ? { disciplines: c.disciplines } : {}),
      ...(c.disciplineLocked !== undefined ? { discipline_locked: c.disciplineLocked } : {}),
    };
    const { error } = await sb.from('coaches').upsert(fullRow, { onConflict: 'id' });
    if (error) {
      if (isMissingColumnError(error)) {
        const { error: retryErr } = await sb.from('coaches').upsert(baseRow, { onConflict: 'id' });
        if (retryErr) throw retryErr;
        return;
      }
      throw error;
    }
  }
}

function removeOpById(opId: string): void {
  const current = loadSyncQueue();
  const next = current.filter((item) => item.id !== opId);
  if (next.length !== current.length) {
    saveSyncQueue(next);
  }
}

export function applyPendingOpsToDataset(dataset: AppDataset, queue: SyncOp[]): AppDataset {
  if (queue.length === 0) return dataset;

  let seasons = [...dataset.seasons];
  let coaches = [...dataset.coaches];
  let athletes = [...dataset.athletes];
  let workouts = [...dataset.workouts];
  let results = [...dataset.results];
  let workoutLogs = [...dataset.workoutLogs];
  let events = [...dataset.events];
  let eventRsvps = [...dataset.eventRsvps];
  let planTemplates = [...(dataset.planTemplates ?? [])];
  let inviteCodes = [...(dataset.inviteCodes ?? [])];
  let announcements = [...(dataset.announcements ?? [])];
  let announcementReads = [...(dataset.announcementReads ?? [])];
  let teamSettings = dataset.teamSettings;

  for (const op of queue) {
    if (op.type === 'upsert_athlete') {
      const ath = sanitizeAthleteForCloud(op.payload);
      const exists = athletes.some((a) => a.id === ath.id);
      athletes = exists
        ? athletes.map((a) => (a.id === ath.id ? ath : a))
        : [...athletes, ath];
      athletes.sort((a, b) => a.lastName.localeCompare(b.lastName));
    } else if (op.type === 'update_athlete') {
      const ath = sanitizeAthleteForCloud(op.payload);
      const exists = athletes.some((a) => a.id === ath.id);
      athletes = exists
        ? athletes.map((a) => (a.id === ath.id ? { ...a, ...ath } : a))
        : [...athletes, ath];
    } else if (op.type === 'delete_athlete') {
      const aid = op.payload.athleteId;
      athletes = athletes.filter((a) => a.id !== aid);
      workouts = workouts.filter((w) => w.athleteId !== aid);
      workoutLogs = workoutLogs.filter((l) => l.athleteId !== aid);
      results = results.filter((r) => r.athleteId !== aid);
      eventRsvps = eventRsvps.filter((r) => r.athleteId !== aid);
    } else if (op.type === 'upsert_workout') {
      const w = op.payload;
      const exists = workouts.some((x) => x.id === w.id);
      workouts = exists ? workouts.map((x) => (x.id === w.id ? w : x)) : [...workouts, w];
      workouts.sort((a, b) => a.workoutDate.localeCompare(b.workoutDate));
    } else if (op.type === 'upsert_event') {
      const e = op.payload;
      const exists = events.some((x) => x.id === e.id);
      events = exists ? events.map((x) => (x.id === e.id ? e : x)) : [...events, e];
      events.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    } else if (op.type === 'upsert_event_rsvp') {
      const r = op.payload;
      const exists = eventRsvps.some(
        (x) => x.eventId === r.eventId && x.athleteId === r.athleteId
      );
      eventRsvps = exists
        ? eventRsvps.map((x) =>
            x.eventId === r.eventId && x.athleteId === r.athleteId ? r : x
          )
        : [r, ...eventRsvps];
    } else if (op.type === 'upsert_workout_log') {
      const l = op.payload;
      const exists = workoutLogs.some((x) => x.id === l.id);
      workoutLogs = exists
        ? workoutLogs.map((x) => (x.id === l.id ? l : x))
        : [l, ...workoutLogs];
    } else if (op.type === 'delete_workout_log') {
      workoutLogs = workoutLogs.filter((x) => x.id !== op.payload.logId);
    } else if (op.type === 'save_coach_feedback') {
      workoutLogs = workoutLogs.map((x) =>
        x.id === op.payload.logId
          ? {
              ...x,
              coachFeedback: op.payload.coachFeedback,
              coachFeedbackAt: op.payload.coachFeedbackAt,
            }
          : x
      );
    } else if (op.type === 'upsert_results_batch') {
      const byId = new Map<string, RaceResult>();
      for (const r of results) byId.set(r.id, r);
      for (const r of op.payload) byId.set(r.id, r);
      results = [...byId.values()].sort((a, b) => b.raceDate.localeCompare(a.raceDate));
    } else if (op.type === 'upsert_plan_template') {
      const t = op.payload;
      const exists = planTemplates.some((x) => x.id === t.id);
      planTemplates = exists
        ? planTemplates.map((x) => (x.id === t.id ? t : x))
        : [t, ...planTemplates];
    } else if (op.type === 'upsert_invite_code') {
      const c = op.payload;
      const exists = inviteCodes.some((x) => x.code === c.code);
      inviteCodes = exists
        ? inviteCodes.map((x) => (x.code === c.code ? c : x))
        : [c, ...inviteCodes];
    } else if (op.type === 'upsert_season') {
      const s = op.payload;
      const progId = s.programId ?? 'cathedral';
      const exists = seasons.some((x) => x.id === s.id);
      const updated = seasons.map((x) => {
        if ((x.programId ?? 'cathedral') !== progId) return x;
        if (x.id === s.id) return s;
        return s.isActive ? { ...x, isActive: false } : x;
      });
      seasons = exists ? updated : [s, ...updated];
    } else if (op.type === 'upsert_team_settings') {
      teamSettings = sanitizeTeamSettings(op.payload);
    } else if (op.type === 'upsert_announcement') {
      const a = op.payload;
      const exists = announcements.some((x) => x.id === a.id);
      announcements = exists
        ? announcements.map((x) => (x.id === a.id ? a : x))
        : [a, ...announcements];
    } else if (op.type === 'delete_announcement') {
      announcements = announcements.filter((x) => x.id !== op.payload.announcementId);
      announcementReads = announcementReads.filter(
        (r) => r.announcementId !== op.payload.announcementId
      );
    } else if (op.type === 'upsert_announcement_read') {
      const r = op.payload;
      const exists = announcementReads.some(
        (x) => x.announcementId === r.announcementId && x.userId === r.userId
      );
      announcementReads = exists
        ? announcementReads.map((x) =>
            x.announcementId === r.announcementId && x.userId === r.userId ? r : x
          )
        : [...announcementReads, r];
    } else if (op.type === 'upsert_coach') {
      const c = op.payload;
      const exists = coaches.some((x) => x.id === c.id);
      coaches = exists
        ? coaches.map((x) => (x.id === c.id ? c : x))
        : [...coaches, c];
      coaches.sort((a, b) => a.lastName.localeCompare(b.lastName));
    }
  }

  return {
    ...dataset,
    seasons,
    coaches,
    athletes,
    workouts,
    results,
    workoutLogs,
    events,
    eventRsvps,
    planTemplates,
    inviteCodes,
    announcements,
    announcementReads,
    teamSettings,
  };
}

let inFlightFlush: Promise<{
  flushed: number;
  remaining: number;
  error: string | null;
}> | null = null;
let rerunFlushRequested = false;

async function runFlushPass(): Promise<{
  flushed: number;
  remaining: number;
  error: string | null;
}> {
  const initialQueue = loadSyncQueue();
  if (initialQueue.length === 0) return { flushed: 0, remaining: 0, error: null };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { flushed: 0, remaining: initialQueue.length, error: null };
  }

  let flushed = 0;
  let firstError: string | null = null;
  const attemptedIds = new Set<string>();
  const failedEntityIds = new Set<string>();

  while (true) {
    const queue = loadSyncQueue();
    const nextOp = queue.find((item) => !attemptedIds.has(item.id));
    if (!nextOp) break;

    attemptedIds.add(nextOp.id);
    const entityKey = getEntityKeyForOp(nextOp);
    if (entityKey && failedEntityIds.has(entityKey)) {
      continue;
    }

    try {
      await applyOpToCloud(nextOp);
      removeOpById(nextOp.id);
      flushed++;
    } catch (err) {
      if (firstError === null) {
        firstError = formatSyncError(err);
      }
      if (entityKey) {
        failedEntityIds.add(entityKey);
      }
      if (isNetworkLikeError(err)) {
        break;
      }
    }
  }

  if (flushed > 0) {
    saveLastSyncedAt(new Date().toISOString());
  }
  return {
    flushed,
    remaining: loadSyncQueue().length,
    error: firstError,
  };
}

export async function flushSyncQueue(): Promise<{
  flushed: number;
  remaining: number;
  error: string | null;
}> {
  if (inFlightFlush) {
    rerunFlushRequested = true;
    return inFlightFlush;
  }

  inFlightFlush = (async () => {
    let totalFlushed = 0;
    let lastResult = await runFlushPass();
    totalFlushed += lastResult.flushed;

    while (rerunFlushRequested) {
      rerunFlushRequested = false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
      const followUp = await runFlushPass();
      totalFlushed += followUp.flushed;
      lastResult = {
        flushed: totalFlushed,
        remaining: followUp.remaining,
        error: followUp.error ?? lastResult.error,
      };
    }

    return {
      flushed: totalFlushed,
      remaining: lastResult.remaining,
      error: lastResult.error,
    };
  })();

  try {
    return await inFlightFlush;
  } finally {
    inFlightFlush = null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RawDbRow = Record<string, any>;

interface CloudRowsBundle {
  activeProgramId: string;
  vdotTable: VdotEntry[];
  routines: Routine[];
  seasonRows: RawDbRow[];
  coachRows: RawDbRow[];
  athleteRows: RawDbRow[];
  athleteContactRows: RawDbRow[];
  workoutRows: RawDbRow[];
  resultRows: RawDbRow[];
  logRows: RawDbRow[];
  eventRows: RawDbRow[];
  rsvpRows: RawDbRow[];
  templateRows: RawDbRow[];
  inviteRows: RawDbRow[];
  announcementRows: RawDbRow[];
  announcementReadRows: RawDbRow[];
  memberProfileRows: RawDbRow[];
  joinRequestRows: RawDbRow[];
  teamSettingsRow: RawDbRow | null;
  subscriptionRow: RawDbRow | null;
  defaultTeamSettings?: TeamSettings;
}

function hydrateDatasetFromCloudRows(bundle: CloudRowsBundle): AppDataset {
  const {
    activeProgramId,
    vdotTable,
    routines,
    seasonRows,
    coachRows,
    athleteRows,
    athleteContactRows,
    workoutRows,
    resultRows,
    logRows,
    eventRows,
    rsvpRows,
    templateRows,
    inviteRows,
    announcementRows,
    announcementReadRows,
    memberProfileRows,
    joinRequestRows,
    teamSettingsRow,
    subscriptionRow,
    defaultTeamSettings,
  } = bundle;

  const seasons: Season[] = seasonRows.map((r) => ({
    id: r.id,
    programId: r.program_id ?? activeProgramId,
    name: r.name,
    sport: r.sport,
    startDate: String(r.start_date).slice(0, 10),
    endDate: String(r.end_date).slice(0, 10),
    stateMeetDate: r.state_meet_date ? String(r.state_meet_date).slice(0, 10) : null,
    boysStateMeetDate: r.boys_state_meet_date
      ? String(r.boys_state_meet_date).slice(0, 10)
      : null,
    girlsStateMeetDate: r.girls_state_meet_date
      ? String(r.girls_state_meet_date).slice(0, 10)
      : null,
    preseasonStart: r.preseason_start ? String(r.preseason_start).slice(0, 10) : null,
    callOutMeetingDate: r.call_out_meeting_date
      ? String(r.call_out_meeting_date).slice(0, 10)
      : null,
    inSeasonStart: r.in_season_start ? String(r.in_season_start).slice(0, 10) : null,
    compStartDate: r.comp_start_date ? String(r.comp_start_date).slice(0, 10) : null,
    postseasonStart: r.postseason_start ? String(r.postseason_start).slice(0, 10) : null,
    finishDate: r.finish_date ? String(r.finish_date).slice(0, 10) : null,
    banquetDate: r.banquet_date ? String(r.banquet_date).slice(0, 10) : null,
    isActive: Boolean(r.is_active),
  }));

  const coaches: Coach[] = coachRows.map((r) => ({
    id: r.id,
    programId: r.program_id ?? activeProgramId,
    firstName: r.first_name,
    lastName: r.last_name,
    displayName: r.display_name,
    email: r.email,
    roleTitle: r.role_title,
    isActive: Boolean(r.is_active),
    ...(Array.isArray(r.disciplines) ? { disciplines: r.disciplines as DisciplineId[] } : {}),
    ...(typeof r.discipline_locked === 'boolean'
      ? { disciplineLocked: r.discipline_locked }
      : {}),
  }));

  const athletes: Athlete[] = athleteRows.map((r) => ({
    id: r.id,
    programId: r.program_id ?? activeProgramId,
    firstName: r.first_name,
    lastName: r.last_name,
    displayName: r.display_name,
    aliases: Array.isArray(r.aliases) ? r.aliases : [],
    gradYear: r.grad_year != null ? Number(r.grad_year) : null,
    gender: (r.gender as 'F' | 'M' | 'X') ?? 'X',
    trainingGroup: (r.training_group as TrainingGroup) ?? 'Blue',
    postseasonGroup: (r.postseason_group as PostseasonGroup | null) ?? null,
    manualVdot: r.manual_vdot != null ? Number(r.manual_vdot) : null,
    customPaceOverrides: sanitizeAthletePaceOverrides(r.custom_pace_overrides),
    isActive: Boolean(r.is_active),
    ...(Array.isArray(r.disciplines) ? { disciplines: r.disciplines as DisciplineId[] } : {}),
  }));

  const contactEmailByAthlete = new Map<string, string>();
  for (const row of athleteContactRows) {
    const cleanEmail = typeof row.email === 'string' ? row.email.trim().toLowerCase() : '';
    if (row.athlete_id && cleanEmail) {
      contactEmailByAthlete.set(String(row.athlete_id), cleanEmail);
    }
  }

  const enrichedAthletes: Athlete[] =
    contactEmailByAthlete.size > 0
      ? athletes.map((a) => {
          const email = contactEmailByAthlete.get(a.id);
          return email ? { ...a, email } : a;
        })
      : athletes;

  const workouts: Workout[] = workoutRows.map((r) => ({
    id: r.id,
    programId: r.program_id ?? activeProgramId,
    workoutDate: String(r.workout_date).slice(0, 10),
    seasonId: r.season_id,
    athleteId: r.athlete_id ?? null,
    weekNum: Number(r.week_num),
    phase: r.phase ?? 'In Season',
    practiceTime: r.practice_time ?? '',
    location: r.location ?? '',
    isOyo: Boolean(r.is_oyo),
    workoutCategory: normalizeWorkoutCategory(r.workout_category as string | undefined),
    primaryPaceZone: (r.primary_pace_zone as PaceZone) ?? 'Easy',
    repDistanceM: r.rep_distance_m != null ? Number(r.rep_distance_m) : null,
    groupPrescriptions: (r.group_prescriptions ?? {}) as Partial<
      Record<AnyTrainingGroup, GroupPrescription>
    >,
    structuredSteps: normalizeStructuredSteps(r.structured_steps),
    stridesRx: r.strides_rx ?? '',
    routines: Array.isArray(r.routines) ? r.routines : [],
    ...(Array.isArray(r.practice_flow)
      ? { practiceFlow: r.practice_flow as PracticeFlowBlock[] }
      : {}),
    customAthletePaces: (r.custom_athlete_paces ?? {}) as Record<string, string>,
    coachNotes: r.coach_notes ?? '',
    ...(r.discipline_details && typeof r.discipline_details === 'object'
      ? {
          disciplineDetails: normalizeDisciplineDetailsMap(
            r.discipline_details as Partial<Record<DisciplineId, DisciplineDayDetails>>
          ),
        }
      : {}),
  }));

  const results: RaceResult[] = resultRows.map((r) => ({
    id: r.id,
    programId: r.program_id ?? activeProgramId,
    raceDate: String(r.race_date).slice(0, 10),
    seasonId: r.season_id,
    meetName: r.meet_name,
    distance: r.distance,
    athleteId: r.athlete_id,
    formattedTime: r.formatted_time,
    timeSeconds: Number(r.time_seconds),
    calculatedVdot: r.calculated_vdot != null ? Number(r.calculated_vdot) : null,
    teamPlace: r.team_place != null ? Number(r.team_place) : null,
    isPr: Boolean(r.is_pr),
    isSb: Boolean(r.is_sb),
    countForVdot: Boolean(r.count_for_vdot),
    notes: r.notes ?? '',
  }));

  const workoutLogs: WorkoutLog[] = logRows.map((r) => ({
    id: r.id,
    programId: r.program_id ?? activeProgramId,
    logDate: String(r.log_date).slice(0, 10),
    seasonId: r.season_id,
    workoutId: r.workout_id ?? null,
    athleteId: r.athlete_id,
    trainingGroup: r.training_group ?? 'Blue',
    completionStatus: (r.completion_status as CompletionStatus) ?? 'Completed',
    actualMinutes: r.actual_minutes != null ? Number(r.actual_minutes) : null,
    actualMiles: r.actual_miles != null ? Number(r.actual_miles) : null,
    actualMeters: r.actual_meters != null ? Number(r.actual_meters) : null,
    highIntensityMeters:
      r.high_intensity_meters != null ? Number(r.high_intensity_meters) : null,
    rpe: r.rpe != null ? Number(r.rpe) : null,
    feelRating: r.feel_rating != null ? Number(r.feel_rating) : null,
    splitsHit: r.splits_hit ?? '',
    routinesCompleted: Array.isArray(r.routines_completed) ? r.routines_completed : [],
    injuryFlag: (r.injury_flag as InjuryFlag) ?? 'None',
    injuryBodyParts: Array.isArray(r.injury_body_parts) ? r.injury_body_parts : [],
    injuryAcknowledgedAt: r.injury_acknowledged_at ?? null,
    injuryAcknowledgedBy: r.injury_acknowledged_by ?? null,
    notes: r.notes ?? '',
    coachFeedback: r.coach_feedback ?? '',
    coachFeedbackAt: r.coach_feedback_at ?? null,
    source: r.source ?? 'manual',
    externalActivityId: r.external_activity_id ?? null,
    checkInPending: Boolean(r.check_in_pending),
    updatedAt: r.updated_at,
  }));

  const events: TeamEvent[] = eventRows.map((r) => {
    const timeline = sanitizeEventTimeline(r.timeline);
    const additionalInfo = sanitizeEventAdditionalInfo(r.additional_info);
    return {
      id: r.id,
      programId: r.program_id ?? activeProgramId,
      seasonId: r.season_id,
      athleteId: r.athlete_id ?? null,
      eventDate: String(r.event_date).slice(0, 10),
      eventType: r.event_type,
      title: r.title,
      eventCategory: typeof r.event_category === 'string' && r.event_category ? r.event_category : undefined,
      startTime: typeof r.start_time === 'string' ? r.start_time : '',
      endTime: typeof r.end_time === 'string' ? r.end_time : '',
      includeParents: Boolean(r.include_parents),
      rsvpEnabled: r.rsvp_enabled !== false,
      rsvpDeadline: r.rsvp_deadline ? String(r.rsvp_deadline).slice(0, 10) : null,
      transportPolicy: resolveTransportPolicy(r.transport_policy, r.event_type),
      transportDetails: typeof r.transport_details === 'string' ? r.transport_details : '',
      ...(timeline.length > 0 ? { timeline } : {}),
      ...(Object.keys(additionalInfo).length > 0 ? { additionalInfo } : {}),
      raceDistance: r.race_distance ?? '',
      goalTime: r.goal_time ?? '',
      location: r.location ?? '',
      busTime: r.bus_time ?? '',
      raceSchedule: r.race_schedule ?? '',
      isIndoor: Boolean(r.is_indoor),
      meetType:
        r.meet_type === 'xc' || r.meet_type === 'indoor_track' || r.meet_type === 'outdoor_track'
          ? r.meet_type
          : undefined,
      eventsOffered: Array.isArray(r.events_offered) ? r.events_offered : [],
      relayRosters:
        r.relay_rosters && typeof r.relay_rosters === 'object'
          ? (r.relay_rosters as Record<string, string[]>)
          : {},
      notes: r.notes ?? '',
    };
  });

  const eventRsvps: EventRsvp[] = rsvpRows.map((r) => ({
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

  const planTemplates: PlanTemplate[] = templateRows.map((r) => ({
    id: r.id,
    programId: r.program_id ?? activeProgramId,
    name: r.name,
    sport: r.sport,
    durationWeeks: Number(r.duration_weeks),
    days: Array.isArray(r.days)
      ? (r.days as PlanTemplateDay[]).map((d) => ({
          ...d,
          structuredSteps: normalizeStructuredSteps(d.structuredSteps),
        }))
      : [],
    updatedAt: r.updated_at,
  }));

  const inviteCodes: TeamInviteCode[] = inviteRows.map((r) => ({
    code: r.code,
    programId: r.program_id ?? activeProgramId,
    targetRole: r.target_role,
    targetAthleteId: r.target_athlete_id ?? null,
    seasonId: r.season_id ?? null,
    maxUses: r.max_uses != null ? Number(r.max_uses) : null,
    usesCount: Number(r.uses_count ?? 0),
    expiresAt: r.expires_at ?? null,
    isActive: Boolean(r.is_active),
  }));

  const memberProfiles: ProgramMemberProfile[] = memberProfileRows.map((r) => ({
    userId: r.user_id,
    email: r.email ?? '',
    role: r.role,
    programId: r.program_id ?? activeProgramId,
    athleteId: r.athlete_id ?? null,
    coachId: r.coach_id ?? null,
    displayName: r.display_name ?? '',
  }));

  const joinRequests: RosterJoinRequest[] = joinRequestRows.map((r) => ({
    id: String(r.id),
    programId: r.program_id ?? activeProgramId,
    userId: String(r.user_id),
    email: String(r.email ?? ''),
    firstName: String(r.first_name ?? ''),
    lastName: String(r.last_name ?? ''),
    gradYear: r.grad_year != null ? Number(r.grad_year) : null,
    gender: r.gender === 'F' || r.gender === 'M' ? r.gender : 'X',
    disciplines: Array.isArray(r.disciplines)
      ? (r.disciplines as DisciplineId[])
      : (['distance'] as DisciplineId[]),
    notes: String(r.notes ?? ''),
    status: (r.status === 'approved' || r.status === 'rejected'
      ? r.status
      : 'pending') as JoinRequestStatus,
    reviewedBy: r.reviewed_by ?? null,
    reviewedAt: r.reviewed_at ?? null,
    linkedAthleteId: r.linked_athlete_id ?? null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  const teamSettings: TeamSettings = teamSettingsRow
    ? sanitizeTeamSettings({
        programId: teamSettingsRow.program_id ?? activeProgramId,
        coachingMode: teamSettingsRow.coaching_mode,
        teamLevel: teamSettingsRow.team_level,
        teamName: teamSettingsRow.team_name,
        teamShortName: teamSettingsRow.team_short_name ?? '',
        teamSubtitle: teamSettingsRow.team_subtitle,
        primaryColor: teamSettingsRow.primary_color,
        accentColor: teamSettingsRow.accent_color,
        logoType: teamSettingsRow.logo_type,
        logoIcon: teamSettingsRow.logo_icon,
        logoDataUrl: teamSettingsRow.logo_data_url ?? null,
        trainingBands: Array.isArray(teamSettingsRow.training_bands)
          ? teamSettingsRow.training_bands
          : undefined,
        defaultVolumeUnit:
          teamSettingsRow.default_volume_unit === 'mi' ||
          teamSettingsRow.default_volume_unit === 'min'
            ? teamSettingsRow.default_volume_unit
            : undefined,
        weatherLabel: teamSettingsRow.weather_label,
        weatherLat: teamSettingsRow.weather_lat != null ? Number(teamSettingsRow.weather_lat) : undefined,
        weatherLon: teamSettingsRow.weather_lon != null ? Number(teamSettingsRow.weather_lon) : undefined,
        practiceLocations: Array.isArray(teamSettingsRow.practice_locations)
          ? teamSettingsRow.practice_locations
          : undefined,
        practiceTimes: Array.isArray(teamSettingsRow.practice_times)
          ? teamSettingsRow.practice_times
          : undefined,
        enabledDisciplines: Array.isArray(teamSettingsRow.enabled_disciplines)
          ? teamSettingsRow.enabled_disciplines
          : undefined,
        enabledEvents: Array.isArray(teamSettingsRow.enabled_events)
          ? teamSettingsRow.enabled_events
          : undefined,
        meetEventDefaults:
          teamSettingsRow.meet_event_defaults &&
          typeof teamSettingsRow.meet_event_defaults === 'object'
            ? (teamSettingsRow.meet_event_defaults as TeamSettings['meetEventDefaults'])
            : undefined,
        workoutTypes: Array.isArray(teamSettingsRow.workout_types)
          ? teamSettingsRow.workout_types
          : undefined,
        customRoutines: Array.isArray(teamSettingsRow.custom_routines)
          ? teamSettingsRow.custom_routines
          : undefined,
        hiddenRoutineIds: Array.isArray(teamSettingsRow.hidden_routine_ids)
          ? teamSettingsRow.hidden_routine_ids
          : undefined,
        allowedJoinDomains: Array.isArray(teamSettingsRow.allowed_join_domains)
          ? teamSettingsRow.allowed_join_domains
          : undefined,
        requireStudentEmailDomain:
          typeof teamSettingsRow.require_student_email_domain === 'boolean'
            ? teamSettingsRow.require_student_email_domain
            : undefined,
        showFoundryLink: teamSettingsRow.show_foundry_link !== false,
        messagingEnabled: Boolean(teamSettingsRow.messaging_enabled),
        isSuspended: Boolean(teamSettingsRow.is_suspended),
        suspendedReason:
          typeof teamSettingsRow.suspended_reason === 'string'
            ? teamSettingsRow.suspended_reason
            : '',
        updatedAt: teamSettingsRow.updated_at,
      })
    : defaultTeamSettings ?? sanitizeTeamSettings({ programId: activeProgramId });

  const announcements: TeamAnnouncement[] = announcementRows.map((r) => ({
    id: r.id,
    programId: r.program_id ?? activeProgramId,
    title: r.title,
    body: r.body ?? '',
    priority: (r.priority as AnnouncementPriority) === 'urgent' ? 'urgent' : 'normal',
    isPinned: Boolean(r.is_pinned),
    notifyAthletes: Boolean(r.notify_athletes),
    targetGroups: Array.isArray(r.target_groups) ? r.target_groups : [],
    authorName: r.author_name ?? 'Coach',
    expiresAt: r.expires_at ?? null,
    createdBy: r.created_by ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const announcementReads: AnnouncementRead[] = announcementReadRows.map((r) => ({
    announcementId: r.announcement_id,
    userId: r.user_id,
    programId: r.program_id ?? activeProgramId,
    openedAt: r.opened_at,
    dismissedAt: r.dismissed_at ?? null,
  }));

  const subscription: ProgramSubscription | null = subscriptionRow
    ? {
        programId: String(subscriptionRow.program_id ?? activeProgramId),
        ownerUserId: subscriptionRow.owner_user_id ? String(subscriptionRow.owner_user_id) : null,
        stripeCustomerId: subscriptionRow.stripe_customer_id
          ? String(subscriptionRow.stripe_customer_id)
          : null,
        stripeSubscriptionId: subscriptionRow.stripe_subscription_id
          ? String(subscriptionRow.stripe_subscription_id)
          : null,
        stripePriceId: subscriptionRow.stripe_price_id
          ? String(subscriptionRow.stripe_price_id)
          : null,
        planTier: (subscriptionRow.plan_tier as BillingPlanTier) ?? 'hs_standard',
        billingInterval: (subscriptionRow.billing_interval as BillingInterval) ?? 'annual',
        status: (subscriptionRow.billing_status as BillingStatus) ?? 'active',
        athleteLimit:
          subscriptionRow.athlete_limit != null ? Number(subscriptionRow.athlete_limit) : null,
        promoCodeUsed: subscriptionRow.promo_code ? String(subscriptionRow.promo_code) : null,
        trialEndsAt: subscriptionRow.trial_ends_at ? String(subscriptionRow.trial_ends_at) : null,
        currentPeriodEnd: subscriptionRow.current_period_end
          ? String(subscriptionRow.current_period_end)
          : null,
        pausedAt: subscriptionRow.paused_at ? String(subscriptionRow.paused_at) : null,
        cancelAtPeriodEnd: Boolean(subscriptionRow.cancel_at_period_end),
        updatedAt: String(subscriptionRow.updated_at ?? new Date().toISOString()),
      }
    : null;

  return {
    seasons,
    coaches,
    athletes: enrichedAthletes,
    vdotTable,
    routines,
    workouts,
    results,
    workoutLogs,
    events,
    eventRsvps,
    planTemplates,
    inviteCodes,
    announcements,
    announcementReads,
    memberProfiles,
    joinRequests,
    teamSettings,
    subscription,
  };
}

export function hydrateAdminPreviewDataset(
  raw: Record<string, unknown>,
  programId: string,
  fallbackVdotTable: VdotEntry[] = VDOT_TABLE,
  fallbackRoutines: Routine[] = DEFAULT_ROUTINES
): { dataset: AppDataset; teamSettings: TeamSettings } {
  const arr = (val: unknown): RawDbRow[] => (Array.isArray(val) ? (val as RawDbRow[]) : []);
  const dataset = hydrateDatasetFromCloudRows({
    activeProgramId: programId,
    vdotTable: fallbackVdotTable.length > 0 ? fallbackVdotTable : VDOT_TABLE,
    routines: fallbackRoutines.length > 0 ? fallbackRoutines : DEFAULT_ROUTINES,
    seasonRows: arr(raw.seasons),
    coachRows: arr(raw.coaches),
    athleteRows: arr(raw.athletes),
    athleteContactRows: arr(raw.athleteContacts),
    workoutRows: arr(raw.workouts),
    resultRows: arr(raw.results),
    logRows: arr(raw.workoutLogs),
    eventRows: arr(raw.events),
    rsvpRows: arr(raw.eventRsvps),
    templateRows: arr(raw.planTemplates),
    inviteRows: arr(raw.inviteCodes),
    announcementRows: arr(raw.announcements),
    announcementReadRows: arr(raw.announcementReads),
    memberProfileRows: arr(raw.memberProfiles),
    joinRequestRows: arr(raw.joinRequests),
    teamSettingsRow:
      raw.teamSettings && typeof raw.teamSettings === 'object'
        ? (raw.teamSettings as RawDbRow)
        : null,
    subscriptionRow:
      raw.subscription && typeof raw.subscription === 'object'
        ? (raw.subscription as RawDbRow)
        : null,
  });
  return {
    dataset,
    teamSettings:
      dataset.teamSettings ?? sanitizeTeamSettings({ programId }),
  };
}

export async function pullCloudDataset(userId: string): Promise<{
  dataset: AppDataset;
  userProfile: UserProfile | null;
  syncError: string | null;
}> {
  const sb = getSupabaseClient();
  if (!sb) {
    const cached = loadCachedBundle();
    if (cached) return { dataset: cached.dataset, userProfile: cached.userProfile, syncError: null };
    throw new Error('Supabase not configured');
  }

  const flushRes = await flushSyncQueue();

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
    teamSettingsRes,
    announcementsRes,
    announcementReadsRes,
    subRes,
  ] = await Promise.all([
    sb.from('user_profiles').select('*').eq('user_id', userId).maybeSingle(),
    sb.from('seasons').select('*').order('start_date', { ascending: false }),
    sb.from('coaches').select('*').order('last_name', { ascending: true }),
    sb.from('athletes').select('*').order('last_name', { ascending: true }),
    sb.from('vdot_table').select('*').order('vdot', { ascending: false }),
    sb.from('routines').select('*').order('sort_order', { ascending: true }),
    sb.from('workouts').select('*').order('workout_date', { ascending: true }),
    sb.from('results').select('*').order('race_date', { ascending: false }),
    sb.from('workout_logs').select('*').order('log_date', { ascending: false }),
    sb.from('events').select('*').order('event_date', { ascending: true }),
    sb.from('event_rsvps').select('*'),
    sb.from('team_settings').select('*').limit(1).maybeSingle(),
    sb.from('announcements').select('*').order('created_at', { ascending: false }),
    sb.from('announcement_reads').select('*'),
    sb.from('program_subscriptions').select('*'),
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
  if (teamSettingsRes.error && !isMissingTableError(teamSettingsRes.error)) {
    throw teamSettingsRes.error;
  }
  if (announcementsRes.error && !isMissingTableError(announcementsRes.error)) {
    throw announcementsRes.error;
  }
  if (announcementReadsRes.error && !isMissingTableError(announcementReadsRes.error)) {
    throw announcementReadsRes.error;
  }
  if (subRes.error && !isMissingTableError(subRes.error)) {
    throw subRes.error;
  }

  const pRow = profileRes.data;
  const userProfile: UserProfile | null = pRow
    ? {
        userId: pRow.user_id,
        email: pRow.email,
        role: pRow.role,
        programId: pRow.program_id ?? (pRow.athlete_id || pRow.coach_id || pRow.role !== 'athlete' ? 'cathedral' : null),
        athleteId: pRow.athlete_id ?? null,
        coachId: pRow.coach_id ?? null,
        displayName: pRow.display_name ?? '',
        theme: pRow.theme === 'dark' ? 'dark' : 'light',
        preferredVdotMode: pRow.preferred_vdot_mode ?? 'recent',
        customVdot: pRow.custom_vdot != null ? Number(pRow.custom_vdot) : null,
        weatherOverride: sanitizeWeatherLocation(
          pRow.weather_override as Partial<WeatherLocationPreference> | null | undefined
        ),
        isSuspended: Boolean(pRow.is_suspended),
        suspendedAt: typeof pRow.suspended_at === 'string' ? pRow.suspended_at : null,
        suspendedReason: typeof pRow.suspended_reason === 'string' ? pRow.suspended_reason : '',
      }
    : null;

  const activeProgramId = userProfile?.programId ?? 'cathedral';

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

  let planTemplatesRaw: RawDbRow[] = [];
  let inviteCodesRaw: RawDbRow[] = [];
  let memberProfilesRaw: RawDbRow[] = [];
  let joinRequestsRaw: RawDbRow[] = [];
  let athleteContactRows: RawDbRow[] = [];
  if (userProfile?.role === 'coach' || userProfile?.role === 'admin') {
    const [tplRes, invRes, contactsRes, membersRes, joinReqRes] = await Promise.all([
      sb.from('plan_templates').select('*').order('updated_at', { ascending: false }),
      sb.from('team_invite_codes').select('*').order('created_at', { ascending: false }),
      sb.from('athlete_contacts').select('athlete_id, email'),
      sb
        .from('user_profiles')
        .select('user_id, email, role, program_id, athlete_id, coach_id, display_name'),
      sb.from('roster_join_requests').select('*').order('created_at', { ascending: false }),
    ]);
    if (!tplRes.error && tplRes.data) planTemplatesRaw = tplRes.data as RawDbRow[];
    if (!invRes.error && invRes.data) inviteCodesRaw = invRes.data as RawDbRow[];
    if (!contactsRes.error && contactsRes.data) athleteContactRows = contactsRes.data as RawDbRow[];
    if (!membersRes.error && membersRes.data) memberProfilesRaw = membersRes.data as RawDbRow[];
    if (!joinReqRes.error && Array.isArray(joinReqRes.data)) {
      joinRequestsRaw = joinReqRes.data as RawDbRow[];
    }
  }

  const rawSubRow =
    !subRes.error && Array.isArray(subRes.data)
      ? (subRes.data.find((r) => r.program_id === activeProgramId) ?? null)
      : null;

  const serverDataset = hydrateDatasetFromCloudRows({
    activeProgramId,
    vdotTable,
    routines,
    seasonRows: (seasonsRes.data ?? []) as RawDbRow[],
    coachRows: (coachesRes.data ?? []) as RawDbRow[],
    athleteRows: (athletesRes.data ?? []) as RawDbRow[],
    athleteContactRows,
    workoutRows: (workoutsRes.data ?? []) as RawDbRow[],
    resultRows: (resultsRes.data ?? []) as RawDbRow[],
    logRows: (logsRes.data ?? []) as RawDbRow[],
    eventRows: (eventsRes.data ?? []) as RawDbRow[],
    rsvpRows: (rsvpsRes.data ?? []) as RawDbRow[],
    templateRows: planTemplatesRaw,
    inviteRows: inviteCodesRaw,
    announcementRows: !announcementsRes.error && Array.isArray(announcementsRes.data)
      ? (announcementsRes.data as RawDbRow[])
      : [],
    announcementReadRows:
      !announcementReadsRes.error && Array.isArray(announcementReadsRes.data)
        ? (announcementReadsRes.data as RawDbRow[])
        : [],
    memberProfileRows: memberProfilesRaw,
    joinRequestRows: joinRequestsRaw,
    teamSettingsRow:
      !teamSettingsRes.error && teamSettingsRes.data
        ? (teamSettingsRes.data as RawDbRow)
        : null,
    subscriptionRow: rawSubRow as RawDbRow | null,
    defaultTeamSettings: loadTeamSettings(activeProgramId),
  });
  if (serverDataset.teamSettings && !teamSettingsRes.error && teamSettingsRes.data) {
    saveTeamSettings(serverDataset.teamSettings);
  }

  const pendingQueue = loadSyncQueue();
  const dataset =
    pendingQueue.length > 0
      ? applyPendingOpsToDataset(serverDataset, pendingQueue)
      : serverDataset;

  saveCachedBundle({ dataset, userProfile, savedAt: new Date().toISOString() });
  saveLastSyncedAt(new Date().toISOString());

  return { dataset, userProfile, syncError: flushRes.error };
}

function isMissingRpcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export async function promoteAthleteToCoachInCloud(opts: {
  athlete: Athlete;
  roleTitle: string;
  email?: string;
  programId: string;
}): Promise<{ coachId: string; upgradedUsers: number }> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');

  const cleanRole = opts.roleTitle.trim() || 'Coach';
  const cleanEmail = (opts.email ?? opts.athlete.email ?? '').trim().toLowerCase();

  const { data, error } = await sb.rpc('promote_athlete_to_coach', {
    p_athlete_id: opts.athlete.id,
    p_role_title: cleanRole,
    p_email: cleanEmail || null,
  });

  if (!error && data && typeof data === 'object') {
    const res = data as { coachId?: string; upgradedUsers?: number };
    return {
      coachId: res.coachId ?? '',
      upgradedUsers: Number(res.upgradedUsers ?? 0),
    };
  }

  if (error && !isMissingRpcError(error)) {
    throw new Error(formatSyncError(error, 'Unable to promote athlete to coach'));
  }

  // Fallback for live DBs before SQL migration #4 is applied
  const coachId = `COACH-${Date.now().toString(36).toUpperCase()}`;
  const coachEmail =
    cleanEmail || `coach-${opts.athlete.id.toLowerCase().replace(/[^a-z0-9_-]/g, '')}@local.coach`;

  const { error: coachErr } = await sb.from('coaches').upsert(
    {
      id: coachId,
      program_id: opts.programId,
      first_name: opts.athlete.firstName,
      last_name: opts.athlete.lastName,
      display_name: opts.athlete.displayName,
      email: coachEmail,
      role_title: cleanRole,
      is_active: true,
    },
    { onConflict: 'id' }
  );
  if (coachErr) throw new Error(formatSyncError(coachErr, 'Unable to create coach record'));

  const { error: athErr } = await sb
    .from('athletes')
    .update({ is_active: false })
    .eq('id', opts.athlete.id);
  if (athErr) throw new Error(formatSyncError(athErr, 'Unable to deactivate athlete record'));

  const { data: upgradedRows } = await sb
    .from('user_profiles')
    .update({
      role: 'coach',
      coach_id: coachId,
      athlete_id: null,
    })
    .eq('athlete_id', opts.athlete.id)
    .eq('program_id', opts.programId)
    .neq('role', 'admin')
    .select('user_id');

  return {
    coachId,
    upgradedUsers: Array.isArray(upgradedRows) ? upgradedRows.length : 0,
  };
}

export async function demoteCoachToAthleteInCloud(opts: {
  coach: Coach;
  trainingGroup: string;
  programId: string;
}): Promise<{ athleteId: string }> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');

  const { data, error } = await sb.rpc('demote_coach_to_athlete', {
    p_coach_id: opts.coach.id,
    p_training_group: opts.trainingGroup,
  });

  if (!error && data && typeof data === 'object') {
    const res = data as { athleteId?: string };
    return { athleteId: res.athleteId ?? '' };
  }

  if (error && !isMissingRpcError(error)) {
    throw new Error(formatSyncError(error, 'Unable to move coach to athlete roster'));
  }

  // Fallback for live DBs before SQL migration #4 is applied
  const athleteId = `ATH-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const { error: coachErr } = await sb
    .from('coaches')
    .update({ is_active: false })
    .eq('id', opts.coach.id);
  if (coachErr) throw new Error(formatSyncError(coachErr, 'Unable to update coach status'));

  const { error: athErr } = await sb.from('athletes').upsert(
    {
      id: athleteId,
      program_id: opts.programId,
      first_name: opts.coach.firstName,
      last_name: opts.coach.lastName,
      display_name: opts.coach.displayName,
      aliases: [],
      grad_year: null,
      gender: 'X',
      training_group: opts.trainingGroup,
      postseason_group: null,
      manual_vdot: null,
      is_active: true,
    },
    { onConflict: 'id' }
  );
  if (athErr) throw new Error(formatSyncError(athErr, 'Unable to create athlete roster entry'));

  const cleanEmail = (opts.coach.email ?? '').trim().toLowerCase();
  if (cleanEmail && !cleanEmail.endsWith('@local.coach')) {
    await sb
      .from('athlete_contacts')
      .upsert({ athlete_id: athleteId, email: cleanEmail }, { onConflict: 'athlete_id' });
  }

  await sb
    .from('user_profiles')
    .update({
      role: 'athlete',
      athlete_id: athleteId,
      coach_id: null,
    })
    .eq('coach_id', opts.coach.id)
    .eq('program_id', opts.programId)
    .neq('role', 'admin');

  return { athleteId };
}

export async function checkDomainJoinEligibilityInCloud(): Promise<
  DomainJoinEligibility & { rpcMissing?: boolean }
> {
  const sb = getSupabaseClient();
  if (!sb) return { eligible: false };

  const { data, error } = await sb.rpc('check_domain_join_eligibility');
  if (error) {
    if (isMissingRpcError(error) || isMissingTableError(error)) {
      return { eligible: false, rpcMissing: true };
    }
    throw new Error(formatSyncError(error, 'Unable to check school domain eligibility'));
  }

  if (!data || typeof data !== 'object') {
    return { eligible: false };
  }
  return data as DomainJoinEligibility;
}

export async function fetchInviteSignInHintInCloud(
  inviteCode: string
): Promise<InviteSignInHint | null> {
  const sb = getSupabaseClient();
  const cleaned = inviteCode.trim();
  if (!sb || !cleaned) return null;

  try {
    const { data, error } = await sb.rpc('get_invite_signin_hint', {
      p_invite_code: cleaned,
    });
    if (error) {
      if (isMissingRpcError(error) || isMissingTableError(error)) {
        return null;
      }
      return null;
    }
    if (!data || typeof data !== 'object') return null;
    return data as InviteSignInHint;
  } catch {
    return null;
  }
}

export async function submitRosterJoinRequestInCloud(payload: {
  firstName: string;
  lastName: string;
  gradYear: number | null;
  gender: 'F' | 'M' | 'X';
  disciplines: DisciplineId[];
  notes?: string;
  inviteCode?: string | null;
}): Promise<RosterJoinRequest> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');

  const { data, error } = await sb.rpc('submit_roster_join_request', {
    p_first_name: payload.firstName.trim(),
    p_last_name: payload.lastName.trim(),
    p_grad_year: payload.gradYear,
    p_gender: payload.gender,
    p_disciplines: payload.disciplines,
    p_notes: (payload.notes ?? '').trim(),
    p_invite_code: payload.inviteCode?.trim() || null,
  });
  if (error) {
    throw new Error(formatSyncError(error, 'Unable to submit Request to Join'));
  }
  return data as RosterJoinRequest;
}

export async function approveRosterJoinRequestInCloud(opts: {
  requestId: string;
  trainingGroup: string;
  disciplines?: DisciplineId[];
  manualVdot?: number | null;
  linkExistingAthleteId?: string | null;
}): Promise<{ requestId: string; athleteId: string; displayName: string }> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');

  const { data, error } = await sb.rpc('approve_roster_join_request', {
    p_request_id: opts.requestId,
    p_training_group: opts.trainingGroup,
    p_disciplines: opts.disciplines ?? null,
    p_manual_vdot: opts.manualVdot != null ? Math.round(opts.manualVdot) : null,
    p_link_existing_athlete_id: opts.linkExistingAthleteId ?? null,
  });
  if (error) {
    throw new Error(formatSyncError(error, 'Unable to approve join request'));
  }
  return data as { requestId: string; athleteId: string; displayName: string };
}

export async function rejectRosterJoinRequestInCloud(requestId: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');

  const { error } = await sb.rpc('reject_roster_join_request', {
    p_request_id: requestId,
  });
  if (error) {
    throw new Error(formatSyncError(error, 'Unable to decline join request'));
  }
}

export async function deleteMyAccountInCloud(): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');

  const { data, error } = await sb.functions.invoke('delete-my-account', {
    body: { confirm: true },
  });
  if (error) {
    const errWithContext = error as { context?: Response; message?: string };
    if (errWithContext.context && typeof errWithContext.context.json === 'function') {
      try {
        const parsed = (await errWithContext.context.json()) as { error?: string };
        if (parsed?.error) throw new Error(parsed.error);
      } catch (inner) {
        if (inner instanceof Error && inner.message && inner !== error) throw inner;
      }
    }
    throw new Error(formatSyncError(error, 'Unable to delete account'));
  }
  if (data && typeof data === 'object' && 'error' in data && (data as { error?: unknown }).error) {
    throw new Error(String((data as { error: unknown }).error));
  }
}

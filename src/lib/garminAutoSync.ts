import type { GarminTrainingWorkoutPayload } from '../engine/garminTraining';
import {
  isNonRunningCrossTraining,
  resolveGroupPrescription,
} from '../engine/schedule';
import type {
  AnyTrainingGroup,
  TrainingBand,
  VdotEntry,
  Workout,
} from '../types/domain';
import {
  buildGarminWorkoutPayloadForTempoWorkout,
  computeGarminWorkoutSyncHash,
  type GarminPushedWorkoutState,
} from './garminClient';

export { computeGarminWorkoutSyncHash, type GarminPushedWorkoutState };

export const GARMIN_AUTO_SYNC_WINDOW_DAYS = 4;

export interface GarminWindowPushItem {
  workoutId: string;
  trainingGroup: string;
  scheduledDate: string;
  workoutPayload: GarminTrainingWorkoutPayload;
  syncHash: string;
  existingGarminScheduleId: string | null;
  existingGarminWorkoutId: string | null;
}

export interface GarminWindowUnscheduleItem {
  workoutId: string;
  trainingGroup: string;
  garminScheduleId: string | null;
  garminWorkoutId: string | null;
}

export interface GarminWindowSyncPlan {
  endDateStr: string;
  toPush: GarminWindowPushItem[];
  toUnschedule: GarminWindowUnscheduleItem[];
  batchSignature: string;
}

export function getGarminWindowEndDate(
  todayStr: string,
  windowDays: number = GARMIN_AUTO_SYNC_WINDOW_DAYS
): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  const dt = new Date(
    Date.UTC(y, (m || 1) - 1, (d || 1) + Math.max(1, windowDays) - 1)
  );
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function planTempoGarminWindowSync(params: {
  workouts: Workout[];
  pushedWorkouts: GarminPushedWorkoutState[];
  todayStr: string;
  windowDays?: number;
  selectedGroup: AnyTrainingGroup;
  athleteId?: string | null;
  vdotEntry: VdotEntry;
  trainingBands?: TrainingBand[];
  teamName?: string;
}): GarminWindowSyncPlan {
  const {
    workouts,
    pushedWorkouts,
    todayStr,
    windowDays = GARMIN_AUTO_SYNC_WINDOW_DAYS,
    selectedGroup,
    athleteId = null,
    vdotEntry,
    trainingBands,
    teamName,
  } = params;

  const endDateStr = getGarminWindowEndDate(todayStr, windowDays);
  const groupKey = String(selectedGroup);

  // Respect athlete-specific override workouts over team workouts on the same date.
  const workoutByDate = new Map<string, Workout>();
  for (const w of workouts) {
    if (w.workoutDate < todayStr || w.workoutDate > endDateStr) continue;
    if (w.athleteId) {
      if (!athleteId || w.athleteId !== athleteId) continue;
      workoutByDate.set(w.workoutDate, w);
    } else if (!workoutByDate.has(w.workoutDate)) {
      workoutByDate.set(w.workoutDate, w);
    }
  }

  const pushedByKey = new Map<string, GarminPushedWorkoutState>();
  for (const p of pushedWorkouts) {
    pushedByKey.set(`${p.workoutId}::${p.trainingGroup}`, p);
  }

  const desiredKeys = new Set<string>();
  const toPush: GarminWindowPushItem[] = [];

  for (const workout of workoutByDate.values()) {
    const rx = resolveGroupPrescription(
      workout,
      selectedGroup,
      false,
      trainingBands
    );
    const effectiveCategory = rx?.workoutCategory ?? workout.workoutCategory;
    if (
      effectiveCategory === 'Off' ||
      isNonRunningCrossTraining(rx, effectiveCategory)
    ) {
      continue;
    }

    const workoutPayload = buildGarminWorkoutPayloadForTempoWorkout({
      workout,
      selectedGroup,
      vdotEntry,
      trainingBands,
      teamName,
    });
    if (workoutPayload.segments[0].steps.length === 0) continue;

    const key = `${workout.id}::${groupKey}`;
    desiredKeys.add(key);

    const syncHash = computeGarminWorkoutSyncHash(
      workout.workoutDate,
      groupKey,
      workoutPayload
    );
    const existing = pushedByKey.get(key);
    // Foundry v2.46.1 lesson: treat garminWorkoutId alone as synced when Garmin omits scheduleId.
    const isSynced = Boolean(
      existing && (existing.garminWorkoutId || existing.garminScheduleId)
    );

    if (
      !isSynced ||
      existing!.scheduledDate !== workout.workoutDate ||
      existing!.garminSyncedHash !== syncHash
    ) {
      toPush.push({
        workoutId: workout.id,
        trainingGroup: groupKey,
        scheduledDate: workout.workoutDate,
        workoutPayload,
        syncHash,
        existingGarminScheduleId: existing?.garminScheduleId ?? null,
        existingGarminWorkoutId: existing?.garminWorkoutId ?? null,
      });
    }
  }

  const toUnschedule: GarminWindowUnscheduleItem[] = [];
  for (const p of pushedWorkouts) {
    // Keep past (< todayStr) workouts untouched in Garmin history/calendar.
    if (p.scheduledDate < todayStr) continue;
    const key = `${p.workoutId}::${p.trainingGroup}`;
    if (
      p.scheduledDate > endDateStr ||
      p.trainingGroup !== groupKey ||
      !desiredKeys.has(key)
    ) {
      toUnschedule.push({
        workoutId: p.workoutId,
        trainingGroup: p.trainingGroup,
        garminScheduleId: p.garminScheduleId ?? null,
        garminWorkoutId: p.garminWorkoutId ?? null,
      });
    }
  }

  const batchSignature =
    toPush.length === 0 && toUnschedule.length === 0
      ? ''
      : [
          ...toPush.map((p) => `P:${p.workoutId}:${p.trainingGroup}:${p.syncHash}`),
          ...toUnschedule.map(
            (u) =>
              `U:${u.workoutId}:${u.trainingGroup}:${u.garminScheduleId ?? ''}:${u.garminWorkoutId ?? ''}`
          ),
        ]
          .sort()
          .join('|');

  return { endDateStr, toPush, toUnschedule, batchSignature };
}

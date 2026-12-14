import type {
  AnyTrainingGroup,
  PracticeFlowBlock,
  Routine,
  TrainingBand,
  VdotEntry,
  Workout,
  WorkoutCategory,
  WorkoutLog,
} from '../types/domain';
import { resolveAdultWorkoutPrescription } from './adultPlanner';
import type { MonthlyPlanModel } from './monthlyPlan';
import {
  getRoutineDefaultSlot,
  isStridesRoutine,
  isStridesRoutineName,
} from '../lib/practiceFlow';
import { estimatePrescribedMinutesAndMiles, resolveGroupPrescription } from './schedule';
import { addDaysIso, getMondayOfIsoDate } from './weeklyPlanner';

const KEY_SESSION_CATEGORIES = new Set<string>([
  'Tempo',
  'Progression',
  'PPM',
  'Fartlek',
  'Intervals',
  'Long Run',
  'Race / Meet',
  'Speed Endurance',
  'Special Endurance',
  'Lactate Tolerance',
  'Max Velocity / Flys',
  'Block Starts / Accel',
  'Hurdle Rhythm',
]);

export function isCompletedLogStatus(status: string): boolean {
  return status === 'Completed' || status === 'OYO Completed' || status === 'Modified';
}

export function pickInitialSelectedDate(
  weekWorkouts: Workout[],
  todayIso: string
): string | null {
  if (weekWorkouts.length === 0) return null;
  const exactToday = weekWorkouts.find((w) => w.workoutDate === todayIso);
  if (exactToday) return exactToday.workoutDate;
  const upcoming = weekWorkouts.find((w) => w.workoutDate >= todayIso);
  if (upcoming) return upcoming.workoutDate;
  return weekWorkouts[0]?.workoutDate ?? null;
}

export interface WeekSummaryStats {
  plannedMiles: number;
  plannedMinutes: number;
  plannedSessions: number;
  keySessions: number;
  loggedMiles: number;
  loggedMinutes: number;
  completedSessions: number;
  completionPct: number;
}

export function computeWeekSummaryStats(params: {
  weekWorkouts: Workout[];
  logsByDate: Map<string, WorkoutLog>;
  selectedGroup: AnyTrainingGroup;
  isCompPhase: boolean;
  isAdultMode: boolean;
  trainingBands: TrainingBand[];
  vdotEntry: VdotEntry;
}): WeekSummaryStats {
  const {
    weekWorkouts,
    logsByDate,
    selectedGroup,
    isCompPhase,
    isAdultMode,
    trainingBands,
    vdotEntry,
  } = params;

  let plannedMiles = 0;
  let plannedMinutes = 0;
  let plannedSessions = 0;
  let keySessions = 0;
  let loggedMiles = 0;
  let loggedMinutes = 0;
  let completedSessions = 0;

  const countedLogDates = new Set<string>();

  for (const w of weekWorkouts) {
    const rx = isAdultMode
      ? resolveAdultWorkoutPrescription(w)
      : resolveGroupPrescription(w, selectedGroup, isCompPhase, trainingBands);
    const effectiveCategory: WorkoutCategory = rx.workoutCategory ?? w.workoutCategory;

    if (effectiveCategory !== 'Off') {
      plannedSessions++;
      if (KEY_SESSION_CATEGORIES.has(effectiveCategory)) {
        keySessions++;
      }
      const est = estimatePrescribedMinutesAndMiles(rx, vdotEntry, effectiveCategory);
      plannedMiles += est.miles ?? 0;
      plannedMinutes += est.minutes ?? 0;
    }

    const log = logsByDate.get(w.workoutDate);
    if (log) {
      countedLogDates.add(w.workoutDate);
      loggedMiles += log.actualMiles ?? 0;
      loggedMinutes += log.actualMinutes ?? 0;
      if (isCompletedLogStatus(log.completionStatus)) {
        completedSessions++;
      }
    }
  }

  // Also include ad-hoc logs within the same Mon-Sun week on unscheduled dates
  const sampleDate = weekWorkouts[0]?.workoutDate;
  if (sampleDate) {
    const monIso = getMondayOfIsoDate(sampleDate);
    const sunIso = addDaysIso(monIso, 6);
    for (const [logDate, log] of logsByDate.entries()) {
      if (countedLogDates.has(logDate)) continue;
      if (logDate >= monIso && logDate <= sunIso) {
        loggedMiles += log.actualMiles ?? 0;
        loggedMinutes += log.actualMinutes ?? 0;
        if (isCompletedLogStatus(log.completionStatus)) {
          completedSessions++;
        }
      }
    }
  }

  return {
    plannedMiles: Math.round(plannedMiles * 10) / 10,
    plannedMinutes: Math.round(plannedMinutes),
    plannedSessions,
    keySessions,
    loggedMiles: Math.round(loggedMiles * 10) / 10,
    loggedMinutes: Math.round(loggedMinutes),
    completedSessions,
    completionPct:
      plannedSessions > 0
        ? Math.min(100, Math.round((completedSessions / plannedSessions) * 100))
        : 0,
  };
}

export interface AthleteMonthSummary {
  weekLoggedByMonday: Record<
    string,
    {
      miles: number;
      minutes: number;
      completedCount: number;
    }
  >;
  loggedMilesInMonth: number;
  loggedMinutesInMonth: number;
  completedRunsInMonth: number;
  plannedMilesInMonth: number;
  plannedSessionsInMonth: number;
}

export function buildAthleteMonthSummary(
  model: MonthlyPlanModel,
  logsByDate: Map<string, WorkoutLog>
): AthleteMonthSummary {
  const weekLoggedByMonday: AthleteMonthSummary['weekLoggedByMonday'] = {};
  let loggedMilesInMonth = 0;
  let loggedMinutesInMonth = 0;
  let completedRunsInMonth = 0;

  for (const row of model.weeks) {
    let weekMiles = 0;
    let weekMinutes = 0;
    let weekCompleted = 0;

    for (const cell of row.days) {
      const log = logsByDate.get(cell.date);
      if (!log) continue;

      const miles = log.actualMiles ?? 0;
      const mins = log.actualMinutes ?? 0;
      const completed = isCompletedLogStatus(log.completionStatus);

      weekMiles += miles;
      weekMinutes += mins;
      if (completed) weekCompleted++;

      if (cell.inCurrentMonth) {
        loggedMilesInMonth += miles;
        loggedMinutesInMonth += mins;
        if (completed) completedRunsInMonth++;
      }
    }

    weekLoggedByMonday[row.mondayIso] = {
      miles: Math.round(weekMiles * 10) / 10,
      minutes: Math.round(weekMinutes),
      completedCount: weekCompleted,
    };
  }

  return {
    weekLoggedByMonday,
    loggedMilesInMonth: Math.round(loggedMilesInMonth * 10) / 10,
    loggedMinutesInMonth: Math.round(loggedMinutesInMonth),
    completedRunsInMonth,
    plannedMilesInMonth: model.totalMonthMiles,
    plannedSessionsInMonth: model.plannedSessionsInMonth,
  };
}

export function shouldAutoCollapseWorkoutCard(params: {
  workoutDate: string;
  todayIso: string;
  existingLog: WorkoutLog | null;
  isOff: boolean;
}): boolean {
  const { workoutDate, todayIso, existingLog, isOff } = params;
  if (existingLog != null && isCompletedLogStatus(existingLog.completionStatus)) {
    return true;
  }
  if (workoutDate < todayIso) {
    return true;
  }
  if (isOff && workoutDate !== todayIso) {
    return true;
  }
  return false;
}

export function isCategoryRedundantWithTitle(category: string, title: string): boolean {
  const cleanTitle = title.trim();
  if (!cleanTitle) return false;
  if (cleanTitle.toLowerCase().includes(category.toLowerCase())) return true;
  if (category === 'Easy / Base Run' && /\b(easy|base)\b/i.test(cleanTitle)) return true;
  if (category === 'Long Run' && /\blong\s+run\b/i.test(cleanTitle)) return true;
  if (category === 'Recovery / XT' && /\b(recovery|cross[- ]?train(?:ing)?|xt)\b/i.test(cleanTitle)) {
    return true;
  }
  if (category === 'Off' && /\boff\b/i.test(cleanTitle)) return true;
  return false;
}

export function formatCompactPaceLabel(
  zoneLabel: string,
  category: string,
  vdot: number
): string {
  if (
    (category === 'Easy / Base Run' || category === 'Long Run') &&
    /^easy\s*\/\s*long/i.test(zoneLabel.trim())
  ) {
    return `Target Pace (VDOT ${vdot})`;
  }
  return zoneLabel;
}

export interface ScheduleFlowStepItem {
  key: string;
  slot: 'pre' | 'post';
  label: string;
  detail?: string;
  routineName?: string;
  stridesOverride?: string;
}

export function buildUnifiedScheduleFlow(params: {
  flowBlocks: PracticeFlowBlock[];
  routines: string[];
  strides: string;
  showChronologicalFlow: boolean;
  allRoutines: Routine[];
}): { preItems: ScheduleFlowStepItem[]; postItems: ScheduleFlowStepItem[] } {
  const { flowBlocks, routines, strides, showChronologicalFlow, allRoutines } = params;
  const cleanStrides = strides.trim();
  const stridesRoutine = allRoutines.find(isStridesRoutine);
  const stridesRoutineName = allRoutines.length === 0 ? 'Strides' : stridesRoutine?.name;
  const preItems: ScheduleFlowStepItem[] = [];
  const postItems: ScheduleFlowStepItem[] = [];

  if (showChronologicalFlow) {
    const workoutIdx = flowBlocks.findIndex((b) => b.kind === 'workout');
    let seenStrides = false;

    flowBlocks.forEach((block, idx) => {
      if (block.kind === 'workout') return;
      const slot: 'pre' | 'post' = workoutIdx >= 0 && idx < workoutIdx ? 'pre' : 'post';
      const target = slot === 'pre' ? preItems : postItems;

      if (block.kind === 'strides' || (block.kind === 'routine' && isStridesRoutineName(block.routineName))) {
        if (seenStrides) return;
        if (!cleanStrides && block.kind !== 'routine') return;
        seenStrides = true;
        target.push({
          key: `flow-${idx}-Strides`,
          slot,
          label: 'Strides',
          ...(cleanStrides ? { detail: cleanStrides, stridesOverride: cleanStrides } : {}),
          ...(stridesRoutineName ? { routineName: stridesRoutineName } : {}),
        });
        return;
      }

      if (block.kind === 'routine' && block.routineName) {
        target.push({
          key: `flow-${idx}-${block.routineName}`,
          slot,
          label: block.routineName,
          routineName: block.routineName,
        });
      }
    });

    return { preItems, postItems };
  }

  let legacyStridesSlot: 'pre' | 'post' | null = null;
  for (const rName of routines) {
    const slot: 'pre' | 'post' =
      getRoutineDefaultSlot(rName, allRoutines) === 'before' ? 'pre' : 'post';
    if (isStridesRoutineName(rName)) {
      if (!legacyStridesSlot) legacyStridesSlot = slot;
      continue;
    }
    const item: ScheduleFlowStepItem = {
      key: `routine-${slot}-${rName}`,
      slot,
      label: rName,
      routineName: rName,
    };
    if (slot === 'pre') {
      preItems.push(item);
    } else {
      postItems.push(item);
    }
  }

  if (cleanStrides || legacyStridesSlot) {
    const slot = legacyStridesSlot ?? 'post';
    const item: ScheduleFlowStepItem = {
      key: 'strides-rx',
      slot,
      label: 'Strides',
      ...(cleanStrides ? { detail: cleanStrides, stridesOverride: cleanStrides } : {}),
      ...(stridesRoutineName ? { routineName: stridesRoutineName } : {}),
    };
    if (slot === 'pre') {
      preItems.push(item);
    } else {
      postItems.unshift(item);
    }
  }

  return { preItems, postItems };
}

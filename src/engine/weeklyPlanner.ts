import type {
  AnyTrainingGroup,
  Athlete,
  GroupPrescription,
  PlanTemplate,
  PlanTemplateDay,
  RaceResult,
  Season,
  StructuredCellFields,
  StructuredStepNode,
  TrainingGroup,
  VdotEntry,
  Workout,
  WorkoutCategory,
} from '../types/domain';
import {
  formatStructuredToPrescription,
  isStructuredWuCdCategory,
  levelMinutesFromBlue,
  parsePrescriptionToStructured,
} from './cellFormatter';
import {
  TRAINING_GROUPS,
  computeLeveledPrescription,
  computeSeasonPhase,
  estimatePrescribedMinutesAndMiles,
  isAutoLevelCategory,
  resolveGroupPrescription,
  sanitizeWorkoutOnCategoryChange,
} from './schedule';
import { getVdotEntry, resolveAthleteVdot } from './vdot';

export interface WeeklyDraftDay {
  date: string; // YYYY-MM-DD
  dayIndex: number; // 0 = Mon .. 6 = Sun
  workout: Workout;
  linkedGroups: Record<TrainingGroup, boolean>;
}

export interface SeasonWeekOption {
  weekNum: number;
  mondayIso: string;
  label: string;
  existingCount: number;
  isCurrentWeek: boolean;
}

export interface CopyWeekSourceItem {
  key: string;
  seasonId: string;
  weekNum: number;
  label: string;
  mondayIso: string;
  workouts: Workout[];
}

export interface CopySourcesBundle {
  currentSeasonWeeks: CopyWeekSourceItem[];
  pastSeasonGroups: { season: Season; weeks: CopyWeekSourceItem[] }[];
  templates: PlanTemplate[];
}

export interface WeeklyGroupTotal {
  totalMinutes: number;
  estMiles: number;
  prevMiles: number | null;
  deltaPct: number | null;
  hasJumpWarning: boolean;
}

const DEFAULT_GROUP_VDOTS: Record<AnyTrainingGroup, number> = {
  Blue: 52,
  Red: 48,
  Gold: 45,
  Green: 42,
  Orange: 39,
  Varsity: 53,
  JV: 46,
  Alt: 44,
};

export function addDaysIso(isoDate: string, delta: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

/**
 * Maps any YYYY-MM-DD date back to the Monday of that ISO training week (Mon..Sun).
 */
export function getMondayOfIsoDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  const utcDay = dt.getUTCDay(); // 0=Sun, 1=Mon .. 6=Sat
  const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  dt.setUTCDate(dt.getUTCDate() + offsetToMonday);
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns 0 = Monday .. 6 = Sunday for any YYYY-MM-DD date.
 */
export function getMonToSunIndex(isoDate: string): number {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  const utcDay = dt.getUTCDay();
  return utcDay === 0 ? 6 : utcDay - 1;
}

export function getWeekDatesFromMonday(mondayIso: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysIso(mondayIso, i));
}

function formatShortMd(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function cloneStepNodes(nodes: StructuredStepNode[]): StructuredStepNode[] {
  return nodes.map((n) => ({
    ...n,
    children: n.children ? cloneStepNodes(n.children) : undefined,
  }));
}

function clonePrescriptions(
  rxMap: Partial<Record<AnyTrainingGroup, GroupPrescription>>
): Partial<Record<AnyTrainingGroup, GroupPrescription>> {
  const copy: Partial<Record<AnyTrainingGroup, GroupPrescription>> = {};
  for (const [k, v] of Object.entries(rxMap) as [
    AnyTrainingGroup,
    GroupPrescription | undefined,
  ][]) {
    if (v) {
      copy[k] = {
        title: v.title,
        details: v.details,
        rawText: v.rawText,
        ...(v.structured ? { structured: { ...v.structured } } : {}),
      };
    }
  }
  return copy;
}

function normalizeText(val: string | undefined | null): string {
  return (val ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function detectLinkedGroups(workout: Workout): Record<TrainingGroup, boolean> {
  const flags: Record<TrainingGroup, boolean> = {
    Blue: true,
    Red: false,
    Gold: false,
    Green: false,
    Orange: false,
  };

  if (!isAutoLevelCategory(workout.workoutCategory)) {
    return flags;
  }

  const blue = workout.groupPrescriptions.Blue;
  const blueTitle = normalizeText(blue?.title);
  const blueDetails = normalizeText(blue?.details);

  for (const g of TRAINING_GROUPS) {
    if (g === 'Blue') continue;
    const rx = workout.groupPrescriptions[g];
    if (!rx || (!rx.title.trim() && !rx.details.trim())) {
      flags[g] = true;
      continue;
    }
    if (!blue || !blueTitle) {
      flags[g] = false;
      continue;
    }
    const leveled = computeLeveledPrescription(blue, g, workout.workoutCategory);
    const rxTitle = normalizeText(rx.title);
    const rxDetails = normalizeText(rx.details);
    flags[g] =
      rxTitle === normalizeText(leveled.title) &&
      (rxDetails === '' || rxDetails === blueDetails);
  }

  return flags;
}

function materializeLinkedCells(
  workout: Workout,
  linked: Record<TrainingGroup, boolean>
): Workout {
  if (!isAutoLevelCategory(workout.workoutCategory)) {
    return workout;
  }
  const cat = workout.workoutCategory;
  const rawBlue = workout.groupPrescriptions.Blue ?? { title: '', details: '' };
  const parsedBlue = parsePrescriptionToStructured(rawBlue, cat);
  const nextRx = clonePrescriptions(workout.groupPrescriptions);

  if (parsedBlue.minutes != null && parsedBlue.minutes > 0) {
    nextRx.Blue = formatStructuredToPrescription({ minutes: parsedBlue.minutes }, cat);
    for (const g of TRAINING_GROUPS) {
      if (g === 'Blue') continue;
      if (linked[g]) {
        const leveledMin = levelMinutesFromBlue(parsedBlue.minutes, g, cat);
        nextRx[g] = formatStructuredToPrescription({ minutes: leveledMin }, cat);
      } else if (!nextRx[g]) {
        nextRx[g] = { title: '', details: '', structured: { minutes: null } };
      }
    }
  } else {
    nextRx.Blue = {
      title: rawBlue.title,
      details: rawBlue.details,
      ...(rawBlue.structured ? { structured: { ...rawBlue.structured } } : {}),
    };
    for (const g of TRAINING_GROUPS) {
      if (g === 'Blue') continue;
      if (linked[g] && rawBlue.title.trim()) {
        nextRx[g] = computeLeveledPrescription(rawBlue, g, cat);
      } else if (!nextRx[g]) {
        nextRx[g] = { title: '', details: '' };
      }
    }
  }

  return {
    ...workout,
    groupPrescriptions: nextRx,
  };
}

function createBlankDayWorkout(
  date: string,
  dayIndex: number,
  weekNum: number,
  season: Season | null,
  prevSameDayWorkout: Workout | undefined
): Workout {
  const seasonId = season?.id ?? 'season-2027-track';
  const { phase } = computeSeasonPhase(date, season);
  const isSunday = dayIndex === 6;
  const isSaturday = dayIndex === 5;

  const practiceTime =
    prevSameDayWorkout?.practiceTime ||
    (isSunday ? 'On Your Own' : isSaturday ? '8:30 – 10:00a' : '3:30 – 5:00p');
  const location =
    prevSameDayWorkout?.location || (isSunday ? 'OYO' : 'Cathedral Track');
  const isOyo = prevSameDayWorkout ? prevSameDayWorkout.isOyo : isSunday;

  const workoutCategory: WorkoutCategory = isSunday ? 'Off' : 'Easy / Base Run';
  const baseBlue: GroupPrescription = isSunday
    ? { title: 'Off / Rest', details: '' }
    : { title: '', details: '' };

  const groupPrescriptions: Partial<Record<AnyTrainingGroup, GroupPrescription>> = {
    Blue: { ...baseBlue },
    Red: { ...baseBlue },
    Gold: { ...baseBlue },
    Green: { ...baseBlue },
    Orange: { ...baseBlue },
  };

  return {
    id: `W-${seasonId}-${date}`,
    workoutDate: date,
    seasonId,
    weekNum,
    phase,
    practiceTime,
    location,
    isOyo,
    workoutCategory,
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    groupPrescriptions,
    structuredSteps: [],
    stridesRx: '',
    routines: isSunday ? [] : ['Alpha Easy'],
    customAthletePaces: {},
    coachNotes: '',
  };
}

export function buildDraftWeek(params: {
  targetMondayIso: string;
  targetWeekNum: number;
  season: Season | null;
  seasonWorkouts: Workout[];
}): WeeklyDraftDay[] {
  const { targetMondayIso, targetWeekNum, season, seasonWorkouts } = params;
  const seasonId = season?.id ?? seasonWorkouts[0]?.seasonId ?? 'season-2027-track';

  const byDate = new Map<string, Workout>();
  for (const w of seasonWorkouts) {
    if (!season || w.seasonId === season.id) {
      byDate.set(w.workoutDate, w);
    }
  }

  const dates = getWeekDatesFromMonday(targetMondayIso);
  return dates.map((date, dayIndex) => {
    const existing = byDate.get(date);
    if (existing) {
      const cloned: Workout = {
        ...existing,
        groupPrescriptions: clonePrescriptions(existing.groupPrescriptions),
        structuredSteps: cloneStepNodes(existing.structuredSteps),
        routines: [...existing.routines],
        customAthletePaces: { ...existing.customAthletePaces },
      };
      const linked = detectLinkedGroups(cloned);
      return {
        date,
        dayIndex,
        workout: materializeLinkedCells(cloned, linked),
        linkedGroups: linked,
      };
    }

    const prevDate = addDaysIso(date, -7);
    const prevSameDay = byDate.get(prevDate);
    const blank = createBlankDayWorkout(
      date,
      dayIndex,
      targetWeekNum,
      season ? season : { id: seasonId, name: '', sport: 'Track', startDate: targetMondayIso, endDate: targetMondayIso, stateMeetDate: null, preseasonStart: null, inSeasonStart: null, compStartDate: null, postseasonStart: null, finishDate: null, isActive: true },
      prevSameDay
    );
    const linked: Record<TrainingGroup, boolean> = {
      Blue: true,
      Red: true,
      Gold: true,
      Green: true,
      Orange: true,
    };
    return {
      date,
      dayIndex,
      workout: blank,
      linkedGroups: linked,
    };
  });
}

export function updateGroupCellInDraft(
  day: WeeklyDraftDay,
  group: AnyTrainingGroup,
  field: 'title' | 'details',
  value: string
): WeeklyDraftDay {
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);
  const existingCell = nextRx[group] ?? { title: '', details: '' };
  nextRx[group] = { ...existingCell, [field]: value };

  const nextLinked = { ...day.linkedGroups };

  if (group === 'Blue') {
    const blue = nextRx.Blue!;
    if (isAutoLevelCategory(day.workout.workoutCategory)) {
      for (const g of TRAINING_GROUPS) {
        if (g === 'Blue' || !nextLinked[g]) continue;
        nextRx[g] = blue.title.trim()
          ? computeLeveledPrescription(blue, g, day.workout.workoutCategory)
          : { title: '', details: blue.details };
      }
    }
  } else if (group !== 'Varsity' && group !== 'JV' && group !== 'Alt') {
    nextLinked[group] = false;
  }

  return {
    ...day,
    workout: {
      ...day.workout,
      groupPrescriptions: nextRx,
    },
    linkedGroups: nextLinked,
  };
}

export function updateStructuredCellInDraft(
  day: WeeklyDraftDay,
  group: AnyTrainingGroup,
  patch: Partial<StructuredCellFields>
): WeeklyDraftDay {
  const cat = day.workout.workoutCategory;
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);
  const currentFields = parsePrescriptionToStructured(nextRx[group], cat);
  const mergedFields: StructuredCellFields = { ...currentFields, ...patch };
  nextRx[group] = formatStructuredToPrescription(mergedFields, cat);

  const nextLinked = { ...day.linkedGroups };
  let nextPaceZone = day.workout.primaryPaceZone;
  let nextRepDistanceM = day.workout.repDistanceM;

  if (group === 'Blue') {
    if (isAutoLevelCategory(cat)) {
      const blueMin = mergedFields.minutes ?? null;
      for (const g of TRAINING_GROUPS) {
        if (g === 'Blue' || !nextLinked[g]) continue;
        const leveledMin = levelMinutesFromBlue(blueMin, g, cat);
        nextRx[g] = formatStructuredToPrescription({ minutes: leveledMin }, cat);
      }
    }

    // Auto-align Tempo pace zone based on Tempo minutes
    if (cat === 'Tempo' && mergedFields.mainValue != null && mergedFields.mainValue > 0) {
      const mins = mergedFields.mainValue;
      nextPaceZone = mins <= 25 ? 'Tempo_25' : mins <= 35 ? 'Tempo_30' : 'Tempo_45';
    }

    // Auto-sync repDistanceM on Intervals
    if (cat === 'Intervals' && mergedFields.workAmount != null && mergedFields.workAmount > 0) {
      nextRepDistanceM =
        mergedFields.workUnit === 'mi'
          ? Math.round(mergedFields.workAmount * 1609.344)
          : Math.round(mergedFields.workAmount);
    }
  } else if (group !== 'Varsity' && group !== 'JV' && group !== 'Alt') {
    nextLinked[group] = false;
  }

  return {
    ...day,
    workout: {
      ...day.workout,
      primaryPaceZone: nextPaceZone,
      repDistanceM: nextRepDistanceM,
      groupPrescriptions: nextRx,
    },
    linkedGroups: nextLinked,
  };
}

export function changeDayCategoryInDraft(
  day: WeeklyDraftDay,
  nextCategory: WorkoutCategory
): WeeklyDraftDay {
  const sanitized = sanitizeWorkoutOnCategoryChange(day.workout, nextCategory);
  const shouldKeepRep = nextCategory === 'Intervals' || nextCategory === 'Race / Meet';
  const baseWorkout: Workout = {
    ...sanitized,
    repDistanceM: shouldKeepRep ? sanitized.repDistanceM : null,
  };

  if (nextCategory === 'Off') {
    const offRx = clonePrescriptions(baseWorkout.groupPrescriptions);
    for (const g of TRAINING_GROUPS) {
      offRx[g] = formatStructuredToPrescription({}, 'Off');
    }
    return {
      ...day,
      workout: {
        ...baseWorkout,
        groupPrescriptions: offRx,
      },
    };
  }

  if (isAutoLevelCategory(nextCategory)) {
    const nextRx = clonePrescriptions(baseWorkout.groupPrescriptions);
    for (const g of TRAINING_GROUPS) {
      if (g === 'Blue' || !day.linkedGroups[g]) {
        const parsed = parsePrescriptionToStructured(nextRx[g], nextCategory);
        if (parsed.minutes != null && parsed.minutes > 0) {
          nextRx[g] = formatStructuredToPrescription({ minutes: parsed.minutes }, nextCategory);
        }
      }
    }
    const materialized = materializeLinkedCells(
      { ...baseWorkout, groupPrescriptions: nextRx },
      day.linkedGroups
    );
    return {
      ...day,
      workout: materialized,
    };
  }

  if (nextCategory === 'Recovery / XT' || nextCategory === 'Premeet') {
    const nextRx = clonePrescriptions(baseWorkout.groupPrescriptions);
    for (const g of TRAINING_GROUPS) {
      const parsed = parsePrescriptionToStructured(nextRx[g], nextCategory);
      nextRx[g] = formatStructuredToPrescription(
        {
          minutes: parsed.minutes ?? null,
          ...(nextCategory === 'Recovery / XT'
            ? { mainWorkout: parsed.mainWorkout || 'Recovery Run' }
            : {}),
        },
        nextCategory
      );
    }
    return {
      ...day,
      workout: {
        ...baseWorkout,
        groupPrescriptions: nextRx,
      },
    };
  }

  if (isStructuredWuCdCategory(nextCategory)) {
    const nextRx = clonePrescriptions(baseWorkout.groupPrescriptions);
    const defaultWu = nextCategory === 'Race / Meet' ? 15 : 10;
    const defaultCd = 10;
    const stripDefaultLabel = (text: string | undefined) =>
      text && /\b(easy run|long run|off\s*\/\s*rest)\b/i.test(text) ? '' : text ?? '';

    const applyDefaults = (parsed: StructuredCellFields): StructuredCellFields => {
      const cleaned: StructuredCellFields = {
        ...parsed,
        mainWorkout: stripDefaultLabel(parsed.mainWorkout),
        warmupMin: parsed.warmupMin ?? defaultWu,
        cooldownMin: parsed.cooldownMin ?? defaultCd,
      };
      if (nextCategory === 'PPM') {
        cleaned.mainUnit = parsed.mainUnit ?? 'mi';
      } else if (nextCategory === 'Tempo' || nextCategory === 'Progression') {
        cleaned.mainUnit = 'min';
      } else if (nextCategory === 'Fartlek') {
        cleaned.workUnit = parsed.workUnit === 'sec' ? 'sec' : 'min';
        cleaned.recoveryUnit = parsed.recoveryUnit === 'sec' ? 'sec' : 'min';
      } else if (nextCategory === 'Intervals') {
        cleaned.workUnit = parsed.workUnit === 'mi' ? 'mi' : 'm';
        cleaned.recoveryUnit = parsed.recoveryUnit ?? 'min';
      } else if (nextCategory === 'Race / Meet') {
        cleaned.mainWorkout = cleaned.mainWorkout || '5K';
      }
      return cleaned;
    };

    const blueParsed = parsePrescriptionToStructured(nextRx.Blue, nextCategory);
    nextRx.Blue = formatStructuredToPrescription(applyDefaults(blueParsed), nextCategory);

    for (const g of TRAINING_GROUPS) {
      if (g === 'Blue') continue;
      const existing = nextRx[g];
      if (existing && (existing.title.trim() || existing.details.trim())) {
        const parsed = parsePrescriptionToStructured(existing, nextCategory);
        nextRx[g] = formatStructuredToPrescription(applyDefaults(parsed), nextCategory);
      } else {
        nextRx[g] = formatStructuredToPrescription(applyDefaults({}), nextCategory);
      }
    }

    return {
      ...day,
      workout: {
        ...baseWorkout,
        groupPrescriptions: nextRx,
      },
    };
  }

  return {
    ...day,
    workout: baseWorkout,
  };
}

export function resyncOrCopyBlueDown(day: WeeklyDraftDay): WeeklyDraftDay {
  const cat = day.workout.workoutCategory;
  const blue = day.workout.groupPrescriptions.Blue ?? { title: '', details: '' };
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);

  if (isAutoLevelCategory(cat)) {
    const nextLinked: Record<TrainingGroup, boolean> = {
      Blue: true,
      Red: true,
      Gold: true,
      Green: true,
      Orange: true,
    };
    return {
      ...day,
      workout: materializeLinkedCells(day.workout, nextLinked),
      linkedGroups: nextLinked,
    };
  }

  for (const g of TRAINING_GROUPS) {
    if (g === 'Blue') continue;
    nextRx[g] = {
      title: blue.title,
      details: blue.details,
      ...(blue.structured ? { structured: { ...blue.structured } } : {}),
    };
  }

  return {
    ...day,
    workout: {
      ...day.workout,
      groupPrescriptions: nextRx,
    },
    linkedGroups: {
      Blue: true,
      Red: false,
      Gold: false,
      Green: false,
      Orange: false,
    },
  };
}

export function relinkSingleGroup(
  day: WeeklyDraftDay,
  group: TrainingGroup
): WeeklyDraftDay {
  if (group === 'Blue') return day;
  const cat = day.workout.workoutCategory;
  const nextLinked = { ...day.linkedGroups, [group]: true };
  const blue = day.workout.groupPrescriptions.Blue ?? { title: '', details: '' };
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);

  if (isAutoLevelCategory(cat)) {
    const parsedBlue = parsePrescriptionToStructured(blue, cat);
    if (parsedBlue.minutes != null && parsedBlue.minutes > 0) {
      const leveledMin = levelMinutesFromBlue(parsedBlue.minutes, group, cat);
      nextRx[group] = formatStructuredToPrescription({ minutes: leveledMin }, cat);
    } else {
      nextRx[group] = blue.title.trim()
        ? computeLeveledPrescription(blue, group, cat)
        : { title: '', details: blue.details };
    }
  } else {
    nextRx[group] = {
      title: blue.title,
      details: blue.details,
      ...(blue.structured ? { structured: { ...blue.structured } } : {}),
    };
  }

  return {
    ...day,
    workout: {
      ...day.workout,
      groupPrescriptions: nextRx,
    },
    linkedGroups: nextLinked,
  };
}

export function buildSeasonWeekOptions(
  season: Season | null,
  seasonWorkouts: Workout[],
  todayIso: string
): SeasonWeekOption[] {
  const filtered = season
    ? seasonWorkouts.filter((w) => w.seasonId === season.id)
    : seasonWorkouts;

  const sortedByDate = [...filtered].sort((a, b) =>
    a.workoutDate.localeCompare(b.workoutDate)
  );
  const weekToMonday = new Map<number, string>();
  const weekCounts = new Map<number, number>();
  let maxExistingWeek = 0;

  for (const w of sortedByDate) {
    maxExistingWeek = Math.max(maxExistingWeek, w.weekNum);
    weekCounts.set(w.weekNum, (weekCounts.get(w.weekNum) ?? 0) + 1);
    if (!weekToMonday.has(w.weekNum)) {
      weekToMonday.set(w.weekNum, getMondayOfIsoDate(w.workoutDate));
    }
  }

  let week1Monday: string;
  if (weekToMonday.has(1)) {
    week1Monday = weekToMonday.get(1)!;
  } else if (sortedByDate.length > 0) {
    const firstW = sortedByDate[0];
    const firstMon = getMondayOfIsoDate(firstW.workoutDate);
    week1Monday = addDaysIso(firstMon, -7 * Math.max(0, firstW.weekNum - 1));
  } else if (season?.startDate) {
    week1Monday = getMondayOfIsoDate(season.startDate);
  } else {
    week1Monday = getMondayOfIsoDate(todayIso);
  }

  const todayMonday = getMondayOfIsoDate(todayIso);
  const diffDaysToday = Math.round(
    (new Date(`${todayMonday}T12:00:00Z`).getTime() -
      new Date(`${week1Monday}T12:00:00Z`).getTime()) /
      86400000
  );
  const currentWeekNum = Math.max(1, Math.round(diffDaysToday / 7) + 1);
  const totalWeeks = Math.max(maxExistingWeek + 4, currentWeekNum + 4, 16);

  const options: SeasonWeekOption[] = [];
  for (let wk = 1; wk <= totalWeeks; wk++) {
    const mondayIso = weekToMonday.get(wk) ?? addDaysIso(week1Monday, (wk - 1) * 7);
    const sundayIso = addDaysIso(mondayIso, 6);
    const count = weekCounts.get(wk) ?? 0;
    const isCurrentWeek = mondayIso === todayMonday;
    options.push({
      weekNum: wk,
      mondayIso,
      label: `Wk ${wk} (${formatShortMd(mondayIso)} – ${formatShortMd(sundayIso)})${
        isCurrentWeek ? ' • Now' : count === 0 ? ' • Empty' : ''
      }`,
      existingCount: count,
      isCurrentWeek,
    });
  }

  return options;
}

export function buildCopySources(
  seasons: Season[],
  allWorkouts: Workout[],
  activeSeasonId: string | null,
  planTemplates: PlanTemplate[]
): CopySourcesBundle {
  const bySeasonWeek = new Map<string, Map<number, Workout[]>>();
  for (const w of allWorkouts) {
    let wkMap = bySeasonWeek.get(w.seasonId);
    if (!wkMap) {
      wkMap = new Map<number, Workout[]>();
      bySeasonWeek.set(w.seasonId, wkMap);
    }
    const arr = wkMap.get(w.weekNum) ?? [];
    arr.push(w);
    wkMap.set(w.weekNum, arr);
  }

  const toWeekItems = (seasonId: string, seasonPrefix?: string): CopyWeekSourceItem[] => {
    const wkMap = bySeasonWeek.get(seasonId);
    if (!wkMap) return [];
    return [...wkMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([weekNum, list]) => {
        const sorted = [...list].sort((a, b) => a.workoutDate.localeCompare(b.workoutDate));
        const mondayIso = getMondayOfIsoDate(sorted[0].workoutDate);
        const sundayIso = addDaysIso(mondayIso, 6);
        const dateSpan = `${formatShortMd(mondayIso)} – ${formatShortMd(sundayIso)}`;
        return {
          key: `week:${seasonId}:${weekNum}`,
          seasonId,
          weekNum,
          mondayIso,
          workouts: sorted,
          label: seasonPrefix
            ? `${seasonPrefix} — Week ${weekNum} (${dateSpan})`
            : `Week ${weekNum} (${dateSpan})`,
        };
      });
  };

  const currentSeasonWeeks = activeSeasonId ? toWeekItems(activeSeasonId) : [];

  const pastSeasonGroups = seasons
    .filter((s) => s.id !== activeSeasonId)
    .map((s) => ({
      season: s,
      weeks: toWeekItems(s.id, s.name),
    }))
    .filter((g) => g.weeks.length > 0);

  return {
    currentSeasonWeeks,
    pastSeasonGroups,
    templates: planTemplates,
  };
}

export function copyWeekIntoDraft(params: {
  sourceWorkouts: Workout[];
  targetMondayIso: string;
  targetWeekNum: number;
  season: Season | null;
  existingTargetWorkouts: Record<string, Workout>;
}): WeeklyDraftDay[] {
  const { sourceWorkouts, targetMondayIso, targetWeekNum, season, existingTargetWorkouts } = params;
  const seasonId = season?.id ?? 'season-2027-track';

  const sourceByDayIdx = new Map<number, Workout>();
  for (const w of sourceWorkouts) {
    const idx = getMonToSunIndex(w.workoutDate);
    if (!sourceByDayIdx.has(idx)) {
      sourceByDayIdx.set(idx, w);
    }
  }

  const dates = getWeekDatesFromMonday(targetMondayIso);
  return dates.map((date, dayIndex) => {
    const src = sourceByDayIdx.get(dayIndex);
    const existingTarget = existingTargetWorkouts[date];
    const targetId = existingTarget?.id ?? `W-${seasonId}-${date}`;

    if (!src) {
      const blank = createBlankDayWorkout(date, dayIndex, targetWeekNum, season, undefined);
      blank.id = targetId;
      return {
        date,
        dayIndex,
        workout: blank,
        linkedGroups: { Blue: true, Red: true, Gold: true, Green: true, Orange: true },
      };
    }

    const { phase } = computeSeasonPhase(date, season);
    const copied: Workout = {
      id: targetId,
      workoutDate: date,
      seasonId,
      weekNum: targetWeekNum,
      phase,
      practiceTime: src.practiceTime,
      location: src.location,
      isOyo: src.isOyo,
      workoutCategory: src.workoutCategory,
      primaryPaceZone: src.primaryPaceZone,
      repDistanceM: src.repDistanceM,
      groupPrescriptions: clonePrescriptions(src.groupPrescriptions),
      structuredSteps: cloneStepNodes(src.structuredSteps),
      stridesRx: src.stridesRx,
      routines: [...src.routines],
      customAthletePaces: {},
      coachNotes: src.coachNotes,
    };

    const linked = detectLinkedGroups(copied);
    return {
      date,
      dayIndex,
      workout: materializeLinkedCells(copied, linked),
      linkedGroups: linked,
    };
  });
}

export function copyTemplateIntoDraft(params: {
  template: PlanTemplate;
  targetMondayIso: string;
  targetWeekNum: number;
  season: Season | null;
  existingTargetWorkouts: Record<string, Workout>;
}): WeeklyDraftDay[] {
  const { template, targetMondayIso, targetWeekNum, season, existingTargetWorkouts } = params;
  const seasonId = season?.id ?? 'season-2027-track';

  const byOffset = new Map<number, PlanTemplateDay>();
  for (const d of template.days) {
    if (d.dayOffset >= 0 && d.dayOffset <= 6 && !byOffset.has(d.dayOffset)) {
      byOffset.set(d.dayOffset, d);
    }
  }

  const dates = getWeekDatesFromMonday(targetMondayIso);
  return dates.map((date, dayIndex) => {
    const src = byOffset.get(dayIndex);
    const existingTarget = existingTargetWorkouts[date];
    const targetId = existingTarget?.id ?? `W-${seasonId}-${date}`;

    if (!src) {
      const blank = createBlankDayWorkout(date, dayIndex, targetWeekNum, season, undefined);
      blank.id = targetId;
      return {
        date,
        dayIndex,
        workout: blank,
        linkedGroups: { Blue: true, Red: true, Gold: true, Green: true, Orange: true },
      };
    }

    const { phase } = computeSeasonPhase(date, season);
    const stamped: Workout = {
      id: targetId,
      workoutDate: date,
      seasonId,
      weekNum: targetWeekNum,
      phase,
      practiceTime: src.practiceTime,
      location: src.location,
      isOyo: src.isOyo,
      workoutCategory: src.workoutCategory,
      primaryPaceZone: src.primaryPaceZone,
      repDistanceM: src.repDistanceM,
      groupPrescriptions: clonePrescriptions(src.groupPrescriptions),
      structuredSteps: cloneStepNodes(src.structuredSteps),
      stridesRx: src.stridesRx,
      routines: [...src.routines],
      customAthletePaces: {},
      coachNotes: src.coachNotes,
    };

    const linked = detectLinkedGroups(stamped);
    return {
      date,
      dayIndex,
      workout: materializeLinkedCells(stamped, linked),
      linkedGroups: linked,
    };
  });
}

export function draftWeekToTemplate(
  days: WeeklyDraftDay[],
  name: string,
  season: Season | null
): PlanTemplate {
  const templateDays: PlanTemplateDay[] = days.map((d) => ({
    dayOffset: d.dayIndex,
    practiceTime: d.workout.practiceTime,
    location: d.workout.location,
    isOyo: d.workout.isOyo,
    workoutCategory: d.workout.workoutCategory,
    primaryPaceZone: d.workout.primaryPaceZone,
    repDistanceM: d.workout.repDistanceM,
    groupPrescriptions: clonePrescriptions(d.workout.groupPrescriptions),
    structuredSteps: cloneStepNodes(d.workout.structuredSteps),
    stridesRx: d.workout.stridesRx,
    routines: [...d.workout.routines],
    coachNotes: d.workout.coachNotes,
  }));

  return {
    id: `TPL-${Date.now()}`,
    name: name.trim() || `${season?.name ?? 'Season'} Week ${days[0]?.workout.weekNum ?? 1}`,
    sport: season?.sport ?? 'Track',
    durationWeeks: 1,
    days: templateDays,
    updatedAt: new Date().toISOString(),
  };
}

function resolveMedianGroupVdots(
  athletes: Athlete[],
  results: RaceResult[],
  activeSeasonId: string | null
): Record<AnyTrainingGroup, number> {
  const result = { ...DEFAULT_GROUP_VDOTS };
  const buckets = new Map<AnyTrainingGroup, number[]>();

  for (const a of athletes) {
    if (!a.isActive) continue;
    const resolved = resolveAthleteVdot(a, results, activeSeasonId);
    const arr = buckets.get(a.trainingGroup) ?? [];
    arr.push(resolved.activeVdot);
    buckets.set(a.trainingGroup, arr);

    if (a.postseasonGroup) {
      const pArr = buckets.get(a.postseasonGroup) ?? [];
      pArr.push(resolved.activeVdot);
      buckets.set(a.postseasonGroup, pArr);
    }
  }

  for (const [grp, vals] of buckets.entries()) {
    if (vals.length === 0) continue;
    vals.sort((a, b) => a - b);
    result[grp] = vals[Math.floor(vals.length / 2)];
  }

  return result;
}

export function computeWeeklyGroupTotals(
  days: WeeklyDraftDay[],
  prevWeekWorkouts: Workout[],
  vdotTable: VdotEntry[],
  athletes: Athlete[],
  results: RaceResult[],
  activeSeasonId: string | null
): Record<AnyTrainingGroup, WeeklyGroupTotal> {
  const groupVdots = resolveMedianGroupVdots(athletes, results, activeSeasonId);
  const allGroups: AnyTrainingGroup[] = [...TRAINING_GROUPS, 'Varsity', 'JV', 'Alt'];

  const sumWorkouts = (list: Workout[], grp: AnyTrainingGroup) => {
    const vdotEntry = getVdotEntry(groupVdots[grp], vdotTable);
    let totalMinutes = 0;
    let estMiles = 0;
    const isPost = grp === 'Varsity' || grp === 'JV' || grp === 'Alt';

    for (const w of list) {
      if (w.workoutCategory === 'Off') continue;
      const rx = resolveGroupPrescription(w, grp, isPost);
      const { minutes, miles } = estimatePrescribedMinutesAndMiles(rx, vdotEntry);
      if (minutes != null) totalMinutes += minutes;
      if (miles != null) estMiles += miles;
    }

    return {
      totalMinutes: Math.round(totalMinutes),
      estMiles: Math.round(estMiles * 10) / 10,
    };
  };

  const currWorkouts = days.map((d) => d.workout);
  const totals = {} as Record<AnyTrainingGroup, WeeklyGroupTotal>;

  for (const grp of allGroups) {
    const curr = sumWorkouts(currWorkouts, grp);
    const prev = prevWeekWorkouts.length > 0 ? sumWorkouts(prevWeekWorkouts, grp) : null;
    const prevMiles = prev ? prev.estMiles : null;
    const deltaPct =
      prevMiles != null && prevMiles > 0
        ? Math.round(((curr.estMiles - prevMiles) / prevMiles) * 100)
        : null;
    const hasJumpWarning =
      prevMiles != null && prevMiles >= 10 && deltaPct != null && deltaPct > 20;

    totals[grp] = {
      totalMinutes: curr.totalMinutes,
      estMiles: curr.estMiles,
      prevMiles,
      deltaPct,
      hasJumpWarning,
    };
  }

  return totals;
}

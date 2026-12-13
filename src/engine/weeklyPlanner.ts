import type {
  AnyTrainingGroup,
  Athlete,
  DisciplineId,
  GroupPrescription,
  PaceZone,
  PlanTemplate,
  PlanTemplateDay,
  RaceResult,
  Season,
  StructuredCellFields,
  StructuredStepNode,
  TenantWorkoutType,
  TrainingBand,
  TrainingGroup,
  VdotEntry,
  VolumeUnit,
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
  type BandOrderInput,
  TRAINING_GROUPS,
  computeLeveledPrescription,
  computeSeasonPhase,
  estimatePrescribedMinutesAndMiles,
  extractBandIds,
  isAutoLevelCategory,
  resolveGroupPrescription,
  sanitizeWorkoutOnCategoryChange,
} from './schedule';
import {
  DISCIPLINE_DISPLAY_ORDER,
  applyDisciplineDayDetailsToWorkout,
  doesBandAutoCascade,
  getBandDiscipline,
  getDisciplineLeaderBandId,
  getSubgroupsForDiscipline,
  normalizeDisciplineDetailsMap,
  normalizeWorkoutCategory,
  resolveWorkoutTemplate,
} from '../lib/disciplines';
import { estimatePrescribedSprintMeters } from './sprintPaces';
import { defaultPaceZoneForCategory, getVdotEntry, resolveAthleteVdot } from './vdot';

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
  totalMeters: number;
  highIntensityMeters: number;
  prevMeters: number | null;
  meterDeltaPct: number | null;
  hasMeterJumpWarning: boolean;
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
  return nodes.map((n) =>
    n.kind === 'repeat'
      ? {
          ...n,
          steps: n.steps.map((ch) => ({ ...ch, target: { ...ch.target } })),
        }
      : { ...n, target: { ...n.target } }
  );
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
        ...(v.workoutCategory
          ? { workoutCategory: normalizeWorkoutCategory(v.workoutCategory) }
          : {}),
        ...(v.primaryPaceZone ? { primaryPaceZone: v.primaryPaceZone } : {}),
        ...(v.intensityPct != null ? { intensityPct: v.intensityPct } : {}),
        ...(v.structured ? { structured: { ...v.structured } } : {}),
      };
    }
  }
  return copy;
}

function normalizeText(val: string | undefined | null): string {
  return (val ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function resolveGroupDisciplineContext(
  group: AnyTrainingGroup,
  bands: BandOrderInput
): {
  disc: DisciplineId;
  discLeader: TrainingGroup;
  discGroupIds: TrainingGroup[];
} {
  const entry = bands.find((b) => (typeof b === 'string' ? b : b.id) === group);
  const disc: DisciplineId =
    entry && typeof entry !== 'string' ? getBandDiscipline(entry) : 'distance';
  const discGroupIds = extractBandIds(getSubgroupsForDiscipline(bands, disc));
  const discLeader =
    getDisciplineLeaderBandId(bands, disc) ?? discGroupIds[0] ?? extractBandIds(bands)[0] ?? 'Blue';
  return { disc, discLeader, discGroupIds };
}

function getAllDisciplineLeaders(bands: BandOrderInput): {
  leaderSet: Set<TrainingGroup>;
  byDiscipline: Array<{ disc: DisciplineId; leader: TrainingGroup; groupIds: TrainingGroup[] }>;
} {
  const leaderSet = new Set<TrainingGroup>();
  const byDiscipline: Array<{
    disc: DisciplineId;
    leader: TrainingGroup;
    groupIds: TrainingGroup[];
  }> = [];
  for (const disc of DISCIPLINE_DISPLAY_ORDER) {
    const discBands = getSubgroupsForDiscipline(bands, disc);
    if (discBands.length === 0) continue;
    const leader = getDisciplineLeaderBandId(bands, disc);
    if (!leader) continue;
    leaderSet.add(leader);
    byDiscipline.push({ disc, leader, groupIds: extractBandIds(discBands) });
  }
  if (byDiscipline.length === 0) {
    const fallbackIds = extractBandIds(bands);
    const leader = fallbackIds[0] ?? 'Blue';
    leaderSet.add(leader);
    byDiscipline.push({ disc: 'distance', leader, groupIds: fallbackIds });
  }
  return { leaderSet, byDiscipline };
}

function buildLinkedFlags(
  bands: BandOrderInput,
  defaultOthersLinked: boolean
): Record<TrainingGroup, boolean> {
  const groupIds = extractBandIds(bands);
  const { leaderSet } = getAllDisciplineLeaders(bands);
  const flags: Record<TrainingGroup, boolean> = {};
  for (const g of groupIds) {
    flags[g] = leaderSet.has(g) ? true : defaultOthersLinked;
  }
  return flags;
}

export function detectLinkedGroups(
  workout: Workout,
  bands: BandOrderInput = TRAINING_GROUPS
): Record<TrainingGroup, boolean> {
  const flags = buildLinkedFlags(bands, false);

  if (!isAutoLevelCategory(workout.workoutCategory)) {
    return flags;
  }

  const { leaderSet, byDiscipline } = getAllDisciplineLeaders(bands);
  for (const { disc, leader, groupIds: discGroupIds } of byDiscipline) {
    const leaderRx =
      workout.groupPrescriptions[leader] ??
      (disc === 'distance' ? workout.groupPrescriptions.Blue : undefined);
    const leaderTitle = normalizeText(leaderRx?.title);
    const leaderDetails = normalizeText(leaderRx?.details);

    for (const g of discGroupIds) {
      if (g === leader || leaderSet.has(g)) continue;
      const bandEntry = bands.find((b) => (typeof b === 'string' ? b : b.id) === g);
      if (bandEntry && typeof bandEntry !== 'string' && !doesBandAutoCascade(bandEntry)) {
        flags[g] = false;
        continue;
      }
      const rx = workout.groupPrescriptions[g];
      if (rx?.workoutCategory && rx.workoutCategory !== workout.workoutCategory) {
        flags[g] = false;
        continue;
      }
      if (!rx || (!rx.title.trim() && !rx.details.trim())) {
        flags[g] = true;
        continue;
      }
      if (!leaderRx || !leaderTitle) {
        flags[g] = false;
        continue;
      }
      const leveled = computeLeveledPrescription(leaderRx, g, workout.workoutCategory, bands);
      const rxTitle = normalizeText(rx.title);
      const rxDetails = normalizeText(rx.details);
      flags[g] =
        rxTitle === normalizeText(leveled.title) &&
        (rxDetails === '' || rxDetails === leaderDetails);
    }
  }

  return flags;
}

function materializeLinkedCells(
  workout: Workout,
  linked: Record<TrainingGroup, boolean>,
  bands: BandOrderInput = TRAINING_GROUPS,
  workoutTypes?: TenantWorkoutType[]
): Workout {
  if (!isAutoLevelCategory(workout.workoutCategory)) {
    return workout;
  }
  const cat = workout.workoutCategory;
  const nextRx = clonePrescriptions(workout.groupPrescriptions);
  const { byDiscipline } = getAllDisciplineLeaders(bands);

  const canCascade = (g: TrainingGroup) => {
    const entry = bands.find((b) => (typeof b === 'string' ? b : b.id) === g);
    if (entry && typeof entry !== 'string' && !doesBandAutoCascade(entry)) return false;
    if (nextRx[g]?.workoutCategory && nextRx[g]?.workoutCategory !== cat) return false;
    return Boolean(linked[g]);
  };

  for (const { disc, leader, groupIds: discGroupIds } of byDiscipline) {
    const rawLeader =
      workout.groupPrescriptions[leader] ??
      (disc === 'distance' ? workout.groupPrescriptions.Blue : undefined) ?? {
        title: '',
        details: '',
      };
    const parsedLeader = parsePrescriptionToStructured(rawLeader, cat, workoutTypes);

    if (parsedLeader.minutes != null && parsedLeader.minutes > 0) {
      nextRx[leader] = formatStructuredToPrescription(
        { minutes: parsedLeader.minutes },
        cat,
        workoutTypes
      );
      for (const g of discGroupIds) {
        if (g === leader) continue;
        if (canCascade(g)) {
          const leveledMin = levelMinutesFromBlue(parsedLeader.minutes, g, cat, bands);
          nextRx[g] = formatStructuredToPrescription({ minutes: leveledMin }, cat, workoutTypes);
        } else if (!nextRx[g]) {
          nextRx[g] = { title: '', details: '', structured: { minutes: null } };
        }
      }
    } else {
      nextRx[leader] = {
        title: rawLeader.title,
        details: rawLeader.details,
        ...(rawLeader.structured ? { structured: { ...rawLeader.structured } } : {}),
      };
      for (const g of discGroupIds) {
        if (g === leader) continue;
        if (canCascade(g) && rawLeader.title.trim()) {
          nextRx[g] = computeLeveledPrescription(rawLeader, g, cat, bands);
        } else if (!nextRx[g]) {
          nextRx[g] = { title: '', details: '' };
        }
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
  prevSameDayWorkout: Workout | undefined,
  groupIds: TrainingGroup[] = TRAINING_GROUPS,
  defaultLocation = 'Track'
): Workout {
  const seasonId = season?.id ?? 'season-2027-track';
  const { phase } = computeSeasonPhase(date, season);
  const isSunday = dayIndex === 6;
  const isSaturday = dayIndex === 5;

  const practiceTime =
    prevSameDayWorkout?.practiceTime ||
    (isSunday ? 'On Your Own' : isSaturday ? '8:30 – 10:00a' : '3:30 – 5:00p');
  const location =
    prevSameDayWorkout?.location || (isSunday ? 'OYO' : defaultLocation);
  const isOyo = prevSameDayWorkout ? prevSameDayWorkout.isOyo : isSunday;

  const workoutCategory: WorkoutCategory = isSunday ? 'Off' : 'Easy / Base Run';
  const baseLeader: GroupPrescription = isSunday
    ? { title: 'Off / Rest', details: '' }
    : { title: '', details: '' };

  const groupPrescriptions: Partial<Record<AnyTrainingGroup, GroupPrescription>> = {};
  for (const g of groupIds) {
    groupPrescriptions[g] = { ...baseLeader };
  }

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
  groupIds?: TrainingGroup[];
  trainingBands?: TrainingBand[];
  workoutTypes?: TenantWorkoutType[];
  scopedDisciplines?: DisciplineId[];
  defaultLocation?: string;
}): WeeklyDraftDay[] {
  const {
    targetMondayIso,
    targetWeekNum,
    season,
    seasonWorkouts,
    workoutTypes,
    scopedDisciplines = [],
    defaultLocation = 'Track',
  } = params;
  const bands: BandOrderInput = params.trainingBands ?? params.groupIds ?? TRAINING_GROUPS;
  const groupIds = extractBandIds(bands);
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
      const baseCloned: Workout = {
        ...existing,
        workoutCategory: normalizeWorkoutCategory(existing.workoutCategory),
        groupPrescriptions: clonePrescriptions(existing.groupPrescriptions),
        structuredSteps: cloneStepNodes(existing.structuredSteps),
        routines: [...existing.routines],
        ...(existing.practiceFlow
          ? { practiceFlow: existing.practiceFlow.map((b) => ({ ...b })) }
          : {}),
        customAthletePaces: { ...existing.customAthletePaces },
        ...(existing.disciplineDetails
          ? { disciplineDetails: normalizeDisciplineDetailsMap(existing.disciplineDetails) }
          : {}),
      };
      const cloned = applyDisciplineDayDetailsToWorkout(baseCloned, scopedDisciplines);
      const linked = detectLinkedGroups(cloned, bands);
      return {
        date,
        dayIndex,
        workout: materializeLinkedCells(cloned, linked, bands, workoutTypes),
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
      prevSameDay,
      groupIds,
      defaultLocation
    );
    return {
      date,
      dayIndex,
      workout: blank,
      linkedGroups: buildLinkedFlags(bands, true),
    };
  });
}

export function updateGroupCellInDraft(
  day: WeeklyDraftDay,
  group: AnyTrainingGroup,
  field: 'title' | 'details',
  value: string,
  bands: BandOrderInput = TRAINING_GROUPS
): WeeklyDraftDay {
  const { discLeader, discGroupIds } = resolveGroupDisciplineContext(group, bands);
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);
  const existingCell = nextRx[group] ?? { title: '', details: '' };
  nextRx[group] = { ...existingCell, [field]: value };

  const nextLinked = { ...day.linkedGroups };

  if (group === discLeader) {
    const leaderRx = nextRx[discLeader]!;
    if (isAutoLevelCategory(day.workout.workoutCategory)) {
      for (const g of discGroupIds) {
        if (g === discLeader || !nextLinked[g]) continue;
        nextRx[g] = leaderRx.title.trim()
          ? computeLeveledPrescription(leaderRx, g, day.workout.workoutCategory, bands)
          : { title: '', details: leaderRx.details };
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
  patch: Partial<StructuredCellFields>,
  bands: BandOrderInput = TRAINING_GROUPS,
  workoutTypes?: TenantWorkoutType[]
): WeeklyDraftDay {
  const { discLeader, discGroupIds } = resolveGroupDisciplineContext(group, bands);
  const existingCell = day.workout.groupPrescriptions[group];
  const overrideCat = existingCell?.workoutCategory;
  const preservedPaceZone = existingCell?.primaryPaceZone;
  const cat = overrideCat ?? day.workout.workoutCategory;
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);
  const currentFields = parsePrescriptionToStructured(nextRx[group], cat, workoutTypes);
  const mergedFields: StructuredCellFields = { ...currentFields, ...patch };
  const formatted = formatStructuredToPrescription(mergedFields, cat, workoutTypes);
  nextRx[group] = overrideCat
    ? {
        ...formatted,
        workoutCategory: overrideCat,
        ...(preservedPaceZone ? { primaryPaceZone: preservedPaceZone } : {}),
      }
    : preservedPaceZone
      ? { ...formatted, primaryPaceZone: preservedPaceZone }
      : formatted;

  const nextLinked = { ...day.linkedGroups };
  let nextPaceZone = day.workout.primaryPaceZone;
  let nextRepDistanceM = day.workout.repDistanceM;

  if (group === discLeader && !overrideCat) {
    if (isAutoLevelCategory(cat)) {
      if (mergedFields.miles != null && mergedFields.minutes == null) {
        const leaderRx = nextRx[discLeader]!;
        for (const g of discGroupIds) {
          if (g === discLeader || !nextLinked[g]) continue;
          const bandEntry = bands.find((b) => (typeof b === 'string' ? b : b.id) === g);
          if (bandEntry && typeof bandEntry !== 'string' && !doesBandAutoCascade(bandEntry)) {
            continue;
          }
          if (nextRx[g]?.workoutCategory && nextRx[g]?.workoutCategory !== cat) continue;
          const leveledRx = leaderRx.title.trim()
            ? computeLeveledPrescription(leaderRx, g, cat, bands)
            : { title: '', details: '' };
          const parsedLeveled = parsePrescriptionToStructured(leveledRx, cat, workoutTypes);
          nextRx[g] = formatStructuredToPrescription(
            parsedLeveled.miles != null
              ? { miles: parsedLeveled.miles, minutes: null }
              : { miles: null, minutes: null },
            cat,
            workoutTypes
          );
        }
      } else {
        const leaderMin = mergedFields.minutes ?? null;
        for (const g of discGroupIds) {
          if (g === discLeader || !nextLinked[g]) continue;
          const bandEntry = bands.find((b) => (typeof b === 'string' ? b : b.id) === g);
          if (bandEntry && typeof bandEntry !== 'string' && !doesBandAutoCascade(bandEntry)) {
            continue;
          }
          if (nextRx[g]?.workoutCategory && nextRx[g]?.workoutCategory !== cat) continue;
          const leveledMin = levelMinutesFromBlue(leaderMin, g, cat, bands);
          nextRx[g] = formatStructuredToPrescription({ minutes: leveledMin }, cat, workoutTypes);
        }
      }
    }

    // Auto-align Tempo pace zone based on Tempo duration (or ~7 min/mi if entered in miles)
    if (cat === 'Tempo' && mergedFields.mainValue != null && mergedFields.mainValue > 0) {
      const mins =
        mergedFields.mainUnit === 'mi'
          ? Math.round(mergedFields.mainValue * 7)
          : mergedFields.mainValue;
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

export function setGroupCategoryOverrideInDraft(
  day: WeeklyDraftDay,
  group: AnyTrainingGroup,
  overrideCategory: WorkoutCategory | null,
  bands: BandOrderInput = TRAINING_GROUPS,
  workoutTypes?: TenantWorkoutType[]
): WeeklyDraftDay {
  const { discLeader } = resolveGroupDisciplineContext(group, bands);
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);
  const nextLinked = { ...day.linkedGroups };
  const existing = nextRx[group];

  // Clearing override back to day category
  if (!overrideCategory || overrideCategory === day.workout.workoutCategory) {
    const dayCat = day.workout.workoutCategory;
    if (existing) {
      const cleaned = formatStructuredToPrescription(
        parsePrescriptionToStructured(existing, dayCat, workoutTypes),
        dayCat,
        workoutTypes
      );
      const { workoutCategory: _wc, primaryPaceZone: _pz, ...rest } = {
        ...existing,
        ...cleaned,
      };
      nextRx[group] = rest;
    }

    const baseDay: WeeklyDraftDay = {
      ...day,
      workout: {
        ...day.workout,
        groupPrescriptions: nextRx,
      },
      linkedGroups: nextLinked,
    };

    const bandEntry = bands.find((b) => (typeof b === 'string' ? b : b.id) === group);
    const canCascade =
      group !== discLeader &&
      group !== 'Varsity' &&
      group !== 'JV' &&
      group !== 'Alt' &&
      (!bandEntry || typeof bandEntry === 'string' || doesBandAutoCascade(bandEntry)) &&
      isAutoLevelCategory(dayCat);

    if (canCascade) {
      return relinkSingleGroup(baseDay, group as TrainingGroup, bands, workoutTypes);
    }
    return baseDay;
  }

  const targetCat = normalizeWorkoutCategory(overrideCategory);
  const parsed = parsePrescriptionToStructured(existing, targetCat, workoutTypes);
  const template = resolveWorkoutTemplate(targetCat, workoutTypes);
  const matchedWt = workoutTypes?.find(
    (wt) => wt.label.trim().toLowerCase() === targetCat.trim().toLowerCase()
  );

  // Smart pre-fill when overriding any non-Recovery cell to Recovery / XT:
  // carry over existing minutes (converting miles ~8 min/mi if needed) and default to Cross-Train.
  if (targetCat === 'Recovery / XT' || template === 'recovery') {
    if (parsed.minutes == null) {
      if (existing?.structured?.minutes != null && existing.structured.minutes > 0) {
        parsed.minutes = Math.round(existing.structured.minutes);
      } else if (existing?.structured?.miles != null && existing.structured.miles > 0) {
        parsed.minutes = Math.round(existing.structured.miles * 8);
      } else {
        const minMatch = existing?.title?.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
        if (minMatch) parsed.minutes = Math.round(Number(minMatch[1]));
      }
    }
    if (existing?.workoutCategory !== 'Recovery / XT') {
      parsed.mainWorkout = 'Cross-Train';
    }
  }

  if (
    template === 'reps_sets' &&
    parsed.intensityPct == null &&
    matchedWt?.defaultIntensityPct != null
  ) {
    parsed.intensityPct = matchedWt.defaultIntensityPct;
  }

  const formatted = formatStructuredToPrescription(parsed, targetCat, workoutTypes);
  const defaultZone: PaceZone | undefined =
    template === 'off' ||
    template === 'recovery' ||
    template === 'reps_sets' ||
    template === 'freeform'
      ? undefined
      : matchedWt?.defaultPaceZone ?? defaultPaceZoneForCategory(targetCat);

  nextRx[group] = {
    ...formatted,
    workoutCategory: targetCat,
    ...(defaultZone ? { primaryPaceZone: defaultZone } : {}),
  };
  if (group !== 'Varsity' && group !== 'JV' && group !== 'Alt') {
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

export function setGroupPaceZoneOverrideInDraft(
  day: WeeklyDraftDay,
  group: AnyTrainingGroup,
  paceZone: PaceZone
): WeeklyDraftDay {
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);
  const cur = nextRx[group] ?? { title: '', details: '' };
  nextRx[group] = {
    ...cur,
    primaryPaceZone: paceZone,
  };
  return {
    ...day,
    workout: {
      ...day.workout,
      groupPrescriptions: nextRx,
    },
  };
}

export function changeDayCategoryInDraft(
  day: WeeklyDraftDay,
  nextCategory: WorkoutCategory,
  bands: BandOrderInput = TRAINING_GROUPS,
  workoutTypes?: TenantWorkoutType[],
  defaultVolumeUnit: VolumeUnit = 'min'
): WeeklyDraftDay {
  const groupIds = extractBandIds(bands);
  const { leaderSet, byDiscipline } = getAllDisciplineLeaders(bands);
  const sanitized = sanitizeWorkoutOnCategoryChange(day.workout, nextCategory);
  const shouldKeepRep = nextCategory === 'Intervals' || nextCategory === 'Race / Meet';
  const baseWorkout: Workout = {
    ...sanitized,
    repDistanceM: shouldKeepRep ? sanitized.repDistanceM : null,
  };

  if (nextCategory === 'Off') {
    const offRx = clonePrescriptions(baseWorkout.groupPrescriptions);
    for (const g of groupIds) {
      if (offRx[g]?.workoutCategory) continue;
      offRx[g] = formatStructuredToPrescription({}, 'Off', workoutTypes);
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
    for (const g of groupIds) {
      if (nextRx[g]?.workoutCategory) continue;
      if (leaderSet.has(g) || !day.linkedGroups[g]) {
        const parsed = parsePrescriptionToStructured(nextRx[g], nextCategory, workoutTypes);
        if (parsed.miles != null && parsed.miles > 0) {
          nextRx[g] = formatStructuredToPrescription(
            { miles: parsed.miles, minutes: null },
            nextCategory,
            workoutTypes
          );
        } else if (parsed.minutes != null && parsed.minutes > 0) {
          nextRx[g] = formatStructuredToPrescription(
            { minutes: parsed.minutes },
            nextCategory,
            workoutTypes
          );
        }
      }
    }
    const materialized = materializeLinkedCells(
      { ...baseWorkout, groupPrescriptions: nextRx },
      day.linkedGroups,
      bands,
      workoutTypes
    );
    return {
      ...day,
      workout: materialized,
    };
  }

  if (nextCategory === 'Recovery / XT' || nextCategory === 'Premeet') {
    const nextRx = clonePrescriptions(baseWorkout.groupPrescriptions);
    for (const g of groupIds) {
      if (nextRx[g]?.workoutCategory) continue;
      const parsed = parsePrescriptionToStructured(nextRx[g], nextCategory, workoutTypes);
      nextRx[g] = formatStructuredToPrescription(
        {
          minutes: parsed.minutes ?? null,
          ...(nextCategory === 'Recovery / XT'
            ? { mainWorkout: parsed.mainWorkout || 'Recovery Run' }
            : {}),
        },
        nextCategory,
        workoutTypes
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

  const resolvedTemplate = resolveWorkoutTemplate(nextCategory, workoutTypes);
  if (isStructuredWuCdCategory(nextCategory) || resolvedTemplate === 'wu_main_cd' || resolvedTemplate === 'reps_sets') {
    const nextRx = clonePrescriptions(baseWorkout.groupPrescriptions);
    const defaultWu = nextCategory === 'Race / Meet' ? 15 : 10;
    const defaultCd = 10;
    const stripDefaultLabel = (text: string | undefined) =>
      text && /\b(easy run|long run|off\s*\/\s*rest)\b/i.test(text) ? '' : text ?? '';
    const matchedWt = workoutTypes?.find(
      (wt) => wt.label.trim().toLowerCase() === nextCategory.trim().toLowerCase()
    );

    const applyDefaults = (parsed: StructuredCellFields): StructuredCellFields => {
      const cleaned: StructuredCellFields = {
        ...parsed,
        mainWorkout: stripDefaultLabel(parsed.mainWorkout),
        ...(resolvedTemplate === 'wu_main_cd' || isStructuredWuCdCategory(nextCategory)
          ? { warmupMin: parsed.warmupMin ?? defaultWu, cooldownMin: parsed.cooldownMin ?? defaultCd }
          : {}),
      };
      if (nextCategory === 'PPM') {
        cleaned.mainUnit = parsed.mainUnit ?? 'mi';
      } else if (nextCategory === 'Tempo' || nextCategory === 'Progression' || resolvedTemplate === 'wu_main_cd') {
        cleaned.mainUnit =
          parsed.mainValue != null && (parsed.mainUnit === 'mi' || parsed.mainUnit === 'min')
            ? parsed.mainUnit
            : defaultVolumeUnit;
      } else if (nextCategory === 'Fartlek') {
        cleaned.workUnit = parsed.workUnit === 'sec' ? 'sec' : 'min';
        cleaned.recoveryUnit = parsed.recoveryUnit === 'sec' ? 'sec' : 'min';
      } else if (nextCategory === 'Intervals') {
        cleaned.workUnit = parsed.workUnit === 'mi' ? 'mi' : 'm';
        cleaned.recoveryUnit = parsed.recoveryUnit ?? 'min';
      } else if (nextCategory === 'Race / Meet') {
        cleaned.mainWorkout = cleaned.mainWorkout || '5K';
      } else if (resolvedTemplate === 'reps_sets') {
        cleaned.workUnit = parsed.workUnit ?? 'm';
        cleaned.recoveryUnit = parsed.recoveryUnit ?? 'min';
        if (cleaned.intensityPct == null && matchedWt?.defaultIntensityPct != null) {
          cleaned.intensityPct = matchedWt.defaultIntensityPct;
        }
      }
      return cleaned;
    };

    for (const { disc, leader } of byDiscipline) {
      if (!nextRx[leader]?.workoutCategory) {
        const leaderParsed = parsePrescriptionToStructured(
          nextRx[leader] ?? (disc === 'distance' ? nextRx.Blue : undefined),
          nextCategory,
          workoutTypes
        );
        nextRx[leader] = formatStructuredToPrescription(
          applyDefaults(leaderParsed),
          nextCategory,
          workoutTypes
        );
      }
    }

    for (const g of groupIds) {
      if (leaderSet.has(g) || nextRx[g]?.workoutCategory) continue;
      const existing = nextRx[g];
      if (existing && (existing.title.trim() || existing.details.trim())) {
        const parsed = parsePrescriptionToStructured(existing, nextCategory, workoutTypes);
        nextRx[g] = formatStructuredToPrescription(applyDefaults(parsed), nextCategory, workoutTypes);
      } else {
        nextRx[g] = formatStructuredToPrescription(applyDefaults({}), nextCategory, workoutTypes);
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

export function resyncOrCopyBlueDown(
  day: WeeklyDraftDay,
  bands: BandOrderInput = TRAINING_GROUPS,
  workoutTypes?: TenantWorkoutType[]
): WeeklyDraftDay {
  const cat = day.workout.workoutCategory;
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);

  if (isAutoLevelCategory(cat)) {
    const nextLinked = buildLinkedFlags(bands, true);
    return {
      ...day,
      workout: materializeLinkedCells(day.workout, nextLinked, bands, workoutTypes),
      linkedGroups: nextLinked,
    };
  }

  const { byDiscipline } = getAllDisciplineLeaders(bands);
  for (const { disc, leader, groupIds: discGroupIds } of byDiscipline) {
    const leaderRx =
      day.workout.groupPrescriptions[leader] ??
      (disc === 'distance' ? day.workout.groupPrescriptions.Blue : undefined) ?? {
        title: '',
        details: '',
      };
    for (const g of discGroupIds) {
      if (g === leader || nextRx[g]?.workoutCategory) continue;
      nextRx[g] = {
        title: leaderRx.title,
        details: leaderRx.details,
        ...(leaderRx.structured ? { structured: { ...leaderRx.structured } } : {}),
      };
    }
  }

  return {
    ...day,
    workout: {
      ...day.workout,
      groupPrescriptions: nextRx,
    },
    linkedGroups: buildLinkedFlags(bands, false),
  };
}

export function relinkSingleGroup(
  day: WeeklyDraftDay,
  group: TrainingGroup,
  bands: BandOrderInput = TRAINING_GROUPS,
  workoutTypes?: TenantWorkoutType[]
): WeeklyDraftDay {
  const { disc, discLeader } = resolveGroupDisciplineContext(group, bands);
  if (group === discLeader) return day;
  const cat = day.workout.workoutCategory;
  const nextLinked = { ...day.linkedGroups, [group]: true };
  const leaderRx =
    day.workout.groupPrescriptions[discLeader] ??
    (disc === 'distance' ? day.workout.groupPrescriptions.Blue : undefined) ?? {
      title: '',
      details: '',
    };
  const nextRx = clonePrescriptions(day.workout.groupPrescriptions);

  if (isAutoLevelCategory(cat)) {
    const parsedLeader = parsePrescriptionToStructured(leaderRx, cat, workoutTypes);
    if (parsedLeader.minutes != null && parsedLeader.minutes > 0) {
      const leveledMin = levelMinutesFromBlue(parsedLeader.minutes, group, cat, bands);
      nextRx[group] = formatStructuredToPrescription({ minutes: leveledMin }, cat, workoutTypes);
    } else {
      nextRx[group] = leaderRx.title.trim()
        ? computeLeveledPrescription(leaderRx, group, cat, bands)
        : { title: '', details: leaderRx.details };
    }
  } else {
    nextRx[group] = {
      title: leaderRx.title,
      details: leaderRx.details,
      ...(leaderRx.structured ? { structured: { ...leaderRx.structured } } : {}),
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
  groupIds?: TrainingGroup[];
  trainingBands?: TrainingBand[];
  workoutTypes?: TenantWorkoutType[];
}): WeeklyDraftDay[] {
  const {
    sourceWorkouts,
    targetMondayIso,
    targetWeekNum,
    season,
    existingTargetWorkouts,
    workoutTypes,
  } = params;
  const bands: BandOrderInput = params.trainingBands ?? params.groupIds ?? TRAINING_GROUPS;
  const groupIds = extractBandIds(bands);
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
      const blank = createBlankDayWorkout(
        date,
        dayIndex,
        targetWeekNum,
        season,
        undefined,
        groupIds
      );
      blank.id = targetId;
      return {
        date,
        dayIndex,
        workout: blank,
        linkedGroups: buildLinkedFlags(bands, true),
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
      workoutCategory: normalizeWorkoutCategory(src.workoutCategory),
      primaryPaceZone: src.primaryPaceZone,
      repDistanceM: src.repDistanceM,
      groupPrescriptions: clonePrescriptions(src.groupPrescriptions),
      structuredSteps: cloneStepNodes(src.structuredSteps),
      stridesRx: src.stridesRx,
      routines: [...src.routines],
      ...(src.practiceFlow ? { practiceFlow: src.practiceFlow.map((b) => ({ ...b })) } : {}),
      customAthletePaces: {},
      coachNotes: src.coachNotes,
      ...(src.disciplineDetails
        ? { disciplineDetails: normalizeDisciplineDetailsMap(src.disciplineDetails) }
        : {}),
    };

    const linked = detectLinkedGroups(copied, bands);
    return {
      date,
      dayIndex,
      workout: materializeLinkedCells(copied, linked, bands, workoutTypes),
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
  groupIds?: TrainingGroup[];
  trainingBands?: TrainingBand[];
  workoutTypes?: TenantWorkoutType[];
}): WeeklyDraftDay[] {
  const {
    template,
    targetMondayIso,
    targetWeekNum,
    season,
    existingTargetWorkouts,
    workoutTypes,
  } = params;
  const bands: BandOrderInput = params.trainingBands ?? params.groupIds ?? TRAINING_GROUPS;
  const groupIds = extractBandIds(bands);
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
      const blank = createBlankDayWorkout(
        date,
        dayIndex,
        targetWeekNum,
        season,
        undefined,
        groupIds
      );
      blank.id = targetId;
      return {
        date,
        dayIndex,
        workout: blank,
        linkedGroups: buildLinkedFlags(bands, true),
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
      workoutCategory: normalizeWorkoutCategory(src.workoutCategory),
      primaryPaceZone: src.primaryPaceZone,
      repDistanceM: src.repDistanceM,
      groupPrescriptions: clonePrescriptions(src.groupPrescriptions),
      structuredSteps: cloneStepNodes(src.structuredSteps),
      stridesRx: src.stridesRx,
      routines: [...src.routines],
      ...(src.practiceFlow ? { practiceFlow: src.practiceFlow.map((b) => ({ ...b })) } : {}),
      customAthletePaces: {},
      coachNotes: src.coachNotes,
    };

    const linked = detectLinkedGroups(stamped, bands);
    return {
      date,
      dayIndex,
      workout: materializeLinkedCells(stamped, linked, bands, workoutTypes),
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
    ...(d.workout.practiceFlow
      ? { practiceFlow: d.workout.practiceFlow.map((b) => ({ ...b })) }
      : {}),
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
  activeSeasonId: string | null,
  bands: BandOrderInput = TRAINING_GROUPS
): Record<AnyTrainingGroup, WeeklyGroupTotal> {
  const groupIds = extractBandIds(bands);
  const groupVdots = resolveMedianGroupVdots(athletes, results, activeSeasonId);
  const allGroups: AnyTrainingGroup[] = [...groupIds, 'Varsity', 'JV', 'Alt'];

  const sumWorkouts = (list: Workout[], grp: AnyTrainingGroup) => {
    const bandIdx = groupIds.indexOf(grp);
    const fallbackVdot =
      DEFAULT_GROUP_VDOTS[grp] ??
      Math.max(32, 52 - (bandIdx >= 0 ? bandIdx : 2) * 3);
    const vdotEntry = getVdotEntry(groupVdots[grp] ?? fallbackVdot, vdotTable);
    let totalMinutes = 0;
    let estMiles = 0;
    let totalMeters = 0;
    let highIntensityMeters = 0;
    const isPost = grp === 'Varsity' || grp === 'JV' || grp === 'Alt';

    for (const w of list) {
      const rx = resolveGroupPrescription(w, grp, isPost, bands);
      const effCat = rx.workoutCategory ?? w.workoutCategory;
      if (effCat === 'Off') continue;
      const { minutes, miles } = estimatePrescribedMinutesAndMiles(rx, vdotEntry, effCat);
      if (minutes != null) totalMinutes += minutes;
      if (miles != null) estMiles += miles;
      const sprintVol = estimatePrescribedSprintMeters(rx, effCat);
      totalMeters += sprintVol.totalMeters;
      highIntensityMeters += sprintVol.highIntensityMeters;
    }

    return {
      totalMinutes: Math.round(totalMinutes),
      estMiles: Math.round(estMiles * 10) / 10,
      totalMeters: Math.round(totalMeters),
      highIntensityMeters: Math.round(highIntensityMeters),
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

    const prevMeters = prev ? prev.totalMeters : null;
    const meterDeltaPct =
      prevMeters != null && prevMeters > 0
        ? Math.round(((curr.totalMeters - prevMeters) / prevMeters) * 100)
        : null;
    const hasMeterJumpWarning =
      prevMeters != null && prevMeters >= 600 && meterDeltaPct != null && meterDeltaPct > 25;

    totals[grp] = {
      totalMinutes: curr.totalMinutes,
      estMiles: curr.estMiles,
      prevMiles,
      deltaPct,
      hasJumpWarning,
      totalMeters: curr.totalMeters,
      highIntensityMeters: curr.highIntensityMeters,
      prevMeters,
      meterDeltaPct,
      hasMeterJumpWarning,
    };
  }

  return totals;
}

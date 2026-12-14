import type {
  AnyTrainingGroup,
  DisciplineId,
  GroupPrescription,
  MeetEventDefaults,
  PaceZone,
  PostseasonGroup,
  Season,
  SeasonPhase,
  SeasonSport,
  TeamEvent,
  TeamLevel,
  TeamSettings,
  TrainingBand,
  TrainingGroup,
  VdotEntry,
  Workout,
  WorkoutCategory,
} from '../types/domain';
import { defaultPaceZoneForCategory } from './vdot';
import {
  DISCIPLINE_DISPLAY_ORDER,
  doesBandAutoCascade,
  getBandDiscipline,
  getDisciplineLeaderBandId,
} from '../lib/disciplines';
import {
  getDefaultEventsForMeetType,
  getEventTimelineTemplate,
  getMeetEventDefaultsForTeamLevel,
} from './meets';
import { getEffectiveTeamLevel } from '../lib/teamSettings';
import { isStridesRoutineName, stripStridesRoutineName } from '../lib/practiceFlow';

export const TRAINING_GROUPS: TrainingGroup[] = ['Blue', 'Red', 'Gold', 'Green', 'Orange'];
export const POSTSEASON_GROUPS: PostseasonGroup[] = ['Varsity', 'JV'];
export const DEFAULT_EASY_CUTDOWN_MIN = 3;
export const DEFAULT_LONG_CUTDOWN_MIN = 5;

export type BandOrderInput = ReadonlyArray<TrainingGroup | TrainingBand>;

export function extractBandIds(bands: BandOrderInput = TRAINING_GROUPS): TrainingGroup[] {
  return bands.map((b) => (typeof b === 'string' ? b : b.id));
}

function resolveBandDisciplineContext(
  group: TrainingGroup,
  bands: BandOrderInput
): {
  entry: TrainingGroup | TrainingBand | undefined;
  disc: DisciplineId;
  discCascading: Array<TrainingGroup | TrainingBand>;
  discIndex: number;
} {
  const entry = bands.find((b) => (typeof b === 'string' ? b : b.id) === group);
  const disc: DisciplineId =
    entry && typeof entry !== 'string' ? getBandDiscipline(entry) : 'distance';
  const discCascading = bands.filter((b) => {
    const bDisc = typeof b === 'string' ? 'distance' : getBandDiscipline(b);
    const bCascade = typeof b === 'string' || doesBandAutoCascade(b);
    return bDisc === disc && bCascade;
  });
  const discIndex = discCascading.findIndex((b) => (typeof b === 'string' ? b : b.id) === group);
  return { entry, disc, discCascading, discIndex };
}

export function getBandCutdownMinutes(
  group: TrainingGroup,
  isLongRun: boolean,
  bands: BandOrderInput = TRAINING_GROUPS
): number {
  const { entry, discIndex } = resolveBandDisciplineContext(group, bands);
  if (discIndex <= 0) return 0;

  if (entry && typeof entry !== 'string') {
    if (!doesBandAutoCascade(entry)) return 0;
    const custom = isLongRun ? entry.longCutdownMin : entry.easyCutdownMin;
    if (typeof custom === 'number' && Number.isFinite(custom) && custom >= 0) {
      return Math.min(120, Math.round(custom));
    }
  }

  return discIndex * (isLongRun ? DEFAULT_LONG_CUTDOWN_MIN : DEFAULT_EASY_CUTDOWN_MIN);
}

export function getUniformBandStep(
  bands: ReadonlyArray<TrainingBand>,
  isLongRun: boolean
): number | null {
  let cascadingBands: TrainingBand[] = [];
  for (const disc of DISCIPLINE_DISPLAY_ORDER) {
    const candidate = bands.filter(
      (b) => getBandDiscipline(b) === disc && doesBandAutoCascade(b)
    );
    if (candidate.length >= 2) {
      cascadingBands = candidate;
      break;
    }
  }
  if (cascadingBands.length < 2) {
    return isLongRun ? DEFAULT_LONG_CUTDOWN_MIN : DEFAULT_EASY_CUTDOWN_MIN;
  }
  const first = getBandCutdownMinutes(cascadingBands[1].id, isLongRun, cascadingBands);
  for (let i = 1; i < cascadingBands.length; i++) {
    if (getBandCutdownMinutes(cascadingBands[i].id, isLongRun, cascadingBands) !== i * first) {
      return null;
    }
  }
  return first;
}

export interface SeasonMilestoneInput {
  preseasonStart: string;
  callOutMeetingDate?: string | null;
  inSeasonStart: string;
  compStartDate?: string | null;
  postseasonStart: string;
  boysStateMeetDate?: string | null;
  girlsStateMeetDate?: string | null;
  banquetDate?: string | null;
}

function cleanOptionalDate(val: string | null | undefined): string | null {
  const s = typeof val === 'string' ? val.trim() : '';
  return s || null;
}

/**
 * Resolve the target State Championship date for phase/countdown math,
 * honoring Boys vs Girls dates when athlete gender is known.
 */
export function resolveStateMeetDate(
  season: Season | null,
  athleteGender?: 'F' | 'M' | 'X' | null
): string | null {
  if (!season) return null;
  const boys = cleanOptionalDate(season.boysStateMeetDate);
  const girls = cleanOptionalDate(season.girlsStateMeetDate);
  if (athleteGender === 'M' && boys) return boys;
  if (athleteGender === 'F' && girls) return girls;
  if (cleanOptionalDate(season.stateMeetDate)) return cleanOptionalDate(season.stateMeetDate);
  const candidates = [boys, girls].filter((d): d is string => Boolean(d)).sort();
  return candidates[candidates.length - 1] ?? null;
}

/**
 * Validate High School season milestone dates chronologically.
 * Returns a human-readable error message, or null when valid.
 */
export function validateSeasonMilestoneDates(input: SeasonMilestoneInput): string | null {
  const preseason = cleanOptionalDate(input.preseasonStart);
  const inSeason = cleanOptionalDate(input.inSeasonStart);
  const postseason = cleanOptionalDate(input.postseasonStart);
  const boysState = cleanOptionalDate(input.boysStateMeetDate);
  const girlsState = cleanOptionalDate(input.girlsStateMeetDate);
  const banquet = cleanOptionalDate(input.banquetDate);

  if (preseason && inSeason && inSeason < preseason) {
    return 'First Day of Official Season must be on or after Preseason Conditioning Start Date.';
  }
  if (inSeason && postseason && postseason < inSeason) {
    return 'Start of Postseason must be on or after First Day of Official Season.';
  }
  if (!inSeason && preseason && postseason && postseason < preseason) {
    return 'Start of Postseason must be on or after Preseason Conditioning Start Date.';
  }
  if (postseason && boysState && boysState < postseason) {
    return 'State Championship Date must be on or after Start of Postseason.';
  }
  if (postseason && girlsState && girlsState < postseason) {
    return 'State Championship Date must be on or after Start of Postseason.';
  }
  const seasonBegin = preseason || inSeason;
  if (banquet && seasonBegin && banquet < seasonBegin) {
    return 'End of Year Banquet must be on or after the season start date.';
  }
  return null;
}

/**
 * Build a complete Season object from detailed High School milestone dates.
 * Keeps `startDate` anchored to Preseason Conditioning Start Date (not an earlier Call Out)
 * and keeps `finishDate` at the final Championship date while letting Banquet extend `endDate`.
 */
export function buildSeasonFromMilestones(
  params: SeasonMilestoneInput & {
    id: string;
    programId?: string;
    name: string;
    sport: SeasonSport;
    isActive: boolean;
  }
): Season {
  const preseasonStart = cleanOptionalDate(params.preseasonStart);
  const callOutMeetingDate = cleanOptionalDate(params.callOutMeetingDate);
  const inSeasonStart = cleanOptionalDate(params.inSeasonStart);
  const compStartDate = cleanOptionalDate(params.compStartDate);
  const postseasonStart = cleanOptionalDate(params.postseasonStart);
  const boysStateMeetDate = cleanOptionalDate(params.boysStateMeetDate);
  const girlsStateMeetDate = cleanOptionalDate(params.girlsStateMeetDate);
  const banquetDate = cleanOptionalDate(params.banquetDate);

  const startDate = preseasonStart || inSeasonStart || '';
  const stateCandidates = [boysStateMeetDate, girlsStateMeetDate]
    .filter((d): d is string => Boolean(d))
    .sort();
  const stateMeetDate = stateCandidates[stateCandidates.length - 1] ?? null;

  const finishCandidates = [stateMeetDate, postseasonStart, inSeasonStart, startDate]
    .filter((d): d is string => Boolean(d))
    .sort();
  const finishDate = finishCandidates[finishCandidates.length - 1] ?? startDate;

  const endCandidates = [banquetDate, finishDate, startDate]
    .filter((d): d is string => Boolean(d))
    .sort();
  const endDate = endCandidates[endCandidates.length - 1] ?? finishDate;

  return {
    id: params.id,
    ...(params.programId ? { programId: params.programId } : {}),
    name: params.name,
    sport: params.sport,
    startDate,
    endDate,
    stateMeetDate,
    boysStateMeetDate,
    girlsStateMeetDate,
    preseasonStart,
    callOutMeetingDate,
    inSeasonStart,
    compStartDate,
    postseasonStart,
    finishDate,
    banquetDate,
    isActive: params.isActive,
  };
}

export function computeSeasonPhase(
  dateStr: string,
  season: Season | null,
  athleteGender?: 'F' | 'M' | 'X' | null
): { phase: SeasonPhase; weeksToState: number | null } {
  if (!season) {
    return { phase: 'In Season', weeksToState: null };
  }

  const target = new Date(`${dateStr}T12:00:00`);
  let weeksToState: number | null = null;
  const resolvedStateDate = resolveStateMeetDate(season, athleteGender);
  if (resolvedStateDate) {
    const stateDt = new Date(`${resolvedStateDate}T12:00:00`);
    const diffDays = Math.ceil((stateDt.getTime() - target.getTime()) / 86400000);
    weeksToState = Math.max(0, Math.ceil(diffDays / 7));
  }

  const endBound = season.finishDate || season.endDate;
  if (endBound && dateStr > endBound) {
    return { phase: 'Pre-Season', weeksToState };
  }

  if (season.postseasonStart && dateStr >= season.postseasonStart) {
    return { phase: 'Postseason', weeksToState };
  }
  if (season.compStartDate && dateStr >= season.compStartDate) {
    return { phase: 'Competition', weeksToState };
  }
  if (season.inSeasonStart && dateStr >= season.inSeasonStart) {
    return { phase: 'In Season', weeksToState };
  }
  return { phase: 'Pre-Season', weeksToState };
}

export function getAutoStridesForWeek(
  weekNum: number,
  workoutCategory: WorkoutCategory
): string {
  if (
    workoutCategory === 'Race / Meet' ||
    workoutCategory === 'Off' ||
    workoutCategory === 'Recovery / XT' ||
    workoutCategory === 'Intervals' ||
    workoutCategory === 'Tempo' ||
    workoutCategory === 'Fartlek'
  ) {
    return '';
  }

  const w = Math.max(1, Math.round(weekNum || 1));
  if (w <= 3) return '4 x 20 seconds at 5k effort';
  if (w <= 6) return '5 x 20 seconds at 5k effort';
  if (w <= 10) return '5 x 20 seconds at 5k effort, speeding up to 3200m effort';
  if (w <= 13) return '5 x 20 seconds at 5k effort, speeding up to 1600m effort';
  if (w <= 16) return '6 x 20 seconds at 3200m effort, speeding up to 1600m effort';
  if (w <= 19) return '6 x 20 seconds at 3200m effort, speeding up to closing 800m effort';
  if (w <= 21) {
    return '3 x 25 seconds at 5k, 3200m, 1600m, then 3 x 20 at closing 800m effort';
  }
  return '3 x 25 seconds at 1600m, then 3 x 20 at closing 800m effort';
}

export function stepDownNumericPrescription(
  baseText: string,
  stepsDown: number,
  isLongRun: boolean,
  customMinutesDelta?: number
): string {
  const minDelta = isLongRun ? DEFAULT_LONG_CUTDOWN_MIN : DEFAULT_EASY_CUTDOWN_MIN;
  const effectiveMinDelta =
    customMinutesDelta !== undefined
      ? Math.max(0, Math.round(customMinutesDelta))
      : Math.max(0, stepsDown) * minDelta;

  if (!baseText || effectiveMinDelta <= 0) return baseText;

  const minFloor = isLongRun ? 25 : 15;
  const mileDelta = isLongRun ? 1.0 : 0.5;
  const mileFloor = isLongRun ? 3.0 : 2.0;

  // Replace leading or standalone "40 min" / "40m" durations first
  const minRegex = /(\b\d+(?:\.\d+)?)\s*(min|minutes|m\b)/i;
  if (minRegex.test(baseText)) {
    return baseText.replace(minRegex, (_match, numStr: string, unit: string) => {
      const val = Number(numStr);
      const next = Math.max(Math.min(Math.round(val), minFloor), Math.round(val - effectiveMinDelta));
      return `${next} ${unit}`;
    });
  }

  // Fallback: step down miles (e.g. "7 mi", "7.5 miles")
  const effectiveMileDelta =
    customMinutesDelta !== undefined
      ? (effectiveMinDelta / minDelta) * mileDelta
      : Math.max(0, stepsDown) * mileDelta;
  const mileRegex = /(\b\d+(?:\.\d+)?)\s*(mi|mile|miles)\b/i;
  if (mileRegex.test(baseText)) {
    return baseText.replace(mileRegex, (_match, numStr: string, unit: string) => {
      const val = Number(numStr);
      const next = Math.max(
        Math.min(val, mileFloor),
        Math.round((val - effectiveMileDelta) * 10) / 10
      );
      return `${next} ${unit}`;
    });
  }

  return baseText;
}

export function isAutoLevelCategory(category: WorkoutCategory): boolean {
  return category === 'Easy / Base Run' || category === 'Long Run';
}

export function computeLeveledPrescription(
  leaderRx: GroupPrescription,
  group: TrainingGroup,
  category: WorkoutCategory,
  bands: BandOrderInput = TRAINING_GROUPS
): GroupPrescription {
  const { entry, discIndex } = resolveBandDisciplineContext(group, bands);
  if (
    discIndex <= 0 ||
    !isAutoLevelCategory(category) ||
    (entry && typeof entry !== 'string' && !doesBandAutoCascade(entry))
  ) {
    return { title: leaderRx.title, details: leaderRx.details };
  }
  const isLongRun = category === 'Long Run';
  const cutdownMin = getBandCutdownMinutes(group, isLongRun, bands);
  return {
    title: stepDownNumericPrescription(leaderRx.title, discIndex, isLongRun, cutdownMin),
    details: leaderRx.details,
  };
}

export function resolveGroupPrescription(
  workout: Workout,
  selectedGroup: AnyTrainingGroup,
  isCompPhase = false,
  bands: BandOrderInput = TRAINING_GROUPS
): GroupPrescription {
  const groupIds = extractBandIds(bands);
  const direct = workout.groupPrescriptions[selectedGroup];
  if (direct && (direct.title || direct.details)) {
    return direct;
  }

  const distIds = extractBandIds(
    bands.filter((b) => (typeof b === 'string' ? 'distance' : getBandDiscipline(b)) === 'distance')
  );
  const distLeader = getDisciplineLeaderBandId(bands, 'distance') ?? groupIds[0] ?? 'Blue';
  const distMid =
    distIds[Math.min(2, Math.max(0, distIds.length - 1))] ??
    groupIds[Math.min(2, Math.max(0, groupIds.length - 1))] ??
    distLeader;

  // In competition/postseason, fall back Varsity -> leader band, JV -> mid band if explicit postseason tier is unset
  if (isCompPhase || selectedGroup === 'Varsity' || selectedGroup === 'JV' || selectedGroup === 'Alt') {
    if (selectedGroup === 'Varsity') {
      const varsityFallback =
        workout.groupPrescriptions[distLeader] ?? workout.groupPrescriptions.Blue;
      if (varsityFallback) return varsityFallback;
    }
    if (selectedGroup === 'JV') {
      const jvFallback =
        workout.groupPrescriptions[distMid] ?? workout.groupPrescriptions.Gold;
      if (jvFallback) return jvFallback;
    }
  }

  const { entry: selectedBandObj, disc: selectedDisc, discIndex } = resolveBandDisciplineContext(
    selectedGroup as TrainingGroup,
    bands
  );
  const isSelectedAutoCascade =
    selectedBandObj && typeof selectedBandObj !== 'string'
      ? doesBandAutoCascade(selectedBandObj)
      : true;

  // For non-cascading Sprint/Hurdle/independent bands, look up same-discipline populated group
  if (!isSelectedAutoCascade) {
    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      const bId = typeof b === 'string' ? b : b.id;
      const bDisc = typeof b === 'string' ? 'distance' : getBandDiscipline(b);
      if (bDisc === selectedDisc) {
        const cand = workout.groupPrescriptions[bId];
        if (cand && (cand.title || cand.details)) return cand;
      }
    }
    return { title: direct?.workoutCategory ?? workout.workoutCategory, details: '' };
  }

  const leaderGroup = getDisciplineLeaderBandId(bands, selectedDisc) ?? distLeader;
  const leader =
    workout.groupPrescriptions[leaderGroup] ??
    (selectedDisc === 'distance' ? workout.groupPrescriptions.Blue : undefined);
  if (!leader) {
    // Return first populated group in the same discipline, then any band
    const sameDiscIds = extractBandIds(
      bands.filter(
        (b) => (typeof b === 'string' ? 'distance' : getBandDiscipline(b)) === selectedDisc
      )
    );
    for (const g of sameDiscIds) {
      const candidate = workout.groupPrescriptions[g];
      if (candidate && (candidate.title || candidate.details)) return candidate;
    }
    for (const g of groupIds) {
      const candidate = workout.groupPrescriptions[g];
      if (candidate && (candidate.title || candidate.details)) return candidate;
    }
    for (const candidate of Object.values(workout.groupPrescriptions)) {
      if (candidate && (candidate.title || candidate.details)) return candidate;
    }
    return { title: workout.workoutCategory, details: '' };
  }

  if (discIndex <= 0) {
    return leader;
  }

  if (workout.workoutCategory === 'Off' || workout.workoutCategory === 'Race / Meet') {
    return leader;
  }

  const isLongRun = workout.workoutCategory === 'Long Run';
  const cutdownMin = getBandCutdownMinutes(selectedGroup as TrainingGroup, isLongRun, bands);
  return {
    title: stepDownNumericPrescription(leader.title, discIndex, isLongRun, cutdownMin),
    details: leader.details,
  };
}

const STRUCTURED_CATEGORIES: WorkoutCategory[] = [
  'Tempo',
  'Progression',
  'PPM',
  'Fartlek',
  'Intervals',
  'Race / Meet',
];

/**
 * Version 40 + 41 regression safeguard:
 * Switching a workout from Tempo/Intervals back to Easy / Long / Off clears stale
 * WU/Tempo/CD details and sets the category-appropriate PrimaryPaceZone.
 */
export function sanitizeWorkoutOnCategoryChange(
  workout: Workout,
  nextCategory: WorkoutCategory
): Workout {
  const nextPaceZone = defaultPaceZoneForCategory(nextCategory);
  const nextPrescriptions: Partial<Record<AnyTrainingGroup, GroupPrescription>> = {
    ...workout.groupPrescriptions,
  };

  if (!STRUCTURED_CATEGORIES.includes(nextCategory)) {
    for (const [key, rx] of Object.entries(nextPrescriptions) as [
      AnyTrainingGroup,
      GroupPrescription | undefined,
    ][]) {
      if (!rx || rx.workoutCategory) continue;
      const details = rx.details ?? '';
      const hasStaleStructuredTokens =
        /\bWU\b|\bCD\b|tempo|interval|repeat|progression|\bppm\b|fartlek/i.test(details);
      const nextStructured = rx.structured
        ? { minutes: rx.structured.minutes ?? null }
        : undefined;
      if (hasStaleStructuredTokens || rx.structured) {
        nextPrescriptions[key] = {
          title: rx.title,
          details: hasStaleStructuredTokens ? '' : details,
          ...(nextStructured ? { structured: nextStructured } : {}),
        };
      }
    }
  }

  return {
    ...workout,
    workoutCategory: nextCategory,
    primaryPaceZone: nextPaceZone,
    groupPrescriptions: nextPrescriptions,
  };
}

function parseDurationTokenMinutes(token: string | undefined): number {
  if (!token) return 0;
  const trimmed = token.trim().toLowerCase();
  if (!trimmed) return 0;
  const colonMatch = trimmed.match(/^(\d+):(\d{1,2})$/);
  if (colonMatch) {
    return Number(colonMatch[1]) + Number(colonMatch[2]) / 60;
  }
  const secMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds)\b/);
  if (secMatch) {
    return Number(secMatch[1]) / 60;
  }
  const minMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minutes)?\b/);
  if (minMatch) {
    return Number(minMatch[1]);
  }
  return 0;
}

function parseDistanceMeters(token: string | undefined): number {
  if (!token) return 0;
  const trimmed = token.trim().toLowerCase();
  const kMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*k\b/);
  if (kMatch) return Number(kMatch[1]) * 1000;
  const miMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/);
  if (miMatch) return Number(miMatch[1]) * 1609.344;
  const mMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*m?\b/);
  if (mMatch) return Number(mMatch[1]);
  return 0;
}

export function isNonRunningCrossTraining(
  rx: GroupPrescription | undefined,
  effectiveCategory?: WorkoutCategory | null
): boolean {
  const cat = rx?.workoutCategory ?? effectiveCategory ?? null;
  if (cat !== 'Recovery / XT') return false;
  const activity = (rx?.structured?.mainWorkout ?? rx?.title ?? '').trim().toLowerCase();
  if (!activity) return false;
  return !/\brecovery\s+run\b|\beasy\s+run\b|\bshakeout\b/.test(activity);
}

export interface EffectiveGroupDay {
  effectiveCategory: WorkoutCategory;
  effectivePaceZone: PaceZone;
  isOverridden: boolean;
  isOff: boolean;
  isNonRunningXt: boolean;
  effectiveStridesRx: string;
  effectiveRoutines: string[];
}

export function resolveEffectiveGroupDay(params: {
  workout: Workout;
  rx: GroupPrescription;
  dayCategory?: WorkoutCategory;
  dayPaceZone?: PaceZone;
  dayStridesRx?: string;
  dayRoutines?: string[];
}): EffectiveGroupDay {
  const dayCat = params.dayCategory ?? params.workout.workoutCategory;
  const dayZone = params.dayPaceZone ?? params.workout.primaryPaceZone;
  const effectiveCategory: WorkoutCategory = params.rx.workoutCategory ?? dayCat;
  const isOverridden = Boolean(
    params.rx.workoutCategory && params.rx.workoutCategory !== dayCat
  );
  const effectivePaceZone: PaceZone =
    params.rx.primaryPaceZone ??
    (isOverridden ? defaultPaceZoneForCategory(effectiveCategory) : dayZone);
  const isOff = effectiveCategory === 'Off';
  const isNonRunningXt = isNonRunningCrossTraining(params.rx, effectiveCategory);
  const rawRoutines = params.dayRoutines ?? params.workout.routines ?? [];
  const rawStridesRx = (params.dayStridesRx ?? params.workout.stridesRx ?? '').trim();
  const hasLegacyStridesRoutine = rawRoutines.some(isStridesRoutineName);
  const fallbackStridesRx =
    !rawStridesRx && hasLegacyStridesRoutine
      ? getAutoStridesForWeek(params.workout.weekNum, 'Easy / Base Run') ||
        '4 x 20 seconds at 5k effort'
      : '';
  const effectiveStridesRx =
    isOff || isNonRunningXt ? '' : rawStridesRx || fallbackStridesRx;
  const effectiveRoutines = isOff ? [] : stripStridesRoutineName(rawRoutines);

  return {
    effectiveCategory,
    effectivePaceZone,
    isOverridden,
    isOff,
    isNonRunningXt,
    effectiveStridesRx,
    effectiveRoutines,
  };
}

function estimateRawMinutesAndMiles(
  prescription: GroupPrescription,
  entry: VdotEntry
): { minutes: number | null; miles: number | null } {
  const easyMidSecPerMile = (entry.easyLowSec + entry.easyHighSec) / 2 || 480;
  const s = prescription.structured;

  if (s) {
    if (s.miles != null && Number.isFinite(s.miles) && s.miles > 0) {
      const miles = Math.round(s.miles * 10) / 10;
      const minutes = Math.round((miles * easyMidSecPerMile) / 60);
      return { minutes, miles };
    }
    if (s.minutes != null && Number.isFinite(s.minutes) && s.minutes > 0) {
      const minutes = Math.round(s.minutes);
      const miles = Math.round(((minutes * 60) / easyMidSecPerMile) * 10) / 10;
      return { minutes, miles };
    }

    let totalMin = (s.warmupMin ?? 0) + (s.cooldownMin ?? 0);
    const reps = s.reps ?? 0;

    if (s.mainValue != null && Number.isFinite(s.mainValue) && s.mainValue > 0) {
      if (s.mainUnit === 'mi') {
        const paceSec = entry.pace5kMileSec || easyMidSecPerMile * 0.85;
        totalMin += (s.mainValue * paceSec) / 60;
      } else {
        totalMin += s.mainValue;
      }
    } else if (reps > 0 && s.workAmount != null && Number.isFinite(s.workAmount) && s.workAmount > 0) {
      let workMin = 0;
      if (s.workUnit === 'sec') {
        workMin = s.workAmount / 60;
      } else if (s.workUnit === 'min') {
        workMin = s.workAmount;
      } else if (s.workUnit === 'mi') {
        workMin = (s.workAmount * (entry.vvo2MileSec || 360)) / 60;
      } else {
        workMin = ((s.workAmount / 1000) * (entry.vvo21kSec || 240)) / 60;
      }

      let recMin = 0;
      if (s.recoveryAmount != null && Number.isFinite(s.recoveryAmount) && s.recoveryAmount > 0) {
        if (s.recoveryUnit === 'sec') {
          recMin = s.recoveryAmount / 60;
        } else if (s.recoveryUnit === 'm') {
          recMin = ((s.recoveryAmount / 1609.344) * easyMidSecPerMile) / 60;
        } else {
          recMin = s.recoveryAmount;
        }
      }
      totalMin += reps * (workMin + recMin);
    } else if (reps > 0 && (s.workTime || s.workDistance)) {
      const recMin = parseDurationTokenMinutes(s.recovery);
      if (s.workTime) {
        totalMin += reps * (parseDurationTokenMinutes(s.workTime) + recMin);
      } else if (s.workDistance) {
        const meters = parseDistanceMeters(s.workDistance);
        const repMin = meters > 0 ? ((meters / 1000) * (entry.vvo21kSec || 240)) / 60 : 0;
        totalMin += reps * (repMin + recMin);
      }
    } else if (s.mainWorkout) {
      const mainText = s.mainWorkout;
      const multMin = mainText.match(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:min|minutes|m)\b/i);
      const plainMin = mainText.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes)\b/i);
      const plainMi = mainText.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/i);
      if (multMin) {
        totalMin += Number(multMin[1]) * Number(multMin[2]);
      } else if (plainMin) {
        totalMin += Number(plainMin[1]);
      } else if (plainMi) {
        const paceSec = entry.pace5kMileSec || easyMidSecPerMile * 0.85;
        totalMin += (Number(plainMi[1]) * paceSec) / 60;
      }
    }

    if (totalMin > 0) {
      const minutes = Math.round(totalMin);
      const miles = Math.round(((minutes * 60) / easyMidSecPerMile) * 10) / 10;
      return { minutes, miles };
    }
  }

  const combined = `${prescription.title} ${prescription.details}`.trim();
  if (!combined) return { minutes: null, miles: null };

  const minMatch = combined.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes)\b/i);
  const mileMatch = combined.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/i);

  let minutes: number | null = minMatch ? Number(minMatch[1]) : null;
  let miles: number | null = mileMatch ? Number(mileMatch[1]) : null;

  if (minutes != null && miles == null) {
    miles = Math.round(((minutes * 60) / easyMidSecPerMile) * 10) / 10;
  } else if (miles != null && minutes == null) {
    minutes = Math.round((miles * easyMidSecPerMile) / 60);
  }

  return { minutes, miles };
}

export function estimatePrescribedMinutesAndMiles(
  prescription: GroupPrescription,
  entry: VdotEntry,
  effectiveCategory?: WorkoutCategory | null
): { minutes: number | null; miles: number | null } {
  const effCat = prescription.workoutCategory ?? effectiveCategory ?? null;
  if (effCat === 'Off') {
    return { minutes: null, miles: null };
  }
  const raw = estimateRawMinutesAndMiles(prescription, entry);
  if (isNonRunningCrossTraining(prescription, effCat)) {
    return { minutes: raw.minutes, miles: 0 };
  }
  return raw;
}

export function computeNextGoalRaceCountdown(
  events: TeamEvent[],
  athleteId: string,
  todayIso: string
): { event: TeamEvent; weeksUntil: number } | null {
  const upcoming = events
    .filter((e) => e.eventDate >= todayIso)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

  const targetEvent =
    upcoming.find((e) => e.athleteId === athleteId) ??
    upcoming.find((e) => !e.athleteId) ??
    null;

  if (!targetEvent) return null;

  const targetDt = new Date(`${targetEvent.eventDate}T12:00:00Z`);
  const todayDt = new Date(`${todayIso}T12:00:00Z`);
  const diffDays = Math.ceil((targetDt.getTime() - todayDt.getTime()) / 86400000);
  return {
    event: targetEvent,
    weeksUntil: Math.max(0, Math.ceil(diffDays / 7)),
  };
}

/**
 * Computes sensible TeamSettings defaults based on Season sport ('XC' | 'Track')
 * and TeamLevel (high_school, collegiate, club).
 */
export function buildSportDefaultTeamSettingsPatch(
  sport: SeasonSport,
  currentSettings: Pick<
    TeamSettings,
    'teamLevel' | 'enabledDisciplines' | 'meetEventDefaults' | 'hiddenRoutineIds'
  >
): Partial<TeamSettings> {
  const teamLevel = getEffectiveTeamLevel(currentSettings);
  const levelDefaults = getMeetEventDefaultsForTeamLevel(teamLevel);
  const meetEventDefaults = currentSettings.meetEventDefaults ?? levelDefaults;
  const currentHidden = currentSettings.hiddenRoutineIds ?? [];
  const currentDisciplines = currentSettings.enabledDisciplines ?? [];

  if (sport === 'XC') {
    const nextHidden = currentHidden.filter((id) => id !== 'routine-xc-warmup');
    return {
      enabledDisciplines: ['distance'],
      enabledEvents: [...meetEventDefaults.xc],
      meetEventDefaults,
      hiddenRoutineIds: nextHidden,
    };
  }

  // Track season: preserve Sprints/Hurdles if already enabled; otherwise include Distance + Mid-D
  const hasSprintsOrHurdles = currentDisciplines.some(
    (d) => d === 'sprints' || d === 'hurdles'
  );
  const nextDisciplines: DisciplineId[] = hasSprintsOrHurdles
    ? Array.from(new Set([...currentDisciplines, 'distance', 'mid_distance']))
    : ['distance', 'mid_distance'];
  const nextHidden = currentHidden.filter((id) => id !== 'routine-tf-dynamic-30');

  return {
    enabledDisciplines: nextDisciplines,
    enabledEvents: [...meetEventDefaults.outdoor_track],
    meetEventDefaults,
    hiddenRoutineIds: nextHidden,
  };
}

/**
 * Builds or updates deterministic calendar TeamEvents for key Season milestone dates
 * (Call-Out Meeting, Banquet, and State / Championship Meets) while preserving
 * any coach customizations (title, location, timeline, notes, etc.) if the event already exists.
 */
export function buildSeasonMilestoneEvents(
  season: Season,
  existingEvents: TeamEvent[],
  options?: {
    teamLevel?: TeamLevel;
    meetEventDefaults?: Partial<MeetEventDefaults> | null;
  }
): TeamEvent[] {
  const byId = new Map(existingEvents.map((e) => [e.id, e]));
  const teamLevel = options?.teamLevel ?? 'high_school';
  const isHighSchool = teamLevel === 'high_school';
  const result: TeamEvent[] = [];

  const upsertMilestone = (
    id: string,
    date: string | null | undefined,
    buildFresh: (eventDate: string) => TeamEvent
  ) => {
    const cleanDate = cleanOptionalDate(date);
    if (!cleanDate) return;
    const existing = byId.get(id);
    if (existing) {
      result.push({
        ...existing,
        ...(season.programId ? { programId: season.programId } : {}),
        seasonId: season.id,
        eventDate: cleanDate,
      });
    } else {
      result.push(buildFresh(cleanDate));
    }
  };

  upsertMilestone(`EVT-${season.id}-callout`, season.callOutMeetingDate, (eventDate) => ({
    id: `EVT-${season.id}-callout`,
    ...(season.programId ? { programId: season.programId } : {}),
    seasonId: season.id,
    athleteId: null,
    eventDate,
    eventType: 'Team Event',
    eventCategory: 'Call-Out Meeting',
    title: `${season.name} ${isHighSchool ? 'Call-Out Meeting' : 'Preseason Team Meeting'}`,
    startTime: '6:00 PM',
    endTime: '7:00 PM',
    includeParents: isHighSchool,
    rsvpEnabled: true,
    rsvpDeadline: null,
    transportPolicy: 'self_transport',
    transportDetails: 'Athletes and families self-transport.',
    timeline: getEventTimelineTemplate('callout'),
    additionalInfo: {
      whatToBring: 'Running calendar questions & parent contact email for updates',
    },
    location: 'TBD',
    busTime: '',
    raceSchedule: '',
    isIndoor: false,
    eventsOffered: [],
    relayRosters: {},
    notes: 'Season overview, expectations, calendar walkthrough, and required gear.',
  }));

  upsertMilestone(`EVT-${season.id}-banquet`, season.banquetDate, (eventDate) => ({
    id: `EVT-${season.id}-banquet`,
    ...(season.programId ? { programId: season.programId } : {}),
    seasonId: season.id,
    athleteId: null,
    eventDate,
    eventType: 'Team Event',
    eventCategory: 'Banquet',
    title: `${season.name} End-of-Year Banquet`,
    startTime: '6:00 PM',
    endTime: '8:30 PM',
    includeParents: isHighSchool,
    rsvpEnabled: true,
    rsvpDeadline: null,
    transportPolicy: 'self_transport',
    transportDetails: 'Families and athletes self-transport.',
    timeline: getEventTimelineTemplate('banquet'),
    additionalInfo: {
      attire: 'Semi-formal / Business Casual',
    },
    location: 'TBD',
    busTime: '',
    raceSchedule: '',
    isIndoor: false,
    eventsOffered: [],
    relayRosters: {},
    notes: 'End-of-season dinner, senior recognition, team awards, and school records.',
  }));

  const meetType = season.sport === 'XC' ? 'xc' : 'outdoor_track';
  const offered = getDefaultEventsForMeetType(meetType, options?.meetEventDefaults);
  const boysDate = cleanOptionalDate(season.boysStateMeetDate || season.stateMeetDate);
  const girlsDate = cleanOptionalDate(season.girlsStateMeetDate || season.stateMeetDate);
  const champLabel = isHighSchool ? 'State Championship' : 'Championship Meet';

  const makeStateMeet = (id: string, title: string, eventDate: string): TeamEvent => ({
    id,
    ...(season.programId ? { programId: season.programId } : {}),
    seasonId: season.id,
    athleteId: null,
    eventDate,
    eventType: 'Meet',
    meetType,
    title,
    startTime: '',
    endTime: '',
    includeParents: false,
    rsvpEnabled: true,
    rsvpDeadline: null,
    transportPolicy: 'bus_optional',
    transportDetails: '',
    timeline: [],
    additionalInfo: {},
    location: 'TBD',
    busTime: '',
    raceSchedule: '',
    isIndoor: false,
    eventsOffered: [...offered],
    relayRosters: {},
    notes: '',
  });

  if (boysDate && girlsDate && boysDate === girlsDate) {
    upsertMilestone(`EVT-${season.id}-state`, boysDate, (d) =>
      makeStateMeet(`EVT-${season.id}-state`, `${season.name} ${champLabel}`, d)
    );
  } else {
    if (boysDate) {
      upsertMilestone(`EVT-${season.id}-state-boys`, boysDate, (d) =>
        makeStateMeet(
          `EVT-${season.id}-state-boys`,
          `${season.name} ${isHighSchool ? 'Boys State Championship' : "Men's Championship"}`,
          d
        )
      );
    }
    if (girlsDate) {
      upsertMilestone(`EVT-${season.id}-state-girls`, girlsDate, (d) =>
        makeStateMeet(
          `EVT-${season.id}-state-girls`,
          `${season.name} ${isHighSchool ? 'Girls State Championship' : "Women's Championship"}`,
          d
        )
      );
    }
  }

  return result;
}

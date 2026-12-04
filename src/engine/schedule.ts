import type {
  AnyTrainingGroup,
  GroupPrescription,
  PostseasonGroup,
  Season,
  SeasonPhase,
  TrainingGroup,
  VdotEntry,
  Workout,
  WorkoutCategory,
} from '../types/domain';
import { defaultPaceZoneForCategory } from './vdot';

export const TRAINING_GROUPS: TrainingGroup[] = ['Blue', 'Red', 'Gold', 'Green', 'Orange'];
export const POSTSEASON_GROUPS: PostseasonGroup[] = ['Varsity', 'JV'];

export function computeSeasonPhase(
  dateStr: string,
  season: Season | null
): { phase: SeasonPhase; weeksToState: number | null } {
  if (!season) {
    return { phase: 'In Season', weeksToState: null };
  }

  const target = new Date(`${dateStr}T12:00:00`);
  let weeksToState: number | null = null;
  if (season.stateMeetDate) {
    const stateDt = new Date(`${season.stateMeetDate}T12:00:00`);
    const diffDays = Math.ceil((stateDt.getTime() - target.getTime()) / 86400000);
    weeksToState = Math.max(0, Math.ceil(diffDays / 7));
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
    workoutCategory === 'Tempo'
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
  isLongRun: boolean
): string {
  if (!baseText || stepsDown <= 0) return baseText;
  const minDelta = isLongRun ? 5 : 3;
  const minFloor = isLongRun ? 25 : 15;
  const mileDelta = isLongRun ? 1.0 : 0.5;
  const mileFloor = isLongRun ? 3.0 : 2.0;

  // Replace leading or standalone "40 min" / "40m" durations first
  const minRegex = /(\b\d+(?:\.\d+)?)\s*(min|minutes|m\b)/i;
  if (minRegex.test(baseText)) {
    return baseText.replace(minRegex, (_match, numStr: string, unit: string) => {
      const val = Number(numStr);
      const next = Math.max(minFloor, Math.round(val - stepsDown * minDelta));
      return `${next} ${unit}`;
    });
  }

  // Fallback: step down miles (e.g. "7 mi", "7.5 miles")
  const mileRegex = /(\b\d+(?:\.\d+)?)\s*(mi|mile|miles)\b/i;
  if (mileRegex.test(baseText)) {
    return baseText.replace(mileRegex, (_match, numStr: string, unit: string) => {
      const val = Number(numStr);
      const next = Math.max(mileFloor, Math.round((val - stepsDown * mileDelta) * 10) / 10);
      return `${next} ${unit}`;
    });
  }

  return baseText;
}

export function isAutoLevelCategory(category: WorkoutCategory): boolean {
  return category === 'Easy / Base Run' || category === 'Long Run';
}

export function computeLeveledPrescription(
  blueRx: GroupPrescription,
  group: TrainingGroup,
  category: WorkoutCategory
): GroupPrescription {
  const bandIndex = TRAINING_GROUPS.indexOf(group);
  if (bandIndex <= 0 || !isAutoLevelCategory(category)) {
    return { title: blueRx.title, details: blueRx.details };
  }
  const isLongRun = category === 'Long Run';
  return {
    title: stepDownNumericPrescription(blueRx.title, bandIndex, isLongRun),
    details: blueRx.details,
  };
}

export function resolveGroupPrescription(
  workout: Workout,
  selectedGroup: AnyTrainingGroup,
  isCompPhase = false
): GroupPrescription {
  const direct = workout.groupPrescriptions[selectedGroup];
  if (direct && (direct.title || direct.details)) {
    return direct;
  }

  // In competition/postseason, fall back Varsity -> Blue, JV -> Gold if explicit postseason tier is unset
  if (isCompPhase || selectedGroup === 'Varsity' || selectedGroup === 'JV' || selectedGroup === 'Alt') {
    if (selectedGroup === 'Varsity' && workout.groupPrescriptions.Blue) {
      return workout.groupPrescriptions.Blue;
    }
    if (selectedGroup === 'JV' && workout.groupPrescriptions.Gold) {
      return workout.groupPrescriptions.Gold;
    }
  }

  const blue = workout.groupPrescriptions.Blue;
  if (!blue) {
    // Return first populated group if Blue isn't defined
    for (const g of TRAINING_GROUPS) {
      const candidate = workout.groupPrescriptions[g];
      if (candidate && (candidate.title || candidate.details)) return candidate;
    }
    return { title: workout.workoutCategory, details: '' };
  }

  const bandIndex = TRAINING_GROUPS.indexOf(selectedGroup as TrainingGroup);
  if (bandIndex <= 0) {
    return blue;
  }

  if (workout.workoutCategory === 'Off' || workout.workoutCategory === 'Race / Meet') {
    return blue;
  }

  const isLongRun = workout.workoutCategory === 'Long Run';
  return {
    title: stepDownNumericPrescription(blue.title, bandIndex, isLongRun),
    details: blue.details,
  };
}

const STRUCTURED_CATEGORIES: WorkoutCategory[] = [
  'Tempo',
  'Progression',
  'PPM',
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
      if (!rx) continue;
      const details = rx.details ?? '';
      const hasStaleStructuredTokens =
        /\bWU\b|\bCD\b|tempo|interval|repeat|progression|\bppm\b/i.test(details);
      if (hasStaleStructuredTokens) {
        nextPrescriptions[key] = {
          title: rx.title,
          details: '',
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

export function estimatePrescribedMinutesAndMiles(
  prescription: GroupPrescription,
  entry: VdotEntry
): { minutes: number | null; miles: number | null } {
  const combined = `${prescription.title} ${prescription.details}`.trim();
  if (!combined) return { minutes: null, miles: null };

  const easyMidSecPerMile = (entry.easyLowSec + entry.easyHighSec) / 2 || 480;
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

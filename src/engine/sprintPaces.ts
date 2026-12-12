import type {
  GroupPrescription,
  RaceResult,
  WorkoutCategory,
} from '../types/domain';
import { resolveWorkoutTemplate } from '../lib/disciplines';

export const SPRINT_MATRIX_DISTANCES = [60, 100, 150, 200, 300, 400] as const;
export const SPRINT_MATRIX_PERCENTS = [95, 90, 85, 80, 75] as const;

export const HIGH_INTENSITY_CATEGORIES = new Set<string>([
  'Block Starts / Accel',
  'Max Velocity / Flys',
  'Speed Endurance',
  'Hurdle Rhythm',
]);

export interface SprintPrMark {
  distance: string;
  timeSeconds: number;
  formattedTime: string;
  meetName: string;
  raceDate: string;
}

export interface AthleteSprintPrs {
  pr60: SprintPrMark | null;
  pr100: SprintPrMark | null;
  pr200: SprintPrMark | null;
  pr400: SprintPrMark | null;
  prShortHurdles: SprintPrMark | null;
  prLongHurdles: SprintPrMark | null;
  primaryPr: SprintPrMark | null;
}

export interface SprintPrAnchors {
  pr60Sec?: number | null;
  pr100Sec?: number | null;
  pr200Sec?: number | null;
  pr400Sec?: number | null;
}

export interface SprintMatrixRow {
  distanceM: number;
  prSec: number;
  sourceLabel: string;
  targets: Record<number, number>;
}

export interface FlyZoneMetrics {
  fly10Sec: number;
  fly20Sec: number;
  fly30Sec: number;
  topSpeedMps: number;
  topSpeedMph: number;
  fly10MaxZone: [number, number];
  fly20MaxZone: [number, number];
  isEstimated: boolean;
}

export function isVdotEligibleDistance(distance: string): boolean {
  const s = distance.trim().toLowerCase();
  if (!s) return true;
  if (
    /\b(800|1500|1600|3000|3200|5000|6000|8000|10000)\s*m?\b/.test(s) ||
    /\b(mile|5k|6k|8k|10k|10\s*mi|marathon|half|dmr|4x800|steeple)\b/.test(s)
  ) {
    return true;
  }
  if (
    /\b(60|100|110|200|300|400)\s*(m|h|mh)\b/.test(s) ||
    /hurdle|4x100|4x200|4x400|\bsprint/i.test(s)
  ) {
    return false;
  }
  return true;
}

export function formatSprintSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '—';
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(2)}s`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const rem = totalSeconds - mins * 60;
  const secStr = rem.toFixed(1).padStart(4, '0');
  return `${mins}:${secStr}`;
}

function classifySprintEvent(
  rawDistance: string
): keyof Omit<AthleteSprintPrs, 'primaryPr'> | null {
  const s = rawDistance.trim().toLowerCase();
  if (!s) return null;
  if (/\b(100|110)\s*h\b|\b(100|110)m?\s*hurdle/.test(s)) return 'prShortHurdles';
  if (/\b(300|400)\s*h\b|\b(300|400)m?\s*hurdle/.test(s)) return 'prLongHurdles';
  if (/\b60\s*m?\b/.test(s) && !s.includes('600')) return 'pr60';
  if (/\b100\s*m?\b/.test(s) && !s.includes('4x')) return 'pr100';
  if (/\b200\s*m?\b/.test(s) && !s.includes('4x')) return 'pr200';
  if (/\b400\s*m?\b/.test(s) && !s.includes('4x')) return 'pr400';
  return null;
}

function toSprintPrMark(result: RaceResult, canonicalLabel: string): SprintPrMark {
  return {
    distance: canonicalLabel,
    timeSeconds: result.timeSeconds,
    formattedTime: result.formattedTime || formatSprintSeconds(result.timeSeconds),
    meetName: result.meetName,
    raceDate: result.raceDate,
  };
}

export function extractAthleteSprintPrs(
  results: RaceResult[],
  athleteId: string
): AthleteSprintPrs {
  const best: Omit<AthleteSprintPrs, 'primaryPr'> = {
    pr60: null,
    pr100: null,
    pr200: null,
    pr400: null,
    prShortHurdles: null,
    prLongHurdles: null,
  };

  for (const r of results) {
    if (r.athleteId !== athleteId || !Number.isFinite(r.timeSeconds) || r.timeSeconds <= 0) {
      continue;
    }
    const bucket = classifySprintEvent(r.distance);
    if (!bucket) continue;
    const label =
      bucket === 'pr60'
        ? '60m'
        : bucket === 'pr100'
          ? '100m'
          : bucket === 'pr200'
            ? '200m'
            : bucket === 'pr400'
              ? '400m'
              : r.distance.trim();
    const cur = best[bucket];
    if (!cur || r.timeSeconds < cur.timeSeconds) {
      best[bucket] = toSprintPrMark(r, label);
    }
  }

  const primaryPr =
    best.pr100 ??
    best.pr200 ??
    best.pr400 ??
    best.prShortHurdles ??
    best.prLongHurdles ??
    best.pr60 ??
    null;

  return {
    ...best,
    primaryPr,
  };
}

function validPos(n: number | null | undefined): number | null {
  return n != null && Number.isFinite(n) && n > 0 ? n : null;
}

export function estimatePrSecondsForDistance(
  distanceMeters: number,
  anchors: SprintPrAnchors
): { prSeconds: number; sourceLabel: string } | null {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return null;

  const pr60 = validPos(anchors.pr60Sec);
  const pr100 = validPos(anchors.pr100Sec);
  const pr200 = validPos(anchors.pr200Sec);
  const pr400 = validPos(anchors.pr400Sec);

  if (distanceMeters === 60 && pr60) {
    return { prSeconds: pr60, sourceLabel: '60m PR' };
  }
  if (distanceMeters === 100 && pr100) {
    return { prSeconds: pr100, sourceLabel: '100m PR' };
  }
  if (distanceMeters === 200 && pr200) {
    return { prSeconds: pr200, sourceLabel: '200m PR' };
  }
  if (distanceMeters === 400 && pr400) {
    return { prSeconds: pr400, sourceLabel: '400m PR' };
  }

  const base100 =
    pr100 ??
    (pr200 ? pr200 / 2.04 : pr400 ? pr400 / 4.42 : pr60 ? pr60 / 0.645 : null);
  if (base100 == null) return null;

  const sourceLabel = pr100
    ? '100m PR'
    : pr200
      ? '200m PR'
      : pr400
        ? '400m PR'
        : '60m PR';

  let prSeconds: number;
  let resolvedSource = sourceLabel;

  if (distanceMeters === 30) {
    prSeconds = base100 * 0.365;
  } else if (distanceMeters === 60) {
    prSeconds = base100 * 0.645;
  } else if (distanceMeters === 100) {
    prSeconds = base100;
  } else if (distanceMeters === 150) {
    if (pr100 && pr200) {
      prSeconds = (pr100 * 1.515 + pr200 * 0.742) / 2;
      resolvedSource = '100m/200m PR';
    } else {
      prSeconds = base100 * 1.515;
    }
  } else if (distanceMeters === 200) {
    prSeconds = pr400 ? pr400 / 2.17 : base100 * 2.04;
    if (pr400 && !pr100) resolvedSource = '400m PR';
  } else if (distanceMeters === 300) {
    if (pr200 && pr400) {
      prSeconds = (pr200 * 1.58 + pr400 * 0.728) / 2;
      resolvedSource = '200m/400m PR';
    } else if (pr400) {
      prSeconds = pr400 * 0.728;
      resolvedSource = '400m PR';
    } else {
      prSeconds = base100 * 3.22;
    }
  } else if (distanceMeters === 400) {
    prSeconds = pr200 ? pr200 * 2.17 : base100 * 4.42;
    if (pr200 && !pr100) resolvedSource = '200m PR';
  } else {
    prSeconds = base100 * Math.pow(distanceMeters / 100, 1.06);
  }

  return {
    prSeconds: Math.round(prSeconds * 100) / 100,
    sourceLabel: resolvedSource,
  };
}

export function computeSprintTargetTime(basePrSec: number, intensityPct: number): number {
  const clamped = Math.max(50, Math.min(100, intensityPct));
  const target = basePrSec / (clamped / 100);
  return Math.round(target * 100) / 100;
}

export function buildSprintPaceMatrix(anchors: SprintPrAnchors): SprintMatrixRow[] {
  const rows: SprintMatrixRow[] = [];
  for (const dist of SPRINT_MATRIX_DISTANCES) {
    const est = estimatePrSecondsForDistance(dist, anchors);
    if (!est) continue;
    const targets: Record<number, number> = {};
    for (const pct of SPRINT_MATRIX_PERCENTS) {
      targets[pct] = computeSprintTargetTime(est.prSeconds, pct);
    }
    rows.push({
      distanceM: dist,
      prSec: est.prSeconds,
      sourceLabel: est.sourceLabel,
      targets,
    });
  }
  return rows;
}

export function computeFlyZoneMetrics(params: {
  pr60Sec?: number | null;
  pr100Sec?: number | null;
  pr200Sec?: number | null;
  pr400Sec?: number | null;
  customFly10Sec?: number | null;
}): FlyZoneMetrics | null {
  const custom = validPos(params.customFly10Sec);
  let fly10Sec: number | null = custom;

  if (fly10Sec == null) {
    const est100 = estimatePrSecondsForDistance(100, params);
    if (!est100) return null;
    fly10Sec = Math.round(est100.prSeconds * 0.0885 * 100) / 100;
  }

  const topSpeedMps = Math.round((10 / fly10Sec) * 100) / 100;
  const topSpeedMph = Math.round(topSpeedMps * 2.23694 * 10) / 10;
  const fly20 = Math.round(fly10Sec * 2 * 100) / 100;
  const fly30 = Math.round(fly10Sec * 3.03 * 100) / 100;

  return {
    fly10Sec,
    fly20Sec: fly20,
    fly30Sec: fly30,
    topSpeedMps,
    topSpeedMph,
    fly10MaxZone: [fly10Sec, computeSprintTargetTime(fly10Sec, 95)],
    fly20MaxZone: [fly20, computeSprintTargetTime(fly20, 95)],
    isEstimated: custom == null,
  };
}

export function sprintPrsToAnchors(prs: AthleteSprintPrs): SprintPrAnchors {
  return {
    pr60Sec: prs.pr60?.timeSeconds ?? null,
    pr100Sec: prs.pr100?.timeSeconds ?? null,
    pr200Sec: prs.pr200?.timeSeconds ?? null,
    pr400Sec: prs.pr400?.timeSeconds ?? null,
  };
}

export function computeWorkoutSprintSplitBanner(
  rx: GroupPrescription | undefined,
  prs: AthleteSprintPrs
): { label: string; targetDisplay: string; detailDisplay: string } | null {
  if (!rx) return null;
  const workUnit = rx.structured?.workUnit ?? 'm';
  const workDist = rx.structured?.workAmount;
  const intensityPct = rx.structured?.intensityPct ?? rx.intensityPct;

  if (
    workUnit !== 'm' ||
    workDist == null ||
    !Number.isFinite(workDist) ||
    workDist < 20 ||
    workDist > 600 ||
    intensityPct == null ||
    !Number.isFinite(intensityPct)
  ) {
    return null;
  }

  const est = estimatePrSecondsForDistance(Math.round(workDist), sprintPrsToAnchors(prs));
  if (!est) return null;

  const pct = Math.max(50, Math.min(100, Math.round(intensityPct)));
  const targetSec = computeSprintTargetTime(est.prSeconds, pct);
  const roundedDist = Math.round(workDist);

  return {
    label: `${roundedDist}m @ ${pct}% PR Target`,
    targetDisplay: formatSprintSeconds(targetSec),
    detailDisplay: `100% PR est: ${formatSprintSeconds(est.prSeconds)} (${est.sourceLabel})`,
  };
}

export function estimatePrescribedSprintMeters(
  rx: GroupPrescription | undefined,
  dayCategory?: WorkoutCategory
): { totalMeters: number; highIntensityMeters: number } {
  const effCat = rx?.workoutCategory ?? dayCategory ?? 'Off';
  if (!rx || effCat === 'Off') {
    return { totalMeters: 0, highIntensityMeters: 0 };
  }

  const intensityPct = rx.structured?.intensityPct ?? rx.intensityPct ?? null;
  const template = resolveWorkoutTemplate(effCat);
  const isSprintCategory =
    template === 'reps_sets' ||
    HIGH_INTENSITY_CATEGORIES.has(effCat) ||
    effCat === 'Lactate Tolerance' ||
    effCat === 'Extensive Tempo' ||
    rx.structured?.hurdleCount != null ||
    intensityPct != null;

  if (!isSprintCategory) {
    return { totalMeters: 0, highIntensityMeters: 0 };
  }

  let totalMeters = 0;
  const workAmount = rx.structured?.workAmount;
  const workUnit = rx.structured?.workUnit ?? 'm';

  if (workAmount != null && Number.isFinite(workAmount) && workAmount > 0 && workUnit === 'm') {
    const sets = rx.structured?.sets && rx.structured.sets > 0 ? rx.structured.sets : 1;
    const reps = rx.structured?.reps && rx.structured.reps > 0 ? rx.structured.reps : 1;
    totalMeters = Math.round(sets * reps * workAmount);
  } else if (rx.structured?.hurdleCount && rx.structured.hurdleCount > 0) {
    const reps = rx.structured?.reps && rx.structured.reps > 0 ? rx.structured.reps : 1;
    totalMeters = Math.round(reps * rx.structured.hurdleCount * 10);
  } else if (rx.title) {
    const setRepMatch = rx.title.match(/(?:(\d+)\s*[x×]\s*)?(\d+)\s*[x×]\s*(\d+)\s*m\b/i);
    if (setRepMatch) {
      const sets = setRepMatch[1] ? Number(setRepMatch[1]) : 1;
      const reps = Number(setRepMatch[2]);
      const dist = Number(setRepMatch[3]);
      totalMeters = Math.round(sets * reps * dist);
    } else {
      const hurdleMatch = rx.title.match(/(\d+)\s*[x×]\s*(\d+)\s*H\b/i);
      if (hurdleMatch) {
        totalMeters = Math.round(Number(hurdleMatch[1]) * Number(hurdleMatch[2]) * 10);
      }
    }
  }

  const isHighIntensity =
    intensityPct != null ? intensityPct >= 90 : HIGH_INTENSITY_CATEGORIES.has(effCat);

  return {
    totalMeters,
    highIntensityMeters: isHighIntensity ? totalMeters : 0,
  };
}

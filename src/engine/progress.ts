import type { RaceResult, WorkoutLog } from '../types/domain';

export const BODY_PART_ZONES = [
  'Hip Flexor',
  'Hip/Groin',
  'Quad',
  'IT Band',
  'Knee',
  'Shin',
  'Hamstring',
  'Calf',
  'Achilles',
  'Ankle',
  'Foot/Plantar',
] as const;

export type BodyPartZone = (typeof BODY_PART_ZONES)[number];

export interface HeatmapDay {
  dateKey: string;
  miles: number;
  minutes: number;
  status: string | null;
  rpe: number | null;
  notes: string;
  count: number;
  isToday: boolean;
  isFuture: boolean;
}

export interface ConsistencyStats {
  weeks: HeatmapDay[][];
  currentWeeklyStreak: number;
  longestWeeklyStreak: number;
  totalLoggedSessions: number;
}

export interface WeeklyMileagePoint {
  weekStart: string;
  label: string;
  miles: number;
  minutes: number;
  meters: number;
  highIntensityMeters: number;
  runs: number;
}

export interface VdotProgressionPoint {
  id: string;
  raceDate: string;
  meetName: string;
  distance: string;
  formattedTime: string;
  vdot: number;
  countForVdot: boolean;
  seasonId: string;
}

export interface MileageClubStats {
  seasonMiles: number;
  careerMiles: number;
  currentBadge: string | null;
  nextMilestone: number;
  progressPct: number;
}

export interface DistancePrSummary {
  distance: string;
  bestTime: string;
  bestSeconds: number;
  vdot: number | null;
  meetName: string;
  raceDate: string;
}

export interface SprintVolumeStats {
  seasonMeters: number;
  seasonHighIntensityMeters: number;
  careerMeters: number;
  highIntensityPct: number;
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function getMondayOfWeek(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + diffToMon);
  return dt.toISOString().slice(0, 10);
}

function isRunActiveLog(log: WorkoutLog): boolean {
  return (
    log.completionStatus === 'Completed' ||
    log.completionStatus === 'OYO Completed' ||
    log.completionStatus === 'Modified' ||
    log.completionStatus === 'Cross-Train'
  );
}

export function buildConsistencyHeatmap(
  logs: WorkoutLog[],
  athleteId: string,
  todayIso: string,
  numWeeks = 12
): ConsistencyStats {
  const athleteLogs = logs.filter((l) => l.athleteId === athleteId && isRunActiveLog(l));
  const byDate = new Map<string, WorkoutLog[]>();
  for (const log of athleteLogs) {
    const arr = byDate.get(log.logDate) ?? [];
    arr.push(log);
    byDate.set(log.logDate, arr);
  }

  const currentMonday = getMondayOfWeek(todayIso);
  const startMonday = addDaysIso(currentMonday, -(numWeeks - 1) * 7);

  const weeks: HeatmapDay[][] = [];
  const weekCounts: number[] = [];

  for (let w = 0; w < numWeeks; w++) {
    const weekDays: HeatmapDay[] = [];
    let weeklySessions = 0;
    for (let d = 0; d < 7; d++) {
      const dateKey = addDaysIso(startMonday, w * 7 + d);
      const dayLogs = byDate.get(dateKey) ?? [];
      const miles =
        Math.round(dayLogs.reduce((acc, item) => acc + (item.actualMiles ?? 0), 0) * 10) / 10;
      const minutes = Math.round(
        dayLogs.reduce((acc, item) => acc + (item.actualMinutes ?? 0), 0)
      );
      if (dayLogs.length > 0) weeklySessions++;
      weekDays.push({
        dateKey,
        miles,
        minutes,
        status: dayLogs[0]?.completionStatus ?? null,
        rpe: dayLogs[0]?.rpe ?? null,
        notes: dayLogs[0]?.notes ?? '',
        count: dayLogs.length,
        isToday: dateKey === todayIso,
        isFuture: dateKey > todayIso,
      });
    }
    weeks.push(weekDays);
    weekCounts.push(weeklySessions);
  }

  // Compute consecutive active weeks (>= 3 logged days or if current week has >= 1 day keep streak alive)
  let longestWeeklyStreak = 0;
  let running = 0;
  for (let i = 0; i < weekCounts.length; i++) {
    const minNeeded = i === weekCounts.length - 1 ? 1 : 2;
    if (weekCounts[i] >= minNeeded) {
      running++;
      longestWeeklyStreak = Math.max(longestWeeklyStreak, running);
    } else {
      running = 0;
    }
  }

  let currentWeeklyStreak = 0;
  for (let i = weekCounts.length - 1; i >= 0; i--) {
    const isLatestWeek = i === weekCounts.length - 1;
    if (isLatestWeek && weekCounts[i] === 0) {
      // Allow current incomplete week without breaking prior streak
      continue;
    }
    if (weekCounts[i] >= (isLatestWeek ? 1 : 2)) {
      currentWeeklyStreak++;
    } else {
      break;
    }
  }

  return {
    weeks,
    currentWeeklyStreak,
    longestWeeklyStreak,
    totalLoggedSessions: athleteLogs.length,
  };
}

export function buildWeeklyMileageSeries(
  logs: WorkoutLog[],
  athleteId: string,
  todayIso: string,
  numWeeks = 12
): WeeklyMileagePoint[] {
  const athleteLogs = logs.filter((l) => l.athleteId === athleteId && isRunActiveLog(l));
  const currentMonday = getMondayOfWeek(todayIso);
  const startMonday = addDaysIso(currentMonday, -(numWeeks - 1) * 7);

  const buckets = new Map<string, WeeklyMileagePoint>();
  for (let w = 0; w < numWeeks; w++) {
    const ws = addDaysIso(startMonday, w * 7);
    const dt = new Date(`${ws}T12:00:00Z`);
    const label = `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`;
    buckets.set(ws, {
      weekStart: ws,
      label,
      miles: 0,
      minutes: 0,
      meters: 0,
      highIntensityMeters: 0,
      runs: 0,
    });
  }

  for (const log of athleteLogs) {
    const ws = getMondayOfWeek(log.logDate);
    const bucket = buckets.get(ws);
    if (!bucket) continue;
    bucket.miles = Math.round((bucket.miles + (log.actualMiles ?? 0)) * 10) / 10;
    bucket.minutes = Math.round(bucket.minutes + (log.actualMinutes ?? 0));
    bucket.meters = Math.round(bucket.meters + (log.actualMeters ?? 0));
    bucket.highIntensityMeters = Math.round(
      bucket.highIntensityMeters + (log.highIntensityMeters ?? 0)
    );
    bucket.runs += 1;
  }

  return Array.from(buckets.values());
}

export function buildVdotProgression(
  results: RaceResult[],
  athleteId: string
): VdotProgressionPoint[] {
  return results
    .filter(
      (r): r is RaceResult & { calculatedVdot: number } =>
        r.athleteId === athleteId && r.calculatedVdot != null && r.calculatedVdot > 0
    )
    .sort((a, b) => a.raceDate.localeCompare(b.raceDate))
    .map((r) => ({
      id: r.id,
      raceDate: r.raceDate,
      meetName: r.meetName,
      distance: r.distance,
      formattedTime: r.formattedTime,
      vdot: r.calculatedVdot,
      countForVdot: r.countForVdot,
      seasonId: r.seasonId,
    }));
}

export function computeSprintVolumeStats(
  logs: WorkoutLog[],
  athleteId: string,
  activeSeasonId: string | null
): SprintVolumeStats {
  let seasonMeters = 0;
  let seasonHighIntensityMeters = 0;
  let careerMeters = 0;

  for (const log of logs) {
    if (log.athleteId !== athleteId || !isRunActiveLog(log)) continue;
    const m = log.actualMeters ?? 0;
    const hi = log.highIntensityMeters ?? 0;
    careerMeters += m;
    if (!activeSeasonId || log.seasonId === activeSeasonId) {
      seasonMeters += m;
      seasonHighIntensityMeters += hi;
    }
  }

  seasonMeters = Math.round(seasonMeters);
  seasonHighIntensityMeters = Math.round(seasonHighIntensityMeters);
  careerMeters = Math.round(careerMeters);

  return {
    seasonMeters,
    seasonHighIntensityMeters,
    careerMeters,
    highIntensityPct:
      seasonMeters > 0 ? Math.round((seasonHighIntensityMeters / seasonMeters) * 100) : 0,
  };
}

export function computeMileageClub(
  logs: WorkoutLog[],
  athleteId: string,
  activeSeasonId: string | null
): MileageClubStats {
  const thresholds = [100, 200, 300, 400, 500];
  let seasonMiles = 0;
  let careerMiles = 0;

  for (const log of logs) {
    if (log.athleteId !== athleteId || !isRunActiveLog(log)) continue;
    const mi = log.actualMiles ?? 0;
    careerMiles += mi;
    if (!activeSeasonId || log.seasonId === activeSeasonId) {
      seasonMiles += mi;
    }
  }

  seasonMiles = Math.round(seasonMiles * 10) / 10;
  careerMiles = Math.round(careerMiles * 10) / 10;

  let achieved: number | null = null;
  let nextMilestone = thresholds[0];
  for (const t of thresholds) {
    if (seasonMiles >= t) {
      achieved = t;
    } else {
      nextMilestone = t;
      break;
    }
  }
  if (seasonMiles >= thresholds[thresholds.length - 1]) {
    nextMilestone = Math.ceil((seasonMiles + 1) / 100) * 100;
  }

  const prevFloor = achieved ?? 0;
  const span = Math.max(1, nextMilestone - prevFloor);
  const progressPct = Math.max(
    0,
    Math.min(100, Math.round(((seasonMiles - prevFloor) / span) * 100))
  );

  return {
    seasonMiles,
    careerMiles,
    currentBadge: achieved ? `${achieved} Mile Club` : null,
    nextMilestone,
    progressPct,
  };
}

function canonicalDistance(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s.includes('5k') || s.includes('5000')) return '5K';
  if (s.includes('3200')) return '3200m';
  if (s.includes('1600') || s.includes('mile')) return '1600m / Mile';
  if (s.includes('800')) return '800m';
  if (/\b100\s*m?h\b/.test(s)) return '100H';
  if (/\b110\s*m?h\b/.test(s)) return '110H';
  if (/\b300\s*m?h\b/.test(s)) return '300H';
  if (/\b400\s*m?h\b/.test(s)) return '400H';
  if (/\b60\s*m?\b/.test(s) && !s.includes('600')) return '60m';
  if (/\b100\s*m?\b/.test(s) && !s.includes('4x')) return '100m';
  if (/\b200\s*m?\b/.test(s) && !s.includes('4x')) return '200m';
  if (/\b400\s*m?\b/.test(s) && !s.includes('4x')) return '400m';
  return raw.trim() || 'Other';
}

export function computeCourseAndDistancePrs(
  results: RaceResult[],
  athleteId: string
): DistancePrSummary[] {
  const athleteResults = results.filter((r) => r.athleteId === athleteId && r.timeSeconds > 0);
  const bestByDist = new Map<string, DistancePrSummary>();

  for (const r of athleteResults) {
    const key = canonicalDistance(r.distance);
    const existing = bestByDist.get(key);
    if (!existing || r.timeSeconds < existing.bestSeconds) {
      bestByDist.set(key, {
        distance: key,
        bestTime: r.formattedTime,
        bestSeconds: r.timeSeconds,
        vdot: r.calculatedVdot,
        meetName: r.meetName,
        raceDate: r.raceDate,
      });
    }
  }

  const order = [
    '60m',
    '100m',
    '200m',
    '400m',
    '100H',
    '110H',
    '300H',
    '400H',
    '800m',
    '1600m / Mile',
    '3200m',
    '5K',
  ];
  return Array.from(bestByDist.values()).sort((a, b) => {
    const ia = order.indexOf(a.distance);
    const ib = order.indexOf(b.distance);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

export function aggregateTeamBodyPartSoreness(
  logs: WorkoutLog[],
  todayIso: string,
  lookbackDays = 14
): Record<string, number> {
  const cutoffIso = addDaysIso(todayIso, -lookbackDays);
  const counts: Record<string, number> = {};

  for (const log of logs) {
    if (log.injuryFlag === 'None') continue;
    const isUnacked = !log.injuryAcknowledgedAt;
    const isRecent = log.logDate >= cutoffIso;
    if (!isUnacked && !isRecent) continue;

    for (const part of log.injuryBodyParts ?? []) {
      const normalized = part.trim();
      if (!normalized) continue;
      counts[normalized] = (counts[normalized] ?? 0) + 1;
    }
  }

  return counts;
}

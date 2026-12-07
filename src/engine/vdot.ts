import { VDOT_TABLE } from '../data/vdotTable';
import type {
  Athlete,
  PaceZone,
  RaceResult,
  VdotEntry,
  VdotPreferenceMode,
  Workout,
  WorkoutCategory,
} from '../types/domain';

export interface ResolvedAthleteVdot {
  activeVdot: number;
  sourceLabel: string;
  recentRace: RaceResult | null;
  seasonBestVdot: number | null;
  seasonBestRace: RaceResult | null;
  mileTtVdot: number | null;
  effectiveVdot: number;
}

export interface VdotResolutionPreferences {
  mode?: VdotPreferenceMode;
  customVdot?: number | null;
}

export function clampVdot(vdot: number, table: VdotEntry[] = VDOT_TABLE): number {
  if (!Number.isFinite(vdot)) return 45;
  const min = table.reduce((acc, row) => Math.min(acc, row.vdot), Infinity);
  const max = table.reduce((acc, row) => Math.max(acc, row.vdot), -Infinity);
  const lo = Number.isFinite(min) ? min : 30;
  const hi = Number.isFinite(max) ? max : 70;
  return Math.max(lo, Math.min(hi, Math.round(vdot)));
}

export function getVdotEntry(vdot: number, table: VdotEntry[] = VDOT_TABLE): VdotEntry {
  const target = clampVdot(vdot, table);
  const exact = table.find((row) => row.vdot === target);
  if (exact) return exact;
  return (
    table.find((row) => row.vdot === 45) ??
    table[Math.floor(table.length / 2)] ??
    VDOT_TABLE[VDOT_TABLE.length - 1]
  );
}

export function formatSeconds(totalSeconds: number, showTenths = false): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '—';
  const rounded = showTenths ? Math.round(totalSeconds * 10) / 10 : Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const rem = rounded - mins * 60;
  if (showTenths) {
    const whole = Math.floor(rem);
    const tenths = Math.round((rem - whole) * 10);
    if (mins === 0) return `${whole}.${tenths}s`;
    return `${mins}:${String(whole).padStart(2, '0')}.${tenths}`;
  }
  const secs = Math.round(rem);
  if (secs === 60) {
    return `${mins + 1}:00`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationHms(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '—';
  const rounded = Math.round(totalSeconds);
  if (rounded < 3600) return formatSeconds(rounded);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function deriveRoadRaceTimesAndPaces(entry: VdotEntry): {
  race10kSec: number;
  raceHalfSec: number;
  raceMarathonSec: number;
  pace10kMileSec: number;
  paceHalfMileSec: number;
  paceMarathonMileSec: number;
} {
  const base5k = entry.race5kSec > 0 ? entry.race5kSec : entry.pace5kMileSec * 3.10686;
  const race10kSec = Math.round(base5k * Math.pow(10 / 5, 1.06));
  const raceHalfSec = Math.round(base5k * Math.pow(21.0975 / 5, 1.06));
  const raceMarathonSec = Math.round(base5k * Math.pow(42.195 / 5, 1.06));
  return {
    race10kSec,
    raceHalfSec,
    raceMarathonSec,
    pace10kMileSec: Math.round(race10kSec / 6.21371),
    paceHalfMileSec: Math.round(raceHalfSec / 13.109375),
    paceMarathonMileSec: Math.round(raceMarathonSec / 26.21875),
  };
}

/**
 * Parses mixed timing strings from manual input and Google Sheets exports:
 * - "19:56.4" -> 1196.4
 * - "0:20:13" -> 1213 (h:mm:ss duration)
 * - "24:08:00" -> 1448 (Sheets 5K duration bug where mm:ss got stored as hh:mm:00)
 * - 1196 -> 1196
 */
export function parseTimeToSeconds(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    // Handle Google Sheets fraction-of-day serials (< 0.1 means < 2.4 hours)
    if (raw < 0.1) return Math.round(raw * 86400 * 100) / 100;
    return raw;
  }
  const text = String(raw).trim();
  if (!text) return null;

  if (/^\d+(\.\d+)?$/.test(text)) {
    const val = Number(text);
    return val > 0 ? val : null;
  }

  const parts = text.split(':').map((p) => p.trim());
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (Number.isFinite(mins) && Number.isFinite(secs) && mins >= 0 && secs >= 0) {
      return Math.round((mins * 60 + secs) * 100) / 100;
    }
    return null;
  }

  if (parts.length === 3) {
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    const c = Number(parts[2]);
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return null;
    // Sheets stores 24:08 race strings as 24:08:00 (hours >= 14, seconds === 0)
    if (a >= 14 && c === 0 && b < 60) {
      return a * 60 + b;
    }
    return Math.round((a * 3600 + b * 60 + c) * 100) / 100;
  }

  return null;
}

export function defaultPaceZoneForCategory(category: WorkoutCategory): PaceZone {
  switch (category) {
    case 'Race / Meet':
    case 'PPM':
    case 'Fartlek':
      return '5K_1K';
    case 'Tempo':
    case 'Progression':
      return 'Tempo_30';
    case 'Intervals':
      return 'vVO2_1K';
    case 'Easy / Base Run':
    case 'Long Run':
    case 'Premeet':
    case 'Recovery / XT':
    case 'Off':
    default:
      return 'Easy';
  }
}

export function resolveAthleteVdot(
  athlete: Athlete | null,
  results: RaceResult[],
  seasonId: string | null,
  preferences: VdotResolutionPreferences = {}
): ResolvedAthleteVdot {
  if (!athlete) {
    const fallback = clampVdot(preferences.customVdot ?? 45);
    return {
      activeVdot: 45,
      sourceLabel: 'Default Team Baseline',
      recentRace: null,
      seasonBestVdot: null,
      seasonBestRace: null,
      mileTtVdot: null,
      effectiveVdot: fallback,
    };
  }

  const eligibleAll = results
    .filter(
      (r) =>
        r.athleteId === athlete.id &&
        r.countForVdot &&
        r.calculatedVdot != null &&
        r.calculatedVdot > 0
    )
    .sort((a, b) => b.raceDate.localeCompare(a.raceDate));

  const seasonEligible = seasonId
    ? eligibleAll.filter((r) => r.seasonId === seasonId)
    : eligibleAll;

  const pool = seasonEligible.length > 0 ? seasonEligible : eligibleAll;
  const recentRace = pool[0] ?? null;

  const seasonBestRace =
    pool.reduce<RaceResult | null>((best, r) => {
      if (!best || (r.calculatedVdot ?? 0) > (best.calculatedVdot ?? 0)) return r;
      return best;
    }, null) ?? null;

  const mileTtRace =
    pool.find((r) => /mile|1600/i.test(r.distance) || /time trial|\btt\b/i.test(r.meetName)) ??
    null;

  let activeVdot = 45;
  let sourceLabel = 'Baseline (No Eligible Race)';

  if (athlete.manualVdot != null && Number.isFinite(athlete.manualVdot)) {
    activeVdot = clampVdot(athlete.manualVdot);
    sourceLabel = 'Coach Override';
  } else if (recentRace && recentRace.calculatedVdot != null) {
    activeVdot = clampVdot(recentRace.calculatedVdot);
    sourceLabel = `${recentRace.formattedTime} ${recentRace.distance} (${recentRace.meetName})`;
  }

  const seasonBestVdot =
    seasonBestRace?.calculatedVdot != null ? clampVdot(seasonBestRace.calculatedVdot) : null;
  const mileTtVdot =
    mileTtRace?.calculatedVdot != null ? clampVdot(mileTtRace.calculatedVdot) : null;

  let effectiveVdot = activeVdot;
  if (preferences.mode === 'season_best' && seasonBestVdot != null) {
    effectiveVdot = seasonBestVdot;
  } else if (preferences.mode === 'custom' && preferences.customVdot != null) {
    effectiveVdot = clampVdot(preferences.customVdot);
  }

  return {
    activeVdot,
    sourceLabel,
    recentRace,
    seasonBestVdot,
    seasonBestRace,
    mileTtVdot,
    effectiveVdot,
  };
}

export interface ComputedSplitBanner {
  zoneLabel: string;
  paceDisplay: string;
  repSplitDisplay: string | null;
}

export function computeCustomSplit(
  distanceMeters: number,
  paceZone: PaceZone,
  entry: VdotEntry
): { pacePerMileOrKm: string; splitSeconds: number; splitDisplay: string } {
  const showTenths = distanceMeters <= 400;
  let splitSeconds = 0;
  let paceLabel = '';

  switch (paceZone) {
    case 'Easy': {
      const mid = (entry.easyLowSec + entry.easyHighSec) / 2;
      splitSeconds = mid * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(entry.easyLowSec)} – ${formatSeconds(entry.easyHighSec)} /mi`;
      break;
    }
    case 'Tempo_Low':
      splitSeconds = entry.tempoLowSec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(entry.tempoLowSec)} /mi`;
      break;
    case 'Tempo_25':
      splitSeconds = entry.tempo25Sec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(entry.tempo25Sec)} /mi`;
      break;
    case 'Tempo_30':
      splitSeconds = entry.tempo30Sec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(entry.tempo30Sec)} /mi`;
      break;
    case 'Tempo_45':
      splitSeconds = entry.tempo45Sec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(entry.tempo45Sec)} /mi`;
      break;
    case 'Tempo_High':
      splitSeconds = entry.tempoHighSec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(entry.tempoHighSec)} /mi`;
      break;
    case '5K_Mile':
      splitSeconds = entry.pace5kMileSec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(entry.pace5kMileSec)} /mi`;
      break;
    case '5K_1K':
      splitSeconds = entry.pace5k1kSec * (distanceMeters / 1000);
      paceLabel = `${formatSeconds(entry.pace5k1kSec)} /km (${formatSeconds(entry.pace5kMileSec)} /mi)`;
      break;
    case 'vVO2_Mile':
      splitSeconds = entry.vvo2MileSec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(entry.vvo2MileSec)} /mi`;
      break;
    case 'vVO2_1K':
      splitSeconds = entry.vvo21kSec * (distanceMeters / 1000);
      paceLabel = `${formatSeconds(entry.vvo21kSec)} /km (${formatSeconds(entry.vvo2MileSec)} /mi)`;
      break;
    case '3200m':
      splitSeconds = entry.race3200mSec * (distanceMeters / 3200);
      paceLabel = `${formatSeconds(entry.pace3200mSec)} /mi`;
      break;
    case '1600m':
      splitSeconds = entry.race1600mSec * (distanceMeters / 1600);
      paceLabel = `${formatSeconds(entry.pace1600mSec)} /mi`;
      break;
    case '800m':
      splitSeconds = entry.race800mSec * (distanceMeters / 800);
      paceLabel = `${formatSeconds(entry.pace800mSec)} /mi`;
      break;
    case 'Half_Marathon': {
      const road = deriveRoadRaceTimesAndPaces(entry);
      splitSeconds = road.paceHalfMileSec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(road.paceHalfMileSec)} /mi`;
      break;
    }
    case 'Marathon': {
      const road = deriveRoadRaceTimesAndPaces(entry);
      splitSeconds = road.paceMarathonMileSec * (distanceMeters / 1609.344);
      paceLabel = `${formatSeconds(road.paceMarathonMileSec)} /mi`;
      break;
    }
  }

  return {
    pacePerMileOrKm: paceLabel,
    splitSeconds,
    splitDisplay: formatSeconds(splitSeconds, showTenths),
  };
}

export function computeWorkoutSplitText(
  workout: Pick<Workout, 'workoutCategory' | 'primaryPaceZone' | 'repDistanceM'>,
  entry: VdotEntry
): ComputedSplitBanner {
  const zone: PaceZone =
    workout.primaryPaceZone || defaultPaceZoneForCategory(workout.workoutCategory);

  const labelMap: Record<PaceZone, string> = {
    Easy: 'EASY / LONG PACE',
    Tempo_Low: 'TEMPO PACE (LOW)',
    Tempo_25: '25-MIN TEMPO PACE',
    Tempo_30: '30-MIN TEMPO PACE',
    Tempo_45: '45-MIN TEMPO PACE',
    Tempo_High: 'TEMPO PACE (HIGH)',
    '5K_Mile': '5K / RACE PACE (MILE)',
    '5K_1K': '5K / RACE PACE (1K)',
    vVO2_Mile: 'INTERVAL / vVO2 PACE (MILE)',
    vVO2_1K: 'INTERVAL / vVO2 PACE (1K)',
    '3200m': '3200M RACE PACE',
    '1600m': '1600M RACE PACE',
    '800m': '800M RACE PACE',
    Half_Marathon: 'HALF MARATHON PACE',
    Marathon: 'MARATHON PACE',
  };

  let paceDisplay = '';
  const road = deriveRoadRaceTimesAndPaces(entry);
  switch (zone) {
    case 'Easy':
      paceDisplay = `${formatSeconds(entry.easyLowSec)} – ${formatSeconds(entry.easyHighSec)} /mi`;
      break;
    case 'Tempo_Low':
      paceDisplay = `${formatSeconds(entry.tempoLowSec)} /mi`;
      break;
    case 'Tempo_25':
      paceDisplay = `${formatSeconds(entry.tempo25Sec)} /mi`;
      break;
    case 'Tempo_30':
      paceDisplay = `${formatSeconds(entry.tempo30Sec)} /mi`;
      break;
    case 'Tempo_45':
      paceDisplay = `${formatSeconds(entry.tempo45Sec)} /mi`;
      break;
    case 'Tempo_High':
      paceDisplay = `${formatSeconds(entry.tempoHighSec)} /mi`;
      break;
    case '5K_Mile':
      paceDisplay = `${formatSeconds(entry.pace5kMileSec)} /mi`;
      break;
    case '5K_1K':
      paceDisplay = `${formatSeconds(entry.pace5k1kSec)} /1K • ${formatSeconds(entry.pace5kMileSec)} /mi`;
      break;
    case 'vVO2_Mile':
      paceDisplay = `${formatSeconds(entry.vvo2MileSec)} /mi`;
      break;
    case 'vVO2_1K':
      paceDisplay = `${formatSeconds(entry.vvo21kSec)} /1K • ${formatSeconds(entry.vvo2MileSec)} /mi`;
      break;
    case '3200m':
      paceDisplay = `${formatSeconds(entry.pace3200mSec)} /mi (${formatSeconds(entry.race3200mSec)} 3200m)`;
      break;
    case '1600m':
      paceDisplay = `${formatSeconds(entry.race1600mSec)} /1600m`;
      break;
    case '800m':
      paceDisplay = `${formatSeconds(entry.race800mSec)} /800m`;
      break;
    case 'Half_Marathon':
      paceDisplay = `${formatSeconds(road.paceHalfMileSec)} /mi`;
      break;
    case 'Marathon':
      paceDisplay = `${formatSeconds(road.paceMarathonMileSec)} /mi`;
      break;
  }

  let repSplitDisplay: string | null = null;
  if (workout.repDistanceM && workout.repDistanceM > 0 && zone !== 'Easy') {
    const custom = computeCustomSplit(workout.repDistanceM, zone, entry);
    repSplitDisplay = `${workout.repDistanceM}m rep target: ${custom.splitDisplay}`;
  }

  return {
    zoneLabel: `${labelMap[zone]} (VDOT ${entry.vdot})`,
    paceDisplay,
    repSplitDisplay,
  };
}

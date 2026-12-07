import type {
  Athlete,
  CoachingMode,
  CompletionStatus,
  InjuryFlag,
  PaceZone,
  RaceResult,
  Season,
  TeamEvent,
  TrainingBand,
  VdotEntry,
  Workout,
  WorkoutLog,
} from '../types/domain';
import {
  computeCustomSplit,
  computeWorkoutSplitText,
  deriveRoadRaceTimesAndPaces,
  formatSeconds,
  getVdotEntry,
  parseTimeToSeconds,
  resolveAthleteVdot,
} from './vdot';
import { isVdotEligibleDistance } from './sprintPaces';

export interface AccountabilityDayCell {
  date: string;
  status: CompletionStatus | null;
  miles: number;
  injuryFlag: InjuryFlag;
}

export interface AccountabilityRow {
  athlete: Athlete;
  cells: AccountabilityDayCell[];
  loggedDaysCount: number;
  current7dMiles: number;
  prev7dMiles: number;
  jumpPct: number | null;
  hasJumpWarning: boolean;
}

export interface TracksideSplitRow {
  athlete: Athlete;
  activeVdot: number;
  sourceLabel: string;
  paceDisplay: string;
  repSplitDisplay: string | null;
}

export interface BatchParseResult {
  matched: RaceResult[];
  unmatched: { line: string; reason: string }[];
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function isCountedLog(log: WorkoutLog): boolean {
  return (
    log.completionStatus === 'Completed' ||
    log.completionStatus === 'OYO Completed' ||
    log.completionStatus === 'Modified' ||
    log.completionStatus === 'Cross-Train'
  );
}

export function buildAccountabilityMatrix(
  athletes: Athlete[],
  logs: WorkoutLog[],
  todayIso: string
): { dates: string[]; rows: AccountabilityRow[] } {
  const dates: string[] = [];
  for (let i = 6; i >= 0; i--) {
    dates.push(addDaysIso(todayIso, -i));
  }
  const currStart = dates[0];
  const prevStart = addDaysIso(todayIso, -13);
  const prevEnd = addDaysIso(todayIso, -7);

  const byAthlete = new Map<string, WorkoutLog[]>();
  for (const log of logs) {
    const arr = byAthlete.get(log.athleteId) ?? [];
    arr.push(log);
    byAthlete.set(log.athleteId, arr);
  }

  const rows: AccountabilityRow[] = athletes
    .filter((a) => a.isActive)
    .map((athlete) => {
      const aLogs = byAthlete.get(athlete.id) ?? [];
      const logByDate = new Map<string, WorkoutLog>();
      let current7dMiles = 0;
      let prev7dMiles = 0;

      for (const l of aLogs) {
        logByDate.set(l.logDate, l);
        if (!isCountedLog(l)) continue;
        const mi = l.actualMiles ?? 0;
        if (l.logDate >= currStart && l.logDate <= todayIso) {
          current7dMiles += mi;
        } else if (l.logDate >= prevStart && l.logDate <= prevEnd) {
          prev7dMiles += mi;
        }
      }

      current7dMiles = Math.round(current7dMiles * 10) / 10;
      prev7dMiles = Math.round(prev7dMiles * 10) / 10;

      const cells: AccountabilityDayCell[] = dates.map((dt) => {
        const match = logByDate.get(dt);
        return {
          date: dt,
          status: match?.completionStatus ?? null,
          miles: match?.actualMiles ?? 0,
          injuryFlag: match?.injuryFlag ?? 'None',
        };
      });

      const loggedDaysCount = cells.filter((c) => c.status !== null).length;
      const jumpPct =
        prev7dMiles > 0 ? Math.round(((current7dMiles - prev7dMiles) / prev7dMiles) * 100) : null;
      const hasJumpWarning = prev7dMiles >= 10 && jumpPct != null && jumpPct > 20;

      return {
        athlete,
        cells,
        loggedDaysCount,
        current7dMiles,
        prev7dMiles,
        jumpPct,
        hasJumpWarning,
      };
    });

  return { dates, rows };
}

export function buildTracksideSplitRows(
  athletes: Athlete[],
  results: RaceResult[],
  activeSeasonId: string | null,
  paceZone: PaceZone,
  repDistanceM: number | null,
  vdotTable: VdotEntry[]
): TracksideSplitRow[] {
  return athletes
    .filter((a) => a.isActive)
    .map((athlete) => {
      const resolved = resolveAthleteVdot(athlete, results, activeSeasonId);
      const entry = getVdotEntry(resolved.activeVdot, vdotTable);
      const splitBanner = computeWorkoutSplitText(
        {
          workoutCategory: 'Intervals',
          primaryPaceZone: paceZone,
          repDistanceM,
        },
        entry
      );
      const repSplit =
        repDistanceM && repDistanceM > 0
          ? computeCustomSplit(repDistanceM, paceZone, entry).splitDisplay
          : null;

      return {
        athlete,
        activeVdot: resolved.activeVdot,
        sourceLabel: resolved.sourceLabel,
        paceDisplay: splitBanner.paceDisplay,
        repSplitDisplay: repSplit,
      };
    })
    .sort((a, b) => b.activeVdot - a.activeVdot);
}

export function estimateVdotFromRaceTime(
  distance: string,
  timeSeconds: number,
  vdotTable: VdotEntry[]
): number | null {
  if (!isVdotEligibleDistance(distance)) return null;
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0 || vdotTable.length === 0) return 45;
  const distLower = distance.toLowerCase();

  let bestRow = vdotTable[0];
  let bestDiff = Infinity;

  for (const row of vdotTable) {
    const road = deriveRoadRaceTimesAndPaces(row);
    let refSec = row.race5kSec;
    if (distLower.includes('marathon') && !distLower.includes('half')) {
      refSec = road.raceMarathonSec;
    } else if (distLower.includes('half') || distLower.includes('13.1')) {
      refSec = road.raceHalfSec;
    } else if (distLower.includes('10k') || distLower.includes('10,000')) {
      refSec = road.race10kSec;
    } else if (distLower.includes('10 mile') || distLower.includes('10 mi')) {
      refSec = Math.round(row.race5kSec * Math.pow(16.0934 / 5, 1.06));
    } else if (distLower.includes('3200')) {
      refSec = row.race3200mSec;
    } else if (distLower.includes('mile')) {
      refSec = row.race1600mSec * 1.00584;
    } else if (distLower.includes('1600')) {
      refSec = row.race1600mSec;
    } else if (distLower.includes('800')) {
      refSec = row.race800mSec;
    }

    const diff = Math.abs(refSec - timeSeconds);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestRow = row;
    }
  }

  return bestRow.vdot;
}

function normalizeMatchKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBatchMeetResultsCsv(
  rawText: string,
  athletes: Athlete[],
  vdotTable: VdotEntry[],
  meta: {
    seasonId: string;
    raceDate: string;
    meetName: string;
    distance: string;
    countForVdot: boolean;
  }
): BatchParseResult {
  const lookup = new Map<string, Athlete>();
  for (const ath of athletes) {
    const keys = [
      ath.displayName,
      `${ath.firstName} ${ath.lastName}`,
      `${ath.lastName} ${ath.firstName}`,
      ...ath.aliases.map((al) => `${al} ${ath.lastName}`),
      ...ath.aliases,
    ];
    for (const k of keys) {
      const norm = normalizeMatchKey(k);
      if (norm && !lookup.has(norm)) {
        lookup.set(norm, ath);
      }
    }
  }

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const matched: RaceResult[] = [];
  const unmatched: { line: string; reason: string }[] = [];

  lines.forEach((line, idx) => {
    // Support TSV or CSV (`Athlete, Time[, Place]`)
    const cols = line.includes('\t')
      ? line.split('\t').map((c) => c.trim())
      : line.split(',').map((c) => c.trim());

    if (idx === 0 && /athlete|name/i.test(cols[0] ?? '') && /time/i.test(cols[1] ?? '')) {
      return; // skip header row
    }

    const rawName = cols[0] ?? '';
    const rawTime = cols[1] ?? '';
    const rawPlace = cols[2] ?? '';

    if (!rawName || !rawTime) {
      unmatched.push({ line, reason: 'Expected Name and Time separated by comma or tab' });
      return;
    }

    const athlete = lookup.get(normalizeMatchKey(rawName));
    if (!athlete) {
      unmatched.push({ line, reason: `Athlete "${rawName}" not found on roster or aliases` });
      return;
    }

    const secs = parseTimeToSeconds(rawTime);
    if (!secs || secs <= 0) {
      unmatched.push({ line, reason: `Invalid time "${rawTime}"` });
      return;
    }

    const vdot = estimateVdotFromRaceTime(meta.distance, secs, vdotTable);
    const placeNum = rawPlace && Number.isFinite(Number(rawPlace)) ? Number(rawPlace) : null;
    const safeMeetSlug = meta.meetName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 18);

    matched.push({
      id: `RES-${meta.raceDate}-${safeMeetSlug}-${athlete.id}`,
      raceDate: meta.raceDate,
      seasonId: meta.seasonId,
      meetName: meta.meetName.trim() || 'Meet',
      distance: meta.distance,
      athleteId: athlete.id,
      formattedTime: rawTime.includes(':') ? rawTime : formatSeconds(secs, secs < 200),
      timeSeconds: secs,
      calculatedVdot: vdot,
      teamPlace: placeNum,
      isPr: false,
      isSb: false,
      countForVdot: vdot != null && meta.countForVdot,
      notes: '',
    });
  });

  return { matched, unmatched };
}

export function generateWeeklyTeamDigest(
  athletes: Athlete[],
  workouts: Workout[],
  logs: WorkoutLog[],
  events: TeamEvent[],
  todayIso: string,
  season: Season | null,
  options?: {
    teamName?: string;
    coachingMode?: CoachingMode;
    trainingBands?: TrainingBand[];
  }
): string {
  const endWeekIso = addDaysIso(todayIso, 6);
  const start7dIso = addDaysIso(todayIso, -6);
  const isAdult = options?.coachingMode === 'adult';
  const programLabel = options?.teamName?.trim() || 'Cathedral Irish Distance';
  const leadGroupKey = options?.trainingBands?.[0]?.id ?? 'Blue';

  const upcomingWorkouts = workouts
    .filter((w) => w.workoutDate >= todayIso && w.workoutDate <= endWeekIso)
    .sort((a, b) => a.workoutDate.localeCompare(b.workoutDate));

  const upcomingEvents = events
    .filter((e) => e.eventDate >= todayIso && e.eventDate <= addDaysIso(todayIso, 14))
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

  const recentLogs = logs.filter((l) => l.logDate >= start7dIso && l.logDate <= todayIso);
  const total7dMiles =
    Math.round(recentLogs.reduce((acc, l) => acc + (l.actualMiles ?? 0), 0) * 10) / 10;
  const activeCount = athletes.filter((a) => a.isActive).length;
  const loggedAthletes = new Set(recentLogs.map((l) => l.athleteId)).size;
  const unackedAlerts = logs.filter(
    (l) => l.injuryFlag !== 'None' && !l.injuryAcknowledgedAt
  ).length;

  const lines: string[] = [
    `${programLabel} — Weekly ${isAdult ? 'Coaching' : 'Team'} Digest (${season?.name ?? 'Season'})`,
    `As of ${todayIso} • Logged last 7 days: ${loggedAthletes}/${activeCount} ${isAdult ? 'runners' : 'athletes'} (${total7dMiles} total mi) • Open soreness alerts: ${unackedAlerts}`,
    '',
    'UPCOMING SCHEDULE:',
  ];

  if (upcomingWorkouts.length === 0) {
    lines.push('- No workouts published for the next 7 days.');
  } else {
    const athleteMap = new Map<string, string>();
    for (const a of athletes) athleteMap.set(a.id, a.displayName);

    for (const w of upcomingWorkouts) {
      const rx =
        w.groupPrescriptions[leadGroupKey]?.title ||
        w.groupPrescriptions.Individual?.title ||
        Object.values(w.groupPrescriptions).find((v) => v?.title)?.title ||
        w.workoutCategory;
      if (isAdult && w.athleteId) {
        const who = athleteMap.get(w.athleteId) ?? 'Runner';
        lines.push(`- ${w.workoutDate} (${who}): ${w.workoutCategory} (${rx})`);
      } else {
        const where = w.isOyo
          ? 'OYO'
          : `${w.practiceTime || 'TBD'} @ ${w.location || programLabel}`;
        lines.push(`- ${w.workoutDate}: ${w.workoutCategory} (${rx}) [${where}]`);
      }
    }
  }

  if (upcomingEvents.length > 0) {
    lines.push('', isAdult ? 'UPCOMING GOAL RACES:' : 'UPCOMING MEETS & EVENTS:');
    for (const e of upcomingEvents) {
      if (isAdult) {
        lines.push(
          `- ${e.eventDate}: ${e.title}${e.raceDistance ? ` (${e.raceDistance})` : ''}${e.goalTime ? ` • Goal ${e.goalTime}` : ''}${e.location ? ` @ ${e.location}` : ''}`
        );
      } else {
        lines.push(
          `- ${e.eventDate}: ${e.title} @ ${e.location || 'TBD'}${e.busTime ? ` • Bus ${e.busTime}` : ''}`
        );
      }
    }
  }

  return lines.join('\n');
}

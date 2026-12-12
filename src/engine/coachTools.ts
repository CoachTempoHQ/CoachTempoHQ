import type {
  Athlete,
  CoachingMode,
  CompletionStatus,
  EventRsvp,
  InjuryFlag,
  PaceZone,
  RaceResult,
  Season,
  TeamEvent,
  TrainingBand,
  VdotEntry,
  Workout,
  WorkoutCategory,
  WorkoutLog,
} from '../types/domain';
import {
  applyAthletePaceOverrides,
  computeCustomSplit,
  computeWorkoutSplitText,
  deriveRoadRaceTimesAndPaces,
  formatSeconds,
  getVdotEntry,
  parseTimeToSeconds,
  resolveAthleteVdot,
} from './vdot';
import { isVdotEligibleDistance } from './sprintPaces';
import { getMondayOfIsoDate } from './weeklyPlanner';
import { computeSeasonPhase } from './schedule';
import { partitionEventsByArchive } from './meets';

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
  isCustomPace: boolean;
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
      const entry = applyAthletePaceOverrides(
        getVdotEntry(resolved.activeVdot, vdotTable),
        athlete.customPaceOverrides
      );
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
        isCustomPace: Boolean(entry.overriddenZones?.includes(paceZone)),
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
    } else if (
      distLower.includes('10k') ||
      distLower.includes('10,000') ||
      distLower.includes('10000')
    ) {
      refSec = road.race10kSec;
    } else if (distLower.includes('10 mile') || distLower.includes('10 mi')) {
      refSec = Math.round(row.race5kSec * Math.pow(16.0934 / 5, 1.06));
    } else if (distLower.includes('8k') || distLower.includes('8000')) {
      refSec = Math.round(row.race5kSec * Math.pow(8 / 5, 1.06));
    } else if (distLower.includes('6k') || distLower.includes('6000')) {
      refSec = Math.round(row.race5kSec * Math.pow(6 / 5, 1.06));
    } else if (distLower.includes('steeple')) {
      refSec = Math.round(row.race3200mSec * Math.pow(3000 / 3200, 1.06) * 1.07);
    } else if (distLower.includes('3200')) {
      refSec = row.race3200mSec;
    } else if (distLower.includes('3000') || distLower === '3k') {
      refSec = Math.round(row.race3200mSec * Math.pow(3000 / 3200, 1.06));
    } else if (distLower.includes('mile')) {
      refSec = row.race1600mSec * 1.00584;
    } else if (distLower.includes('1600')) {
      refSec = row.race1600mSec;
    } else if (distLower.includes('1500')) {
      refSec = Math.round(row.race1600mSec * Math.pow(1500 / 1600, 1.06));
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

export interface WeekSnapshotDay {
  date: string;
  dayLabel: string;
  shortDate: string;
  isToday: boolean;
  isPast: boolean;
  workout: Workout | null;
  category: WorkoutCategory | null;
  headline: string;
  location: string;
  practiceTime: string;
  isOyo: boolean;
  events: TeamEvent[];
  loggedCount: number;
  injuryAlertCount: number;
}

export interface CoachWeekSnapshot {
  mondayIso: string;
  sundayIso: string;
  weekNum: number;
  phase: string;
  weeksToState: number | null;
  days: WeekSnapshotDay[];
  activeAthletesCount: number;
  loggedThisWeekAthletesCount: number;
  loggedTodayCount: number;
  plannedDaysCount: number;
  nextMeet: TeamEvent | null;
  daysUntilNextMeet: number | null;
  nextMeetEnteredCount: number;
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function resolveWorkoutHeadline(
  workout: Workout | null | undefined,
  leadGroupKey: string
): string {
  if (!workout) return '';
  const candidate =
    workout.groupPrescriptions[leadGroupKey]?.title ||
    workout.groupPrescriptions.Individual?.title ||
    Object.values(workout.groupPrescriptions).find((v) => v?.title?.trim())?.title ||
    '';
  return candidate.trim() || String(workout.workoutCategory);
}

/**
 * Build a Mon–Sun coaching week snapshot with daily workout summaries,
 * log counts, participation KPIs, and upcoming meet countdown.
 */
export function buildCoachWeekSnapshot(params: {
  workouts: Workout[];
  events: TeamEvent[];
  eventRsvps?: EventRsvp[];
  workoutLogs: WorkoutLog[];
  athletes: Athlete[];
  todayIso: string;
  season: Season | null;
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
}): CoachWeekSnapshot {
  const {
    workouts,
    events,
    eventRsvps = [],
    workoutLogs,
    athletes,
    todayIso,
    season,
    trainingBands = [],
    coachingMode = 'high_school',
  } = params;

  const isAdult = coachingMode === 'adult';
  const mondayIso = getMondayOfIsoDate(todayIso);
  const sundayIso = addDaysIso(mondayIso, 6);
  const leadBandId = trainingBands[0]?.id ?? 'Blue';

  const activeAthletes = athletes.filter((a) => a.isActive);
  const activeIds = new Set(activeAthletes.map((a) => a.id));

  const workoutByDate = new Map<string, Workout>();
  for (const w of workouts) {
    if (!workoutByDate.has(w.workoutDate)) {
      workoutByDate.set(w.workoutDate, w);
    }
  }

  const eventsByDate = new Map<string, TeamEvent[]>();
  for (const evt of events) {
    const list = eventsByDate.get(evt.eventDate) ?? [];
    list.push(evt);
    eventsByDate.set(evt.eventDate, list);
  }

  const weekAthleteIds = new Set<string>();
  const todayAthleteIds = new Set<string>();
  const loggedIdsByDate = new Map<string, Set<string>>();
  const injuryAlertCountByDate = new Map<string, number>();

  for (const log of workoutLogs) {
    if (log.logDate === todayIso && (activeIds.size === 0 || activeIds.has(log.athleteId))) {
      todayAthleteIds.add(log.athleteId);
    }
    if (log.logDate >= mondayIso && log.logDate <= sundayIso) {
      if (activeIds.size === 0 || activeIds.has(log.athleteId)) {
        weekAthleteIds.add(log.athleteId);
      }
      const dateAthletes = loggedIdsByDate.get(log.logDate) ?? new Set<string>();
      dateAthletes.add(log.athleteId);
      loggedIdsByDate.set(log.logDate, dateAthletes);
      if (log.injuryFlag !== 'None' && !log.injuryAcknowledgedAt) {
        injuryAlertCountByDate.set(
          log.logDate,
          (injuryAlertCountByDate.get(log.logDate) ?? 0) + 1
        );
      }
    }
  }

  const days: WeekSnapshotDay[] = WEEKDAY_SHORT.map((dayLabel, idx) => {
    const date = addDaysIso(mondayIso, idx);
    const dt = new Date(`${date}T12:00:00Z`);
    const shortDate = `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`;
    const workout = workoutByDate.get(date) ?? null;
    const dayEvents = eventsByDate.get(date) ?? [];
    return {
      date,
      dayLabel,
      shortDate,
      isToday: date === todayIso,
      isPast: date < todayIso,
      workout,
      category: workout?.workoutCategory ?? null,
      headline: resolveWorkoutHeadline(workout, leadBandId),
      location: workout?.location ?? '',
      practiceTime: workout?.practiceTime ?? '',
      isOyo: Boolean(workout?.isOyo),
      events: dayEvents,
      loggedCount: loggedIdsByDate.get(date)?.size ?? 0,
      injuryAlertCount: injuryAlertCountByDate.get(date) ?? 0,
    };
  });

  const plannedDaysCount = days.filter((d) => d.workout !== null).length;
  const matchedWeekNum = days.find((d) => d.workout && d.workout.weekNum > 0)?.workout?.weekNum;
  let weekNum = matchedWeekNum ?? 1;
  if (!matchedWeekNum && season?.startDate) {
    const seasonMonday = new Date(`${getMondayOfIsoDate(season.startDate)}T12:00:00Z`);
    const curMonday = new Date(`${mondayIso}T12:00:00Z`);
    const diffWeeks = Math.floor((curMonday.getTime() - seasonMonday.getTime()) / (7 * 86400000));
    weekNum = Math.max(1, diffWeeks + 1);
  }

  const { phase, weeksToState } = computeSeasonPhase(todayIso, season);

  const meetCandidates = isAdult ? events : events.filter((e) => e.eventType === 'Meet');
  const { upcoming } = partitionEventsByArchive(meetCandidates, todayIso);
  const nextMeet = upcoming[0] ?? null;
  const daysUntilNextMeet = nextMeet
    ? Math.max(
        0,
        Math.round(
          (new Date(`${nextMeet.eventDate}T12:00:00Z`).getTime() -
            new Date(`${todayIso}T12:00:00Z`).getTime()) /
            86400000
        )
      )
    : null;

  const nextMeetEnteredCount = nextMeet
    ? eventRsvps.filter(
        (r) =>
          r.eventId === nextMeet.id &&
          (r.registeredEvents.length > 0 || (isAdult && r.rsvpStatus === 'Attending'))
      ).length
    : 0;

  return {
    mondayIso,
    sundayIso,
    weekNum,
    phase,
    weeksToState,
    days,
    activeAthletesCount: activeAthletes.length,
    loggedThisWeekAthletesCount: weekAthleteIds.size,
    loggedTodayCount: todayAthleteIds.size,
    plannedDaysCount,
    nextMeet,
    daysUntilNextMeet,
    nextMeetEnteredCount,
  };
}

export interface CoachAlertsSummary {
  unackedInjuries: WorkoutLog[];
  unrepliedMessages: WorkoutLog[];
  recentMessagesCount: number;
  mileageSpikeAthletes: AccountabilityRow[];
}

/**
 * Aggregate unacknowledged injury flags, recent unreplied athlete notes/messages,
 * and >20% week-over-week mileage spike warnings for the Coach Home alert center.
 */
export function buildCoachAlertsSummary(params: {
  workoutLogs: WorkoutLog[];
  athletes: Athlete[];
  todayIso: string;
  recentMessageDays?: number;
}): CoachAlertsSummary {
  const { workoutLogs, athletes, todayIso, recentMessageDays = 7 } = params;
  const cutoffIso = addDaysIso(todayIso, -(Math.max(1, recentMessageDays) - 1));

  const unackedInjuries = workoutLogs
    .filter((l) => l.injuryFlag !== 'None' && !l.injuryAcknowledgedAt)
    .sort((a, b) => b.logDate.localeCompare(a.logDate));

  const recentLogsWithNotes = workoutLogs
    .filter(
      (l) => l.logDate >= cutoffIso && l.logDate <= todayIso && l.notes.trim().length > 0
    )
    .sort((a, b) => b.logDate.localeCompare(a.logDate) || b.updatedAt.localeCompare(a.updatedAt));

  const unrepliedMessages = recentLogsWithNotes.filter(
    (l) => !(l.coachFeedback ?? '').trim()
  );

  const mileageSpikeAthletes = buildAccountabilityMatrix(
    athletes,
    workoutLogs,
    todayIso
  ).rows.filter((r) => r.hasJumpWarning);

  return {
    unackedInjuries,
    unrepliedMessages,
    recentMessagesCount: recentLogsWithNotes.length,
    mileageSpikeAthletes,
  };
}

export interface WorkoutDateLogGroup {
  logDate: string;
  workout: Workout | null;
  workoutLabel: string;
  workoutHeadline: string;
  logs: WorkoutLog[];
  athleteCount: number;
  completedCount: number;
  modifiedOrXtCount: number;
  missedCount: number;
  totalMiles: number;
  avgMiles: number | null;
  avgMinutes: number | null;
  avgRpe: number | null;
  injuryCount: number;
  unackedInjuryCount: number;
  notesCount: number;
  unrepliedNotesCount: number;
}

/**
 * Combine filtered athlete workout logs by workout date with summary metrics
 * and priority-sorted per-athlete entries (flags -> notes -> athlete last name).
 */
export function groupWorkoutLogsByDate(
  logs: WorkoutLog[],
  workouts: Workout[],
  athletes: Athlete[],
  trainingBands: TrainingBand[] = []
): WorkoutDateLogGroup[] {
  const leadBandId = trainingBands[0]?.id ?? 'Blue';
  const athleteById = new Map<string, Athlete>();
  for (const a of athletes) athleteById.set(a.id, a);

  const workoutById = new Map<string, Workout>();
  const workoutByDate = new Map<string, Workout>();
  for (const w of workouts) {
    workoutById.set(w.id, w);
    if (!workoutByDate.has(w.workoutDate)) {
      workoutByDate.set(w.workoutDate, w);
    }
  }

  const byDate = new Map<string, WorkoutLog[]>();
  for (const log of logs) {
    const bucket = byDate.get(log.logDate) ?? [];
    bucket.push(log);
    byDate.set(log.logDate, bucket);
  }

  const sortedDates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));

  return sortedDates.map((logDate) => {
    const rawLogs = byDate.get(logDate) ?? [];
    const matchedWorkout =
      workoutByDate.get(logDate) ??
      rawLogs.map((l) => (l.workoutId ? workoutById.get(l.workoutId) : undefined)).find(Boolean) ??
      null;

    const sortedLogs = [...rawLogs].sort((a, b) => {
      const aFlag = a.injuryFlag !== 'None' ? 1 : 0;
      const bFlag = b.injuryFlag !== 'None' ? 1 : 0;
      if (aFlag !== bFlag) return bFlag - aFlag;
      const aNote = a.notes.trim() ? 1 : 0;
      const bNote = b.notes.trim() ? 1 : 0;
      if (aNote !== bNote) return bNote - aNote;
      const athA = athleteById.get(a.athleteId);
      const athB = athleteById.get(b.athleteId);
      const lastCmp = (athA?.lastName ?? a.athleteId).localeCompare(athB?.lastName ?? b.athleteId);
      if (lastCmp !== 0) return lastCmp;
      return (athA?.firstName ?? '').localeCompare(athB?.firstName ?? '');
    });

    const uniqueAthletes = new Set<string>();
    let completedCount = 0;
    let modifiedOrXtCount = 0;
    let missedCount = 0;
    let totalMiles = 0;
    let milesCount = 0;
    let totalMinutes = 0;
    let minutesCount = 0;
    let totalRpe = 0;
    let rpeCount = 0;
    let injuryCount = 0;
    let unackedInjuryCount = 0;
    let notesCount = 0;
    let unrepliedNotesCount = 0;

    for (const log of sortedLogs) {
      uniqueAthletes.add(log.athleteId);
      if (log.completionStatus === 'Completed' || log.completionStatus === 'OYO Completed') {
        completedCount += 1;
      } else if (log.completionStatus === 'Modified' || log.completionStatus === 'Cross-Train') {
        modifiedOrXtCount += 1;
      } else if (log.completionStatus === 'Missed' || log.completionStatus === 'Rest/Injured') {
        missedCount += 1;
      }

      if (typeof log.actualMiles === 'number' && Number.isFinite(log.actualMiles) && log.actualMiles > 0) {
        totalMiles += log.actualMiles;
        milesCount += 1;
      }
      if (typeof log.actualMinutes === 'number' && Number.isFinite(log.actualMinutes) && log.actualMinutes > 0) {
        totalMinutes += log.actualMinutes;
        minutesCount += 1;
      }
      if (typeof log.rpe === 'number' && Number.isFinite(log.rpe) && log.rpe > 0) {
        totalRpe += log.rpe;
        rpeCount += 1;
      }
      if (log.injuryFlag !== 'None') {
        injuryCount += 1;
        if (!log.injuryAcknowledgedAt) {
          unackedInjuryCount += 1;
        }
      }
      if (log.notes.trim().length > 0) {
        notesCount += 1;
        if (!(log.coachFeedback ?? '').trim()) {
          unrepliedNotesCount += 1;
        }
      }
    }

    const roundedTotalMiles = Math.round(totalMiles * 10) / 10;
    const avgMiles = milesCount > 0 ? Math.round((totalMiles / milesCount) * 10) / 10 : null;
    const avgMinutes = minutesCount > 0 ? Math.round(totalMinutes / minutesCount) : null;
    const avgRpe = rpeCount > 0 ? Math.round((totalRpe / rpeCount) * 10) / 10 : null;

    return {
      logDate,
      workout: matchedWorkout,
      workoutLabel: matchedWorkout ? String(matchedWorkout.workoutCategory) : 'Unscheduled Log',
      workoutHeadline: resolveWorkoutHeadline(matchedWorkout, leadBandId),
      logs: sortedLogs,
      athleteCount: uniqueAthletes.size,
      completedCount,
      modifiedOrXtCount,
      missedCount,
      totalMiles: roundedTotalMiles,
      avgMiles,
      avgMinutes,
      avgRpe,
      injuryCount,
      unackedInjuryCount,
      notesCount,
      unrepliedNotesCount,
    };
  });
}

export interface AdultClientPulseRow {
  athlete: Athlete;
  plannedThisWeekCount: number;
  plannedNextWeekCount: number;
  loggedThisWeekCount: number;
  thisWeekMiles: number;
  daysSinceLastLog: number | null;
  isQuiet: boolean;
  needsProgramming: boolean;
  hasUnackedInjury: boolean;
  unrepliedNotesCount: number;
  nextGoalRace: TeamEvent | null;
  weeksToGoalRace: number | null;
}

export interface AdultUpcomingGoalRace {
  event: TeamEvent;
  athlete: Athlete | null;
  daysUntil: number;
  weeksUntil: number;
}

export interface AdultWeekDaySummary {
  date: string;
  dayLabel: string;
  shortDate: string;
  isToday: boolean;
  isPast: boolean;
  scheduledRunnersCount: number;
  keyWorkoutsCount: number;
  loggedCount: number;
  injuryAlertCount: number;
  goalRaces: TeamEvent[];
}

export interface AdultCoachingSnapshot {
  mondayIso: string;
  sundayIso: string;
  nextMondayIso: string;
  nextSundayIso: string;
  weekNum: number;
  nextWeekNum: number;
  clients: AdultClientPulseRow[];
  needsProgrammingClients: AdultClientPulseRow[];
  quietClients: AdultClientPulseRow[];
  upcomingGoalRaces: AdultUpcomingGoalRace[];
  days: AdultWeekDaySummary[];
}

const KEY_WORKOUT_CATEGORIES = new Set<string>([
  'Tempo',
  'Progression',
  'PPM',
  'Fartlek',
  'Intervals',
  'Speed Endurance',
  'Lactate Tolerance',
  'Max Velocity / Flys',
  'Block Starts / Accel',
  'Hurdle Rhythm',
  'Race / Meet',
]);

/**
 * Build a multi-client 1-on-1 snapshot for Adult Coaches:
 * per-runner weekly compliance, next-week programming gaps, quiet check-ins,
 * individualized daily schedule counts, and staggered upcoming Goal Races.
 */
export function buildAdultCoachingSnapshot(params: {
  workouts: Workout[];
  events: TeamEvent[];
  workoutLogs: WorkoutLog[];
  athletes: Athlete[];
  todayIso: string;
  season: Season | null;
}): AdultCoachingSnapshot {
  const { workouts, events, workoutLogs, athletes, todayIso, season } = params;

  const mondayIso = getMondayOfIsoDate(todayIso);
  const sundayIso = addDaysIso(mondayIso, 6);
  const nextMondayIso = addDaysIso(mondayIso, 7);
  const nextSundayIso = addDaysIso(mondayIso, 13);
  const noteCutoffIso = addDaysIso(todayIso, -6);

  const activeAthletes = athletes.filter((a) => a.isActive);
  const athleteById = new Map<string, Athlete>();
  for (const a of activeAthletes) athleteById.set(a.id, a);

  const thisWeekWorkoutNums = workouts
    .filter((w) => w.workoutDate >= mondayIso && w.workoutDate <= sundayIso && w.weekNum > 0)
    .map((w) => w.weekNum);

  let weekNum = thisWeekWorkoutNums[0] ?? 1;
  if (thisWeekWorkoutNums.length === 0 && season?.startDate) {
    const seasonMonday = new Date(`${getMondayOfIsoDate(season.startDate)}T12:00:00Z`);
    const curMonday = new Date(`${mondayIso}T12:00:00Z`);
    const diffWeeks = Math.floor((curMonday.getTime() - seasonMonday.getTime()) / (7 * 86400000));
    weekNum = Math.max(1, diffWeeks + 1);
  }
  const nextWeekNum = weekNum + 1;

  const upcomingEvents = events
    .filter((e) => e.eventDate >= todayIso)
    .slice()
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.title.localeCompare(b.title));

  const todayMs = new Date(`${todayIso}T12:00:00Z`).getTime();

  const upcomingGoalRaces: AdultUpcomingGoalRace[] = upcomingEvents.map((evt) => {
    const daysUntil = Math.max(
      0,
      Math.round((new Date(`${evt.eventDate}T12:00:00Z`).getTime() - todayMs) / 86400000)
    );
    const weeksUntil = Math.max(0, Math.ceil(daysUntil / 7));
    return {
      event: evt,
      athlete: evt.athleteId ? athleteById.get(evt.athleteId) ?? null : null,
      daysUntil,
      weeksUntil,
    };
  });

  const clients: AdultClientPulseRow[] = activeAthletes.map((athlete) => {
    let plannedThisWeekCount = 0;
    let plannedNextWeekCount = 0;
    for (const w of workouts) {
      if (w.athleteId !== athlete.id || w.workoutCategory === 'Off') continue;
      if (w.workoutDate >= mondayIso && w.workoutDate <= sundayIso) {
        plannedThisWeekCount += 1;
      } else if (w.workoutDate >= nextMondayIso && w.workoutDate <= nextSundayIso) {
        plannedNextWeekCount += 1;
      }
    }

    let loggedThisWeekCount = 0;
    let thisWeekMilesRaw = 0;
    let latestLogDate = '';
    let hasUnackedInjury = false;
    let unrepliedNotesCount = 0;

    for (const l of workoutLogs) {
      if (l.athleteId !== athlete.id) continue;
      if (l.logDate >= mondayIso && l.logDate <= sundayIso) {
        loggedThisWeekCount += 1;
        thisWeekMilesRaw += l.actualMiles ?? 0;
      }
      if (l.logDate <= todayIso && l.logDate > latestLogDate) {
        latestLogDate = l.logDate;
      }
      if (l.injuryFlag !== 'None' && !l.injuryAcknowledgedAt) {
        hasUnackedInjury = true;
      }
      if (
        l.logDate >= noteCutoffIso &&
        l.logDate <= todayIso &&
        l.notes.trim().length > 0 &&
        !(l.coachFeedback ?? '').trim()
      ) {
        unrepliedNotesCount += 1;
      }
    }

    const daysSinceLastLog = latestLogDate
      ? Math.max(
          0,
          Math.round((todayMs - new Date(`${latestLogDate}T12:00:00Z`).getTime()) / 86400000)
        )
      : null;
    const isQuiet = daysSinceLastLog == null || daysSinceLastLog >= 3;
    const needsProgramming = plannedNextWeekCount === 0;

    const goalRaceMatch = upcomingGoalRaces.find(
      (g) => g.event.athleteId === athlete.id || !g.event.athleteId
    );

    return {
      athlete,
      plannedThisWeekCount,
      plannedNextWeekCount,
      loggedThisWeekCount,
      thisWeekMiles: Math.round(thisWeekMilesRaw * 10) / 10,
      daysSinceLastLog,
      isQuiet,
      needsProgramming,
      hasUnackedInjury,
      unrepliedNotesCount,
      nextGoalRace: goalRaceMatch?.event ?? null,
      weeksToGoalRace: goalRaceMatch ? goalRaceMatch.weeksUntil : null,
    };
  });

  clients.sort((a, b) => {
    if (a.hasUnackedInjury !== b.hasUnackedInjury) return a.hasUnackedInjury ? -1 : 1;
    if (a.needsProgramming !== b.needsProgramming) return a.needsProgramming ? -1 : 1;
    if (a.isQuiet !== b.isQuiet) return a.isQuiet ? -1 : 1;
    if ((a.unrepliedNotesCount > 0) !== (b.unrepliedNotesCount > 0)) {
      return a.unrepliedNotesCount > 0 ? -1 : 1;
    }
    return a.athlete.lastName.localeCompare(b.athlete.lastName);
  });

  const needsProgrammingClients = clients.filter((c) => c.needsProgramming);
  const quietClients = clients.filter((c) => c.isQuiet);

  const eventsByDate = new Map<string, TeamEvent[]>();
  for (const e of events) {
    const bucket = eventsByDate.get(e.eventDate) ?? [];
    bucket.push(e);
    eventsByDate.set(e.eventDate, bucket);
  }

  const days: AdultWeekDaySummary[] = WEEKDAY_SHORT.map((dayLabel, idx) => {
    const date = addDaysIso(mondayIso, idx);
    const dt = new Date(`${date}T12:00:00Z`);
    const shortDate = `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`;

    const scheduledRunnerIds = new Set<string>();
    const keyRunnerIds = new Set<string>();
    for (const w of workouts) {
      if (w.workoutDate !== date || w.workoutCategory === 'Off') continue;
      const runnerKey = w.athleteId ?? `shared-${w.id}`;
      scheduledRunnerIds.add(runnerKey);
      if (KEY_WORKOUT_CATEGORIES.has(String(w.workoutCategory))) {
        keyRunnerIds.add(runnerKey);
      }
    }

    const loggedIds = new Set<string>();
    let injuryAlertCount = 0;
    for (const l of workoutLogs) {
      if (l.logDate !== date) continue;
      if (athleteById.size === 0 || athleteById.has(l.athleteId)) {
        loggedIds.add(l.athleteId);
        if (l.injuryFlag !== 'None' && !l.injuryAcknowledgedAt) {
          injuryAlertCount += 1;
        }
      }
    }

    return {
      date,
      dayLabel,
      shortDate,
      isToday: date === todayIso,
      isPast: date < todayIso,
      scheduledRunnersCount: scheduledRunnerIds.size,
      keyWorkoutsCount: keyRunnerIds.size,
      loggedCount: loggedIds.size,
      injuryAlertCount,
      goalRaces: eventsByDate.get(date) ?? [],
    };
  });

  return {
    mondayIso,
    sundayIso,
    nextMondayIso,
    nextSundayIso,
    weekNum,
    nextWeekNum,
    clients,
    needsProgrammingClients,
    quietClients,
    upcomingGoalRaces,
    days,
  };
}

export interface RunnerWorkoutLogGroup {
  athleteId: string;
  athlete: Athlete | null;
  latestLogDate: string;
  logs: WorkoutLog[];
  logCount: number;
  completedCount: number;
  modifiedOrXtCount: number;
  missedCount: number;
  totalMiles: number;
  avgMiles: number | null;
  avgMinutes: number | null;
  avgRpe: number | null;
  injuryCount: number;
  unackedInjuryCount: number;
  notesCount: number;
  unrepliedNotesCount: number;
}

/**
 * Group filtered logs by individual runner (ideal for 1-on-1 adult coaching),
 * prioritizing open pain alerts & unanswered runner notes first.
 */
export function groupWorkoutLogsByRunner(
  logs: WorkoutLog[],
  athletes: Athlete[]
): RunnerWorkoutLogGroup[] {
  const athleteById = new Map<string, Athlete>();
  for (const a of athletes) athleteById.set(a.id, a);

  const byAthlete = new Map<string, WorkoutLog[]>();
  for (const log of logs) {
    const bucket = byAthlete.get(log.athleteId) ?? [];
    bucket.push(log);
    byAthlete.set(log.athleteId, bucket);
  }

  const groups: RunnerWorkoutLogGroup[] = Array.from(byAthlete.entries()).map(
    ([athleteId, rawLogs]) => {
      const sortedLogs = [...rawLogs].sort(
        (a, b) => b.logDate.localeCompare(a.logDate) || b.updatedAt.localeCompare(a.updatedAt)
      );

      let completedCount = 0;
      let modifiedOrXtCount = 0;
      let missedCount = 0;
      let totalMiles = 0;
      let milesCount = 0;
      let totalMinutes = 0;
      let minutesCount = 0;
      let totalRpe = 0;
      let rpeCount = 0;
      let injuryCount = 0;
      let unackedInjuryCount = 0;
      let notesCount = 0;
      let unrepliedNotesCount = 0;

      for (const log of sortedLogs) {
        if (log.completionStatus === 'Completed' || log.completionStatus === 'OYO Completed') {
          completedCount += 1;
        } else if (log.completionStatus === 'Modified' || log.completionStatus === 'Cross-Train') {
          modifiedOrXtCount += 1;
        } else if (log.completionStatus === 'Missed' || log.completionStatus === 'Rest/Injured') {
          missedCount += 1;
        }

        if (typeof log.actualMiles === 'number' && Number.isFinite(log.actualMiles) && log.actualMiles > 0) {
          totalMiles += log.actualMiles;
          milesCount += 1;
        }
        if (typeof log.actualMinutes === 'number' && Number.isFinite(log.actualMinutes) && log.actualMinutes > 0) {
          totalMinutes += log.actualMinutes;
          minutesCount += 1;
        }
        if (typeof log.rpe === 'number' && Number.isFinite(log.rpe) && log.rpe > 0) {
          totalRpe += log.rpe;
          rpeCount += 1;
        }
        if (log.injuryFlag !== 'None') {
          injuryCount += 1;
          if (!log.injuryAcknowledgedAt) {
            unackedInjuryCount += 1;
          }
        }
        if (log.notes.trim().length > 0) {
          notesCount += 1;
          if (!(log.coachFeedback ?? '').trim()) {
            unrepliedNotesCount += 1;
          }
        }
      }

      return {
        athleteId,
        athlete: athleteById.get(athleteId) ?? null,
        latestLogDate: sortedLogs[0]?.logDate ?? '',
        logs: sortedLogs,
        logCount: sortedLogs.length,
        completedCount,
        modifiedOrXtCount,
        missedCount,
        totalMiles: Math.round(totalMiles * 10) / 10,
        avgMiles: milesCount > 0 ? Math.round((totalMiles / milesCount) * 10) / 10 : null,
        avgMinutes: minutesCount > 0 ? Math.round(totalMinutes / minutesCount) : null,
        avgRpe: rpeCount > 0 ? Math.round((totalRpe / rpeCount) * 10) / 10 : null,
        injuryCount,
        unackedInjuryCount,
        notesCount,
        unrepliedNotesCount,
      };
    }
  );

  return groups.sort((a, b) => {
    if ((a.unackedInjuryCount > 0) !== (b.unackedInjuryCount > 0)) {
      return a.unackedInjuryCount > 0 ? -1 : 1;
    }
    if ((a.unrepliedNotesCount > 0) !== (b.unrepliedNotesCount > 0)) {
      return a.unrepliedNotesCount > 0 ? -1 : 1;
    }
    const dateCmp = b.latestLogDate.localeCompare(a.latestLogDate);
    if (dateCmp !== 0) return dateCmp;
    return (a.athlete?.lastName ?? a.athleteId).localeCompare(b.athlete?.lastName ?? b.athleteId);
  });
}

/**
 * Resolve an individual runner's prescribed workout category & headline for a given log.
 */
export function resolveLogWorkoutSummary(
  log: WorkoutLog,
  workouts: Workout[],
  trainingBands: TrainingBand[] = []
): { category: WorkoutCategory; title: string } | null {
  const leadBandId = trainingBands[0]?.id ?? 'Blue';
  const matched =
    (log.workoutId ? workouts.find((w) => w.id === log.workoutId) : undefined) ??
    workouts.find((w) => w.workoutDate === log.logDate && w.athleteId === log.athleteId) ??
    workouts.find((w) => w.workoutDate === log.logDate && !w.athleteId);

  if (!matched) return null;
  return {
    category: matched.workoutCategory,
    title: resolveWorkoutHeadline(matched, leadBandId),
  };
}

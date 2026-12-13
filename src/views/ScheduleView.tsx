import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Dumbbell,
  Edit3,
  Flag,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  Target,
  Watch,
  Zap,
} from 'lucide-react';
import type {
  AnyTrainingGroup,
  Athlete,
  CoachingMode,
  RaceResult,
  Routine,
  Season,
  TeamEvent,
  TrainingBand,
  VdotEntry,
  WeatherForecastDay,
  Workout,
  WorkoutLog,
} from '../types/domain';
import {
  POSTSEASON_GROUPS,
  computeNextGoalRaceCountdown,
  computeSeasonPhase,
  resolveEffectiveGroupDay,
  resolveGroupPrescription,
} from '../engine/schedule';
import { INDIVIDUAL_RX_KEY, resolveAdultWorkoutPrescription } from '../engine/adultPlanner';
import { addDaysIso, getMondayOfIsoDate } from '../engine/weeklyPlanner';
import { computeWorkoutSplitText, deriveRoadRaceTimesAndPaces, formatSeconds } from '../engine/vdot';
import {
  computeWeekSummaryStats,
  isCompletedLogStatus,
  pickInitialSelectedDate,
} from '../engine/athleteSchedule';
import { AthleteMonthCalendar } from '../components/AthleteMonthCalendar';
import {
  computeWorkoutSprintSplitBanner,
  extractAthleteSprintPrs,
} from '../engine/sprintPaces';
import {
  getBandDisplayName,
  getBandPillProps,
  getBandToggleProps,
} from '../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import {
  getAthleteDisciplines,
  getBandDiscipline,
  getDisciplineMeta,
  resolveDisciplineDayDetails,
  resolveWorkoutTemplate,
} from '../lib/disciplines';
import {
  hasCustomPracticeFlowOrder,
  resolvePracticeFlow,
} from '../lib/practiceFlow';

interface ScheduleViewProps {
  season: Season | null;
  athlete: Athlete;
  workouts: Workout[];
  workoutLogs: WorkoutLog[];
  routines: Routine[];
  vdotEntry: VdotEntry;
  vdotTable?: VdotEntry[];
  weatherByDate: Record<string, WeatherForecastDay>;
  todayIso: string;
  events?: TeamEvent[];
  results?: RaceResult[];
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  weatherLocationLabel?: string;
  isCoach?: boolean;
  readOnly?: boolean;
  onOpenWeekPlanner?: (weekNum: number, openDate?: string) => void;
  onOpenRoutine: (routineName: string, stridesOverride?: string) => void;
  onOpenLogModal: (workout: Workout, existingLog: WorkoutLog | null) => void;
  onOpenWatchExport: (workout: Workout, group: AnyTrainingGroup) => void;
  onOpenCalendarSubscribe?: (initialOnly?: 'all' | 'events') => void;
}

function formatShortDateHeader(isoDate: string): { weekday: string; md: string } {
  const dt = new Date(`${isoDate}T12:00:00`);
  const weekday = dt.toLocaleDateString('en-US', { weekday: 'long' });
  const md = `${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return { weekday, md };
}

export function ScheduleView({
  season,
  athlete,
  workouts,
  workoutLogs,
  routines,
  vdotEntry,
  vdotTable,
  weatherByDate,
  todayIso,
  events = [],
  results = [],
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
  weatherLocationLabel = '',
  isCoach = false,
  readOnly = false,
  onOpenWeekPlanner,
  onOpenRoutine,
  onOpenLogModal,
  onOpenWatchExport,
  onOpenCalendarSubscribe,
}: ScheduleViewProps) {
  const isAdultMode = coachingMode === 'adult';
  const bandIds = useMemo(() => trainingBands.map((b) => b.id), [trainingBands]);
  const athleteSprintPrs = useMemo(
    () => extractAthleteSprintPrs(results, athlete.id),
    [results, athlete.id]
  );
  const athleteDisciplines = useMemo(
    () => getAthleteDisciplines(athlete, trainingBands),
    [athlete, trainingBands]
  );
  const relevantWorkouts = useMemo(
    () =>
      isAdultMode
        ? workouts.filter((w) => w.athleteId === athlete.id)
        : workouts.filter((w) => !w.athleteId),
    [workouts, isAdultMode, athlete.id]
  );

  const weeks = useMemo(() => {
    const set = new Set<number>();
    for (const w of relevantWorkouts) set.add(w.weekNum);
    return Array.from(set).sort((a, b) => a - b);
  }, [relevantWorkouts]);

  const currentWeek = useMemo(() => {
    const exactToday = relevantWorkouts.find((w) => w.workoutDate === todayIso);
    if (exactToday) return exactToday.weekNum;
    const upcoming = relevantWorkouts.find((w) => w.workoutDate >= todayIso);
    if (upcoming) return upcoming.weekNum;
    return weeks[0] ?? 1;
  }, [relevantWorkouts, todayIso, weeks]);

  const [selectedWeek, setSelectedWeek] = useState<number>(currentWeek);
  const [selectedGroup, setSelectedGroup] = useState<AnyTrainingGroup>(athlete.trainingGroup);
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [desktopWeekLayout, setDesktopWeekLayout] = useState<'calendar' | 'list'>('calendar');
  const [selectedDateIso, setSelectedDateIso] = useState<string | null>(todayIso);
  const pendingJumpDateRef = useRef<string | null>(null);

  const resolvedSelectedGroup = useMemo(() => {
    if (
      bandIds.includes(selectedGroup) ||
      POSTSEASON_GROUPS.includes(selectedGroup as (typeof POSTSEASON_GROUPS)[number])
    ) {
      return selectedGroup;
    }
    return bandIds[0] ?? 'Blue';
  }, [bandIds, selectedGroup]);

  const activeWeekNum = weeks.includes(selectedWeek) ? selectedWeek : currentWeek;
  const activeWeekIndex = weeks.indexOf(activeWeekNum);

  const weekOptions = useMemo(() => {
    const formatShortMonthDay = (iso: string) =>
      new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });

    return weeks.map((wk) => {
      const sampleWorkout = relevantWorkouts.find((w) => w.weekNum === wk);
      let rangeSuffix = '';
      if (sampleWorkout?.workoutDate) {
        const monIso = getMondayOfIsoDate(sampleWorkout.workoutDate);
        const sunIso = addDaysIso(monIso, 6);
        rangeSuffix = ` • ${formatShortMonthDay(monIso)} – ${formatShortMonthDay(sunIso)}`;
      }
      const currentTag = wk === currentWeek ? ' (Current)' : '';
      return {
        weekNum: wk,
        label: `Week ${wk}${rangeSuffix}${currentTag}`,
      };
    });
  }, [weeks, relevantWorkouts, currentWeek]);

  const weekWorkouts = useMemo(
    () =>
      relevantWorkouts
        .filter((w) => w.weekNum === activeWeekNum)
        .sort((a, b) => a.workoutDate.localeCompare(b.workoutDate)),
    [relevantWorkouts, activeWeekNum]
  );

  const sampleDate = weekWorkouts[0]?.workoutDate ?? todayIso;
  const { phase, weeksToState } = computeSeasonPhase(sampleDate, season);
  const goalRaceCountdown = useMemo(
    () =>
      isAdultMode
        ? computeNextGoalRaceCountdown(events, athlete.id, todayIso)
        : null,
    [isAdultMode, todayIso, events, athlete.id]
  );
  const isCompPhase = !isAdultMode && (phase === 'Competition' || phase === 'Postseason');

  const groupChoices: AnyTrainingGroup[] = isCompPhase
    ? [...POSTSEASON_GROUPS, ...bandIds]
    : [...bandIds];

  const logsByDate = useMemo(() => {
    const map = new Map<string, WorkoutLog>();
    for (const log of workoutLogs) {
      if (log.athleteId === athlete.id) {
        map.set(log.logDate, log);
      }
    }
    return map;
  }, [workoutLogs, athlete.id]);

  useEffect(() => {
    if (pendingJumpDateRef.current) {
      const target = pendingJumpDateRef.current;
      pendingJumpDateRef.current = null;
      if (weekWorkouts.some((w) => w.workoutDate === target)) {
        setSelectedDateIso(target);
        return;
      }
    }
    if (!selectedDateIso || !weekWorkouts.some((w) => w.workoutDate === selectedDateIso)) {
      setSelectedDateIso(pickInitialSelectedDate(weekWorkouts, todayIso));
    }
  }, [activeWeekNum, weekWorkouts, todayIso, selectedDateIso]);

  const weekSummary = useMemo(
    () =>
      computeWeekSummaryStats({
        weekWorkouts,
        logsByDate,
        selectedGroup: resolvedSelectedGroup,
        isCompPhase,
        isAdultMode,
        trainingBands,
        vdotEntry,
      }),
    [
      weekWorkouts,
      logsByDate,
      resolvedSelectedGroup,
      isCompPhase,
      isAdultMode,
      trainingBands,
      vdotEntry,
    ]
  );

  const roadPaces = useMemo(() => deriveRoadRaceTimesAndPaces(vdotEntry), [vdotEntry]);

  const upcomingEvents = useMemo(
    () =>
      events
        .filter((e) => {
          if (e.eventDate < todayIso) return false;
          if (!isAdultMode) return true;
          return e.athleteId === athlete.id || !e.athleteId;
        })
        .sort((a, b) => a.eventDate.localeCompare(b.eventDate))
        .slice(0, 3),
    [events, todayIso, isAdultMode, athlete.id]
  );

  const selectedWorkout = useMemo(
    () =>
      weekWorkouts.find((w) => w.workoutDate === selectedDateIso) ??
      weekWorkouts[0] ??
      null,
    [weekWorkouts, selectedDateIso]
  );

  const renderWorkoutDetailCard = (w: Workout) => {
    const { weekday, md } = formatShortDateHeader(w.workoutDate);
    const isToday = w.workoutDate === todayIso;
    const effectiveGroup = isAdultMode ? INDIVIDUAL_RX_KEY : resolvedSelectedGroup;
    const selectedBandObj = trainingBands.find((b) => b.id === resolvedSelectedGroup);
    const activeDiscipline = getBandDiscipline(selectedBandObj);
    const dayDetails = resolveDisciplineDayDetails(w, activeDiscipline);
    const rx = isAdultMode
      ? resolveAdultWorkoutPrescription(w)
      : resolveGroupPrescription(w, resolvedSelectedGroup, isCompPhase, trainingBands);
    const effective = resolveEffectiveGroupDay({
      workout: w,
      rx,
      dayCategory: dayDetails.workoutCategory,
      dayPaceZone: dayDetails.primaryPaceZone,
      dayStridesRx: dayDetails.stridesRx,
      dayRoutines: dayDetails.routines,
    });
    const effectiveCategory = effective.effectiveCategory;
    const split = computeWorkoutSplitText(
      {
        ...w,
        workoutCategory: effectiveCategory,
        primaryPaceZone: effective.effectivePaceZone,
      },
      vdotEntry
    );
    const strides = effective.effectiveStridesRx;
    const effectiveRoutines = effective.effectiveRoutines;
    const flowBlocks = resolvePracticeFlow({
      routines: effectiveRoutines,
      practiceFlow: dayDetails.practiceFlow,
      hasWorkout: !effective.isOff,
      hasStrides: Boolean(strides),
      allRoutines: routines,
    });
    const showChronologicalFlow =
      !isAdultMode &&
      (hasCustomPracticeFlowOrder(flowBlocks) ||
        (Boolean(dayDetails.practiceFlow?.length) && flowBlocks.length > 1));
    const rxTemplate = resolveWorkoutTemplate(effectiveCategory);
    const showDistancePaceBanner =
      !effective.isOff &&
      !effective.isNonRunningXt &&
      rxTemplate !== 'reps_sets' &&
      rxTemplate !== 'freeform';
    const sprintTargetBanner =
      !isAdultMode && rxTemplate === 'reps_sets'
        ? computeWorkoutSprintSplitBanner('structured' in rx ? rx : undefined, athleteSprintPrs)
        : null;
    const hurdleStructured = !isAdultMode && 'structured' in rx ? rx.structured : undefined;
    const hurdleChips = [
      hurdleStructured?.hurdleCount != null ? `${hurdleStructured.hurdleCount} Hurdles` : '',
      hurdleStructured?.hurdleHeight ?? '',
      hurdleStructured?.hurdleRhythm ?? '',
      hurdleStructured?.hurdleSpacing ?? '',
    ].filter(Boolean);
    const weather = weatherByDate[w.workoutDate];
    const existingLog = logsByDate.get(w.workoutDate) ?? null;
    const badgePill = getBandPillProps(
      isAdultMode ? athlete.trainingGroup : resolvedSelectedGroup,
      trainingBands
    );

    return (
      <article
        key={w.id}
        style={
          isToday
            ? {
                borderColor: 'var(--brand-accent)',
                boxShadow: '0 0 0 2px var(--brand-accent-soft)',
              }
            : undefined
        }
        className={`rounded-2xl border bg-[var(--bg-card)] p-4 sm:p-5 space-y-3 shadow-xs transition ${
          isToday ? '' : 'border-[var(--border-subtle)]'
        }`}
      >
        {/* Top row: Date + Category */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold">
                {weekday} <span className="font-normal text-[var(--text-muted)]">{md}</span>
              </h3>
              {isToday && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)]">
                  Today
                </span>
              )}
            </div>
            {(!isAdultMode || weather) && (
              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                {!isAdultMode && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold ${
                      dayDetails.isOyo
                        ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <MapPin className="w-3 h-3" />
                    {dayDetails.isOyo
                      ? 'On Your Own'
                      : `${dayDetails.practiceTime || 'TBD'} • ${dayDetails.location || 'Track'}`}
                  </span>
                )}

                {weather && (
                  <span
                    title={
                      weatherLocationLabel ? `Forecast for ${weatherLocationLabel}` : undefined
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] font-medium"
                  >
                    <CloudSun className="w-3 h-3" />
                    {weather.tempF}° {weather.summary}
                  </span>
                )}
              </div>
            )}
          </div>

          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[var(--navy-soft)] text-[var(--text-primary)]">
            {effectiveCategory}
          </span>
        </div>

        {showChronologicalFlow ? (
          <div className="space-y-2.5">
            {flowBlocks.map((block, blockIdx) => {
              if (block.kind === 'routine' && block.routineName) {
                const rName = block.routineName;
                const workoutPos = flowBlocks.findIndex((b) => b.kind === 'workout');
                const isBefore = workoutPos >= 0 && blockIdx < workoutPos;
                return (
                  <div
                    key={`flow-${blockIdx}-${rName}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                        {blockIdx + 1}
                      </span>
                      <span
                        className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                          isBefore
                            ? 'bg-[var(--gold-soft)] text-[var(--brand-accent)]'
                            : 'bg-[var(--bg-card)] text-[var(--text-muted)]'
                        }`}
                      >
                        {isBefore ? 'Pre' : 'Post'}
                      </span>
                      <span className="text-xs font-semibold truncate">{rName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenRoutine(rName, rName === 'Strides' ? strides : undefined)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] shrink-0"
                    >
                      <Dumbbell className="w-3 h-3 text-[var(--brand-accent)]" />
                      Checklist
                    </button>
                  </div>
                );
              }

              if (block.kind === 'strides' && strides) {
                return (
                  <div
                    key={`flow-strides-${blockIdx}`}
                    className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] px-1"
                  >
                    <span className="w-5 h-5 rounded-full bg-[var(--bg-surface)] text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                      {blockIdx + 1}
                    </span>
                    <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    <span>
                      <strong className="uppercase tracking-wide text-[11px] text-[var(--text-primary)]">
                        Strides:
                      </strong>{' '}
                      {strides}
                    </span>
                  </div>
                );
              }

              if (block.kind === 'workout' && effectiveCategory !== 'Off') {
                return (
                  <div key={`flow-workout-${blockIdx}`} className="space-y-2.5">
                    <div className="rounded-xl bg-[var(--bg-input)] border-l-4 border-[var(--brand-primary)] dark:border-[var(--brand-accent)] px-4 py-3 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="w-5 h-5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                          {blockIdx + 1}
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--brand-accent)]">
                          Main Session
                        </span>
                      </div>
                      <p className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                        {rx.title || effectiveCategory}
                      </p>
                      {rx.details && (
                        <p className="text-xs sm:text-sm text-[var(--text-secondary)]">{rx.details}</p>
                      )}
                      {hurdleChips.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {hurdleChips.map((chip) => (
                            <span
                              key={chip}
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[var(--text-primary)]"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      )}
                      {dayDetails.coachNotes && (
                        <p className="text-xs text-[var(--text-muted)] italic">
                          {dayDetails.coachNotes}
                        </p>
                      )}
                    </div>

                    {showDistancePaceBanner && (
                      <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)]">
                          <Target className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          {split.zoneLabel}
                        </span>
                        <div className="text-right">
                          <span className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                            {split.paceDisplay}
                          </span>
                          {split.repSplitDisplay && (
                            <p className="text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                              {split.repSplitDisplay}
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {sprintTargetBanner && (
                      <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)]">
                          <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          {sprintTargetBanner.label}
                        </span>
                        <div className="text-right">
                          <span className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                            {sprintTargetBanner.targetDisplay}
                          </span>
                          <p className="text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                            {sprintTargetBanner.detailDisplay}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              return null;
            })}
          </div>
        ) : (
          <>
            {effectiveCategory !== 'Off' && (
              <div className="rounded-xl bg-[var(--bg-input)] border-l-4 border-[var(--brand-primary)] dark:border-[var(--brand-accent)] px-4 py-3 space-y-1">
                <p className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                  {rx.title || effectiveCategory}
                </p>
                {rx.details && (
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">{rx.details}</p>
                )}
                {hurdleChips.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {hurdleChips.map((chip) => (
                      <span
                        key={chip}
                        className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[var(--text-primary)]"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                )}
                {dayDetails.coachNotes && (
                  <p className="text-xs text-[var(--text-muted)] italic">
                    {dayDetails.coachNotes}
                  </p>
                )}
              </div>
            )}

            {showDistancePaceBanner && (
              <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)]">
                  <Target className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  {split.zoneLabel}
                </span>
                <div className="text-right">
                  <span className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                    {split.paceDisplay}
                  </span>
                  {split.repSplitDisplay && (
                    <p className="text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                      {split.repSplitDisplay}
                    </p>
                  )}
                </div>
              </div>
            )}

            {sprintTargetBanner && (
              <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)]">
                  <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  {sprintTargetBanner.label}
                </span>
                <div className="text-right">
                  <span className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                    {sprintTargetBanner.targetDisplay}
                  </span>
                  <p className="text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                    {sprintTargetBanner.detailDisplay}
                  </p>
                </div>
              </div>
            )}

            {(strides || effectiveRoutines.length > 0) && (
              <div className="space-y-2">
                {strides && (
                  <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    <span>
                      <strong className="uppercase tracking-wide text-[11px] text-[var(--text-primary)]">
                        Strides:
                      </strong>{' '}
                      {strides}
                    </span>
                  </div>
                )}

                {effectiveRoutines.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {effectiveRoutines.map((rName) => (
                      <button
                        key={rName}
                        type="button"
                        onClick={() => onOpenRoutine(rName, rName === 'Strides' ? strides : undefined)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-accent)] transition"
                      >
                        <Dumbbell className="w-3 h-3 text-[var(--brand-accent)]" />
                        {rName} Checklist
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Card Footer: Group/Cohort Badge + Watch + Log CTA */}
        <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <span
            style={badgePill.style}
            className={`text-xs font-bold px-2.5 py-1 rounded-full border ${badgePill.className}`}
          >
            {isAdultMode
              ? `${getBandDisplayName(athlete.trainingGroup, trainingBands)} Cohort`
              : `${getBandDisplayName(resolvedSelectedGroup, trainingBands)} Group`}
          </span>

          <div className="flex items-center gap-2">
            {onOpenCalendarSubscribe && (
            <button
              type="button"
              onClick={() => onOpenCalendarSubscribe('all')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] transition"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Subscribe
            </button>
          )}

          {isCoach && onOpenWeekPlanner && (
              <button
                type="button"
                onClick={() => onOpenWeekPlanner(w.weekNum, w.workoutDate)}
                aria-label={`Edit ${w.workoutDate} workout in Planner`}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                <Edit3 className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                <span className="hidden sm:inline">Edit</span>
              </button>
            )}

            {!readOnly && !effective.isOff && !effective.isNonRunningXt && (
              <button
                type="button"
                onClick={() => onOpenWatchExport(w, effectiveGroup)}
                aria-label={`Export ${w.workoutDate} workout to watch`}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                <Watch className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                <span className="hidden sm:inline">Watch</span>
              </button>
            )}

            {!readOnly ? (
              <button
                type="button"
                onClick={() => onOpenLogModal(w, existingLog)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
                  existingLog
                    ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/40'
                    : 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] hover:opacity-95'
                }`}
              >
                {existingLog ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Logged ({existingLog.actualMiles ?? existingLog.actualMinutes ?? '✓'}
                    {existingLog.actualMiles != null
                      ? ' mi'
                      : existingLog.actualMinutes != null
                        ? ' min'
                        : ''}
                    ) • Edit
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Log Workout
                  </>
                )}
              </button>
            ) : existingLog ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/40 text-xs font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {existingLog.completionStatus} (
                {existingLog.actualMiles ?? existingLog.actualMinutes ?? '✓'}
                {existingLog.actualMiles != null
                  ? ' mi'
                  : existingLog.actualMinutes != null
                    ? ' min'
                    : ''}
                )
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-xl bg-[var(--bg-input)] text-[var(--text-muted)] text-xs font-semibold">
                View-Only
              </span>
            )}
          </div>
        </div>

        {existingLog?.coachFeedback && (
          <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 px-3 py-2 text-xs text-[var(--text-primary)]">
            <span className="font-bold uppercase tracking-wide text-[10px] text-[var(--brand-accent)] mr-1.5">
              Coach Note:
            </span>
            {existingLog.coachFeedback}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Desktop Workspace Header */}
      <div className="hidden lg:flex items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Training Schedule
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            {isAdultMode
              ? goalRaceCountdown
                ? `Goal Race: ${goalRaceCountdown.event.title} (${
                    goalRaceCountdown.weeksUntil === 0
                      ? 'Race Week!'
                      : `${goalRaceCountdown.weeksUntil} wk${goalRaceCountdown.weeksUntil === 1 ? '' : 's'} out`
                  }${goalRaceCountdown.event.goalTime ? ` • Target ${goalRaceCountdown.event.goalTime}` : ''})`
                : `${season?.name ?? 'Training Plan'} • 1-on-1 Coaching Schedule`
              : `${season?.name ?? 'Season Schedule'} • ${phase}${
                  weeksToState != null ? ` • ${weeksToState} wks to State` : ''
                }`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Week / Month Toggle */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                viewMode === 'week'
                  ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] border border-[var(--brand-accent)]/40'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] border border-transparent'
              }`}
            >
              <CalendarRange className="w-3.5 h-3.5" />
              Week
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                viewMode === 'month'
                  ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] border border-[var(--brand-accent)]/40'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] border border-transparent'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Month
            </button>
          </div>

          {viewMode === 'week' && (
            <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1">
              <button
                type="button"
                onClick={() => setDesktopWeekLayout('calendar')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  desktopWeekLayout === 'calendar'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Calendar
              </button>
              <button
                type="button"
                onClick={() => setDesktopWeekLayout('list')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  desktopWeekLayout === 'list'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                All 7 Days
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setViewMode('week');
              setSelectedWeek(currentWeek);
              setSelectedDateIso(todayIso);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] transition"
          >
            <CalendarDays className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            Today (Wk {currentWeek})
          </button>

          {onOpenCalendarSubscribe && (
            <button
              type="button"
              onClick={() => onOpenCalendarSubscribe('all')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] transition"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Subscribe
            </button>
          )}

          {isCoach && onOpenWeekPlanner && (
            <button
              type="button"
              onClick={() => onOpenWeekPlanner(activeWeekNum)}
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-[var(--brand-accent)] text-[var(--brand-on-accent)]"
            >
              <CalendarRange className="w-3.5 h-3.5" />
              Plan Week
            </button>
          )}
        </div>
      </div>

      {/* Mobile Header Card */}
      <div className="lg:hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-accent)]">
                {isAdultMode
                  ? goalRaceCountdown
                    ? `Goal Race • ${goalRaceCountdown.event.title}`
                    : season?.name ?? 'Training Plan'
                  : season?.name ?? 'Season Schedule'}
              </span>
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                {isAdultMode ? (
                  goalRaceCountdown ? (
                    <>
                      {goalRaceCountdown.weeksUntil === 0
                        ? 'Race Week!'
                        : `${goalRaceCountdown.weeksUntil} wk${goalRaceCountdown.weeksUntil === 1 ? '' : 's'} to ${goalRaceCountdown.event.title}`}
                      {goalRaceCountdown.event.goalTime ? ` • Goal ${goalRaceCountdown.event.goalTime}` : ''}
                    </>
                  ) : (
                    '1-on-1 Training Plan'
                  )
                ) : (
                  <>
                    {phase}
                    {weeksToState != null ? ` • ${weeksToState} wks to State` : ''}
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenCalendarSubscribe && (
              <button
                type="button"
                onClick={() => onOpenCalendarSubscribe('all')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Calendar
              </button>
            )}
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                  viewMode === 'week'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Week
              </button>
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                  viewMode === 'month'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Month
              </button>
            </div>

            {onOpenCalendarSubscribe && (
            <button
              type="button"
              onClick={() => onOpenCalendarSubscribe('all')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] transition"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Subscribe
            </button>
          )}

          {isCoach && onOpenWeekPlanner && (
              <button
                type="button"
                onClick={() => onOpenWeekPlanner(activeWeekNum)}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)]"
              >
                <CalendarRange className="w-3.5 h-3.5" />
                Plan Week
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setViewMode('week');
                setSelectedWeek(currentWeek);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]"
            >
              <CalendarDays className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Jump to Today (Wk {currentWeek})
            </button>
          </div>
        </div>

        {/* Mobile Week selector dropdown with prev/next buttons */}
        {viewMode === 'week' && weeks.length > 0 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (activeWeekIndex > 0) {
                  setSelectedWeek(weeks[activeWeekIndex - 1]);
                }
              }}
              disabled={activeWeekIndex <= 0}
              aria-label="Previous training week"
              className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--brand-accent)] disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <select
              aria-label="Select training week"
              value={activeWeekNum}
              onChange={(e) => setSelectedWeek(Number(e.target.value))}
              className="flex-1 sm:flex-none sm:min-w-[260px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] tabular-nums"
            >
              {weekOptions.map((opt) => (
                <option key={opt.weekNum} value={opt.weekNum}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                if (activeWeekIndex >= 0 && activeWeekIndex < weeks.length - 1) {
                  setSelectedWeek(weeks[activeWeekIndex + 1]);
                }
              }}
              disabled={activeWeekIndex < 0 || activeWeekIndex >= weeks.length - 1}
              aria-label="Next training week"
              className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--brand-accent)] disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Group selector bar (HS only; Adult mode is strictly 1-on-1) */}
        {!isAdultMode && (
          <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
            {athleteDisciplines.length > 1 && (
              <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Multi-discipline ({athleteDisciplines.map((d) => getDisciplineMeta(d).shortLabel).join(' + ')}) &mdash; tap any group pill to view that discipline&apos;s session:
              </p>
            )}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mr-1 shrink-0">
                Group:
              </span>
              {groupChoices.map((g) => {
                const toggle = getBandToggleProps(g, resolvedSelectedGroup === g, trainingBands);
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGroup(g)}
                    style={toggle.style}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border transition ${toggle.className}`}
                  >
                    {getBandDisplayName(g, trainingBands)}
                    {g === athlete.trainingGroup ? ' ★' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {viewMode === 'month' ? (
        <AthleteMonthCalendar
          season={season}
          workouts={workouts}
          events={events}
          athlete={athlete}
          results={results}
          vdotTable={vdotTable ?? [vdotEntry]}
          workoutLogs={workoutLogs}
          vdotEntry={vdotEntry}
          weatherByDate={weatherByDate}
          todayIso={todayIso}
          trainingBands={trainingBands}
          coachingMode={coachingMode}
          selectedGroup={resolvedSelectedGroup}
          weatherLocationLabel={weatherLocationLabel}
          isCoach={isCoach}
          readOnly={readOnly}
          onOpenRoutine={onOpenRoutine}
          onOpenLogModal={onOpenLogModal}
          onOpenWatchExport={onOpenWatchExport}
          onOpenWeekInPlanner={onOpenWeekPlanner}
          onJumpToWeek={(wk, dateIso) => {
            pendingJumpDateRef.current = dateIso;
            setSelectedWeek(wk);
            setSelectedDateIso(dateIso);
            setViewMode('week');
          }}
        />
      ) : (
        <>
          {/* Desktop Week Selector, KPI Summary & 7-Day Calendar Grid */}
          <div className="hidden lg:block space-y-5">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-4">
                {weeks.length > 0 ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeWeekIndex > 0) {
                          setSelectedWeek(weeks[activeWeekIndex - 1]);
                        }
                      }}
                      disabled={activeWeekIndex <= 0}
                      aria-label="Previous training week desktop"
                      className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] disabled:opacity-40 transition"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <select
                      aria-label="Select training week desktop"
                      value={activeWeekNum}
                      onChange={(e) => setSelectedWeek(Number(e.target.value))}
                      className="min-w-[280px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] tabular-nums"
                    >
                      {weekOptions.map((opt) => (
                        <option key={opt.weekNum} value={opt.weekNum}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeWeekIndex >= 0 && activeWeekIndex < weeks.length - 1) {
                          setSelectedWeek(weeks[activeWeekIndex + 1]);
                        }
                      }}
                      disabled={activeWeekIndex < 0 || activeWeekIndex >= weeks.length - 1}
                      aria-label="Next training week desktop"
                      className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] disabled:opacity-40 transition"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-[var(--text-muted)]">No weeks scheduled yet</span>
                )}

                {!isAdultMode && (
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mr-1">
                      Group:
                    </span>
                    {groupChoices.map((g) => {
                      const toggle = getBandToggleProps(g, resolvedSelectedGroup === g, trainingBands);
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setSelectedGroup(g)}
                          style={toggle.style}
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${toggle.className}`}
                        >
                          {getBandDisplayName(g, trainingBands)}
                          {g === athlete.trainingGroup ? ' ★' : ''}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 4-Tile Weekly Summary KPI Strip */}
              <div className="grid grid-cols-4 gap-3 pt-2 border-t border-[var(--border-subtle)]">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <span>Weekly Volume</span>
                    <span className="tabular-nums text-[var(--brand-accent)]">
                      {weekSummary.plannedMinutes > 0 ? `~${weekSummary.plannedMinutes} min` : ''}
                    </span>
                  </div>
                  <p className="text-lg font-extrabold tabular-nums text-[var(--text-primary)]">
                    {weekSummary.loggedMiles}
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      {' '}
                      / {weekSummary.plannedMiles} mi
                    </span>
                  </p>
                  <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface)] overflow-hidden">
                    <div
                      style={{
                        width: `${
                          weekSummary.plannedMiles > 0
                            ? Math.min(
                                100,
                                Math.round((weekSummary.loggedMiles / weekSummary.plannedMiles) * 100)
                              )
                            : 0
                        }%`,
                      }}
                      className="h-full bg-[var(--brand-accent)] rounded-full transition-all"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Sessions Completed
                  </span>
                  <p className="text-lg font-extrabold tabular-nums text-[var(--emerald)]">
                    {weekSummary.completedSessions}
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      {' '}
                      / {weekSummary.plannedSessions} planned
                    </span>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {weekSummary.completionPct}% week completion
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Key Workouts
                  </span>
                  <p className="text-lg font-extrabold tabular-nums text-[var(--text-primary)]">
                    {weekSummary.keySessions}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Quality, Long Run &amp; Race days
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {isAdultMode && goalRaceCountdown ? 'Next Goal Race' : 'Training VDOT'}
                  </span>
                  {isAdultMode && goalRaceCountdown ? (
                    <>
                      <p className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                        {goalRaceCountdown.event.title}
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--brand-accent)] tabular-nums">
                        {goalRaceCountdown.weeksUntil === 0
                          ? 'Race Week!'
                          : `${goalRaceCountdown.weeksUntil} weeks out`}
                        {goalRaceCountdown.event.goalTime
                          ? ` • ${goalRaceCountdown.event.goalTime}`
                          : ''}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-lg font-extrabold tabular-nums text-[var(--brand-accent)]">
                        VDOT {vdotEntry.vdot}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        Easy {formatSeconds(vdotEntry.easyLowSec)}–{formatSeconds(vdotEntry.easyHighSec)}/mi
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>

            {desktopWeekLayout === 'calendar' && weekWorkouts.length > 0 && (
              <>
                {/* 7-Day Horizontal Week Strip */}
                <div className="grid grid-cols-7 gap-2.5">
                  {weekWorkouts.map((w) => {
                    const { weekday, md } = formatShortDateHeader(w.workoutDate);
                    const isToday = w.workoutDate === todayIso;
                    const isSelected = selectedWorkout?.workoutDate === w.workoutDate;
                    const rx = isAdultMode
                      ? resolveAdultWorkoutPrescription(w)
                      : resolveGroupPrescription(w, resolvedSelectedGroup, isCompPhase, trainingBands);
                    const cat = rx.workoutCategory ?? w.workoutCategory;
                    const log = logsByDate.get(w.workoutDate);
                    const isDone = log != null && isCompletedLogStatus(log.completionStatus);
                    const weather = weatherByDate[w.workoutDate];

                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setSelectedDateIso(w.workoutDate)}
                        className={`text-left rounded-2xl border p-3 flex flex-col justify-between min-h-[132px] transition ${
                          isSelected
                            ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]/35 ring-2 ring-[var(--brand-accent)]/50'
                            : isToday
                              ? 'border-[var(--brand-accent)]/60 bg-[var(--bg-card)] hover:border-[var(--brand-accent)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)]/70'
                        }`}
                      >
                        <div className="space-y-1.5 w-full">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-[var(--text-primary)]">
                              {weekday.slice(0, 3)}{' '}
                              <span className="font-semibold text-[var(--text-muted)] tabular-nums">
                                {md}
                              </span>
                            </span>
                            {isDone ? (
                              <CheckCircle2 className="w-4 h-4 text-[var(--emerald)] shrink-0" />
                            ) : isToday ? (
                              <span className="px-1.5 py-0 rounded-full text-[9px] font-extrabold uppercase bg-[var(--brand-accent)] text-[var(--brand-on-accent)]">
                                Today
                              </span>
                            ) : null}
                          </div>

                          <span
                            className={`inline-block max-w-full truncate px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              cat === 'Off'
                                ? 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                                : cat === 'Race / Meet'
                                  ? 'bg-[var(--brand-primary)] text-[var(--brand-accent)]'
                                  : cat === 'Easy / Base Run' || cat === 'Long Run'
                                    ? 'bg-[var(--blue-soft)] text-[var(--blue)]'
                                    : 'bg-[var(--rose-soft)] text-[var(--rose)]'
                            }`}
                          >
                            {cat}
                          </span>

                          {cat !== 'Off' && (
                            <p className="text-xs font-semibold text-[var(--text-primary)] line-clamp-2 leading-snug">
                              {rx.title || cat}
                            </p>
                          )}
                        </div>

                        <div className="pt-2 mt-2 border-t border-[var(--border-subtle)]/70 flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums w-full">
                          <span>
                            {log?.actualMiles != null
                              ? `${log.actualMiles} mi logged`
                              : weather
                                ? `${weather.tempF}°`
                                : 'Tap to inspect'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* 2-Column Selected Day Inspector + Reference Rail */}
                <div className="grid grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
                  <div className="min-w-0">
                    {selectedWorkout ? (
                      renderWorkoutDetailCard(selectedWorkout)
                    ) : (
                      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
                        Select a day above to view full workout instructions and pace splits.
                      </div>
                    )}
                  </div>

                  <aside className="sticky top-6 space-y-4">
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-2.5 shadow-xs">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                        <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)] flex items-center gap-1.5">
                          <Target className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          Target Pace Zones
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--brand-accent)] tabular-nums">
                          <span>VDOT {vdotEntry.vdot}</span>
                          {(vdotEntry.overriddenZones?.length ?? 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[9px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                              Custom
                            </span>
                          )}
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs tabular-nums">
                        <div className="flex items-center justify-between py-1">
                          <span className="text-[var(--text-secondary)]">Easy / Long</span>
                          <span className="font-bold">
                            {formatSeconds(vdotEntry.easyLowSec)}–{formatSeconds(vdotEntry.easyHighSec)}/mi
                          </span>
                        </div>
                        {isAdultMode && (
                          <>
                            <div className="flex items-center justify-between py-1 border-t border-[var(--border-subtle)]/60">
                              <span className="text-[var(--text-secondary)]">Marathon</span>
                              <span className="font-bold">
                                {formatSeconds(roadPaces.paceMarathonMileSec)}/mi
                              </span>
                            </div>
                            <div className="flex items-center justify-between py-1 border-t border-[var(--border-subtle)]/60">
                              <span className="text-[var(--text-secondary)]">Half Marathon</span>
                              <span className="font-bold">
                                {formatSeconds(roadPaces.paceHalfMileSec)}/mi
                              </span>
                            </div>
                          </>
                        )}
                        <div className="flex items-center justify-between py-1 border-t border-[var(--border-subtle)]/60">
                          <span className="text-[var(--text-secondary)]">Tempo (30m)</span>
                          <span className="font-bold">{formatSeconds(vdotEntry.tempo30Sec)}/mi</span>
                        </div>
                        <div className="flex items-center justify-between py-1 border-t border-[var(--border-subtle)]/60">
                          <span className="text-[var(--text-secondary)]">5K / Interval</span>
                          <span className="font-bold">
                            {formatSeconds(vdotEntry.pace5kMileSec)} / {formatSeconds(vdotEntry.vvo2MileSec)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {upcomingEvents.length > 0 && (
                      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-2.5 shadow-xs">
                        <div className="flex items-center gap-1.5 pb-2 border-b border-[var(--border-subtle)]">
                          <Flag className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                            {isAdultMode ? 'Upcoming Goal Races' : 'Upcoming Meets'}
                          </span>
                        </div>
                        <div className="space-y-2">
                          {upcomingEvents.map((evt) => (
                            <div
                              key={evt.id}
                              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 space-y-0.5"
                            >
                              <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {evt.title}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                {evt.eventDate}
                                {evt.goalTime ? ` • Goal ${evt.goalTime}` : ''}
                                {evt.location ? ` • ${evt.location}` : ''}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </aside>
                </div>
              </>
            )}
          </div>

          {/* Mobile Stack OR Desktop "All 7 Days" List View */}
          <div className={desktopWeekLayout === 'list' ? 'block' : 'lg:hidden'}>
            {weekWorkouts.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
                No workouts scheduled for this week yet.
              </div>
            ) : (
              <div
                className={
                  desktopWeekLayout === 'list'
                    ? 'space-y-3 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0'
                    : 'space-y-3'
                }
              >
                {weekWorkouts.map((w) => renderWorkoutDetailCard(w))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

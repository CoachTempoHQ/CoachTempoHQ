import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CloudSun,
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
  buildUnifiedScheduleFlow,
  computeWeekSummaryStats,
  formatCompactPaceLabel,
  isCategoryRedundantWithTitle,
  isCompletedLogStatus,
  pickInitialSelectedDate,
  shouldAutoCollapseWorkoutCard,
  type ScheduleFlowStepItem,
} from '../engine/athleteSchedule';
import { AthleteMonthCalendar } from '../components/AthleteMonthCalendar';
import {
  computeWorkoutSprintSplitBanner,
  extractAthleteSprintPrs,
} from '../engine/sprintPaces';
import {
  getBandDisplayName,
  getBandToggleProps,
} from '../lib/groupColors';
import { DEFAULT_TRAINING_BANDS, normalizeHexColor } from '../lib/teamSettings';
import {
  getAthleteDisciplines,
  getBandDiscipline,
  getDisciplineMeta,
  resolveDisciplineDayDetails,
  resolveWorkoutTemplate,
} from '../lib/disciplines';
import {
  hasCustomPracticeFlowOrder,
  isStridesRoutineName,
  resolvePracticeFlow,
} from '../lib/practiceFlow';

import { DEFAULT_GARMIN_STATUS, type GarminPushedWorkoutState } from '../lib/garminClient';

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
  garminPushedWorkouts?: GarminPushedWorkoutState[];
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
  garminPushedWorkouts = DEFAULT_GARMIN_STATUS.pushedWorkouts,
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
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({});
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
    setExpandedOverrides({});
  }, [activeWeekNum, athlete.id]);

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

  const renderWorkoutDetailCard = (w: Workout, opts?: { allowCollapse?: boolean }) => {
    const allowCollapse = opts?.allowCollapse ?? false;
    const { weekday, md } = formatShortDateHeader(w.workoutDate);
    const displayMd = md.replace('-', '/');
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
    const { preItems, postItems } = buildUnifiedScheduleFlow({
      flowBlocks,
      routines: effectiveRoutines,
      strides,
      showChronologicalFlow,
      allRoutines: routines,
    });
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
    const isCompleted = existingLog != null && isCompletedLogStatus(existingLog.completionStatus);
    const defaultCollapsed = shouldAutoCollapseWorkoutCard({
      workoutDate: w.workoutDate,
      todayIso,
      existingLog,
      isOff: effective.isOff,
    });
    const isCollapsed =
      allowCollapse &&
      (expandedOverrides[w.id] !== undefined ? !expandedOverrides[w.id] : defaultCollapsed);

    const workoutTitle = effective.isOff ? 'Off Day' : rx.title || effectiveCategory;
    const showCategoryPill = !isCategoryRedundantWithTitle(effectiveCategory, workoutTitle);
    const isViewingAlternateGroup =
      !isAdultMode && resolvedSelectedGroup !== athlete.trainingGroup;

    if (isCollapsed) {
      const logSummary = isCompleted && existingLog
        ? `Logged · ${
            existingLog.actualMiles != null
              ? `${existingLog.actualMiles} mi`
              : existingLog.actualMinutes != null
                ? `${existingLog.actualMinutes} min`
                : existingLog.completionStatus
          }${existingLog.coachFeedback ? ' · Coach note' : ''}`
        : effective.isOff
          ? 'Rest / Off Day'
          : 'Past · Not logged';

      return (
        <article
          key={w.id}
          className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-xs transition ${
            isCompleted
              ? 'border-[var(--emerald)]/35 bg-[var(--emerald-soft)]/25'
              : isToday
                ? 'border-[var(--brand-accent)]/60 bg-[var(--bg-card)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-card)]'
          }`}
        >
          <button
            type="button"
            onClick={() => setExpandedOverrides((prev) => ({ ...prev, [w.id]: true }))}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            {isCompleted ? (
              <CheckCircle2 className="w-4 h-4 text-[var(--emerald)] shrink-0" />
            ) : (
              <span className="w-2 h-2 rounded-full bg-[var(--text-muted)]/45 shrink-0 mx-1" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0 text-xs">
                <span className="font-bold text-[var(--text-primary)] shrink-0 tabular-nums">
                  {weekday.slice(0, 3)} {displayMd}
                </span>
                {isToday && (
                  <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.2 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)] shrink-0">
                    Today
                  </span>
                )}
                <span className="text-[var(--text-muted)] shrink-0">&middot;</span>
                <span className="font-semibold text-[var(--text-primary)] truncate">
                  {workoutTitle}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
                {logSummary}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isCompleted && !readOnly && !effective.isOff && (
              <button
                type="button"
                onClick={() => onOpenLogModal(w, existingLog)}
                className="px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold hover:opacity-95"
              >
                Log
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpandedOverrides((prev) => ({ ...prev, [w.id]: true }))}
              aria-label={`Expand ${weekday} workout`}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
        </article>
      );
    }

    const renderFlowSection = (items: ScheduleFlowStepItem[], sectionKey: string) => {
      if (items.length === 0) return null;
      return (
        <div
          key={sectionKey}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] divide-y divide-[var(--border-subtle)] overflow-hidden"
        >
          {items.map((item) => (
            <div
              key={item.key}
              className="px-3 py-2 flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider w-8 shrink-0 ${
                    item.slot === 'pre' ? 'text-[var(--brand-accent)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {item.slot === 'pre' ? 'Pre' : 'Post'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {item.label}
                  </p>
                  {item.detail && (
                    <p className="text-[11px] text-[var(--text-secondary)] truncate">
                      {item.detail}
                    </p>
                  )}
                </div>
              </div>
              {item.routineName && (
                <button
                  type="button"
                  onClick={() => onOpenRoutine(item.routineName!, item.stridesOverride)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-accent)] text-[var(--text-primary)] shrink-0 transition"
                >
                  {isStridesRoutineName(item.routineName) ? 'Guide' : 'Checklist'}
                </button>
              )}
            </div>
          ))}
        </div>
      );
    };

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
        {/* Top row: Date + Quiet Meta + Non-Redundant Category / Collapse */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] sm:text-base font-bold text-[var(--text-primary)]">
                {weekday}{' '}
                <span className="font-medium text-[var(--text-muted)] tabular-nums">
                  {displayMd}
                </span>
              </h3>
              {isToday && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)]">
                  Today
                </span>
              )}
              {isCompleted && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                  <CheckCircle2 className="w-3 h-3" />
                  Logged
                </span>
              )}
            </div>

            {(!isAdultMode || weather) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs text-[var(--text-secondary)]">
                {!isAdultMode && (
                  <span
                    className={`inline-flex items-center gap-1 ${
                      dayDetails.isOyo ? 'font-semibold text-[var(--amber)]' : ''
                    }`}
                  >
                    <MapPin className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                    {dayDetails.isOyo
                      ? 'On Your Own'
                      : `${dayDetails.practiceTime || 'TBD'} · ${dayDetails.location || 'Track'}`}
                  </span>
                )}
                {!isAdultMode && weather && (
                  <span className="text-[var(--text-muted)]">&middot;</span>
                )}
                {weather && (
                  <span
                    title={
                      weatherLocationLabel ? `Forecast for ${weatherLocationLabel}` : undefined
                    }
                    className="inline-flex items-center gap-1 text-[var(--text-secondary)]"
                  >
                    <CloudSun className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                    {weather.tempF}° {weather.summary}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {showCategoryPill && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                {effectiveCategory}
              </span>
            )}
            {allowCollapse && defaultCollapsed && (
              <button
                type="button"
                onClick={() => setExpandedOverrides((prev) => ({ ...prev, [w.id]: false }))}
                aria-label={`Collapse ${weekday} workout`}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Practice Flow: Pre -> Unified Workout + Target Pace -> Post & Strides */}
        <div className="space-y-2.5">
          {renderFlowSection(preItems, `pre-${w.id}`)}

          {effectiveCategory !== 'Off' && (
            <div className="rounded-xl border border-[var(--border-subtle)] border-l-[3px] border-l-[var(--brand-primary)] dark:border-l-[var(--brand-accent)] bg-[var(--bg-surface)]/65 overflow-hidden">
              <div className="px-3.5 py-3 space-y-1">
                {preItems.length > 0 && (
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Main Session
                  </p>
                )}
                <p className="text-[15px] sm:text-base font-bold tracking-tight text-[var(--text-primary)]">
                  {workoutTitle}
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
                <div className="border-t border-[var(--border-subtle)]/80 bg-[var(--gold-soft)]/35 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-[var(--text-secondary)]">
                    <Target className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    {formatCompactPaceLabel(split.zoneLabel, effectiveCategory, vdotEntry.vdot)}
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
                <div className="border-t border-[var(--border-subtle)]/80 bg-[var(--gold-soft)]/35 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-[var(--text-secondary)]">
                    <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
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
          )}

          {renderFlowSection(postItems, `post-${w.id}`)}
        </div>

        {/* Clean Single-Line Card Footer */}
        <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {isViewingAlternateGroup && (
              <span className="text-[11px] font-semibold px-2 py-1 rounded-lg bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] truncate">
                {getBandDisplayName(resolvedSelectedGroup, trainingBands)}
              </span>
            )}
            {!readOnly && !effective.isOff && !effective.isNonRunningXt && (() => {
              const isGarminSynced = garminPushedWorkouts.some(
                (p) =>
                  p.workoutId === w.id &&
                  p.trainingGroup === String(effectiveGroup) &&
                  Boolean(p.garminWorkoutId || p.garminScheduleId)
              );
              return (
                <button
                  type="button"
                  onClick={() => onOpenWatchExport(w, effectiveGroup)}
                  aria-label={`Export ${w.workoutDate} workout to watch`}
                  title={isGarminSynced ? 'Synced to Garmin Connect' : 'Send to Watch'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                    isGarminSynced
                      ? 'border-[var(--emerald)]/45 bg-[var(--emerald-soft)]/50 text-[var(--emerald)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]'
                  }`}
                >
                  <Watch
                    className={`w-3.5 h-3.5 ${
                      isGarminSynced ? 'text-[var(--emerald)]' : 'text-[var(--brand-accent)]'
                    }`}
                  />
                  <span className="hidden sm:inline">
                    {isGarminSynced ? 'Synced' : 'Watch'}
                  </span>
                </button>
              );
            })()}
            {isCoach && onOpenWeekPlanner && (
              <button
                type="button"
                onClick={() => onOpenWeekPlanner(w.weekNum, w.workoutDate)}
                aria-label={`Edit ${w.workoutDate} workout in Planner`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                <Edit3 className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                <span className="hidden sm:inline">Edit</span>
              </button>
            )}
          </div>

          <div className="shrink-0">
            {!readOnly ? (
              <button
                type="button"
                onClick={() => onOpenLogModal(w, existingLog)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  existingLog
                    ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/40'
                    : 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] hover:opacity-95'
                }`}
              >
                {existingLog ? (
                  existingLog.source === 'garmin' && existingLog.checkInPending ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      Garmin Synced (
                      {existingLog.actualMiles ?? existingLog.actualMinutes ?? '✓'}
                      {existingLog.actualMiles != null
                        ? ' mi'
                        : existingLog.actualMinutes != null
                          ? ' min'
                          : ''}
                      ) &middot; Check In
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      Logged ({existingLog.actualMiles ?? existingLog.actualMinutes ?? '✓'}
                      {existingLog.actualMiles != null
                        ? ' mi'
                        : existingLog.actualMinutes != null
                          ? ' min'
                          : ''}
                      ) &middot; Edit
                    </>
                  )
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    Log Workout
                  </>
                )}
              </button>
            ) : existingLog ? (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-xl bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/40 text-xs font-bold">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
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
      <div className="lg:hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 sm:p-4 space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[var(--text-primary)] truncate">
              {isAdultMode
                ? goalRaceCountdown
                  ? `${goalRaceCountdown.event.title} · ${
                      goalRaceCountdown.weeksUntil === 0
                        ? 'Race Week!'
                        : `${goalRaceCountdown.weeksUntil} wk${goalRaceCountdown.weeksUntil === 1 ? '' : 's'} out`
                    }`
                  : season?.name ?? 'Training Plan'
                : `${season?.name ?? 'Season Schedule'} · ${phase}${
                    weeksToState != null ? ` · ${weeksToState} wks to State` : ''
                  }`}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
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
                title="Subscribe to Apple or Google Calendar"
                aria-label="Subscribe to calendar"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                <span>Sync</span>
              </button>
            )}

            {isCoach && onOpenWeekPlanner && (
              <button
                type="button"
                onClick={() => onOpenWeekPlanner(activeWeekNum)}
                className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)]"
              >
                <CalendarRange className="w-3.5 h-3.5" />
                <span>Plan</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Week + Group Compact Control Row */}
        {viewMode === 'week' && (weeks.length > 0 || !isAdultMode) && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              {weeks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeWeekIndex > 0) {
                        setSelectedWeek(weeks[activeWeekIndex - 1]);
                      }
                    }}
                    disabled={activeWeekIndex <= 0}
                    aria-label="Previous training week"
                    className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--brand-accent)] disabled:opacity-40 disabled:cursor-not-allowed transition shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <select
                    aria-label="Select training week"
                    value={activeWeekNum}
                    onChange={(e) => setSelectedWeek(Number(e.target.value))}
                    className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] tabular-nums"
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
                    className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--brand-accent)] disabled:opacity-40 disabled:cursor-not-allowed transition shrink-0"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}

              {!isAdultMode && (
                <div className="relative flex items-center shrink-0">
                  <span
                    className="w-2 h-2 rounded-full absolute left-2.5 pointer-events-none"
                    style={{
                      backgroundColor: normalizeHexColor(
                        trainingBands.find((b) => b.id === resolvedSelectedGroup)?.color,
                        '#C8A951'
                      ),
                    }}
                  />
                  <select
                    aria-label="Select training group"
                    value={resolvedSelectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value as AnyTrainingGroup)}
                    className="pl-6 pr-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] max-w-[128px] truncate"
                  >
                    {groupChoices.map((g) => (
                      <option key={g} value={g}>
                        {getBandDisplayName(g, trainingBands)}
                        {g === athlete.trainingGroup ? ' ★' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {activeWeekNum !== currentWeek && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('week');
                    setSelectedWeek(currentWeek);
                  }}
                  title={`Jump to Today (Wk ${currentWeek})`}
                  className="px-2.5 py-2 rounded-xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] text-xs font-bold text-[var(--text-primary)] shrink-0"
                >
                  Today
                </button>
              )}
            </div>

            {!isAdultMode && athleteDisciplines.length > 1 && (
              <p className="text-[11px] text-[var(--text-muted)]">
                Multi-discipline ({athleteDisciplines.map((d) => getDisciplineMeta(d).shortLabel).join(' + ')}) &mdash; switch group above to view another discipline.
              </p>
            )}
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
                      renderWorkoutDetailCard(selectedWorkout, { allowCollapse: false })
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
                    : 'space-y-2.5'
                }
              >
                {weekWorkouts.map((w) => renderWorkoutDetailCard(w, { allowCollapse: true }))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudSun,
  Dumbbell,
  Edit3,
  Flag,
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
  Season,
  TeamEvent,
  TrainingBand,
  VdotEntry,
  WeatherForecastDay,
  Workout,
  WorkoutLog,
} from '../types/domain';
import { buildAthleteMonthSummary, isCompletedLogStatus } from '../engine/athleteSchedule';
import {
  buildMonthlyPlanModel,
  parseYearMonthFromIso,
  type MonthlyCellTone,
  type MonthlyDayCell,
} from '../engine/monthlyPlan';
import { computeWorkoutSplitText } from '../engine/vdot';
import { resolveAdultWorkoutPrescription } from '../engine/adultPlanner';
import {
  isNonRunningCrossTraining,
  resolveEffectiveGroupDay,
  resolveGroupPrescription,
} from '../engine/schedule';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';

interface AthleteMonthCalendarProps {
  season: Season | null;
  workouts: Workout[];
  events: TeamEvent[];
  athlete: Athlete;
  results: RaceResult[];
  vdotTable: VdotEntry[];
  workoutLogs: WorkoutLog[];
  vdotEntry: VdotEntry;
  weatherByDate: Record<string, WeatherForecastDay>;
  todayIso: string;
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  selectedGroup: AnyTrainingGroup;
  weatherLocationLabel?: string;
  isCoach?: boolean;
  readOnly?: boolean;
  onOpenRoutine: (routineName: string, stridesOverride?: string) => void;
  onOpenLogModal: (workout: Workout, existingLog: WorkoutLog | null) => void;
  onOpenWatchExport: (workout: Workout, group: AnyTrainingGroup) => void;
  onOpenWeekInPlanner?: (weekNum: number, openDate?: string) => void;
  onJumpToWeek: (weekNum: number, dateIso: string) => void;
}

const TONE_BADGE_CLASSES: Record<MonthlyCellTone, string> = {
  meet: 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] border-[var(--brand-accent)]/50',
  quality: 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/30',
  aerobic: 'bg-[var(--blue-soft)] text-[var(--blue)] border-[var(--blue)]/30',
  off: 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)]',
  empty: 'bg-transparent text-[var(--text-muted)] border-transparent',
};

const TONE_CELL_BG: Record<MonthlyCellTone, string> = {
  meet: 'bg-[var(--gold-soft)]/30',
  quality: 'bg-[var(--rose-soft)]/20',
  aerobic: 'bg-[var(--bg-card)]',
  off: 'bg-[var(--bg-surface)]/45',
  empty: 'bg-[var(--bg-card)]/60',
};

function shortCategoryLabel(category: string): string {
  if (category === 'Easy / Base Run') return 'Easy';
  if (category === 'Long Run') return 'Long';
  if (category === 'Recovery / XT') return 'Recovery';
  if (category === 'Race / Meet') return 'Meet';
  if (category === 'Block Starts / Accel') return 'Blocks';
  if (category === 'Max Velocity / Flys') return 'MaxV';
  if (category === 'Speed Endurance') return 'Speed End';
  if (category === 'Special Endurance') return 'Spec End';
  if (category === 'Hurdle Rhythm') return 'Hurdles';
  if (category === 'Technical / Drills') return 'Tech';
  return category;
}

function formatFullWeekdayDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function AthleteMonthCalendar({
  season,
  workouts,
  events,
  athlete,
  results,
  vdotTable,
  workoutLogs,
  vdotEntry,
  weatherByDate,
  todayIso,
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
  selectedGroup,
  weatherLocationLabel = '',
  isCoach = false,
  readOnly = false,
  onOpenRoutine,
  onOpenLogModal,
  onOpenWatchExport,
  onOpenWeekInPlanner,
  onJumpToWeek,
}: AthleteMonthCalendarProps) {
  const isAdult = coachingMode === 'adult';
  const initialYm = useMemo(() => parseYearMonthFromIso(todayIso), [todayIso]);

  const [viewYear, setViewYear] = useState(initialYm.year);
  const [viewMonth0, setViewMonth0] = useState(initialYm.monthIndex0);
  const [selectedDate, setSelectedDate] = useState<string | null>(todayIso);

  const logsByDate = useMemo(() => {
    const map = new Map<string, WorkoutLog>();
    for (const log of workoutLogs) {
      if (log.athleteId === athlete.id) {
        map.set(log.logDate, log);
      }
    }
    return map;
  }, [workoutLogs, athlete.id]);

  const model = useMemo(
    () =>
      buildMonthlyPlanModel({
        year: viewYear,
        monthIndex0: viewMonth0,
        season,
        workouts,
        events,
        todayIso,
        vdotTable,
        athletes: [athlete],
        results,
        trainingBands,
        coachingMode,
        selectedBandId: selectedGroup,
        selectedAthleteId: athlete.id,
      }),
    [
      viewYear,
      viewMonth0,
      season,
      workouts,
      events,
      todayIso,
      vdotTable,
      athlete,
      results,
      trainingBands,
      coachingMode,
      selectedGroup,
    ]
  );

  const monthSummary = useMemo(
    () => buildAthleteMonthSummary(model, logsByDate),
    [model, logsByDate]
  );

  const selectedCell: MonthlyDayCell | null = useMemo(() => {
    const fallbackFirst = model.weeks[0]?.days.find((d) => d.inCurrentMonth) ?? model.weeks[0]?.days[0] ?? null;
    if (!selectedDate) return fallbackFirst;
    for (const row of model.weeks) {
      const match = row.days.find((d) => d.date === selectedDate);
      if (match) return match;
    }
    return fallbackFirst;
  }, [model.weeks, selectedDate]);

  const stepMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth0 + delta, 1, 12, 0, 0));
    setViewYear(dt.getUTCFullYear());
    setViewMonth0(dt.getUTCMonth());
    setSelectedDate(null);
  };

  const jumpToIsoMonth = (iso: string) => {
    const { year, monthIndex0 } = parseYearMonthFromIso(iso);
    setViewYear(year);
    setViewMonth0(monthIndex0);
    setSelectedDate(iso);
  };

  const firstWorkoutIso = useMemo(() => {
    const scoped = isAdult
      ? workouts.filter((w) => w.athleteId === athlete.id)
      : workouts.filter((w) => !w.athleteId && (!season || w.seasonId === season.id));
    if (scoped.length === 0) return season?.startDate ?? null;
    return [...scoped].sort((a, b) => a.workoutDate.localeCompare(b.workoutDate))[0].workoutDate;
  }, [workouts, isAdult, athlete.id, season]);

  const selectedLog = selectedCell ? logsByDate.get(selectedCell.date) ?? null : null;
  const selectedWeather = selectedCell ? weatherByDate[selectedCell.date] : undefined;
  const selectedRx = useMemo(() => {
    if (!selectedCell?.workout) return { title: '', details: '' };
    return isAdult
      ? resolveAdultWorkoutPrescription(selectedCell.workout)
      : resolveGroupPrescription(
          selectedCell.workout,
          selectedGroup,
          false,
          trainingBands
        );
  }, [selectedCell, isAdult, selectedGroup, trainingBands]);

  const selectedEffectiveDay = useMemo(() => {
    if (!selectedCell?.workout) return null;
    return resolveEffectiveGroupDay({
      workout: selectedCell.workout,
      rx: selectedRx,
      dayCategory: selectedCell.effectiveCategory ?? selectedCell.workout.workoutCategory,
    });
  }, [selectedCell, selectedRx]);

  const selectedSplit = useMemo(() => {
    if (!selectedCell?.workout || !selectedCell.effectiveCategory) return null;
    if (selectedEffectiveDay && (selectedEffectiveDay.isOff || selectedEffectiveDay.isNonRunningXt)) {
      return null;
    }
    return computeWorkoutSplitText(
      {
        ...selectedCell.workout,
        workoutCategory: selectedCell.effectiveCategory,
        primaryPaceZone:
          selectedEffectiveDay?.effectivePaceZone ?? selectedCell.workout.primaryPaceZone,
      },
      vdotEntry
    );
  }, [selectedCell, selectedEffectiveDay, vdotEntry]);

  return (
    <div className="space-y-4">
      {/* Month Toolbar + 4 KPI Tiles */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[var(--brand-accent)]" />
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => stepMonth(-1)}
                aria-label="Previous month"
                className="p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h3 className="text-base sm:text-lg font-extrabold min-w-[164px] text-center">
                {model.monthLabel}
              </h3>
              <button
                type="button"
                onClick={() => stepMonth(1)}
                aria-label="Next month"
                className="p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => jumpToIsoMonth(todayIso)}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold transition"
            >
              This Month
            </button>

            {model.plannedSessionsInMonth === 0 && firstWorkoutIso && (
              <button
                type="button"
                onClick={() => jumpToIsoMonth(firstWorkoutIso)}
                className="px-3 py-1.5 rounded-xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] text-xs font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]"
              >
                Season Start
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--blue)]" /> Aerobic
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--rose)]" /> Quality
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--brand-accent)]" /> Race / Meet
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--emerald)]" /> Logged
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Monthly Volume
            </p>
            <p className="text-lg font-extrabold tabular-nums mt-0.5 text-[var(--text-primary)]">
              {monthSummary.loggedMilesInMonth}
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                {' '}
                / {monthSummary.plannedMilesInMonth} mi
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Runs Completed
            </p>
            <p className="text-lg font-extrabold tabular-nums mt-0.5 text-[var(--emerald)]">
              {monthSummary.completedRunsInMonth}
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                {' '}
                / {monthSummary.plannedSessionsInMonth} planned
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Quality Workouts
            </p>
            <p className="text-lg font-extrabold tabular-nums mt-0.5 text-[var(--rose)]">
              {model.qualitySessionsInMonth}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {isAdult ? 'Goal Races' : 'Meets'}
            </p>
            <p className="text-lg font-extrabold tabular-nums mt-0.5 text-[var(--brand-accent)]">
              {model.meetsInMonth}
            </p>
          </div>
        </div>
      </section>

      {/* 2-Column Desktop Calendar Grid + Sticky Day Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xs overflow-hidden min-w-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse table-fixed">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <th
                      key={d}
                      className="px-2 py-2.5 text-left border-r border-[var(--border-subtle)]"
                    >
                      {d}
                    </th>
                  ))}
                  <th className="w-24 px-2.5 py-2.5 text-left">Week</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {model.weeks.map((row) => {
                  const weekLogged = monthSummary.weekLoggedByMonday[row.mondayIso];
                  return (
                    <tr key={row.mondayIso} className="align-top">
                      {row.days.map((cell) => {
                        const isSelected = selectedCell?.date === cell.date;
                        const dayLog = logsByDate.get(cell.date);
                        const isLoggedCompleted =
                          dayLog != null && isCompletedLogStatus(dayLog.completionStatus);

                        return (
                          <td
                            key={cell.date}
                            className={`p-0 border-r border-[var(--border-subtle)] ${TONE_CELL_BG[cell.tone]}`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedDate(cell.date)}
                              className={`w-full min-h-[86px] p-1.5 text-left flex flex-col justify-between gap-1 transition ${
                                !cell.inCurrentMonth ? 'opacity-45' : ''
                              } ${
                                isSelected
                                  ? 'ring-2 ring-inset ring-[var(--brand-accent)] bg-[var(--gold-soft)]/30'
                                  : 'hover:bg-[var(--bg-surface)]/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1 w-full">
                                <span
                                  className={`inline-flex items-center justify-center text-[11px] font-extrabold tabular-nums ${
                                    cell.isToday
                                      ? 'px-1.5 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)]'
                                      : 'text-[var(--text-secondary)]'
                                  }`}
                                >
                                  {cell.dayOfMonth}
                                </span>

                                <div className="flex items-center gap-1">
                                  {cell.events.length > 0 && (
                                    <Flag className="w-3 h-3 text-[var(--brand-accent)] shrink-0" />
                                  )}
                                  {isLoggedCompleted && (
                                    <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1 rounded bg-[var(--emerald-soft)] text-[var(--emerald)] tabular-nums">
                                      <CheckCircle2 className="w-2.5 h-2.5" />
                                      {dayLog.actualMiles != null ? `${dayLog.actualMiles}` : ''}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {cell.effectiveCategory ? (
                                <div className="space-y-0.5 min-w-0 w-full">
                                  <span
                                    className={`inline-block max-w-full truncate px-1.5 py-0.2 rounded border text-[9px] font-bold ${TONE_BADGE_CLASSES[cell.tone]}`}
                                  >
                                    {shortCategoryLabel(cell.effectiveCategory)}
                                  </span>
                                  {cell.prescriptionTitle && cell.effectiveCategory !== 'Off' && (
                                    <p className="text-[10px] font-semibold text-[var(--text-primary)] truncate leading-tight">
                                      {cell.prescriptionTitle}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[10px] text-[var(--text-muted)]/60">&mdash;</span>
                              )}

                              {cell.events.length > 0 && (
                                <p className="text-[9px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)] truncate w-full">
                                  {cell.events[0].title}
                                </p>
                              )}
                            </button>
                          </td>
                        );
                      })}

                      {/* Right-Edge Weekly Summary Column */}
                      <td className="p-2 bg-[var(--bg-surface)]/55">
                        <button
                          type="button"
                          onClick={() => onJumpToWeek(row.weekNum, row.days[0]?.date ?? row.mondayIso)}
                          title={`Open Week ${row.weekNum} in Week View`}
                          className="w-full text-left space-y-1 group"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-block px-1.5 py-0.5 rounded-md bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[10px] font-extrabold group-hover:ring-2 group-hover:ring-[var(--brand-accent)] transition tabular-nums">
                              Wk {row.weekNum}
                            </span>
                            {!isAdult && row.phase && (
                              <span className="text-[9px] font-bold text-[var(--text-muted)]">
                                {row.phase}
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] font-bold text-[var(--text-primary)] tabular-nums">
                            {model.isSprintFocus
                              ? row.totalMeters > 0
                                ? `${row.totalMeters.toLocaleString()}m`
                                : `${row.plannedDays}d`
                              : weekLogged && weekLogged.miles > 0
                                ? `${weekLogged.miles}/${row.totalMiles} mi`
                                : row.totalMiles > 0
                                  ? `~${row.totalMiles} mi`
                                  : `${row.plannedDays}d`}
                          </p>
                          <p className="text-[10px] text-[var(--text-muted)] tabular-nums">
                            {weekLogged?.completedCount ?? 0}/{row.plannedDays} logged
                          </p>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Sticky Selected Day Inspector */}
        {selectedCell && (
          <aside className="rounded-2xl border border-[var(--brand-accent)]/45 bg-[var(--bg-card)] p-4 sm:p-5 space-y-3.5 shadow-xs lg:sticky lg:top-6">
            <div className="space-y-1.5 border-b border-[var(--border-subtle)] pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-base font-extrabold text-[var(--text-primary)]">
                  {formatFullWeekdayDate(selectedCell.date)}
                </h4>
                {selectedCell.isToday && (
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)]">
                    Today
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)] font-bold tabular-nums">
                  Week {selectedCell.weekNum}
                </span>
                {selectedCell.effectiveCategory && (
                  <span
                    className={`px-2 py-0.5 rounded-full border font-bold ${TONE_BADGE_CLASSES[selectedCell.tone]}`}
                  >
                    {selectedCell.effectiveCategory}
                  </span>
                )}
                {selectedWeather && (
                  <span
                    title={weatherLocationLabel ? `Forecast for ${weatherLocationLabel}` : undefined}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] font-semibold"
                  >
                    <CloudSun className="w-3 h-3" />
                    {selectedWeather.tempF}°
                  </span>
                )}
              </div>
            </div>

            {selectedCell.workout && selectedCell.effectiveCategory !== 'Off' ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-[var(--bg-input)] border-l-4 border-[var(--brand-primary)] dark:border-[var(--brand-accent)] px-3.5 py-2.5 space-y-1">
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    {selectedCell.prescriptionTitle || selectedCell.effectiveCategory}
                  </p>
                  {selectedCell.prescriptionDetails && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {selectedCell.prescriptionDetails}
                    </p>
                  )}
                  {!isAdult && (
                    <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 pt-0.5">
                      <Clock className="w-3 h-3" />
                      {selectedCell.isOyo
                        ? 'On Your Own'
                        : `${selectedCell.practiceTime || 'TBD'}${selectedCell.location ? ` • ${selectedCell.location}` : ''}`}
                    </p>
                  )}
                </div>

                {selectedSplit && selectedSplit.paceDisplay !== '—' && (
                  <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/35 px-3 py-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-[var(--text-primary)]">
                      <Target className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                      {selectedSplit.zoneLabel}
                    </span>
                    <span className="text-xs font-extrabold tabular-nums text-[var(--text-primary)]">
                      {selectedSplit.paceDisplay}
                    </span>
                  </div>
                )}

                {selectedCell.hasStrides && (
                  <button
                    type="button"
                    onClick={() => onOpenRoutine('Strides', selectedCell.stridesRx)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-accent)] text-xs text-[var(--text-secondary)] transition text-left"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                      <span className="truncate">
                        <strong className="text-[var(--text-primary)]">Strides:</strong> {selectedCell.stridesRx}
                      </span>
                    </span>
                    <span className="text-[11px] font-semibold text-[var(--brand-accent)] shrink-0">
                      Guide
                    </span>
                  </button>
                )}

                {selectedCell.routines.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedCell.routines.map((rName) => (
                      <button
                        key={rName}
                        type="button"
                        onClick={() =>
                          onOpenRoutine(
                            rName,
                            rName === 'Strides' ? selectedCell.stridesRx : undefined
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-accent)] transition"
                      >
                        <Dumbbell className="w-3 h-3 text-[var(--brand-accent)]" />
                        {rName}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)] py-1">
                {selectedCell.effectiveCategory === 'Off'
                  ? 'Scheduled Rest / Off Day.'
                  : 'No workout scheduled for this date yet.'}
              </p>
            )}

            {selectedCell.events.length > 0 && (
              <div className="space-y-1">
                {selectedCell.events.map((evt) => (
                  <div
                    key={evt.id}
                    className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 px-3 py-2 text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5"
                  >
                    <Flag className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    <span className="truncate">{evt.title}</span>
                    {evt.startTime && (
                      <span className="text-[var(--text-secondary)] font-semibold shrink-0 tabular-nums">
                        • {evt.startTime}
                      </span>
                    )}
                    {evt.location && (
                      <span className="text-[var(--text-muted)] font-normal truncate">
                        @ {evt.location}
                      </span>
                    )}
                    {evt.includeParents && (
                      <span className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--emerald-soft)] text-[var(--emerald)] shrink-0">
                        Parents Invited
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {selectedLog && (
              <div className="rounded-xl border border-[var(--emerald)]/35 bg-[var(--emerald-soft)] p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between font-bold text-[var(--emerald)]">
                  <span>{selectedLog.completionStatus}</span>
                  <span className="tabular-nums">
                    {selectedLog.actualMiles != null ? `${selectedLog.actualMiles} mi` : ''}
                    {selectedLog.actualMiles != null && selectedLog.actualMinutes != null
                      ? ' • '
                      : ''}
                    {selectedLog.actualMinutes != null ? `${selectedLog.actualMinutes} min` : ''}
                    {selectedLog.rpe != null ? ` • RPE ${selectedLog.rpe}/10` : ''}
                  </span>
                </div>
                {selectedLog.notes && (
                  <p className="text-[var(--text-secondary)] italic">{selectedLog.notes}</p>
                )}
                {selectedLog.coachFeedback && (
                  <p className="text-[var(--text-primary)] pt-0.5">
                    <strong className="text-[var(--brand-accent)]">Coach:</strong>{' '}
                    {selectedLog.coachFeedback}
                  </p>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap gap-2">
              {!readOnly && selectedCell.workout && (
                <button
                  type="button"
                  onClick={() => onOpenLogModal(selectedCell.workout!, selectedLog)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
                    selectedLog
                      ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/40'
                      : 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                  }`}
                >
                  {selectedLog ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Edit Log
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                      Log Workout
                    </>
                  )}
                </button>
              )}

              {!readOnly &&
                selectedCell.workout &&
                selectedCell.effectiveCategory !== 'Off' &&
                !isNonRunningCrossTraining(selectedRx, selectedCell.effectiveCategory) && (
                <button
                  type="button"
                  onClick={() => onOpenWatchExport(selectedCell.workout!, selectedGroup)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
                >
                  <Watch className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Watch
                </button>
              )}

              <button
                type="button"
                onClick={() => onJumpToWeek(selectedCell.weekNum, selectedCell.date)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-accent)] text-xs font-bold transition"
              >
                <CalendarRange className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Open Week {selectedCell.weekNum} View
              </button>

              {isCoach && onOpenWeekInPlanner && (
                <button
                  type="button"
                  onClick={() => onOpenWeekInPlanner(selectedCell.weekNum, selectedCell.date)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)] text-xs font-bold"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Edit in Coach Planner
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

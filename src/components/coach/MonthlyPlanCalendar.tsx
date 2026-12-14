import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  MapPin,
} from 'lucide-react';
import type {
  AnyTrainingGroup,
  Athlete,
  CoachingMode,
  DisciplineId,
  RaceResult,
  Season,
  TeamEvent,
  TrainingBand,
  VdotEntry,
  Workout,
} from '../../types/domain';
import {
  buildMonthlyPlanModel,
  parseYearMonthFromIso,
  type MonthlyBandSummary,
  type MonthlyCellTone,
  type MonthlyDayCell,
} from '../../engine/monthlyPlan';
import { getBandDisplayName, getBandPillProps } from '../../lib/groupColors';
import {
  DISCIPLINE_DISPLAY_ORDER,
  getBandDiscipline,
  getDisciplineMeta,
} from '../../lib/disciplines';
import { DEFAULT_TRAINING_BANDS, normalizeHexColor } from '../../lib/teamSettings';
import { TrainingBandOptions } from '../TrainingBandOptions';

interface MonthlyPlanCalendarProps {
  season: Season | null;
  workouts: Workout[];
  events: TeamEvent[];
  athletes: Athlete[];
  results: RaceResult[];
  vdotTable: VdotEntry[];
  todayIso: string;
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  onOpenCalendarSubscribe?: (initialOnly?: 'all' | 'events', initialChoice?: string) => void;
  onOpenWeekInPlanner: (weekNum: number, openDate?: string) => void;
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
  quality: 'bg-[var(--rose-soft)]/25',
  aerobic: 'bg-[var(--bg-card)]',
  off: 'bg-[var(--bg-surface)]/45',
  empty: 'bg-[var(--bg-card)]/60',
};

function shortCategoryLabel(category: string): string {
  if (category === 'Easy / Base Run') return 'Easy';
  if (category === 'Long Run') return 'Long';
  if (category === 'Recovery / XT') return 'Recovery';
  if (category === 'Race / Meet') return 'Meet';
  if (category === 'Block Starts / Accel') return 'Blocks/Accel';
  if (category === 'Max Velocity / Flys') return 'MaxV/Flys';
  if (category === 'Speed Endurance') return 'Speed End';
  if (category === 'Special Endurance') return 'Spec End';
  if (category === 'Hurdle Rhythm') return 'Hurdles';
  if (category === 'Technical / Drills') return 'Tech';
  return category;
}

function compactBandSummaryLabel(bs: MonthlyBandSummary, dayCategory: string): string {
  if (bs.isOff || bs.category === 'Off') return 'Off';
  const rawTitle = (bs.title || bs.category).trim();
  const concise = rawTitle
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:minutes|min)\s+(?:Easy Run|Long Run|Run)\b/i, '$1m')
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:minutes|min)\b/i, '$1m')
    .replace(/\bCross[- ]Training\b/i, 'XT')
    .replace(/\bRecovery\b/i, 'Rec');
  if (bs.isOverride && bs.category !== dayCategory) {
    return `${shortCategoryLabel(bs.category)}: ${concise}`;
  }
  return concise;
}

function formatFullWeekdayDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function MonthlyPlanCalendar({
  season,
  workouts,
  events,
  athletes,
  results,
  vdotTable,
  todayIso,
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
  onOpenCalendarSubscribe,
  onOpenWeekInPlanner,
}: MonthlyPlanCalendarProps) {
  const isAdult = coachingMode === 'adult';
  const initialYm = useMemo(() => parseYearMonthFromIso(todayIso), [todayIso]);

  const summaryDisciplines = useMemo(() => {
    if (isAdult) return [];
    const ordered: DisciplineId[] = [
      'distance',
      ...DISCIPLINE_DISPLAY_ORDER.filter((d) => d !== 'distance'),
    ];
    return ordered
      .map((discId) => ({
        id: discId,
        label: getDisciplineMeta(discId).label,
        bands: trainingBands.filter((b) => getBandDiscipline(b) === discId),
      }))
      .filter((entry) => entry.bands.length >= 2);
  }, [isAdult, trainingBands]);

  const [viewYear, setViewYear] = useState(initialYm.year);
  const [viewMonth0, setViewMonth0] = useState(initialYm.monthIndex0);
  const [selectedLens, setSelectedLens] = useState<string>(() => {
    if (!isAdult && summaryDisciplines.length > 0) {
      return `discipline:${summaryDisciplines[0].id}`;
    }
    return trainingBands[0]?.id ?? 'Blue';
  });
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    () => athletes[0]?.id ?? ''
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(todayIso);

  const selectedDisciplineSummary: DisciplineId | null = useMemo(() => {
    if (isAdult || !selectedLens.startsWith('discipline:')) return null;
    const discId = selectedLens.slice('discipline:'.length) as DisciplineId;
    return summaryDisciplines.some((d) => d.id === discId) ? discId : null;
  }, [isAdult, selectedLens, summaryDisciplines]);

  const selectedBandId = useMemo<AnyTrainingGroup>(() => {
    if (selectedDisciplineSummary) {
      const firstBand = summaryDisciplines.find((d) => d.id === selectedDisciplineSummary)?.bands[0];
      if (firstBand) return firstBand.id as AnyTrainingGroup;
    }
    if (trainingBands.some((b) => b.id === selectedLens)) {
      return selectedLens as AnyTrainingGroup;
    }
    return (trainingBands[0]?.id ?? 'Blue') as AnyTrainingGroup;
  }, [selectedDisciplineSummary, summaryDisciplines, trainingBands, selectedLens]);

  // Sync lens selection when Coach Discipline Scope changes available bands
  useEffect(() => {
    if (isAdult) return;
    if (selectedLens.startsWith('discipline:')) {
      const discId = selectedLens.slice('discipline:'.length);
      if (!summaryDisciplines.some((d) => d.id === discId)) {
        if (summaryDisciplines.length > 0) {
          setSelectedLens(`discipline:${summaryDisciplines[0].id}`);
        } else if (trainingBands[0]) {
          setSelectedLens(trainingBands[0].id);
        }
      }
    } else if (trainingBands.length > 0 && !trainingBands.some((b) => b.id === selectedLens)) {
      if (summaryDisciplines.length > 0) {
        setSelectedLens(`discipline:${summaryDisciplines[0].id}`);
      } else {
        setSelectedLens(trainingBands[0].id);
      }
    }
  }, [isAdult, trainingBands, summaryDisciplines, selectedLens]);

  useEffect(() => {
    if (isAdult && athletes.length > 0 && !athletes.some((a) => a.id === selectedAthleteId)) {
      setSelectedAthleteId(athletes[0].id);
    }
  }, [isAdult, athletes, selectedAthleteId]);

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
        athletes,
        results,
        trainingBands,
        coachingMode,
        selectedBandId,
        selectedDisciplineSummary,
        selectedAthleteId,
      }),
    [
      viewYear,
      viewMonth0,
      season,
      workouts,
      events,
      todayIso,
      vdotTable,
      athletes,
      results,
      trainingBands,
      coachingMode,
      selectedBandId,
      selectedDisciplineSummary,
      selectedAthleteId,
    ]
  );

  const selectedCell: MonthlyDayCell | null = useMemo(() => {
    if (!selectedDate) return null;
    for (const row of model.weeks) {
      const match = row.days.find((d) => d.date === selectedDate);
      if (match) return match;
    }
    return null;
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
      ? workouts.filter((w) => w.athleteId === selectedAthleteId)
      : workouts.filter((w) => !w.athleteId && (!season || w.seasonId === season.id));
    if (scoped.length === 0) return season?.startDate ?? null;
    return [...scoped].sort((a, b) => a.workoutDate.localeCompare(b.workoutDate))[0].workoutDate;
  }, [workouts, isAdult, selectedAthleteId, season]);

  const activeBandPill = getBandPillProps(selectedBandId, trainingBands);
  const activeSummaryMeta = selectedDisciplineSummary
    ? summaryDisciplines.find((d) => d.id === selectedDisciplineSummary) ?? null
    : null;

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[var(--brand-accent)]" />
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => stepMonth(-1)}
                aria-label="Previous month"
                className="p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h2 className="text-base font-extrabold min-w-[148px] text-center">
                {model.monthLabel}
              </h2>
              <button
                type="button"
                onClick={() => stepMonth(1)}
                aria-label="Next month"
                className="p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => jumpToIsoMonth(todayIso)}
              className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold"
            >
              Today
            </button>

            {model.plannedSessionsInMonth === 0 && firstWorkoutIso && (
              <button
                type="button"
                onClick={() => jumpToIsoMonth(firstWorkoutIso)}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] text-xs font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]"
              >
                Season Start
              </button>
            )}
          </div>

          {/* Band / Athlete Lens Selector */}
          <div className="flex items-center gap-2">
            {isAdult ? (
              athletes.length > 0 && (
                <select
                  aria-label="Select athlete for monthly calendar"
                  value={selectedAthleteId}
                  onChange={(e) => setSelectedAthleteId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold"
                >
                  {athletes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName}
                    </option>
                  ))}
                </select>
              )
            ) : (
              <div className="flex items-center gap-1.5">
                {activeSummaryMeta ? (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)] text-[10px] font-extrabold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                    <span className="inline-flex items-center -space-x-0.5">
                      {activeSummaryMeta.bands.map((b) => (
                        <span
                          key={b.id}
                          className="w-2 h-2 rounded-full ring-1 ring-white/80 dark:ring-black/40"
                          style={{ backgroundColor: normalizeHexColor(b.color, '#2563EB') }}
                        />
                      ))}
                    </span>
                    <span>
                      {activeSummaryMeta.label} ({activeSummaryMeta.bands.length})
                    </span>
                  </span>
                ) : (
                  <span
                    style={activeBandPill.style}
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${activeBandPill.className}`}
                  >
                    {getBandDisplayName(selectedBandId, trainingBands)}
                  </span>
                )}
                <select
                  aria-label="Select discipline summary or training group for monthly calendar"
                  value={selectedDisciplineSummary ? `discipline:${selectedDisciplineSummary}` : selectedBandId}
                  onChange={(e) => setSelectedLens(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold"
                >
                  {summaryDisciplines.length > 0 && (
                    <optgroup label="All Groups by Discipline">
                      {summaryDisciplines.map((disc) => (
                        <option key={disc.id} value={`discipline:${disc.id}`}>
                          All {disc.label} Groups ({disc.bands.map((b) => b.name).join(', ')})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <TrainingBandOptions trainingBands={trainingBands} />
                </select>
              </div>
            )}

            {onOpenCalendarSubscribe && (
              <button
                type="button"
                onClick={() =>
                  onOpenCalendarSubscribe(
                    'all',
                    selectedDisciplineSummary
                      ? `coach-discipline:${selectedDisciplineSummary}`
                      : !isAdult
                        ? `group:${selectedBandId}`
                        : undefined
                  )
                }
                title="Subscribe in Apple Calendar or Google Calendar"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Subscribe
              </button>
            )}
          </div>
        </div>

        {/* Compact 4-Stat Month Strip + Color Key */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] font-semibold tabular-nums">
              {model.plannedSessionsInMonth} planned
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[var(--rose-soft)] text-[var(--rose)] font-bold tabular-nums">
              {model.qualitySessionsInMonth} quality / speed
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold tabular-nums">
              {model.meetsInMonth} {model.meetsInMonth === 1 ? 'meet' : 'meets'}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[var(--blue-soft)] text-[var(--blue)] font-bold tabular-nums">
              {model.isSprintFocus
                ? `${model.totalMonthMeters.toLocaleString()}m est.`
                : `~${model.totalMonthMiles} mi est.`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[var(--blue)]" /> Aerobic / Easy
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[var(--rose)]" /> Quality / Speed
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[var(--brand-accent)]" /> Meet
            </span>
          </div>
        </div>
      </section>

      {/* Compact Mon-Sun Calendar Grid */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse table-fixed">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <th className="w-20 px-2 py-2 text-left border-r border-[var(--border-subtle)]">
                  Week
                </th>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <th
                    key={d}
                    className="px-2 py-2 text-left border-r last:border-r-0 border-[var(--border-subtle)]"
                  >
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {model.weeks.map((row) => (
                <tr key={row.mondayIso} className="align-top">
                  {/* Week Summary Gutter */}
                  <td className="p-2 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/55">
                    <button
                      type="button"
                      onClick={() => onOpenWeekInPlanner(row.weekNum)}
                      title={`Open Week ${row.weekNum} in Weekly Planner`}
                      className="w-full text-left space-y-1 group"
                    >
                      <span className="inline-block px-2 py-0.5 rounded-md bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[10px] font-extrabold group-hover:ring-2 group-hover:ring-[var(--brand-accent)] transition">
                        Wk {row.weekNum}
                      </span>
                      <p className="text-[10px] font-semibold text-[var(--text-muted)]">
                        {row.phase}
                      </p>
                      <p className="text-[11px] font-bold text-[var(--text-primary)] tabular-nums">
                        {model.isSprintFocus
                          ? row.totalMeters > 0
                            ? `${row.totalMeters.toLocaleString()}m`
                            : `${row.plannedDays}d`
                          : row.totalMiles > 0
                            ? `~${row.totalMiles} mi`
                            : `${row.plannedDays}d`}
                      </p>
                    </button>
                  </td>

                  {/* 7 Mon-Sun Cells */}
                  {row.days.map((cell) => {
                    const isSelected = selectedDate === cell.date;
                    return (
                      <td
                        key={cell.date}
                        className={`p-0 border-r last:border-r-0 border-[var(--border-subtle)] ${TONE_CELL_BG[cell.tone]}`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedDate(cell.date)}
                          onDoubleClick={() => onOpenWeekInPlanner(cell.weekNum, cell.date)}
                          className={`w-full ${
                            cell.bandSummaries && cell.bandSummaries.length > 0
                              ? 'min-h-[98px]'
                              : 'min-h-[78px]'
                          } p-1.5 text-left flex flex-col justify-between gap-1 transition ${
                            !cell.inCurrentMonth ? 'opacity-45' : ''
                          } ${
                            isSelected
                              ? 'ring-2 ring-inset ring-[var(--brand-accent)] bg-[var(--gold-soft)]/25'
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

                            <div className="flex items-center gap-0.5">
                              {cell.isOyo && cell.effectiveCategory !== 'Off' && (
                                <span className="text-[8px] font-bold uppercase px-1 rounded bg-[var(--amber-soft)] text-[var(--amber)]">
                                  OYO
                                </span>
                              )}
                              {cell.events.length > 0 && (
                                <Flag className="w-3 h-3 text-[var(--brand-accent)] shrink-0" />
                              )}
                            </div>
                          </div>

                          {cell.bandSummaries && cell.bandSummaries.length > 0 ? (
                            <div className="space-y-0.5 min-w-0 w-full">
                              {cell.effectiveCategory && (
                                <span
                                  className={`inline-block max-w-full truncate px-1.5 py-0.2 rounded border text-[9px] font-bold ${TONE_BADGE_CLASSES[cell.tone]}`}
                                >
                                  {shortCategoryLabel(cell.effectiveCategory)}
                                </span>
                              )}
                              {cell.effectiveCategory !== 'Off' && (
                                <div className="space-y-0.5 pt-0.5">
                                  {cell.bandSummaries.map((bs) => (
                                    <div
                                      key={bs.bandId}
                                      className="flex items-center gap-1 min-w-0 text-[9px] leading-tight"
                                    >
                                      <span
                                        className="w-1.5 h-1.5 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: normalizeHexColor(bs.color, '#2563EB'),
                                        }}
                                      />
                                      <span className="font-bold text-[var(--text-secondary)] shrink-0">
                                        {bs.bandName}:
                                      </span>
                                      <span
                                        className={`truncate ${
                                          bs.isOff
                                            ? 'text-[var(--text-muted)] italic'
                                            : bs.isOverride
                                              ? 'font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]'
                                              : 'font-medium text-[var(--text-primary)]'
                                        }`}
                                      >
                                        {compactBandSummaryLabel(
                                          bs,
                                          cell.effectiveCategory ?? ''
                                        )}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : cell.effectiveCategory ? (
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Selected Day Quick-Peek Drawer */}
      {selectedCell && (
        <section className="rounded-2xl border border-[var(--brand-accent)]/40 bg-[var(--bg-card)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold">
                {formatFullWeekdayDate(selectedCell.date)}
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                Week {selectedCell.weekNum}
              </span>
              {selectedCell.effectiveCategory && (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${TONE_BADGE_CLASSES[selectedCell.tone]}`}
                >
                  {selectedCell.effectiveCategory}
                </span>
              )}
              {selectedCell.workout && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                  <Clock className="w-3 h-3" />
                  {selectedCell.isOyo ? 'On Your Own' : selectedCell.practiceTime || 'TBD'}
                  {!selectedCell.isOyo && selectedCell.location && (
                    <>
                      {' '}
                      • <MapPin className="w-3 h-3 inline" /> {selectedCell.location}
                    </>
                  )}
                </span>
              )}
            </div>

            {selectedCell.workout ? (
              selectedCell.bandSummaries && selectedCell.bandSummaries.length > 0 ? (
                <div className="space-y-2 w-full">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {selectedCell.bandSummaries.map((bs) => {
                      const pill = getBandPillProps(bs.bandId, trainingBands);
                      return (
                        <div
                          key={bs.bandId}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/75 p-2.5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              style={pill.style}
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${pill.className}`}
                            >
                              {bs.bandName}
                            </span>
                            <span className="text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
                              {bs.isOverride ? `${bs.category} • ` : ''}
                              {bs.isOff
                                ? 'Off'
                                : model.isSprintFocus
                                  ? bs.estMeters > 0
                                    ? `${bs.estMeters.toLocaleString()}m`
                                    : ''
                                  : bs.estMiles > 0
                                    ? `~${bs.estMiles} mi`
                                    : bs.estMinutes > 0
                                      ? `${bs.estMinutes} min`
                                      : ''}
                            </span>
                          </div>
                          <p className="text-xs font-bold text-[var(--text-primary)] leading-snug">
                            {bs.title}
                          </p>
                          {bs.details && bs.details !== bs.title && (
                            <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                              {bs.details}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {(selectedCell.hasStrides || selectedCell.routines.length > 0) && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {selectedCell.hasStrides && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                          Strides: {selectedCell.stridesRx}
                        </span>
                      )}
                      {selectedCell.routines.map((r) => (
                        <span
                          key={r}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    {selectedCell.prescriptionTitle || selectedCell.effectiveCategory}
                    {model.isSprintFocus
                      ? selectedCell.estMeters > 0
                        ? ` (${selectedCell.estMeters.toLocaleString()}m)`
                        : ''
                      : selectedCell.estMiles > 0
                        ? ` (~${selectedCell.estMiles} mi)`
                        : ''}
                  </p>
                  {selectedCell.prescriptionDetails && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {selectedCell.prescriptionDetails}
                    </p>
                  )}
                  {(selectedCell.hasStrides || selectedCell.routines.length > 0) && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {selectedCell.hasStrides && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                          Strides: {selectedCell.stridesRx}
                        </span>
                      )}
                      {selectedCell.routines.map((r) => (
                        <span
                          key={r}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                No workout saved for this day yet.
              </p>
            )}

            {selectedCell.events.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {selectedCell.events.map((evt) => (
                  <span
                    key={evt.id}
                    className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]"
                  >
                    <Flag className="w-3 h-3" />
                    {evt.title}
                    {evt.startTime ? ` • ${evt.startTime}` : ''}
                    {evt.location ? ` @ ${evt.location}` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenWeekInPlanner(selectedCell.weekNum, selectedCell.date)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold hover:opacity-95 transition"
            >
              <span>Edit Day in Weekly Planner</span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

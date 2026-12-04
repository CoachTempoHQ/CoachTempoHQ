import { useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  CloudSun,
  Dumbbell,
  Edit3,
  MapPin,
  Plus,
  Target,
  Watch,
  Zap,
} from 'lucide-react';
import type {
  AnyTrainingGroup,
  Athlete,
  Routine,
  Season,
  VdotEntry,
  WeatherForecastDay,
  Workout,
  WorkoutLog,
} from '../types/domain';
import {
  POSTSEASON_GROUPS,
  TRAINING_GROUPS,
  computeSeasonPhase,
  getAutoStridesForWeek,
  resolveGroupPrescription,
} from '../engine/schedule';
import { computeWorkoutSplitText } from '../engine/vdot';
import { getGroupPillClasses, getGroupToggleClasses } from '../lib/groupColors';

interface ScheduleViewProps {
  season: Season | null;
  athlete: Athlete;
  workouts: Workout[];
  workoutLogs: WorkoutLog[];
  routines: Routine[];
  vdotEntry: VdotEntry;
  weatherByDate: Record<string, WeatherForecastDay>;
  todayIso: string;
  isCoach?: boolean;
  onAddWorkout?: () => void;
  onEditWorkout?: (workout: Workout) => void;
  onOpenWeekPlanner?: (weekNum: number) => void;
  onOpenRoutine: (routineName: string, stridesOverride?: string) => void;
  onOpenLogModal: (workout: Workout, existingLog: WorkoutLog | null) => void;
  onOpenWatchExport: (workout: Workout, group: AnyTrainingGroup) => void;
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
  vdotEntry,
  weatherByDate,
  todayIso,
  isCoach = false,
  onAddWorkout,
  onEditWorkout,
  onOpenWeekPlanner,
  onOpenRoutine,
  onOpenLogModal,
  onOpenWatchExport,
}: ScheduleViewProps) {
  const weeks = useMemo(() => {
    const set = new Set<number>();
    for (const w of workouts) set.add(w.weekNum);
    return Array.from(set).sort((a, b) => a - b);
  }, [workouts]);

  const currentWeek = useMemo(() => {
    const exactToday = workouts.find((w) => w.workoutDate === todayIso);
    if (exactToday) return exactToday.weekNum;
    const upcoming = workouts.find((w) => w.workoutDate >= todayIso);
    if (upcoming) return upcoming.weekNum;
    return weeks[0] ?? 1;
  }, [workouts, todayIso, weeks]);

  const [selectedWeek, setSelectedWeek] = useState<number>(currentWeek);
  const [selectedGroup, setSelectedGroup] = useState<AnyTrainingGroup>(athlete.trainingGroup);

  const activeWeekNum = weeks.includes(selectedWeek) ? selectedWeek : currentWeek;
  const weekWorkouts = useMemo(
    () =>
      workouts
        .filter((w) => w.weekNum === activeWeekNum)
        .sort((a, b) => a.workoutDate.localeCompare(b.workoutDate)),
    [workouts, activeWeekNum]
  );

  const sampleDate = weekWorkouts[0]?.workoutDate ?? todayIso;
  const { phase, weeksToState } = computeSeasonPhase(sampleDate, season);
  const isCompPhase = phase === 'Competition' || phase === 'Postseason';

  const groupChoices: AnyTrainingGroup[] = isCompPhase
    ? [...POSTSEASON_GROUPS, ...TRAINING_GROUPS]
    : [...TRAINING_GROUPS];

  const logsByDate = useMemo(() => {
    const map = new Map<string, WorkoutLog>();
    for (const log of workoutLogs) {
      if (log.athleteId === athlete.id) {
        map.set(log.logDate, log);
      }
    }
    return map;
  }, [workoutLogs, athlete.id]);

  return (
    <div className="space-y-4">
      {/* Season & Week Selector Header */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#0B1D3A] text-[#C8A951]">
                {season?.name ?? 'Season Schedule'}
              </span>
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                {phase}
                {weeksToState != null ? ` • ${weeksToState} wks to State` : ''}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isCoach && onOpenWeekPlanner && (
              <button
                type="button"
                onClick={() => onOpenWeekPlanner(activeWeekNum)}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-[#C8A951] text-[#0B1D3A]"
              >
                <CalendarRange className="w-3.5 h-3.5" />
                Plan Week
              </button>
            )}

            {isCoach && onAddWorkout && (
              <button
                type="button"
                onClick={onAddWorkout}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-[#0B1D3A] text-white"
              >
                <Plus className="w-3.5 h-3.5 text-[#C8A951]" />
                Add Workout
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedWeek(currentWeek)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[#C8A951]"
            >
              <CalendarDays className="w-3.5 h-3.5 text-[#C8A951]" />
              Jump to Today (Wk {currentWeek})
            </button>
          </div>
        </div>

        {/* Week pills */}
        {weeks.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {weeks.map((wk) => (
              <button
                key={wk}
                type="button"
                onClick={() => setSelectedWeek(wk)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold tabular-nums transition ${
                  wk === activeWeekNum
                    ? 'bg-[#0B1D3A] text-white shadow-xs'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Week {wk}
              </button>
            ))}
          </div>
        )}

        {/* Group selector bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-[var(--border-subtle)]">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mr-1 shrink-0">
            Group:
          </span>
          {groupChoices.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setSelectedGroup(g)}
              className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border transition ${getGroupToggleClasses(
                g,
                selectedGroup === g
              )}`}
            >
              {g}
              {g === athlete.trainingGroup ? ' ★' : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Daily Workout Cards */}
      {weekWorkouts.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
          No workouts scheduled for this week yet.
        </div>
      ) : (
        <div className="space-y-3">
          {weekWorkouts.map((w) => {
            const { weekday, md } = formatShortDateHeader(w.workoutDate);
            const isToday = w.workoutDate === todayIso;
            const rx = resolveGroupPrescription(w, selectedGroup, isCompPhase);
            const split = computeWorkoutSplitText(w, vdotEntry);
            const strides = w.stridesRx || getAutoStridesForWeek(w.weekNum, w.workoutCategory);
            const weather = weatherByDate[w.workoutDate];
            const existingLog = logsByDate.get(w.workoutDate) ?? null;

            return (
              <article
                key={w.id}
                className={`rounded-2xl border bg-[var(--bg-card)] p-4 sm:p-5 space-y-3 shadow-xs transition ${
                  isToday
                    ? 'border-[#C8A951] ring-2 ring-[#C8A951]/25'
                    : 'border-[var(--border-subtle)]'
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
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#C8A951] text-[#0B1D3A]">
                          Today
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold ${
                          w.isOyo
                            ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <MapPin className="w-3 h-3" />
                        {w.isOyo ? 'On Your Own' : `${w.practiceTime || 'TBD'} • ${w.location || 'Track'}`}
                      </span>

                      {weather && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)] font-medium">
                          <CloudSun className="w-3 h-3" />
                          {weather.tempF}° {weather.summary}
                        </span>
                      )}
                    </div>
                  </div>

                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[var(--navy-soft)] text-[var(--text-primary)]">
                    {w.workoutCategory}
                  </span>
                </div>

                {/* Group Prescription Box */}
                {w.workoutCategory !== 'Off' && (
                  <div className="rounded-xl bg-[var(--bg-input)] border-l-4 border-[#0B1D3A] dark:border-[#C8A951] px-4 py-3">
                    <p className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                      {rx.title || w.workoutCategory}
                    </p>
                    {rx.details && (
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
                        {rx.details}
                      </p>
                    )}
                    {w.coachNotes && (
                      <p className="text-xs text-[var(--text-muted)] mt-1 italic">{w.coachNotes}</p>
                    )}
                  </div>
                )}

                {/* Smart Pace Split Banner */}
                {w.workoutCategory !== 'Off' && w.workoutCategory !== 'Recovery / XT' && (
                  <div className="rounded-xl bg-[var(--gold-soft)] border border-[#C8A951]/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)]">
                      <Target className="w-3.5 h-3.5 text-[#B8922E]" />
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

                {/* Strides + Routines */}
                {(strides || w.routines.length > 0) && (
                  <div className="space-y-2">
                    {strides && (
                      <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <Zap className="w-3.5 h-3.5 text-[#C8A951] shrink-0" />
                        <span>
                          <strong className="uppercase tracking-wide text-[11px] text-[var(--text-primary)]">
                            Strides:
                          </strong>{' '}
                          {strides}
                        </span>
                      </div>
                    )}

                    {w.routines.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {w.routines.map((rName) => (
                          <button
                            key={rName}
                            type="button"
                            onClick={() => onOpenRoutine(rName, rName === 'Strides' ? strides : undefined)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[#C8A951] transition"
                          >
                            <Dumbbell className="w-3 h-3 text-[#C8A951]" />
                            {rName} Checklist
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Card Footer: Group Badge + Watch + Log CTA */}
                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full border ${getGroupPillClasses(
                      selectedGroup
                    )}`}
                  >
                    {selectedGroup} Group
                  </span>

                  <div className="flex items-center gap-2">
                    {isCoach && onEditWorkout && (
                      <button
                        type="button"
                        onClick={() => onEditWorkout(w)}
                        aria-label={`Edit ${w.workoutDate} workout`}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[#C8A951] text-xs font-semibold"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-[#C8A951]" />
                        <span className="hidden sm:inline">Edit</span>
                      </button>
                    )}

                    {w.workoutCategory !== 'Off' && (
                      <button
                        type="button"
                        onClick={() => onOpenWatchExport(w, selectedGroup)}
                        aria-label={`Export ${w.workoutDate} workout to watch`}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[#C8A951] text-xs font-semibold"
                      >
                        <Watch className="w-3.5 h-3.5 text-[#C8A951]" />
                        <span className="hidden sm:inline">Watch</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenLogModal(w, existingLog)}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
                        existingLog
                          ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/40'
                          : 'bg-[#0B1D3A] text-white hover:opacity-95'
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
                        <Plus className="w-3.5 h-3.5 text-[#C8A951]" />
                        Log Workout
                      </>
                    )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

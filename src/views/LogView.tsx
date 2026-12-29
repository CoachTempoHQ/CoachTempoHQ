import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Clock, Edit3, Flame, Footprints, Plus, Search, Watch, Zap } from 'lucide-react';
import type { Athlete, CoachingMode, TrainingBand, WorkoutLog } from '../types/domain';
import { formatSeconds } from '../engine/vdot';
import { getAthleteDisciplines } from '../lib/disciplines';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';

interface LogViewProps {
  athlete: Athlete;
  workoutLogs: WorkoutLog[];
  todayIso: string;
  coachingMode?: CoachingMode;
  trainingBands?: TrainingBand[];
  readOnly?: boolean;
  onLogAdHoc: () => void;
  onEditLog: (log: WorkoutLog) => void;
}

export function LogView({
  athlete,
  workoutLogs,
  todayIso,
  coachingMode = 'high_school',
  trainingBands = DEFAULT_TRAINING_BANDS,
  readOnly = false,
  onLogAdHoc,
  onEditLog,
}: LogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [logFilter, setLogFilter] = useState<'all' | 'coach_notes' | 'injuries'>('all');

  const isAdult = coachingMode === 'adult';
  const athleteDisciplines = useMemo(
    () => getAthleteDisciplines(athlete, trainingBands),
    [athlete, trainingBands]
  );
  const isSprintPrimary =
    !isAdult &&
    !athleteDisciplines.includes('distance') &&
    !athleteDisciplines.includes('mid_distance');
  const formatStatus = (status: string) =>
    isAdult && status === 'OYO Completed' ? 'Completed' : status;
  const formatInjury = (flag: string) =>
    isAdult && flag === 'Pain - Need Trainer' ? 'Pain / Injured' : flag;
  const myLogs = useMemo(
    () =>
      workoutLogs
        .filter((l) => l.athleteId === athlete.id)
        .sort((a, b) => b.logDate.localeCompare(a.logDate)),
    [workoutLogs, athlete.id]
  );

  const summary = useMemo(() => {
    const today = new Date(`${todayIso}T12:00:00`);
    const sevenDaysAgo = new Date(today);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    const sevenDaysIso = sevenDaysAgo.toISOString().slice(0, 10);

    const thirtyDaysAgo = new Date(today);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);
    const thirtyDaysIso = thirtyDaysAgo.toISOString().slice(0, 10);

    let weekMiles = 0;
    let weekMins = 0;
    let weekMeters = 0;
    let weekHiMeters = 0;
    let monthMiles = 0;
    let monthMeters = 0;
    let completedCount = 0;

    for (const log of myLogs) {
      if (log.logDate >= sevenDaysIso && log.logDate <= todayIso) {
        weekMiles += log.actualMiles ?? 0;
        weekMins += log.actualMinutes ?? 0;
        weekMeters += log.actualMeters ?? 0;
        weekHiMeters += log.highIntensityMeters ?? 0;
      }
      if (log.logDate >= thirtyDaysIso && log.logDate <= todayIso) {
        monthMiles += log.actualMiles ?? 0;
        monthMeters += log.actualMeters ?? 0;
      }
      if (
        log.completionStatus === 'Completed' ||
        log.completionStatus === 'OYO Completed' ||
        log.completionStatus === 'Modified'
      ) {
        completedCount++;
      }
    }

    return {
      rollingMiles: Math.round(weekMiles * 10) / 10,
      rollingMins: Math.round(weekMins),
      rollingMeters: Math.round(weekMeters),
      rollingHiMeters: Math.round(weekHiMeters),
      thirtyDayMiles: Math.round(monthMiles * 10) / 10,
      thirtyDayMeters: Math.round(monthMeters),
      totalLoggedRuns: completedCount,
    };
  }, [myLogs, todayIso]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return myLogs.filter((log) => {
      if (logFilter === 'coach_notes' && !log.coachFeedback?.trim()) return false;
      if (logFilter === 'injuries' && log.injuryFlag === 'None') return false;
      if (q) {
        const hay = `${log.logDate} ${log.notes} ${log.coachFeedback ?? ''} ${log.injuryBodyParts.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [myLogs, searchQuery, logFilter]);

  const showSprintCards =
    !isAdult && (isSprintPrimary || (summary.rollingMeters > 0 && summary.rollingMiles === 0));

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Desktop Workspace Header */}
      <div className="hidden lg:flex items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Training Log
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            {isAdult
              ? 'Review completed runs, paces, RPE, coach notes, and log extra runs.'
              : 'Review logged workouts, soreness flags, coach feedback, and OYO sessions.'}
          </p>
        </div>

        {!readOnly ? (
          <button
            type="button"
            onClick={onLogAdHoc}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            {isAdult ? 'Log Ad-Hoc Run' : showSprintCards ? 'Log Workout / OYO' : 'Log Ad-Hoc / OYO Run'}
          </button>
        ) : (
          <span className="px-2.5 py-1 rounded-full bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)]">
            Parent View-Only
          </span>
        )}
      </div>

      {/* Weekly & Rolling Summary */}
      <div className="grid grid-cols-3 lg:grid-cols-4 gap-2.5 lg:gap-3.5">
        {showSprintCards ? (
          <>
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 lg:p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                7-Day Meters
              </p>
              <p className="text-2xl font-black tabular-nums mt-1">
                {summary.rollingMeters.toLocaleString()}m
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 lg:p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-[var(--rose)]" />
                &ge;90% HI
              </p>
              <p className="text-2xl font-black tabular-nums mt-1">
                {summary.rollingHiMeters.toLocaleString()}m
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 lg:p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                <Footprints className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                7-Day Miles
              </p>
              <p className="text-2xl font-black tabular-nums mt-1">{summary.rollingMiles}</p>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 lg:p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[var(--blue)]" />
                7-Day Mins
              </p>
              <p className="text-2xl font-black tabular-nums mt-1">{summary.rollingMins}</p>
            </div>
          </>
        )}

        <div className="hidden lg:block rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
            <CalendarDays className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            {showSprintCards ? '30-Day Meters' : '30-Day Miles'}
          </p>
          <p className="text-2xl font-black tabular-nums mt-1">
            {showSprintCards
              ? `${summary.thirtyDayMeters.toLocaleString()}m`
              : summary.thirtyDayMiles}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 lg:p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-[var(--emerald)]" />
            Logged Sessions
          </p>
          <p className="text-2xl font-black tabular-nums mt-1">{summary.totalLoggedRuns}</p>
        </div>
      </div>

      {/* Add Ad-hoc Button (Mobile) */}
      <div className="lg:hidden flex items-center justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
          Training Log History
        </h2>
        {!readOnly && (
          <button
            type="button"
            onClick={onLogAdHoc}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            {isAdult ? 'Log Ad-Hoc Run' : showSprintCards ? 'Log Workout / OYO' : 'Log Ad-Hoc / OYO Run'}
          </button>
        )}
      </div>

      {/* Search & Filter Bar */}
      {myLogs.length > 0 && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes, date (YYYY-MM-DD), or coach feedback..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${myLogs.length})` },
                { id: 'coach_notes', label: 'Coach Notes' },
                { id: 'injuries', label: 'Pain / Soreness' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLogFilter(opt.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                  logFilter === opt.id
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {myLogs.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
          No workouts logged yet. Tap &ldquo;Log Workout&rdquo; on any day in the Schedule tab or log an ad-hoc run above.
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
          No logs match the current filter.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden shadow-xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Volume &amp; Pace</th>
                  <th className="px-4 py-3">RPE</th>
                  <th className="px-4 py-3">Notes &amp; Feedback</th>
                  <th className="px-4 py-3 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredLogs.map((log) => {
                  const pace =
                    log.actualMinutes && log.actualMiles && log.actualMiles > 0
                      ? `${formatSeconds((log.actualMinutes * 60) / log.actualMiles)} /mi`
                      : null;
                  return (
                    <tr key={log.id} className="align-top hover:bg-[var(--bg-input)]/55">
                      <td className="px-4 py-3 font-bold tabular-nums whitespace-nowrap">
                        {log.logDate}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                            {formatStatus(log.completionStatus)}
                          </span>
                          {log.source === 'garmin' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                              <Watch className="w-3 h-3" />
                              Garmin
                            </span>
                          )}
                          {log.injuryFlag !== 'None' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--rose-soft)] text-[var(--rose)]">
                              <AlertTriangle className="w-3 h-3" />
                              {formatInjury(log.injuryFlag)}
                              {log.injuryBodyParts.length > 0
                                ? `: ${log.injuryBodyParts.join(', ')}`
                                : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium tabular-nums whitespace-nowrap">
                        {log.actualMeters != null && log.actualMeters > 0 ? (
                          <span>
                            {log.actualMeters.toLocaleString()}m
                            {log.highIntensityMeters != null && log.highIntensityMeters > 0
                              ? ` (${log.highIntensityMeters.toLocaleString()}m HI)`
                              : ''}
                          </span>
                        ) : (
                          <span>
                            {log.actualMiles != null ? `${log.actualMiles} mi` : '—'} •{' '}
                            {log.actualMinutes != null ? `${log.actualMinutes} min` : '—'}
                            {pace ? ` (${pace})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                        {log.rpe != null ? `${log.rpe}/10` : '—'}
                      </td>
                      <td className="px-4 py-3 space-y-1 max-w-md">
                        {log.routinesCompleted.length > 0 && (
                          <p className="text-[11px] text-[var(--emerald)] font-medium">
                            Routines: {log.routinesCompleted.join(', ')}
                          </p>
                        )}
                        {log.notes && (
                          <p className="text-xs text-[var(--text-secondary)] italic">{log.notes}</p>
                        )}
                        {log.coachFeedback && (
                          <p className="text-xs text-[var(--text-primary)] bg-[var(--gold-soft)] border border-[var(--brand-accent)]/35 rounded-lg px-2.5 py-1">
                            <strong className="text-[var(--brand-accent)] uppercase text-[10px] mr-1">
                              Coach:
                            </strong>
                            {log.coachFeedback}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => onEditLog(log)}
                            aria-label={`Edit log for ${log.logDate}`}
                            className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="lg:hidden space-y-2.5">
            {filteredLogs.map((log) => {
              const pace =
                log.actualMinutes && log.actualMiles && log.actualMiles > 0
                  ? `${formatSeconds((log.actualMinutes * 60) / log.actualMiles)} /mi`
                  : null;

              return (
                <div
                  key={log.id}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold tabular-nums">{log.logDate}</span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                        {formatStatus(log.completionStatus)}
                      </span>
                      {log.source === 'garmin' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                          <Watch className="w-3 h-3" />
                          Garmin
                        </span>
                      )}
                      {log.injuryFlag !== 'None' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--rose-soft)] text-[var(--rose)]">
                          <AlertTriangle className="w-3 h-3" />
                          {formatInjury(log.injuryFlag)}
                          {log.injuryBodyParts.length > 0 ? `: ${log.injuryBodyParts.join(', ')}` : ''}
                        </span>
                      )}
                    </div>

                    <p className="text-sm text-[var(--text-primary)] tabular-nums font-medium">
                      {log.actualMeters != null && log.actualMeters > 0 ? (
                        <>
                          {log.actualMeters.toLocaleString()}m
                          {log.highIntensityMeters != null && log.highIntensityMeters > 0
                            ? ` (${log.highIntensityMeters.toLocaleString()}m @ ≥90%)`
                            : ''}
                          {log.actualMiles != null || log.actualMinutes != null ? ' • ' : ''}
                        </>
                      ) : null}
                      {log.actualMiles != null ? `${log.actualMiles} mi` : log.actualMeters != null ? '' : '—'}
                      {log.actualMiles != null || log.actualMeters == null ? ' • ' : ''}
                      {log.actualMinutes != null ? `${log.actualMinutes} min` : log.actualMeters != null ? '' : '—'}
                      {pace ? ` (${pace})` : ''}
                      {log.rpe != null ? ` • RPE ${log.rpe}/10` : ''}
                    </p>

                    {log.routinesCompleted.length > 0 && (
                      <p className="text-xs text-[var(--emerald)] font-medium">
                        Routines: {log.routinesCompleted.join(', ')}
                      </p>
                    )}

                    {log.notes && (
                      <p className="text-xs text-[var(--text-secondary)] italic">{log.notes}</p>
                    )}

                    {log.coachFeedback && (
                      <div className="mt-1.5 rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 px-3 py-2 text-xs text-[var(--text-primary)]">
                        <span className="font-bold uppercase tracking-wide text-[10px] text-[var(--brand-accent)] mr-1.5">
                          Coach Note:
                        </span>
                        {log.coachFeedback}
                      </div>
                    )}
                  </div>

                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => onEditLog(log)}
                      aria-label={`Edit log for ${log.logDate}`}
                      className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] shrink-0"
                    >
                      <Edit3 className="w-4 h-4 text-[var(--text-secondary)]" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

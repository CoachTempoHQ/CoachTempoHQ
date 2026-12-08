import { useMemo } from 'react';
import { AlertTriangle, Clock, Edit3, Flame, Footprints, Plus, Zap } from 'lucide-react';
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
  onLogAdHoc: () => void;
  onEditLog: (log: WorkoutLog) => void;
}

export function LogView({
  athlete,
  workoutLogs,
  todayIso,
  coachingMode = 'high_school',
  trainingBands = DEFAULT_TRAINING_BANDS,
  onLogAdHoc,
  onEditLog,
}: LogViewProps) {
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

    let weekMiles = 0;
    let weekMins = 0;
    let weekMeters = 0;
    let weekHiMeters = 0;
    let completedCount = 0;

    for (const log of myLogs) {
      if (log.logDate >= sevenDaysIso && log.logDate <= todayIso) {
        weekMiles += log.actualMiles ?? 0;
        weekMins += log.actualMinutes ?? 0;
        weekMeters += log.actualMeters ?? 0;
        weekHiMeters += log.highIntensityMeters ?? 0;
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
      totalLoggedRuns: completedCount,
    };
  }, [myLogs, todayIso]);

  const showSprintCards =
    !isAdult && (isSprintPrimary || (summary.rollingMeters > 0 && summary.rollingMiles === 0));

  return (
    <div className="space-y-4">
      {/* Weekly & Rolling Summary */}
      <div className="grid grid-cols-3 gap-2.5">
        {showSprintCards ? (
          <>
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                7-Day Meters
              </p>
              <p className="text-2xl font-black tabular-nums mt-1">
                {summary.rollingMeters.toLocaleString()}m
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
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
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                <Footprints className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                7-Day Miles
              </p>
              <p className="text-2xl font-black tabular-nums mt-1">{summary.rollingMiles}</p>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[var(--blue)]" />
                7-Day Mins
              </p>
              <p className="text-2xl font-black tabular-nums mt-1">{summary.rollingMins}</p>
            </div>
          </>
        )}

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-[var(--emerald)]" />
            Logged Sessions
          </p>
          <p className="text-2xl font-black tabular-nums mt-1">{summary.totalLoggedRuns}</p>
        </div>
      </div>

      {/* Add Ad-hoc Button */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
          Training Log History
        </h2>
        <button
          type="button"
          onClick={onLogAdHoc}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
          {isAdult ? 'Log Ad-Hoc Run' : showSprintCards ? 'Log Workout / OYO' : 'Log Ad-Hoc / OYO Run'}
        </button>
      </div>

      {myLogs.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
          No workouts logged yet. Tap &ldquo;Log Workout&rdquo; on any day in the Schedule tab or log an ad-hoc run above.
        </div>
      ) : (
        <div className="space-y-2.5">
          {myLogs.map((log) => {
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

                <button
                  type="button"
                  onClick={() => onEditLog(log)}
                  aria-label={`Edit log for ${log.logDate}`}
                  className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] shrink-0"
                >
                  <Edit3 className="w-4 h-4 text-[var(--text-secondary)]" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

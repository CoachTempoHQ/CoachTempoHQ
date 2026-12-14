import { useEffect, useState } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  CompletionStatus,
  InjuryFlag,
  Workout,
  WorkoutLog,
} from '../types/domain';
import { makeDailyLogId } from '../lib/sync';
import { isStridesRoutineName } from '../lib/practiceFlow';
import { formatSeconds } from '../engine/vdot';
import { BODY_PART_ZONES } from '../engine/progress';
import { RunnerBodyMapSvg } from './RunnerBodyMapSvg';

const STATUS_OPTIONS: CompletionStatus[] = [
  'Completed',
  'OYO Completed',
  'Modified',
  'Cross-Train',
  'Rest/Injured',
];

const BODY_PARTS = BODY_PART_ZONES;

const FEEL_LABELS = [
  { rating: 1, label: 'Drained' },
  { rating: 2, label: 'Heavy' },
  { rating: 3, label: 'Steady' },
  { rating: 4, label: 'Strong' },
  { rating: 5, label: 'Flying' },
];

interface WorkoutLogModalProps {
  open: boolean;
  athlete: Athlete;
  seasonId: string;
  workout: Workout | null;
  defaultDate: string;
  existingLog: WorkoutLog | null;
  prefillMinutes: number | null;
  prefillMiles: number | null;
  prefillMeters?: number | null;
  prefillHighIntensityMeters?: number | null;
  isSprintAthlete?: boolean;
  availableRoutines: string[];
  coachingMode?: CoachingMode;
  onClose: () => void;
  onSave: (log: WorkoutLog) => void;
}

export function WorkoutLogModal({
  open,
  athlete,
  seasonId,
  workout,
  defaultDate,
  existingLog,
  prefillMinutes,
  prefillMiles,
  prefillMeters = null,
  prefillHighIntensityMeters = null,
  isSprintAthlete = false,
  availableRoutines,
  coachingMode = 'high_school',
  onClose,
  onSave,
}: WorkoutLogModalProps) {
  const isAdult = coachingMode === 'adult';
  const visibleStatuses = isAdult
    ? STATUS_OPTIONS.filter((s) => s !== 'OYO Completed')
    : STATUS_OPTIONS;
  const [logDate, setLogDate] = useState(defaultDate);
  const [status, setStatus] = useState<CompletionStatus>('Completed');
  const [minutesStr, setMinutesStr] = useState('');
  const [milesStr, setMilesStr] = useState('');
  const [metersStr, setMetersStr] = useState('');
  const [hiMetersStr, setHiMetersStr] = useState('');
  const [showSprintFields, setShowSprintFields] = useState(false);
  const [rpe, setRpe] = useState<number>(5);
  const [feelRating, setFeelRating] = useState<number>(3);
  const [splitsHit, setSplitsHit] = useState('');
  const [routinesDone, setRoutinesDone] = useState<string[]>([]);
  const [injuryFlag, setInjuryFlag] = useState<InjuryFlag>('None');
  const [bodyParts, setBodyParts] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    if (existingLog) {
      setLogDate(existingLog.logDate);
      setStatus(existingLog.completionStatus);
      setMinutesStr(existingLog.actualMinutes != null ? String(existingLog.actualMinutes) : '');
      setMilesStr(existingLog.actualMiles != null ? String(existingLog.actualMiles) : '');
      setMetersStr(existingLog.actualMeters != null ? String(existingLog.actualMeters) : '');
      setHiMetersStr(
        existingLog.highIntensityMeters != null ? String(existingLog.highIntensityMeters) : ''
      );
      setShowSprintFields(
        Boolean(isSprintAthlete || existingLog.actualMeters != null || existingLog.highIntensityMeters != null)
      );
      setRpe(existingLog.rpe ?? 5);
      setFeelRating(existingLog.feelRating ?? 3);
      setSplitsHit(existingLog.splitsHit ?? '');
      setRoutinesDone(existingLog.routinesCompleted ?? []);
      setInjuryFlag(existingLog.injuryFlag ?? 'None');
      setBodyParts(existingLog.injuryBodyParts ?? []);
      setNotes(existingLog.notes ?? '');
      return;
    }

    setLogDate(workout?.workoutDate ?? defaultDate);
    setStatus(!isAdult && workout?.isOyo ? 'OYO Completed' : 'Completed');
    setMinutesStr(prefillMinutes != null ? String(prefillMinutes) : '');
    setMilesStr(prefillMiles != null ? String(prefillMiles) : '');
    setMetersStr(prefillMeters != null && prefillMeters > 0 ? String(prefillMeters) : '');
    setHiMetersStr(
      prefillHighIntensityMeters != null && prefillHighIntensityMeters > 0
        ? String(prefillHighIntensityMeters)
        : ''
    );
    setShowSprintFields(Boolean(isSprintAthlete || (prefillMeters ?? 0) > 0));
    setRpe(5);
    setFeelRating(4);
    setSplitsHit('');
    const baseRoutines = workout?.routines ?? [];
    const hasScheduledStrides =
      Boolean(workout) &&
      workout!.workoutCategory !== 'Off' &&
      (Boolean(workout!.stridesRx?.trim()) || baseRoutines.some(isStridesRoutineName));
    setRoutinesDone(
      Array.from(new Set(hasScheduledStrides ? [...baseRoutines, 'Strides'] : baseRoutines))
    );
    setInjuryFlag('None');
    setBodyParts([]);
    setNotes('');
  }, [
    open,
    existingLog,
    workout,
    defaultDate,
    prefillMinutes,
    prefillMiles,
    prefillMeters,
    prefillHighIntensityMeters,
    isSprintAthlete,
    isAdult,
  ]);

  if (!open) return null;

  const minsNum = Number(minutesStr);
  const milesNum = Number(milesStr);
  const metersNum = Number(metersStr);
  const hiMetersNum = Number(hiMetersStr);
  const computedPace =
    Number.isFinite(minsNum) && minsNum > 0 && Number.isFinite(milesNum) && milesNum > 0
      ? `${formatSeconds((minsNum * 60) / milesNum)} /mi`
      : null;

  const toggleRoutine = (name: string) => {
    setRoutinesDone((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const toggleBodyPart = (part: string) => {
    setBodyParts((prev) =>
      prev.includes(part) ? prev.filter((item) => item !== part) : [...prev, part]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = existingLog?.id ?? makeDailyLogId(athlete.id, logDate);
    const saved: WorkoutLog = {
      id,
      logDate,
      seasonId,
      workoutId: workout?.id ?? existingLog?.workoutId ?? null,
      athleteId: athlete.id,
      trainingGroup: athlete.trainingGroup,
      completionStatus: status,
      actualMinutes: minutesStr.trim() !== '' && Number.isFinite(minsNum) ? minsNum : null,
      actualMiles: milesStr.trim() !== '' && Number.isFinite(milesNum) ? milesNum : null,
      actualMeters:
        metersStr.trim() !== '' && Number.isFinite(metersNum) ? Math.round(metersNum) : null,
      highIntensityMeters:
        hiMetersStr.trim() !== '' && Number.isFinite(hiMetersNum)
          ? Math.round(hiMetersNum)
          : null,
      rpe,
      feelRating,
      splitsHit: splitsHit.trim(),
      routinesCompleted: routinesDone,
      injuryFlag,
      injuryBodyParts: injuryFlag === 'None' ? [] : bodyParts,
      injuryAcknowledgedAt: injuryFlag === 'None' ? null : existingLog?.injuryAcknowledgedAt ?? null,
      injuryAcknowledgedBy: injuryFlag === 'None' ? null : existingLog?.injuryAcknowledgedBy ?? null,
      notes: notes.trim(),
      source: existingLog?.source ?? 'manual',
      externalActivityId: existingLog?.externalActivityId ?? null,
      checkInPending: false,
      updatedAt: new Date().toISOString(),
    };
    onSave(saved);
  };

  const routineOptions = Array.from(
    new Set([...(workout?.routines ?? []), ...availableRoutines, 'Strides'])
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-[var(--brand-accent)] font-semibold">
              {existingLog ? 'Edit Daily Log' : 'Log Workout'}
            </span>
            <h3 className="text-base font-bold">
              {athlete.displayName} • {logDate}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workout log modal"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!workout && (
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Workout Date
              </label>
              <input
                type="date"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1.5">
              Completion Status
            </label>
            <div className="flex flex-wrap gap-1.5">
              {visibleStatuses.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setStatus(opt)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    status === opt
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                      : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {(() => {
            const sprintMetersBlock =
              showSprintFields && !isAdult ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Sprint Volume (m)
                    </label>
                    <input
                      type="number"
                      step="10"
                      min="0"
                      max="10000"
                      value={metersStr}
                      onChange={(e) => setMetersStr(e.target.value)}
                      placeholder="e.g. 600"
                      className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      High Intensity &ge;90% (m)
                    </label>
                    <input
                      type="number"
                      step="10"
                      min="0"
                      max="5000"
                      value={hiMetersStr}
                      onChange={(e) => setHiMetersStr(e.target.value)}
                      placeholder="e.g. 450"
                      className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm tabular-nums"
                    />
                  </div>
                </div>
              ) : null;

            const mileageTimeBlock = (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Miles
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="30"
                    value={milesStr}
                    onChange={(e) => setMilesStr(e.target.value)}
                    placeholder="e.g. 5.0"
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Minutes
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="240"
                    value={minutesStr}
                    onChange={(e) => setMinutesStr(e.target.value)}
                    placeholder="e.g. 40"
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm tabular-nums"
                  />
                </div>
              </div>
            );

            return isSprintAthlete && !isAdult ? (
              <>
                {sprintMetersBlock}
                {mileageTimeBlock}
              </>
            ) : (
              <>
                {mileageTimeBlock}
                {sprintMetersBlock}
              </>
            );
          })()}

          {!showSprintFields && !isAdult && (
            <button
              type="button"
              onClick={() => setShowSprintFields(true)}
              className="text-xs font-semibold text-[var(--brand-accent)] hover:underline"
            >
              + Log Sprint / Track Meters
            </button>
          )}

          {computedPace && (
            <div className="text-xs px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] text-[var(--text-secondary)] tabular-nums flex items-center justify-between">
              <span>Computed Average Pace</span>
              <strong className="text-[var(--text-primary)]">{computedPace}</strong>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Effort (RPE 1–10)
              </label>
              <span className="text-xs font-bold tabular-nums text-[var(--text-primary)]">
                {rpe} / 10
              </span>
            </div>
            <div className="grid grid-cols-10 gap-1">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setRpe(val)}
                  className={`py-1.5 rounded-lg text-xs font-bold tabular-nums border transition ${
                    rpe === val
                      ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)] border-[var(--brand-accent)]'
                      : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  {val}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1.5">
              Legs &amp; Energy Feel
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {FEEL_LABELS.map((item) => (
                <button
                  key={item.rating}
                  type="button"
                  onClick={() => setFeelRating(item.rating)}
                  className={`py-2 px-1 rounded-xl text-[11px] font-semibold border transition ${
                    feelRating === item.rating
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                      : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  {item.rating} • {item.label}
                </button>
              ))}
            </div>
          </div>

          {routineOptions.length > 0 && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1.5">
                Routines Completed
              </label>
              <div className="flex flex-wrap gap-1.5">
                {routineOptions.map((name) => {
                  const selected = routinesDone.includes(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => toggleRoutine(name)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                        selected
                          ? 'bg-[var(--emerald-soft)] border-[var(--emerald)]/50 text-[var(--emerald)]'
                          : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                      {name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--amber)]" />
              Soreness / Injury Check-In
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['None', 'Tightness', 'Pain - Need Trainer'] as InjuryFlag[]).map((flag) => (
                <button
                  key={flag}
                  type="button"
                  onClick={() => setInjuryFlag(flag)}
                  className={`py-2 px-2 rounded-lg text-xs font-semibold border transition ${
                    injuryFlag === flag
                      ? flag === 'Pain - Need Trainer'
                        ? 'bg-[var(--rose)] text-white border-[var(--rose)]'
                        : flag === 'Tightness'
                          ? 'bg-[var(--amber)] text-white border-[var(--amber)]'
                          : 'bg-[var(--emerald)] text-white border-[var(--emerald)]'
                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  {isAdult && flag === 'Pain - Need Trainer' ? 'Pain / Injured' : flag}
                </button>
              ))}
            </div>

            {injuryFlag !== 'None' && (
              <div className="space-y-2.5 pt-1">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  Tap the runner map or chips below to pinpoint soreness (powers your Coach Watchlist):
                </p>
                <div className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-2">
                  <RunnerBodyMapSvg
                    mode="picker"
                    selectedParts={bodyParts}
                    onTogglePart={toggleBodyPart}
                    compact
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BODY_PARTS.map((part) => {
                    const active = bodyParts.includes(part);
                    return (
                      <button
                        key={part}
                        type="button"
                        onClick={() => toggleBodyPart(part)}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                          active
                            ? 'bg-[var(--rose-soft)] border-[var(--rose)] text-[var(--rose)]'
                            : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {part}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Splits Hit (optional)
            </label>
            <input
              type="text"
              value={splitsHit}
              onChange={(e) => setSplitsHit(e.target.value)}
              placeholder="e.g. 3:55, 3:54, 3:52, 3:49"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Run Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="How did the run or workout feel?"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
            />
          </div>
        </div>

        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-[2] py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-semibold hover:opacity-95"
          >
            {existingLog ? 'Update Log' : 'Save Workout Log'}
          </button>
        </div>
      </form>
    </div>
  );
}

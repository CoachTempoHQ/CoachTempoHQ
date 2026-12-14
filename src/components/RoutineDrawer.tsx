import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Pause, Play, RotateCcw, Timer, X } from 'lucide-react';
import type { Routine, RoutineExercise } from '../types/domain';
import { playTimerBeep } from '../lib/audio';
import { isStridesRoutine } from '../lib/practiceFlow';

interface RoutineDrawerProps {
  routine: Routine | null;
  stridesOverride?: string;
  onClose: () => void;
}

function parseStrideOverrideSeconds(stridesOverride?: string): number | null {
  if (!stridesOverride) return null;
  const repMatch = stridesOverride.match(/\d+\s*x\s*(\d+)\s*(?:s|sec|seconds)\b/i);
  const singleMatch = repMatch ?? stridesOverride.match(/(\d+)\s*(?:s|sec|seconds)\b/i);
  if (!singleMatch) return null;
  const val = Number(singleMatch[1]);
  return Number.isFinite(val) && val >= 5 && val <= 300 ? val : null;
}

function parseTimedSeconds(ex: RoutineExercise): number | null {
  const combined = `${ex.reps} ${ex.prescription}`;
  const m = combined.match(/(\d+)\s*(?:s|sec|seconds)\b/i);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val >= 5 && val <= 300 ? val : null;
}

export function RoutineDrawer({ routine, stridesOverride, onClose }: RoutineDrawerProps) {
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [activeTimer, setActiveTimer] = useState<{
    exerciseId: string;
    totalSec: number;
    remainingSec: number;
    running: boolean;
  } | null>(null);

  useEffect(() => {
    if (!activeTimer || !activeTimer.running) return;
    const timer = window.setInterval(() => {
      setActiveTimer((prev) => {
        if (!prev || !prev.running) return prev;
        if (prev.remainingSec <= 1) {
          playTimerBeep();
          return { ...prev, remainingSec: 0, running: false };
        }
        return { ...prev, remainingSec: prev.remainingSec - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeTimer?.running, activeTimer?.exerciseId]);

  if (!routine) return null;

  const toggleItem = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleTimerToggle = (exerciseId: string, sec: number) => {
    setActiveTimer((prev) => {
      if (prev && prev.exerciseId === exerciseId) {
        if (prev.remainingSec === 0) {
          return { exerciseId, totalSec: sec, remainingSec: sec, running: true };
        }
        return { ...prev, running: !prev.running };
      }
      return { exerciseId, totalSec: sec, remainingSec: sec, running: true };
    });
  };

  const completedCount = routine.exercises.filter((ex) => checkedIds[ex.id]).length;
  const todayStridesSec = parseStrideOverrideSeconds(stridesOverride);
  const isTodayStridesTimer = activeTimer?.exerciseId === 'strides-today';
  const todayStridesRemaining = isTodayStridesTimer
    ? activeTimer.remainingSec
    : todayStridesSec ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-[var(--brand-accent)] font-semibold">
              {routine.category} Routine
            </span>
            <h3 className="text-base font-bold">{routine.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close routine drawer"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
          <span>{routine.description}</span>
          <span className="font-semibold tabular-nums shrink-0 ml-2 text-[var(--emerald)]">
            {completedCount}/{routine.exercises.length} done
          </span>
        </div>

        {stridesOverride && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 flex items-center justify-between gap-2 text-xs font-medium">
            <div>
              Today&apos;s Strides: <strong>{stridesOverride}</strong>
            </div>
            {todayStridesSec != null && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleTimerToggle('strides-today', todayStridesSec)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold tabular-nums border ${
                    isTodayStridesTimer && activeTimer.running
                      ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)] border-[var(--brand-accent)]'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-primary)]'
                  }`}
                >
                  {isTodayStridesTimer && activeTimer.running ? (
                    <Pause className="w-3 h-3" />
                  ) : isTodayStridesTimer ? (
                    <Play className="w-3 h-3" />
                  ) : (
                    <Timer className="w-3 h-3 text-[var(--brand-accent)]" />
                  )}
                  {todayStridesRemaining}s
                </button>
                {isTodayStridesTimer && (
                  <button
                    type="button"
                    aria-label="Reset stride timer"
                    onClick={() =>
                      setActiveTimer({
                        exerciseId: 'strides-today',
                        totalSec: todayStridesSec,
                        remainingSec: todayStridesSec,
                        running: false,
                      })
                    }
                    className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)]"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {isStridesRoutine(routine) && (
            <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Season Progression &amp; Cues
            </p>
          )}
          {routine.exercises.map((ex) => {
            const done = Boolean(checkedIds[ex.id]);
            const timedSec = parseTimedSeconds(ex);
            const isThisTimer = activeTimer?.exerciseId === ex.id;
            const remaining = isThisTimer ? activeTimer.remainingSec : timedSec ?? 0;

            return (
              <div
                key={ex.id}
                className={`p-3 rounded-xl border transition space-y-2 ${
                  done
                    ? 'border-[var(--emerald)]/40 bg-[var(--emerald-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-input)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleItem(ex.id)}
                    className="flex items-start gap-3 text-left flex-1 min-w-0"
                  >
                    {done ? (
                      <CheckCircle2 className="w-5 h-5 text-[var(--emerald)] shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-5 h-5 text-[var(--text-muted)] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-semibold ${done ? 'line-through opacity-75' : ''}`}>
                        {ex.order}. {ex.name}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {ex.prescription}
                      </p>
                    </div>
                  </button>

                  {timedSec != null && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTimerToggle(ex.id, timedSec)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold tabular-nums border ${
                          isThisTimer && activeTimer.running
                            ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)] border-[var(--brand-accent)]'
                            : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-primary)]'
                        }`}
                      >
                        {isThisTimer && activeTimer.running ? (
                          <Pause className="w-3 h-3" />
                        ) : isThisTimer ? (
                          <Play className="w-3 h-3" />
                        ) : (
                          <Timer className="w-3 h-3 text-[var(--brand-accent)]" />
                        )}
                        {remaining}s
                      </button>

                      {isThisTimer && (
                        <button
                          type="button"
                          aria-label="Reset hold timer"
                          onClick={() =>
                            setActiveTimer({
                              exerciseId: ex.id,
                              totalSec: timedSec,
                              remainingSec: timedSec,
                              running: false,
                            })
                          }
                          className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)]"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-card)]">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-semibold text-sm"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

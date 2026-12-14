import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Dumbbell,
  GripVertical,
  RotateCcw,
  Target,
  Zap,
} from 'lucide-react';
import type {
  DisciplineId,
  PracticeFlowBlock,
  Routine,
} from '../../types/domain';
import {
  getRoutineDefaultSlot,
  hasCustomPracticeFlowOrder,
  isStridesRoutine,
  movePracticeFlowBlock,
  resolvePracticeFlow,
  stripStridesRoutineName,
  syncPracticeFlowWithRoutines,
} from '../../lib/practiceFlow';

interface PracticeFlowEditorProps {
  routines: string[];
  practiceFlow?: PracticeFlowBlock[];
  hasWorkout: boolean;
  hasStrides: boolean;
  stridesRx?: string;
  availableRoutines: Routine[];
  scopedDisciplines?: DisciplineId[];
  onChange: (next: { routines: string[]; practiceFlow: PracticeFlowBlock[] }) => void;
}

export function PracticeFlowEditor({
  routines,
  practiceFlow,
  hasWorkout,
  hasStrides,
  stridesRx,
  availableRoutines,
  scopedDisciplines,
  onChange,
}: PracticeFlowEditorProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const sortedRoutines = (() => {
    const nonStrides = availableRoutines.filter((r) => !isStridesRoutine(r));
    if (!scopedDisciplines || scopedDisciplines.length === 0) return nonStrides;
    const scopeSet = new Set(scopedDisciplines);
    return [...nonStrides].sort((a, b) => {
      const aMatch = !a.disciplines?.length || a.disciplines.some((d) => scopeSet.has(d)) ? 0 : 1;
      const bMatch = !b.disciplines?.length || b.disciplines.some((d) => scopeSet.has(d)) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return (a.sortOrder ?? 99) - (b.sortOrder ?? 99);
    });
  })();

  const resolvedFlow = resolvePracticeFlow({
    routines,
    practiceFlow,
    hasWorkout,
    hasStrides,
    allRoutines: availableRoutines,
  });

  const workoutIdx = resolvedFlow.findIndex((b) => b.kind === 'workout');
  const isCustomOrdered =
    Boolean(practiceFlow && practiceFlow.length > 0) && hasCustomPracticeFlowOrder(resolvedFlow);

  const cleanRoutines = stripStridesRoutineName(routines);

  const handleToggleRoutine = (routineName: string) => {
    const exists = cleanRoutines.includes(routineName);
    const nextRoutines = exists
      ? cleanRoutines.filter((r) => r !== routineName)
      : [...cleanRoutines, routineName];
    const nextFlow = syncPracticeFlowWithRoutines(
      practiceFlow,
      nextRoutines,
      hasWorkout,
      hasStrides,
      availableRoutines
    );
    onChange({ routines: nextRoutines, practiceFlow: nextFlow });
  };

  const handleMove = (fromIdx: number, toIdx: number) => {
    const moved = movePracticeFlowBlock(resolvedFlow, fromIdx, toIdx);
    onChange({ routines: cleanRoutines, practiceFlow: moved });
  };

  const handleResetOrder = () => {
    const reset = resolvePracticeFlow({
      routines: cleanRoutines,
      practiceFlow: undefined,
      hasWorkout,
      hasStrides,
      allRoutines: availableRoutines,
    });
    onChange({ routines: cleanRoutines, practiceFlow: reset });
  };

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
          Routines &amp; Warmups
        </label>
        <div className="flex flex-wrap gap-1.5">
          {sortedRoutines.map((r) => {
            const selected = routines.includes(r.name);
            const slot = getRoutineDefaultSlot(r.name, availableRoutines);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => handleToggleRoutine(r.name)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  selected
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
                }`}
              >
                <span>{r.name}</span>
                {slot === 'before' && (
                  <span
                    className={`text-[9px] uppercase px-1 rounded ${
                      selected
                        ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    Pre
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {resolvedFlow.length > 1 && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Practice Flow (Chronological Order)
              </span>
              <p className="text-[10px] text-[var(--text-muted)]">
                Drag blocks or use arrows to order athletes&apos; schedule top-to-bottom.
              </p>
            </div>
            {isCustomOrdered && (
              <button
                type="button"
                onClick={handleResetOrder}
                className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {resolvedFlow.map((block, idx) => {
              const blockKey =
                block.kind === 'routine'
                  ? `routine-${block.routineName ?? idx}`
                  : `${block.kind}-${idx}`;
              const label =
                block.kind === 'workout'
                  ? 'Main Workout'
                  : block.kind === 'strides'
                    ? 'Strides'
                    : block.routineName ?? 'Routine';
              const phaseLabel =
                block.kind === 'workout'
                  ? 'Main'
                  : workoutIdx >= 0 && idx < workoutIdx
                    ? 'Pre-Session'
                    : 'Post-Session';

              return (
                <div
                  key={blockKey}
                  draggable
                  onDragStart={() => {
                    setDragIndex(idx);
                    setDropTargetIndex(idx);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dropTargetIndex !== idx) setDropTargetIndex(idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex != null && dragIndex !== idx) {
                      handleMove(dragIndex, idx);
                    }
                    setDragIndex(null);
                    setDropTargetIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDropTargetIndex(null);
                  }}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border transition cursor-grab active:cursor-grabbing ${
                    dropTargetIndex === idx && dragIndex !== null && dragIndex !== idx
                      ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                      : block.kind === 'workout'
                        ? 'border-[var(--brand-primary)]/40 bg-[var(--bg-card)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-card)]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span className="w-5 h-5 rounded-full bg-[var(--bg-surface)] text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                      {idx + 1}
                    </span>
                    {block.kind === 'workout' ? (
                      <Target className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    ) : block.kind === 'strides' ? (
                      <Zap className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    ) : (
                      <Dumbbell className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                    )}
                    <span className="text-xs font-semibold truncate">{label}</span>
                    {block.kind === 'strides' && stridesRx?.trim() && (
                      <span className="text-[11px] text-[var(--text-muted)] truncate">
                        • {stridesRx.trim()}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                        block.kind === 'workout'
                          ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                          : phaseLabel === 'Pre-Session'
                            ? 'bg-[var(--gold-soft)] text-[var(--brand-accent)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                      }`}
                    >
                      {phaseLabel}
                    </span>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, idx - 1)}
                      aria-label={`Move ${label} up`}
                      className="p-1 rounded hover:bg-[var(--bg-surface)] disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === resolvedFlow.length - 1}
                      onClick={() => handleMove(idx, idx + 1)}
                      aria-label={`Move ${label} down`}
                      className="p-1 rounded hover:bg-[var(--bg-surface)] disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

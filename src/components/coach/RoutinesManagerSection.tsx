import { useRef, useState } from 'react';
import { CopyPlus, Dumbbell, Edit3, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  DisciplineId,
  Routine,
  RoutineDefaultSlot,
  RoutineExercise,
} from '../../types/domain';
import { ALL_DISCIPLINES, getDisciplineMeta } from '../../lib/disciplines';
import {
  ROUTINE_CATEGORIES,
  getBuiltInRoutineMap,
  getEffectiveRoutines,
  isStridesRoutine,
} from '../../lib/practiceFlow';

interface RoutinesManagerSectionProps {
  baseRoutines: Routine[];
  customRoutines: Routine[];
  hiddenRoutineIds: string[];
  enabledDisciplines: DisciplineId[];
  onChange: (patch: { customRoutines?: Routine[]; hiddenRoutineIds?: string[] }) => void;
}

interface ExerciseDraft {
  id: string;
  name: string;
  reps: string;
  prescription: string;
}

function emptyExercise(idx: number): ExerciseDraft {
  return {
    id: `ex-${Date.now().toString(36)}-${idx}`,
    name: '',
    reps: '',
    prescription: '',
  };
}

export function RoutinesManagerSection({
  baseRoutines,
  customRoutines,
  hiddenRoutineIds,
  enabledDisciplines,
  onChange,
}: RoutinesManagerSectionProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [showAllBuiltIns, setShowAllBuiltIns] = useState(false);
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Warmup');
  const [defaultSlot, setDefaultSlot] = useState<RoutineDefaultSlot>('before');
  const [description, setDescription] = useState('');
  const [disciplines, setDisciplines] = useState<DisciplineId[]>(
    enabledDisciplines.length > 0 ? [...enabledDisciplines] : ['sprints', 'hurdles', 'distance']
  );
  const [exercises, setExercises] = useState<ExerciseDraft[]>([emptyExercise(1)]);

  const builtInById = getBuiltInRoutineMap(baseRoutines);
  const customById = new Map(customRoutines.map((r) => [r.id, r]));
  const hiddenSet = new Set(hiddenRoutineIds);
  const visiblePool = getEffectiveRoutines(
    baseRoutines,
    {
      enabledDisciplines,
      customRoutines,
      hiddenRoutineIds,
    },
    {
      includeHidden: true,
      includeAllBuiltIns: showAllBuiltIns,
    }
  );

  const resetForm = () => {
    setEditingRoutineId(null);
    setName('');
    setCategory('Warmup');
    setDefaultSlot('before');
    setDescription('');
    setDisciplines(
      enabledDisciplines.length > 0 ? [...enabledDisciplines] : ['sprints', 'hurdles', 'distance']
    );
    setExercises([emptyExercise(1)]);
  };

  const toggleHideRoutine = (routineId: string) => {
    const exists = hiddenSet.has(routineId);
    const activeCount = visiblePool.filter((r) => !hiddenSet.has(r.id)).length;
    if (!exists && activeCount <= 1) return;
    const nextHidden = exists
      ? hiddenRoutineIds.filter((id) => id !== routineId)
      : [...hiddenRoutineIds, routineId];
    onChange({ hiddenRoutineIds: nextHidden });
  };

  const handleEditRoutine = (routine: Routine) => {
    setEditingRoutineId(routine.id);
    setName(routine.name);
    setCategory(routine.category || 'Warmup');
    setDefaultSlot(routine.defaultSlot ?? 'before');
    setDescription(routine.description || '');
    setDisciplines(
      routine.disciplines?.length
        ? [...routine.disciplines]
        : enabledDisciplines.length > 0
          ? [...enabledDisciplines]
          : ['distance']
    );
    setExercises(
      routine.exercises.length > 0
        ? routine.exercises.map((ex) => ({
            id: ex.id,
            name: ex.name,
            reps: ex.reps,
            prescription: ex.prescription,
          }))
        : [emptyExercise(1)]
    );
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleDuplicateRoutine = (routine: Routine) => {
    setEditingRoutineId(null);
    setName(`${routine.name} (Custom)`);
    setCategory(routine.category || 'Warmup');
    setDefaultSlot(routine.defaultSlot ?? 'before');
    setDescription(routine.description || '');
    setDisciplines(
      routine.disciplines?.length ? [...routine.disciplines] : [...enabledDisciplines]
    );
    setExercises(
      routine.exercises.length > 0
        ? routine.exercises.map((ex, i) => ({
            id: `cex-${Date.now().toString(36)}-${i + 1}`,
            name: ex.name,
            reps: ex.reps,
            prescription: ex.prescription,
          }))
        : [emptyExercise(1)]
    );
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleDeleteOrResetCustom = (routineId: string) => {
    onChange({
      customRoutines: customRoutines.filter((r) => r.id !== routineId),
      hiddenRoutineIds: hiddenRoutineIds.filter((id) => id !== routineId),
    });
    if (editingRoutineId === routineId) {
      resetForm();
    }
  };

  const handleToggleFormDiscipline = (disc: DisciplineId) => {
    setDisciplines((prev) => {
      if (prev.includes(disc)) {
        return prev.length > 1 ? prev.filter((d) => d !== disc) : prev;
      }
      return [...prev, disc];
    });
  };

  const handleSaveRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;

    const cleanExercises: RoutineExercise[] = exercises
      .map((ex, idx): RoutineExercise | null => {
        const exName = ex.name.trim();
        const exRx = ex.prescription.trim();
        if (!exName && !exRx) return null;
        return {
          id: ex.id || `cex-${Date.now().toString(36)}-${idx + 1}`,
          order: idx + 1,
          name: exName || exRx,
          reps: ex.reps.trim(),
          prescription: exRx || exName,
        };
      })
      .filter((ex): ex is RoutineExercise => ex !== null);

    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'routine';
    const targetId = editingRoutineId ?? `custom-routine-${slug}-${Date.now().toString(36).slice(-4)}`;

    const existingCustom =
      editingRoutineId != null ? customById.get(editingRoutineId) : undefined;
    const existingBuiltIn =
      editingRoutineId != null ? builtInById.get(editingRoutineId) : undefined;

    const nextRoutine: Routine = {
      id: targetId,
      name: cleanName,
      category,
      description: description.trim() || `${category} checklist (${cleanExercises.length} drills)`,
      exercises: cleanExercises,
      sortOrder:
        existingCustom?.sortOrder ??
        existingBuiltIn?.sortOrder ??
        50 + customRoutines.length,
      disciplines: [...disciplines],
      defaultSlot,
      isCustom: true,
    };

    const nextCustom =
      editingRoutineId != null && existingCustom
        ? customRoutines.map((r) => (r.id === editingRoutineId ? nextRoutine : r))
        : [...customRoutines, nextRoutine];

    onChange({
      customRoutines: nextCustom,
      hiddenRoutineIds: hiddenRoutineIds.filter((id) => id !== targetId),
    });
    resetForm();
  };

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Dumbbell className="w-4 h-4 text-[var(--brand-accent)]" />
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Routines &amp; Warmups ({visiblePool.filter((r) => !hiddenSet.has(r.id)).length} active)
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Enable or edit any built-in warmup/circuit directly for your team, reset edited presets to default anytime, or create new routines with timed drills.
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={showAllBuiltIns}
            onChange={(e) => setShowAllBuiltIns(e.target.checked)}
          />
          Show all built-in presets
        </label>
      </div>

      {/* Checklist of Active / Built-In / Custom Routines */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {visiblePool.map((r) => {
          const isActive = !hiddenSet.has(r.id);
          const isBuiltIn = builtInById.has(r.id);
          const isOverriddenBuiltIn = isBuiltIn && customById.has(r.id);
          const isPureCustom = !isBuiltIn && customById.has(r.id);
          const slot = r.defaultSlot ?? (r.category === 'Warmup' || r.category === 'Mechanics' ? 'before' : 'after');
          return (
            <div
              key={r.id}
              className={`flex items-start justify-between gap-2 p-2.5 rounded-xl border transition ${
                isActive
                  ? 'border-[var(--border-subtle)] bg-[var(--bg-input)]'
                  : 'border-[var(--border-subtle)]/60 bg-[var(--bg-surface)]/50 opacity-65'
              }`}
            >
              <label className="flex items-start gap-2 min-w-0 flex-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={() => toggleHideRoutine(r.id)}
                  className="mt-1 rounded"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold truncate">{r.name}</span>
                    {isStridesRoutine(r) && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--gold-soft)] text-[var(--brand-accent)]">
                        Linked to Day Strides
                      </span>
                    )}
                    {isOverriddenBuiltIn && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--gold-soft)] text-[var(--brand-accent)]">
                        Edited
                      </span>
                    )}
                    {isPureCustom && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--gold-soft)] text-[var(--brand-accent)]">
                        Custom
                      </span>
                    )}
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                      {slot === 'before' ? 'Pre-Session' : 'Post-Session'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                    {r.category} &bull; {r.exercises.length} drill{r.exercises.length === 1 ? '' : 's'}
                    {r.disciplines && r.disciplines.length > 0
                      ? ` • ${r.disciplines.map((d) => getDisciplineMeta(d).shortLabel).join(', ')}`
                      : ''}
                  </p>
                  {isStridesRoutine(r) && (
                    <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      Scheduled per day in Day Settings → Strides. Customize your team&apos;s strides cues &amp; progression here.
                    </p>
                  )}
                </div>
              </label>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleEditRoutine(r)}
                  title={isBuiltIn ? 'Edit warmup/routine for this team' : 'Edit custom routine'}
                  aria-label={`Edit ${r.name}`}
                  className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDuplicateRoutine(r)}
                  title="Duplicate as new custom routine"
                  aria-label={`Duplicate ${r.name}`}
                  className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <CopyPlus className="w-3.5 h-3.5" />
                </button>
                {isOverriddenBuiltIn && (
                  <button
                    type="button"
                    onClick={() => handleDeleteOrResetCustom(r.id)}
                    title="Reset to built-in default"
                    aria-label={`Reset ${r.name} to default`}
                    className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--brand-accent)]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                {isPureCustom && (
                  <button
                    type="button"
                    onClick={() => handleDeleteOrResetCustom(r.id)}
                    title="Delete custom routine (removes from assigned workouts when saved)"
                    aria-label={`Delete ${r.name}`}
                    className="p-1.5 rounded-lg hover:bg-[var(--rose-soft)] text-[var(--rose)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Routine Form */}
      <form
        ref={formRef}
        onSubmit={handleSaveRoutine}
        className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            {editingRoutineId
              ? builtInById.has(editingRoutineId)
                ? 'Edit Built-In Routine (Team Override)'
                : 'Edit Custom Routine'
              : 'Add Custom Routine'}
          </p>
          {editingRoutineId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Routine Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Pre-Meet Hurdle Prep"
              className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
            >
              {ROUTINE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Default Placement</span>
            <select
              value={defaultSlot}
              onChange={(e) => setDefaultSlot(e.target.value as RoutineDefaultSlot)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
            >
              <option value="before">Before Main Workout</option>
              <option value="after">After Main Workout</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Description</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short coach summary for athletes..."
              className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
          </label>

          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Disciplines
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ALL_DISCIPLINES.map((disc) => {
                const selected = disciplines.includes(disc.id);
                return (
                  <button
                    key={disc.id}
                    type="button"
                    onClick={() => handleToggleFormDiscipline(disc.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                      selected
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                    }`}
                  >
                    {disc.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              Exercises / Drills ({exercises.length}) &mdash; include e.g. &ldquo;30s&rdquo; in Reps for timer
            </span>
            <button
              type="button"
              onClick={() => setExercises((prev) => [...prev, emptyExercise(prev.length + 1)])}
              className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--brand-accent)]"
            >
              <Plus className="w-3 h-3 text-[var(--brand-accent)]" />
              Add Drill
            </button>
          </div>

          <div className="space-y-1.5">
            {exercises.map((ex, idx) => (
              <div key={ex.id} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  type="text"
                  value={ex.name}
                  onChange={(e) =>
                    setExercises((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                    )
                  }
                  placeholder={`Drill #${idx + 1} name`}
                  className="col-span-5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
                <input
                  type="text"
                  value={ex.reps}
                  onChange={(e) =>
                    setExercises((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, reps: e.target.value } : row))
                    )
                  }
                  placeholder="Reps / 30s"
                  className="col-span-2 px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs text-center"
                />
                <input
                  type="text"
                  value={ex.prescription}
                  onChange={(e) =>
                    setExercises((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, prescription: e.target.value } : row
                      )
                    )
                  }
                  placeholder="Prescription & coaching cue"
                  className="col-span-4 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
                <button
                  type="button"
                  disabled={exercises.length <= 1}
                  onClick={() =>
                    setExercises((prev) => prev.filter((_, i) => i !== idx))
                  }
                  aria-label="Remove drill"
                  className="col-span-1 flex items-center justify-center p-1.5 rounded-lg text-[var(--rose)] disabled:opacity-30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!name.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-45"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            {editingRoutineId ? 'Save Routine Changes' : 'Add Custom Routine'}
          </button>
        </div>
      </form>
    </section>
  );
}

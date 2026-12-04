import { Link2 } from 'lucide-react';
import type {
  AnyTrainingGroup,
  GroupPrescription,
  StructuredCellFields,
  WorkoutCategory,
} from '../../types/domain';
import { parsePrescriptionToStructured } from '../../engine/cellFormatter';

interface PlannerCellEditorProps {
  category: WorkoutCategory;
  prescription: GroupPrescription | undefined;
  group: AnyTrainingGroup;
  isLinked: boolean;
  isEdited: boolean;
  showPostseasonFallback?: boolean;
  onUpdateFields: (patch: Partial<StructuredCellFields>) => void;
  onRelink?: () => void;
}

function parseOptionalInt(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

export function PlannerCellEditor({
  category,
  prescription,
  group,
  isLinked,
  isEdited,
  showPostseasonFallback = false,
  onUpdateFields,
  onRelink,
}: PlannerCellEditorProps) {
  const fields = parsePrescriptionToStructured(prescription, category);

  if (category === 'Off') {
    return (
      <div className="px-2.5 py-2 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 text-[11px] font-semibold text-[var(--text-muted)] text-center select-none">
        Off / Rest
      </div>
    );
  }

  // Easy / Base Run & Long Run: Pure numeric minutes box + hardcoded suffix
  if (category === 'Easy / Base Run' || category === 'Long Run') {
    const isLong = category === 'Long Run';
    const suffix = isLong ? 'min Long Run' : 'min Easy Run';
    return (
      <div className="space-y-1">
        <div
          className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 bg-[var(--bg-input)] focus-within:border-[#C8A951] ${
            isEdited ? 'border-[#C8A951]/70' : 'border-[var(--border-subtle)]'
          }`}
        >
          <input
            type="number"
            min={0}
            max={240}
            step={1}
            value={fields.minutes ?? ''}
            onChange={(e) => onUpdateFields({ minutes: parseOptionalInt(e.target.value) })}
            placeholder={isLong ? '60' : '40'}
            aria-label={`${group} ${suffix}`}
            className="w-12 px-1.5 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-[#C8A951]"
          />
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] select-none whitespace-nowrap">
            {suffix}
          </span>
        </div>

        <div className="flex items-center justify-end min-h-[16px]">
          {isLinked && (
            <span
              title="Auto-synced from Blue"
              className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[var(--blue-soft)] text-[var(--blue)]"
            >
              Auto ({isLong ? '-5m' : '-3m'})
            </span>
          )}
          {isEdited && onRelink && (
            <button
              type="button"
              onClick={onRelink}
              title="Manually edited — click to re-sync from Blue"
              className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-[var(--gold-soft)] text-[#9A781E] dark:text-[#E2C56A] hover:underline"
            >
              <Link2 className="w-2.5 h-2.5" />
              Sync
            </button>
          )}
          {showPostseasonFallback && !fields.minutes && (
            <span className="text-[10px] text-[var(--text-muted)]">
              Fallback: {group === 'Varsity' ? 'Blue' : 'Gold'}
            </span>
          )}
        </div>
      </div>
    );
  }

  // Premeet: minutes box + hardcoded "min Premeet" + optional note
  if (category === 'Premeet') {
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-2 py-1 bg-[var(--bg-input)] focus-within:border-[#C8A951]">
          <input
            type="number"
            min={0}
            max={120}
            value={fields.minutes ?? ''}
            onChange={(e) => onUpdateFields({ minutes: parseOptionalInt(e.target.value) })}
            placeholder="25"
            aria-label={`${group} premeet minutes`}
            className="w-11 px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-[#C8A951]"
          />
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] select-none whitespace-nowrap">
            min Premeet
          </span>
        </div>
        <input
          type="text"
          value={fields.mainWorkout ?? ''}
          onChange={(e) => onUpdateFields({ mainWorkout: e.target.value })}
          placeholder="Optional note (+ 4x100m)"
          aria-label={`${group} premeet note`}
          className="w-full px-2 py-0.5 rounded border border-[var(--border-subtle)]/70 bg-transparent text-[11px] text-[var(--text-secondary)] focus:bg-[var(--bg-input)] focus:outline-none focus:border-[#C8A951]"
        />
      </div>
    );
  }

  // Recovery / XT: minutes box + "min" + activity
  if (category === 'Recovery / XT') {
    return (
      <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] p-1.5 bg-[var(--bg-input)] focus-within:border-[#C8A951]">
        <input
          type="number"
          min={0}
          max={180}
          value={fields.minutes ?? ''}
          onChange={(e) => onUpdateFields({ minutes: parseOptionalInt(e.target.value) })}
          placeholder="30"
          aria-label={`${group} recovery minutes`}
          className="w-11 px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-[#C8A951]"
        />
        <span className="text-[10px] font-semibold text-[var(--text-muted)] select-none">min</span>
        <input
          type="text"
          value={fields.mainWorkout ?? ''}
          onChange={(e) => onUpdateFields({ mainWorkout: e.target.value })}
          placeholder="Bike / Easy"
          aria-label={`${group} recovery activity`}
          className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium focus:outline-none focus:border-[#C8A951]"
        />
      </div>
    );
  }

  // Shared Warmup & Cooldown row for Tempo, PPM, Progression, Fartlek, Intervals, Race / Meet
  const wuCdRow = (
    <div className="grid grid-cols-2 gap-1">
      <label className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)]/80 text-[10px] font-bold text-[var(--text-muted)]">
        <span>WU</span>
        <span className="inline-flex items-center gap-0.5">
          <input
            type="number"
            min={0}
            max={60}
            value={fields.warmupMin ?? ''}
            onChange={(e) => onUpdateFields({ warmupMin: parseOptionalInt(e.target.value) })}
            placeholder="10"
            aria-label={`${group} warmup minutes`}
            className="w-9 px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-[11px] font-bold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
          />
          <span>m</span>
        </span>
      </label>

      <label className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)]/80 text-[10px] font-bold text-[var(--text-muted)]">
        <span>CD</span>
        <span className="inline-flex items-center gap-0.5">
          <input
            type="number"
            min={0}
            max={60}
            value={fields.cooldownMin ?? ''}
            onChange={(e) => onUpdateFields({ cooldownMin: parseOptionalInt(e.target.value) })}
            placeholder="10"
            aria-label={`${group} cooldown minutes`}
            className="w-9 px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-[11px] font-bold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
          />
          <span>m</span>
        </span>
      </label>
    </div>
  );

  // Fartlek: WU + CD + Reps × On Time / Rec Time
  if (category === 'Fartlek') {
    return (
      <div className="space-y-1">
        {wuCdRow}
        <div className="grid grid-cols-3 gap-1">
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Reps</span>
            <input
              type="number"
              min={1}
              max={40}
              value={fields.reps ?? ''}
              onChange={(e) => onUpdateFields({ reps: parseOptionalInt(e.target.value) })}
              placeholder="8"
              aria-label={`${group} fartlek reps`}
              className="w-full px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
            />
          </label>
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">On Time</span>
            <input
              type="text"
              value={fields.workTime ?? ''}
              onChange={(e) => onUpdateFields({ workTime: e.target.value })}
              placeholder="2:00"
              aria-label={`${group} fartlek on time`}
              className="w-full px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
            />
          </label>
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Rec Time</span>
            <input
              type="text"
              value={fields.recovery ?? ''}
              onChange={(e) => onUpdateFields({ recovery: e.target.value })}
              placeholder="1:00"
              aria-label={`${group} fartlek recovery time`}
              className="w-full px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
            />
          </label>
        </div>
      </div>
    );
  }

  // Intervals: WU + CD + Reps × Distance / Recovery
  if (category === 'Intervals') {
    return (
      <div className="space-y-1">
        {wuCdRow}
        <div className="grid grid-cols-3 gap-1">
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Reps</span>
            <input
              type="number"
              min={1}
              max={40}
              value={fields.reps ?? ''}
              onChange={(e) => onUpdateFields({ reps: parseOptionalInt(e.target.value) })}
              placeholder="5"
              aria-label={`${group} interval reps`}
              className="w-full px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
            />
          </label>
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Dist</span>
            <input
              type="text"
              value={fields.workDistance ?? ''}
              onChange={(e) => onUpdateFields({ workDistance: e.target.value })}
              placeholder="1000m"
              aria-label={`${group} interval distance`}
              className="w-full px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] focus:outline-none focus:border-[#C8A951]"
            />
          </label>
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Rec</span>
            <input
              type="text"
              value={fields.recovery ?? ''}
              onChange={(e) => onUpdateFields({ recovery: e.target.value })}
              placeholder="2:00"
              aria-label={`${group} interval recovery`}
              className="w-full px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
            />
          </label>
        </div>
      </div>
    );
  }

  // Tempo, PPM, Progression, Race / Meet: WU + CD + Workout box
  const mainPlaceholder =
    category === 'Tempo'
      ? 'e.g. 20 min Tempo'
      : category === 'PPM'
        ? 'e.g. 3 mi PPM'
        : category === 'Progression'
          ? 'e.g. 25m Easy→Tempo'
          : 'e.g. 5K / 1600m';

  return (
    <div className="space-y-1">
      {wuCdRow}
      <input
        type="text"
        value={fields.mainWorkout ?? ''}
        onChange={(e) => onUpdateFields({ mainWorkout: e.target.value })}
        placeholder={mainPlaceholder}
        aria-label={`${group} ${category} workout`}
        className="w-full px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold focus:outline-none focus:border-[#C8A951]"
      />
    </div>
  );
}

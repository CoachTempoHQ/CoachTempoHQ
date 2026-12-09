import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import type {
  AnyTrainingGroup,
  DisciplineId,
  DistanceUnit,
  DurationUnit,
  GroupPrescription,
  RecoveryUnit,
  StructuredCellFields,
  TenantWorkoutType,
  VolumeUnit,
  WorkoutCategory,
} from '../../types/domain';
import {
  HURDLE_HEIGHT_OPTIONS,
  HURDLE_RHYTHM_OPTIONS,
  HURDLE_SPACING_OPTIONS,
  RACE_DISTANCES,
  RECOVERY_ACTIVITIES,
  isHurdleCategory,
  parsePrescriptionToStructured,
} from '../../engine/cellFormatter';
import { resolveWorkoutTemplate } from '../../lib/disciplines';

interface PlannerCellEditorProps {
  category: WorkoutCategory;
  prescription: GroupPrescription | undefined;
  group: AnyTrainingGroup;
  groupLabel?: string;
  leaderLabel?: string;
  midBandLabel?: string;
  autoCutdownMin?: number;
  isLinked: boolean;
  isEdited: boolean;
  showPostseasonFallback?: boolean;
  allowMilesOnEasyLong?: boolean;
  defaultVolumeUnit?: VolumeUnit;
  raceDistances?: readonly string[];
  workoutTypes?: TenantWorkoutType[];
  availableCategories?: TenantWorkoutType[];
  overrideCategory?: WorkoutCategory | null;
  bandDiscipline?: DisciplineId;
  onUpdateFields: (patch: Partial<StructuredCellFields>) => void;
  onRelink?: () => void;
  onChangeOverrideCategory?: (nextCategory: WorkoutCategory | null) => void;
}

function parseOptionalInt(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function parseOptionalNum(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export function PlannerCellEditor({
  category,
  prescription,
  group,
  groupLabel,
  leaderLabel = 'Blue',
  midBandLabel = 'Gold',
  autoCutdownMin,
  isLinked,
  isEdited,
  showPostseasonFallback = false,
  allowMilesOnEasyLong = true,
  defaultVolumeUnit = 'min',
  raceDistances,
  workoutTypes,
  availableCategories,
  overrideCategory = null,
  bandDiscipline,
  onUpdateFields,
  onRelink,
  onChangeOverrideCategory,
}: PlannerCellEditorProps) {
  const [showHurdlePanel, setShowHurdlePanel] = useState(false);
  const [showTypeSelect, setShowTypeSelect] = useState(false);
  const [emptyUnitOverride, setEmptyUnitOverride] = useState<VolumeUnit | null>(null);
  const displayGroup = groupLabel ?? group;
  const effectiveCategory = overrideCategory ?? prescription?.workoutCategory ?? category;
  const resolvedTemplate = resolveWorkoutTemplate(effectiveCategory, workoutTypes);
  const fields = parsePrescriptionToStructured(prescription, effectiveCategory, workoutTypes);
  const availableRaceDistances =
    raceDistances && raceDistances.length > 0 ? raceDistances : RACE_DISTANCES;
  const isOverridden = Boolean(overrideCategory);

  useEffect(() => {
    setEmptyUnitOverride(null);
  }, [effectiveCategory]);

  const overrideSelector =
    availableCategories && availableCategories.length > 1 && onChangeOverrideCategory ? (
      <div className="flex items-center justify-between gap-1 pt-0.5">
        {isOverridden || showTypeSelect ? (
          <select
            aria-label={`${displayGroup} workout type override`}
            value={overrideCategory ?? ''}
            autoFocus={showTypeSelect && !isOverridden}
            onBlur={() => {
              if (!isOverridden) setShowTypeSelect(false);
            }}
            onChange={(e) => {
              const val = e.target.value;
              onChangeOverrideCategory(val ? (val as WorkoutCategory) : null);
              if (!val) setShowTypeSelect(false);
            }}
            className={`max-w-full px-1.5 py-0.5 rounded border text-[10px] font-semibold truncate ${
              isOverridden
                ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)] text-[var(--text-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
            title="Override workout type for this band only"
          >
            <option value="">Day: {category}</option>
            {availableCategories
              .filter((wt) => wt.label !== category)
              .map((wt) => (
                <option key={wt.id} value={wt.label}>
                  {wt.label}
                </option>
              ))}
          </select>
        ) : (
          <button
            type="button"
            onClick={() => setShowTypeSelect(true)}
            aria-label={`Override workout type for ${displayGroup}`}
            title="Override workout type for this band only"
            className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--brand-accent)] px-1 py-0.5 rounded transition"
          >
            · Type
          </button>
        )}
      </div>
    ) : null;

  if (effectiveCategory === 'Off' || resolvedTemplate === 'off') {
    return (
      <div className="space-y-1">
        <div className="px-2.5 py-2 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 text-[11px] font-semibold text-[var(--text-muted)] text-center select-none">
          Off / Rest
        </div>
        {overrideSelector}
      </div>
    );
  }

  // Easy / Base Run, Long Run & custom duration categories
  if (
    effectiveCategory === 'Easy / Base Run' ||
    effectiveCategory === 'Long Run' ||
    (resolvedTemplate === 'duration' && effectiveCategory !== 'Premeet')
  ) {
    const isLong = effectiveCategory === 'Long Run';
    const baseName =
      effectiveCategory === 'Long Run'
        ? 'Long Run'
        : effectiveCategory === 'Easy / Base Run'
          ? 'Easy Run'
          : effectiveCategory;
    const isMilesUnit =
      allowMilesOnEasyLong &&
      (fields.miles != null
        ? true
        : fields.minutes != null
          ? false
          : (emptyUnitOverride ?? defaultVolumeUnit) === 'mi');
    const suffix = isMilesUnit ? `mi ${baseName}` : `min ${baseName}`;
    const displayVal = isMilesUnit ? fields.miles ?? '' : fields.minutes ?? '';

    return (
      <div className="space-y-1">
        <div
          className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 bg-[var(--bg-input)] focus-within:border-[var(--brand-accent)] ${
            isEdited ? 'border-[var(--brand-accent)]/70' : 'border-[var(--border-subtle)]'
          }`}
        >
          <input
            type="number"
            min={0}
            max={isMilesUnit ? 40 : 240}
            step={isMilesUnit ? 0.5 : 1}
            value={displayVal}
            onChange={(e) =>
              isMilesUnit
                ? onUpdateFields({ miles: parseOptionalNum(e.target.value), minutes: null })
                : onUpdateFields({ minutes: parseOptionalInt(e.target.value), miles: null })
            }
            placeholder={isMilesUnit ? (isLong ? '14' : '6') : isLong ? '60' : '40'}
            aria-label={`${displayGroup} ${suffix}`}
            className="w-12 px-1.5 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-[var(--brand-accent)]"
          />
          {allowMilesOnEasyLong && (
            <button
              type="button"
              onClick={() => {
                if (isMilesUnit) {
                  if (fields.miles != null) {
                    onUpdateFields({ minutes: Math.round(fields.miles * 8), miles: null });
                  } else {
                    setEmptyUnitOverride('min');
                  }
                } else if (fields.minutes != null) {
                  onUpdateFields({
                    miles: Math.round((fields.minutes / 8) * 2) / 2,
                    minutes: null,
                  });
                } else {
                  setEmptyUnitOverride('mi');
                }
              }}
              title="Toggle minutes / miles"
              aria-label={`Toggle ${displayGroup} volume unit`}
              className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-bold text-[var(--text-primary)]"
            >
              {isMilesUnit ? 'mi' : 'min'}
            </button>
          )}
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] select-none whitespace-nowrap">
            {allowMilesOnEasyLong ? baseName : suffix}
          </span>
        </div>

        <div className="flex items-center justify-between gap-1 min-h-[16px]">
          <div className="min-w-0 flex-1">{overrideSelector}</div>
          {isLinked && !overrideCategory && (
            <span
              title={`Auto-synced from ${leaderLabel}`}
              className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[var(--blue-soft)] text-[var(--blue)]"
            >
              Auto (
              {autoCutdownMin != null
                ? autoCutdownMin === 0
                  ? '0m'
                  : `-${autoCutdownMin}m`
                : isLong
                  ? '-5m'
                  : '-3m'}
              )
            </span>
          )}
          {isEdited && onRelink && !overrideCategory && (
            <button
              type="button"
              onClick={onRelink}
              title={`Manually edited — click to re-sync from ${leaderLabel}`}
              className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-[var(--gold-soft)] text-[#9A781E] dark:text-[#E2C56A] hover:underline"
            >
              <Link2 className="w-2.5 h-2.5" />
              Sync
            </button>
          )}
          {showPostseasonFallback && !fields.minutes && (
            <span className="text-[10px] text-[var(--text-muted)]">
              Fallback: {group === 'Varsity' ? leaderLabel : midBandLabel}
            </span>
          )}
        </div>
      </div>
    );
  }

  // Dedicated Hurdle Rhythm / Technique Prescription Editor
  if (isHurdleCategory(effectiveCategory) && resolvedTemplate !== 'reps_sets') {
    return (
      <div className="space-y-1">
        <div className="grid grid-cols-3 gap-1">
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Reps</span>
            <input
              type="number"
              min={1}
              max={20}
              value={fields.reps ?? ''}
              onChange={(e) => onUpdateFields({ reps: parseOptionalInt(e.target.value) })}
              placeholder="4"
              aria-label={`${displayGroup} hurdle reps`}
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center text-xs font-bold text-[var(--text-primary)] tabular-nums"
            />
          </label>
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5"># Hurdles</span>
            <input
              type="number"
              min={1}
              max={12}
              value={fields.hurdleCount ?? ''}
              onChange={(e) => onUpdateFields({ hurdleCount: parseOptionalInt(e.target.value) })}
              placeholder="5"
              aria-label={`${displayGroup} hurdle count`}
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center text-xs font-bold text-[var(--text-primary)] tabular-nums"
            />
          </label>
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Rhythm</span>
            <select
              value={fields.hurdleRhythm ?? ''}
              onChange={(e) => onUpdateFields({ hurdleRhythm: e.target.value })}
              aria-label={`${displayGroup} hurdle rhythm`}
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px] font-bold text-[var(--text-primary)]"
            >
              <option value="">&mdash;</option>
              {HURDLE_RHYTHM_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-5 gap-1">
          <label className="col-span-2 flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Height</span>
            <select
              value={fields.hurdleHeight ?? ''}
              onChange={(e) => onUpdateFields({ hurdleHeight: e.target.value })}
              aria-label={`${displayGroup} hurdle height`}
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px] font-bold text-[var(--text-primary)]"
            >
              <option value="">&mdash;</option>
              {HURDLE_HEIGHT_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-3 flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Spacing</span>
            <select
              value={fields.hurdleSpacing ?? ''}
              onChange={(e) => onUpdateFields({ hurdleSpacing: e.target.value })}
              aria-label={`${displayGroup} hurdle spacing`}
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px] font-semibold text-[var(--text-primary)] truncate"
            >
              <option value="">Race / Default</option>
              {HURDLE_SPACING_OPTIONS.map((sp) => (
                <option key={sp} value={sp}>
                  {sp}
                </option>
              ))}
            </select>
          </label>
        </div>

        <input
          type="text"
          value={fields.workTime ?? ''}
          onChange={(e) => onUpdateFields({ workTime: e.target.value })}
          placeholder="Rest & cues (e.g. 4m rest, quick trail leg)"
          aria-label={`${displayGroup} hurdle notes`}
          className="w-full px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-secondary)] focus:outline-none focus:border-[var(--brand-accent)]"
        />
        {overrideSelector}
      </div>
    );
  }

  // Freeform / Drill Notes template (Plyos / Lift, custom freeform workouts)
  if (resolvedTemplate === 'freeform') {
    return (
      <div className="space-y-1">
        <input
          type="text"
          value={fields.mainWorkout ?? ''}
          onChange={(e) => onUpdateFields({ mainWorkout: e.target.value })}
          placeholder={
            bandDiscipline === 'hurdles'
              ? `${effectiveCategory} (e.g. 4 x 5H 3-step)`
              : `${effectiveCategory} workout...`
          }
          aria-label={`${displayGroup} ${effectiveCategory} workout`}
          className="w-full px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-accent)]"
        />
        <input
          type="text"
          value={fields.workTime ?? ''}
          onChange={(e) => onUpdateFields({ workTime: e.target.value })}
          placeholder={
            bandDiscipline === 'hurdles'
              ? 'Cues, hurdle height/spacing, rest...'
              : 'Notes, cues, or recovery...'
          }
          aria-label={`${displayGroup} ${effectiveCategory} notes`}
          className="w-full px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-secondary)] focus:outline-none focus:border-[var(--brand-accent)]"
        />
        {overrideSelector}
      </div>
    );
  }

  // Premeet: pure numeric minutes box + hardcoded "min Premeet"
  if (effectiveCategory === 'Premeet') {
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-2 py-1.5 bg-[var(--bg-input)] focus-within:border-[#C8A951]">
          <input
            type="number"
            min={0}
            max={120}
            step={1}
            value={fields.minutes ?? ''}
            onChange={(e) => onUpdateFields({ minutes: parseOptionalInt(e.target.value) })}
            placeholder="25"
            aria-label={`${group} premeet minutes`}
            className="w-12 px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-[#C8A951]"
          />
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] select-none whitespace-nowrap">
            min Premeet
          </span>
        </div>
        {overrideSelector}
      </div>
    );
  }

  // Recovery / XT: minutes box + "min" + preset activity dropdown
  if (effectiveCategory === 'Recovery / XT' || resolvedTemplate === 'recovery') {
    const activity = fields.mainWorkout || 'Recovery Run';
    const isPreset = (RECOVERY_ACTIVITIES as readonly string[]).includes(activity);
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] p-1.5 bg-[var(--bg-input)] focus-within:border-[#C8A951]">
          <input
            type="number"
            min={0}
            max={180}
            step={1}
            value={fields.minutes ?? ''}
            onChange={(e) => onUpdateFields({ minutes: parseOptionalInt(e.target.value) })}
            placeholder="30"
            aria-label={`${group} recovery minutes`}
            className="w-11 px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-[#C8A951]"
          />
          <span className="text-[10px] font-semibold text-[var(--text-muted)] select-none">min</span>
          <select
            value={isPreset ? activity : 'Recovery Run'}
            onChange={(e) => onUpdateFields({ mainWorkout: e.target.value })}
            aria-label={`${group} recovery activity`}
            className="flex-1 min-w-0 px-1.5 py-1 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px] font-semibold focus:outline-none focus:border-[#C8A951]"
          >
            {RECOVERY_ACTIVITIES.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>
        {overrideSelector}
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

  // Fartlek: WU + CD + Reps × On [num][m|s] / Rec [num][m|s]
  if (effectiveCategory === 'Fartlek') {
    const workUnit: DurationUnit = fields.workUnit === 'sec' ? 'sec' : 'min';
    const recUnit: DurationUnit = fields.recoveryUnit === 'sec' ? 'sec' : 'min';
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
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center text-xs font-bold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
            />
          </label>

          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">On</span>
            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] overflow-hidden focus-within:border-[#C8A951]">
              <input
                type="number"
                min={0}
                max={600}
                step="any"
                value={fields.workAmount ?? ''}
                onChange={(e) => onUpdateFields({ workAmount: parseOptionalNum(e.target.value) })}
                placeholder="2"
                aria-label={`${group} fartlek on amount`}
                className="w-full min-w-0 px-1 py-1 bg-transparent text-center text-xs font-bold text-[var(--text-primary)] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateFields({ workUnit: workUnit === 'min' ? 'sec' : 'min' })
                }
                title="Toggle min / sec"
                className="shrink-0 px-1 py-1 bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-secondary)] border-l border-[var(--border-subtle)]"
              >
                {workUnit === 'min' ? 'm' : 's'}
              </button>
            </div>
          </label>

          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Rec</span>
            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] overflow-hidden focus-within:border-[#C8A951]">
              <input
                type="number"
                min={0}
                max={600}
                step="any"
                value={fields.recoveryAmount ?? ''}
                onChange={(e) =>
                  onUpdateFields({ recoveryAmount: parseOptionalNum(e.target.value) })
                }
                placeholder="1"
                aria-label={`${group} fartlek recovery amount`}
                className="w-full min-w-0 px-1 py-1 bg-transparent text-center text-xs font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateFields({ recoveryUnit: recUnit === 'min' ? 'sec' : 'min' })
                }
                title="Toggle min / sec"
                className="shrink-0 px-1 py-1 bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-secondary)] border-l border-[var(--border-subtle)]"
              >
                {recUnit === 'min' ? 'm' : 's'}
              </button>
            </div>
          </label>
        </div>
        {overrideSelector}
      </div>
    );
  }

  // Intervals: WU + CD + Reps × Dist [num][m|mi] / Rec [num][m|s|jog-m]
  if (effectiveCategory === 'Intervals') {
    const distUnit: DistanceUnit = fields.workUnit === 'mi' ? 'mi' : 'm';
    const recUnit: RecoveryUnit =
      fields.recoveryUnit === 'sec' || fields.recoveryUnit === 'm'
        ? fields.recoveryUnit
        : 'min';
    const nextRecUnit: Record<RecoveryUnit, RecoveryUnit> = {
      min: 'sec',
      sec: 'm',
      m: 'min',
    };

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
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center text-xs font-bold text-[var(--text-primary)] tabular-nums focus:outline-none focus:border-[#C8A951]"
            />
          </label>

          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Dist</span>
            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] overflow-hidden focus-within:border-[#C8A951]">
              <input
                type="number"
                min={0}
                max={10000}
                step={distUnit === 'mi' ? 0.25 : 50}
                value={fields.workAmount ?? ''}
                onChange={(e) => onUpdateFields({ workAmount: parseOptionalNum(e.target.value) })}
                placeholder={distUnit === 'mi' ? '1' : '1000'}
                aria-label={`${group} interval distance`}
                className="w-full min-w-0 px-1 py-1 bg-transparent text-center text-xs font-bold text-[var(--text-primary)] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateFields({ workUnit: distUnit === 'm' ? 'mi' : 'm' })
                }
                title="Toggle meters / miles"
                className="shrink-0 px-1 py-1 bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-secondary)] border-l border-[var(--border-subtle)]"
              >
                {distUnit}
              </button>
            </div>
          </label>

          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Rec</span>
            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] overflow-hidden focus-within:border-[#C8A951]">
              <input
                type="number"
                min={0}
                max={2000}
                step="any"
                value={fields.recoveryAmount ?? ''}
                onChange={(e) =>
                  onUpdateFields({ recoveryAmount: parseOptionalNum(e.target.value) })
                }
                placeholder="2"
                aria-label={`${group} interval recovery`}
                className="w-full min-w-0 px-1 py-1 bg-transparent text-center text-xs font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onUpdateFields({ recoveryUnit: nextRecUnit[recUnit] })}
                title="Cycle recovery unit: min / sec / meters"
                className="shrink-0 px-1 py-1 bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-secondary)] border-l border-[var(--border-subtle)]"
              >
                {recUnit === 'min' ? 'm' : recUnit === 'sec' ? 's' : 'jog'}
              </button>
            </div>
          </label>
        </div>
        {overrideSelector}
      </div>
    );
  }

  // Sprint / Hurdle / Custom Reps & Sets template: Sets × Reps × Amount (m | s | min) + Rest + % Effort
  if (resolvedTemplate === 'reps_sets') {
    const workUnit =
      fields.workUnit === 'sec' || fields.workUnit === 'min' || fields.workUnit === 'mi'
        ? fields.workUnit
        : 'm';
    const nextWorkUnit: Record<string, 'm' | 'sec' | 'min'> = {
      m: 'sec',
      sec: 'min',
      min: 'm',
      mi: 'm',
    };
    const recUnit: RecoveryUnit =
      fields.recoveryUnit === 'sec' || fields.recoveryUnit === 'm'
        ? fields.recoveryUnit
        : 'min';
    const nextRecUnit: Record<RecoveryUnit, RecoveryUnit> = {
      min: 'sec',
      sec: 'm',
      m: 'min',
    };

    const hasHurdleData = Boolean(
      fields.hurdleCount ||
        fields.hurdleHeight ||
        fields.hurdleSpacing ||
        fields.hurdleRhythm
    );
    const showHurdles =
      hasHurdleData ||
      showHurdlePanel ||
      (bandDiscipline === 'hurdles' && isHurdleCategory(effectiveCategory));

    return (
      <div className="space-y-1">
        <div className="grid grid-cols-3 gap-1">
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Sets</span>
            <input
              type="number"
              min={1}
              max={12}
              value={fields.sets ?? ''}
              onChange={(e) => onUpdateFields({ sets: parseOptionalInt(e.target.value) })}
              placeholder="1"
              aria-label={`${displayGroup} sets`}
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center text-xs font-bold text-[var(--text-primary)] tabular-nums"
            />
          </label>
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Reps</span>
            <input
              type="number"
              min={1}
              max={30}
              value={fields.reps ?? ''}
              onChange={(e) => onUpdateFields({ reps: parseOptionalInt(e.target.value) })}
              placeholder="4"
              aria-label={`${displayGroup} reps`}
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center text-xs font-bold text-[var(--text-primary)] tabular-nums"
            />
          </label>
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">% Effort</span>
            <input
              type="number"
              min={50}
              max={100}
              value={fields.intensityPct ?? ''}
              onChange={(e) => onUpdateFields({ intensityPct: parseOptionalInt(e.target.value) })}
              placeholder="95"
              aria-label={`${displayGroup} effort percent`}
              className="w-full px-1 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center text-xs font-bold text-[var(--text-primary)] tabular-nums"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-1">
          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Dist / Time</span>
            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] overflow-hidden">
              <input
                type="number"
                min={0}
                max={2000}
                step="any"
                value={fields.workAmount ?? ''}
                onChange={(e) => onUpdateFields({ workAmount: parseOptionalNum(e.target.value) })}
                placeholder="150"
                aria-label={`${displayGroup} rep distance or time`}
                className="w-full min-w-0 px-1 py-1 bg-transparent text-center text-xs font-bold text-[var(--text-primary)] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onUpdateFields({ workUnit: nextWorkUnit[workUnit] })}
                title="Cycle unit: m / sec / min"
                className="shrink-0 px-1 py-1 bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-secondary)] border-l border-[var(--border-subtle)]"
              >
                {workUnit === 'sec' ? 's' : workUnit}
              </button>
            </div>
          </label>

          <label className="flex flex-col text-[9px] font-bold uppercase text-[var(--text-muted)]">
            <span className="px-0.5">Rep Rest</span>
            <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] overflow-hidden">
              <input
                type="number"
                min={0}
                max={600}
                step="any"
                value={fields.recoveryAmount ?? ''}
                onChange={(e) =>
                  onUpdateFields({ recoveryAmount: parseOptionalNum(e.target.value) })
                }
                placeholder="4"
                aria-label={`${displayGroup} rep rest`}
                className="w-full min-w-0 px-1 py-1 bg-transparent text-center text-xs font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onUpdateFields({ recoveryUnit: nextRecUnit[recUnit] })}
                title="Cycle rest unit: min / sec / m"
                className="shrink-0 px-1 py-1 bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-secondary)] border-l border-[var(--border-subtle)]"
              >
                {recUnit === 'min' ? 'm' : recUnit === 'sec' ? 's' : 'jog'}
              </button>
            </div>
          </label>
        </div>

        {showHurdles && (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 space-y-1">
            <div className="flex items-center justify-between text-[9px] font-bold uppercase text-[var(--text-muted)]">
              <span>Hurdle Specs</span>
              <button
                type="button"
                onClick={() => {
                  setShowHurdlePanel(false);
                  onUpdateFields({
                    hurdleCount: null,
                    hurdleHeight: '',
                    hurdleSpacing: '',
                    hurdleRhythm: '',
                  });
                }}
                className="text-[9px] text-[var(--rose)] hover:underline"
              >
                Clear
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <input
                type="number"
                min={1}
                max={12}
                value={fields.hurdleCount ?? ''}
                onChange={(e) =>
                  onUpdateFields({ hurdleCount: parseOptionalInt(e.target.value) })
                }
                placeholder="#H (e.g. 5)"
                aria-label={`${displayGroup} hurdle count`}
                className="w-full px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-bold text-center tabular-nums"
              />
              <select
                value={fields.hurdleHeight ?? ''}
                onChange={(e) => onUpdateFields({ hurdleHeight: e.target.value })}
                aria-label={`${displayGroup} hurdle height`}
                className="w-full px-1 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold"
              >
                <option value="">Height</option>
                {HURDLE_HEIGHT_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
              <select
                value={fields.hurdleRhythm ?? ''}
                onChange={(e) => onUpdateFields({ hurdleRhythm: e.target.value })}
                aria-label={`${displayGroup} hurdle rhythm`}
                className="w-full px-1 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold"
              >
                <option value="">Rhythm</option>
                {HURDLE_RHYTHM_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                value={fields.hurdleSpacing ?? ''}
                onChange={(e) => onUpdateFields({ hurdleSpacing: e.target.value })}
                aria-label={`${displayGroup} hurdle spacing`}
                className="w-full px-1 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold truncate"
              >
                <option value="">Spacing</option>
                {HURDLE_SPACING_OPTIONS.map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-1">
          <div className="min-w-0 flex-1">{overrideSelector}</div>
          {!showHurdles && (
            <button
              type="button"
              onClick={() => setShowHurdlePanel(true)}
              className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--brand-accent)]"
            >
              + Hurdles
            </button>
          )}
        </div>
      </div>
    );
  }

  // Race / Meet: WU + CD + preset distance dropdown
  if (effectiveCategory === 'Race / Meet' || resolvedTemplate === 'race') {
    const raceDist = fields.mainWorkout || availableRaceDistances[0] || '5K';
    const isPreset = (availableRaceDistances as readonly string[]).includes(raceDist);
    return (
      <div className="space-y-1">
        {wuCdRow}
        <select
          value={isPreset ? raceDist : availableRaceDistances[0] ?? '5K'}
          onChange={(e) => onUpdateFields({ mainWorkout: e.target.value })}
          aria-label={`${displayGroup} race distance`}
          className="w-full px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold focus:outline-none focus:border-[var(--brand-accent)]"
        >
          {availableRaceDistances.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        {overrideSelector}
      </div>
    );
  }

  // PPM: WU + CD + numeric box + [mi | min] unit toggle + hardcoded PPM
  if (effectiveCategory === 'PPM') {
    const unit: 'min' | 'mi' = fields.mainUnit === 'min' ? 'min' : 'mi';
    return (
      <div className="space-y-1">
        {wuCdRow}
        <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 bg-[var(--bg-input)] focus-within:border-[#C8A951]">
          <input
            type="number"
            min={0}
            max={120}
            step={unit === 'mi' ? 0.5 : 1}
            value={fields.mainValue ?? ''}
            onChange={(e) => onUpdateFields({ mainValue: parseOptionalNum(e.target.value) })}
            placeholder={unit === 'mi' ? '3' : '20'}
            aria-label={`${group} PPM volume`}
            className="w-12 px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-[#C8A951]"
          />
          <button
            type="button"
            onClick={() => onUpdateFields({ mainUnit: unit === 'mi' ? 'min' : 'mi' })}
            title="Toggle miles / minutes"
            className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-bold text-[var(--text-primary)]"
          >
            {unit}
          </button>
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] select-none">
            PPM
          </span>
        </div>
        {overrideSelector}
      </div>
    );
  }

  // Tempo, Progression & custom WU/Main/CD categories
  const unit: VolumeUnit =
    fields.mainValue != null
      ? fields.mainUnit === 'mi'
        ? 'mi'
        : 'min'
      : emptyUnitOverride ?? defaultVolumeUnit;
  const suffixLabel = effectiveCategory;
  return (
    <div className="space-y-1">
      {wuCdRow}
      <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 bg-[var(--bg-input)] focus-within:border-[#C8A951]">
        <input
          type="number"
          min={0}
          max={unit === 'mi' ? 40 : 120}
          step={unit === 'mi' ? 0.5 : 1}
          value={fields.mainValue ?? ''}
          onChange={(e) =>
            onUpdateFields({
              mainValue:
                unit === 'mi'
                  ? parseOptionalNum(e.target.value)
                  : parseOptionalInt(e.target.value),
              mainUnit: unit,
            })
          }
          placeholder={unit === 'mi' ? '4' : effectiveCategory === 'Tempo' ? '20' : '25'}
          aria-label={`${displayGroup} ${unit} ${suffixLabel}`}
          className="w-12 px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-[#C8A951]"
        />
        <button
          type="button"
          onClick={() => {
            const nextUnit: VolumeUnit = unit === 'mi' ? 'min' : 'mi';
            if (fields.mainValue != null) {
              const converted =
                nextUnit === 'min'
                  ? Math.round(fields.mainValue * 7)
                  : Math.round((fields.mainValue / 7) * 2) / 2;
              onUpdateFields({ mainValue: converted, mainUnit: nextUnit });
            } else {
              setEmptyUnitOverride(nextUnit);
            }
          }}
          title="Toggle miles / minutes"
          aria-label={`Toggle ${displayGroup} ${effectiveCategory} unit`}
          className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-bold text-[var(--text-primary)]"
        >
          {unit}
        </button>
        <span className="text-[11px] font-semibold text-[var(--text-secondary)] select-none whitespace-nowrap">
          {suffixLabel}
        </span>
      </div>
      {overrideSelector}
    </div>
  );
}

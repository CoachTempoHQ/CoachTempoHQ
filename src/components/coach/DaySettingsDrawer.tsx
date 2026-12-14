import { useState } from 'react';
import { Calendar, Plus, Repeat, Trash2, X } from 'lucide-react';
import type {
  CoachingMode,
  DisciplineId,
  PaceZone,
  Routine,
  TenantWorkoutType,
  TrainingBand,
  WorkoutCategory,
} from '../../types/domain';
import {
  createRunStepId,
  mapVdotZoneToPaceZoneId,
  normalizeStructuredSteps,
  type RunLeafStep,
  type RunStepDistanceUnit,
  type RunStepIntensity,
  type RunWorkoutNode,
} from '../../types/running';
import { PracticeFlowEditor } from './PracticeFlowEditor';
import {
  isStridesRoutineName,
  stripStridesRoutineName,
  syncPracticeFlowWithRoutines,
} from '../../lib/practiceFlow';
import { getAutoStridesForWeek } from '../../engine/schedule';
import { defaultPaceZoneForCategory } from '../../engine/vdot';
import {
  ALL_WORKOUT_CATEGORIES,
  LOCATION_PRESETS,
  PRACTICE_TIME_PRESETS,
  STRIDE_EFFORT_PRESETS,
} from '../../engine/cellFormatter';
import { changeDayCategoryInDraft, type WeeklyDraftDay } from '../../engine/weeklyPlanner';

const PACE_ZONES: { value: PaceZone; label: string }[] = [
  { value: 'Easy', label: 'Easy / Long' },
  { value: 'Tempo_Low', label: 'Tempo Low' },
  { value: 'Tempo_25', label: '25m Tempo' },
  { value: 'Tempo_30', label: '30m Tempo' },
  { value: 'Tempo_45', label: '45m Tempo' },
  { value: 'Tempo_High', label: 'Tempo High' },
  { value: '5K_Mile', label: '5K (Mile)' },
  { value: '5K_1K', label: '5K (1K)' },
  { value: 'vVO2_Mile', label: 'vVO2 (Mile)' },
  { value: 'vVO2_1K', label: 'vVO2 (1K)' },
  { value: '3200m', label: '3200m' },
  { value: '1600m', label: '1600m' },
  { value: '800m', label: '800m' },
  { value: 'Half_Marathon', label: 'Half Marathon' },
  { value: 'Marathon', label: 'Marathon' },
];

interface DaySettingsDrawerProps {
  open: boolean;
  day: WeeklyDraftDay | null;
  routines: Routine[];
  coachingMode?: CoachingMode;
  trainingBands?: TrainingBand[];
  workoutTypes?: TenantWorkoutType[];
  scopedDisciplines?: DisciplineId[];
  practiceLocations?: string[];
  practiceTimes?: string[];
  onChangeDay: (updated: WeeklyDraftDay) => void;
  onClose: () => void;
}

function parseStrideSpec(stridesRx: string): {
  reps: number;
  seconds: number;
  effort: string;
} {
  const m = stridesRx.match(/(\d+)\s*x\s*(\d+)\s*(?:s|sec|seconds)\s*(?:at\s*(.+))?$/i);
  if (!m) {
    return { reps: 4, seconds: 20, effort: '5k effort' };
  }
  const rawEffort = (m[3] ?? '').trim();
  const matchedEffort =
    STRIDE_EFFORT_PRESETS.find((e) => rawEffort.toLowerCase().includes(e.toLowerCase())) ??
    '5k effort';
  return {
    reps: Math.max(1, Number(m[1]) || 4),
    seconds: Math.max(5, Number(m[2]) || 20),
    effort: matchedEffort,
  };
}

export function DaySettingsDrawer({
  open,
  day,
  routines,
  coachingMode = 'high_school',
  trainingBands,
  workoutTypes,
  scopedDisciplines,
  practiceLocations,
  practiceTimes,
  onChangeDay,
  onClose,
}: DaySettingsDrawerProps) {
  const isAdult = coachingMode === 'adult';
  const locChoices =
    practiceLocations && practiceLocations.length > 0
      ? practiceLocations
      : [...LOCATION_PRESETS];
  const timeChoices =
    practiceTimes && practiceTimes.length > 0
      ? practiceTimes
      : [...PRACTICE_TIME_PRESETS];
  const [forceCustomTime, setForceCustomTime] = useState(false);
  const [forceCustomLocation, setForceCustomLocation] = useState(false);
  // Track per-step display unit override ('min' | 'sec') when editing time nodes
  const [stepTimeUnitOverride, setStepTimeUnitOverride] = useState<Record<string, 'min' | 'sec'>>(
    {}
  );

  if (!open || !day) return null;

  const w = day.workout;
  const dayLabel = new Date(`${day.date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

  const patchWorkout = (patch: Partial<typeof w>) => {
    onChangeDay({
      ...day,
      workout: { ...w, ...patch },
    });
  };

  const categoryOptions =
    workoutTypes && workoutTypes.length > 0
      ? Array.from(new Set([...workoutTypes.map((wt) => wt.label), w.workoutCategory]))
      : ALL_WORKOUT_CATEGORIES;
  const isPresetTime = timeChoices.includes(w.practiceTime);
  const showCustomTimeInput = forceCustomTime || (Boolean(w.practiceTime) && !isPresetTime);

  const isPresetLocation = locChoices.includes(w.location);
  const showCustomLocationInput = forceCustomLocation || (Boolean(w.location) && !isPresetLocation);

  const showRepDistanceField =
    w.workoutCategory === 'Intervals' || w.workoutCategory === 'Race / Meet';
  const suggestedStrides =
    getAutoStridesForWeek(w.weekNum, 'Easy / Base Run') || '4 x 20 seconds at 5k effort';
  const hasLegacyStridesRoutine = w.routines.some(isStridesRoutineName);
  const hasStrides = Boolean(w.stridesRx.trim()) || hasLegacyStridesRoutine;
  const showStridesSection = w.workoutCategory !== 'Off' || hasStrides;
  const strideParsed = parseStrideSpec(w.stridesRx || suggestedStrides);
  const activeStridesRx =
    w.stridesRx.trim() ||
    (hasLegacyStridesRoutine
      ? `${strideParsed.reps} x ${strideParsed.seconds} seconds at ${strideParsed.effort}`
      : '');

  const updateStrides = (nextStridesRx: string) => {
    const cleanRoutines = stripStridesRoutineName(w.routines);
    const nextHasStrides = Boolean(nextStridesRx.trim());
    const nextFlow = syncPracticeFlowWithRoutines(
      w.practiceFlow,
      cleanRoutines,
      w.workoutCategory !== 'Off',
      nextHasStrides,
      routines
    );
    patchWorkout({
      stridesRx: nextStridesRx,
      routines: cleanRoutines,
      practiceFlow: nextFlow,
    });
  };

  const getStepTimeUnit = (stepId: string, durationSec: number): 'min' | 'sec' => {
    const overridden = stepTimeUnitOverride[stepId];
    if (overridden) return overridden;
    return durationSec >= 60 && durationSec % 60 === 0 ? 'min' : 'sec';
  };

  const normalizedSteps = normalizeStructuredSteps(w.structuredSteps);

  const addSimpleStep = (intensity: 'warmup' | 'active' | 'cooldown') => {
    const defaultLabel =
      intensity === 'warmup' ? 'Warmup' : intensity === 'cooldown' ? 'Cooldown' : 'Run';
    const zone: PaceZone = intensity === 'active' ? w.primaryPaceZone : 'Easy';
    const newNode: RunLeafStep = {
      kind: 'step',
      id: createRunStepId(),
      label: defaultLabel,
      intensity,
      durationType: 'time',
      durationValue: intensity === 'active' ? 1200 : 600,
      target: {
        type: 'pace_zone',
        paceZone: mapVdotZoneToPaceZoneId(zone),
        vdotZone: zone,
      },
    };
    patchWorkout({ structuredSteps: [...normalizedSteps, newNode] });
  };

  const addRepeatBlock = () => {
    const activeZone: PaceZone = w.primaryPaceZone || defaultPaceZoneForCategory(w.workoutCategory);
    const newNode: RunWorkoutNode = {
      kind: 'repeat',
      id: createRunStepId(),
      repeatCount: 4,
      steps: [
        {
          kind: 'step',
          id: createRunStepId(),
          label: 'Work',
          intensity: 'active',
          durationType: 'distance',
          durationValue: w.repDistanceM ?? 1000,
          durationUnit: 'm',
          target: {
            type: 'pace_zone',
            paceZone: mapVdotZoneToPaceZoneId(activeZone),
            vdotZone: activeZone,
          },
        },
        {
          kind: 'step',
          id: createRunStepId(),
          label: 'Recovery',
          intensity: 'recovery',
          durationType: 'time',
          durationValue: 120,
          target: { type: 'open' },
        },
      ],
    };
    patchWorkout({ structuredSteps: [...normalizedSteps, newNode] });
  };

  const updateStepNode = (
    nodeId: string,
    updater: (node: RunWorkoutNode) => RunWorkoutNode
  ) => {
    patchWorkout({
      structuredSteps: normalizedSteps.map((n) => (n.id === nodeId ? updater(n) : n)),
    });
  };

  const removeStepNode = (nodeId: string) => {
    patchWorkout({
      structuredSteps: normalizedSteps.filter((n) => n.id !== nodeId),
    });
  };

  const intensityLabel = (intensity: RunStepIntensity) =>
    intensity.charAt(0).toUpperCase() + intensity.slice(1);

  const renderTargetControls = (
    step: RunLeafStep,
    onPatchStep: (patch: Partial<RunLeafStep>) => void,
    compact = false
  ) => {
    const tType = step.target.type;
    const mode =
      tType === 'hr_zone'
        ? 'hr_zone'
        : tType === 'rpe'
          ? 'rpe'
          : tType === 'open'
            ? 'open'
            : 'vdot';

    return (
      <div className={compact ? 'col-span-5 flex items-center gap-1' : 'flex items-center gap-1.5 flex-1 min-w-[160px]'}>
        <select
          aria-label="Target type"
          value={mode}
          onChange={(e) => {
            const next = e.target.value;
            if (next === 'open') {
              onPatchStep({ target: { type: 'open' } });
            } else if (next === 'hr_zone') {
              onPatchStep({ target: { type: 'hr_zone', hrZone: step.target.hrZone ?? 2 } });
            } else if (next === 'rpe') {
              onPatchStep({
                target: {
                  type: 'rpe',
                  rpeMin: step.target.rpeMin ?? 6,
                  rpeMax: step.target.rpeMax ?? 7,
                },
              });
            } else {
              const z = step.target.vdotZone ?? 'Easy';
              onPatchStep({
                target: {
                  type: 'pace_zone',
                  paceZone: mapVdotZoneToPaceZoneId(z),
                  vdotZone: z,
                },
              });
            }
          }}
          className="px-1.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold"
        >
          <option value="vdot">VDOT</option>
          <option value="hr_zone">HR Zone</option>
          <option value="rpe">RPE</option>
          <option value="open">Open</option>
        </select>

        {mode === 'vdot' && (
          <select
            aria-label="VDOT pace zone"
            value={step.target.vdotZone ?? 'Easy'}
            onChange={(e) => {
              const z = e.target.value as PaceZone;
              onPatchStep({
                target: {
                  type: 'pace_zone',
                  paceZone: mapVdotZoneToPaceZoneId(z),
                  vdotZone: z,
                },
              });
            }}
            className="flex-1 min-w-0 px-1.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px]"
          >
            {PACE_ZONES.map((z) => (
              <option key={z.value} value={z.value}>
                {z.label}
              </option>
            ))}
          </select>
        )}

        {mode === 'hr_zone' && (
          <select
            aria-label="Heart rate zone"
            value={step.target.hrZone ?? 2}
            onChange={(e) =>
              onPatchStep({
                target: { type: 'hr_zone', hrZone: Number(e.target.value) || 2 },
              })
            }
            className="flex-1 min-w-0 px-1.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px]"
          >
            {[1, 2, 3, 4, 5].map((z) => (
              <option key={z} value={z}>
                Zone {z}
              </option>
            ))}
          </select>
        )}

        {mode === 'rpe' && (
          <select
            aria-label="RPE effort"
            value={step.target.rpeMin ?? 6}
            onChange={(e) => {
              const rpe = Number(e.target.value) || 6;
              onPatchStep({
                target: { type: 'rpe', rpeMin: rpe, rpeMax: rpe },
              });
            }}
            className="flex-1 min-w-0 px-1.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px]"
          >
            {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((r) => (
              <option key={r} value={r}>
                RPE {r}/10
              </option>
            ))}
          </select>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-end bg-black/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg h-[90vh] sm:h-full flex flex-col bg-[var(--bg-card)] border-t sm:border-t-0 sm:border-l border-[var(--border-subtle)] rounded-t-2xl sm:rounded-none shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[var(--brand-accent)]" />
            <div>
              <span className="text-[11px] uppercase tracking-wider text-[var(--brand-accent)] font-semibold">
                Day Settings &amp; Watch Blocks (Wk {w.weekNum})
              </span>
              <h3 className="text-base font-bold">{dayLabel}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close day settings"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Practice Time / Location / OYO (High School only) */}
          {!isAdult && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Practice Time
              </label>
              <select
                value={showCustomTimeInput ? '__custom__' : w.practiceTime}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setForceCustomTime(true);
                  } else {
                    setForceCustomTime(false);
                    patchWorkout({ practiceTime: val });
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
              >
                {timeChoices.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
                <option value="__custom__">Custom...</option>
              </select>
              {showCustomTimeInput && (
                <input
                  type="text"
                  value={w.practiceTime}
                  onChange={(e) => patchWorkout({ practiceTime: e.target.value })}
                  placeholder="Enter custom time..."
                  className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Location
              </label>
              <select
                value={showCustomLocationInput ? '__custom__' : w.location}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setForceCustomLocation(true);
                  } else {
                    setForceCustomLocation(false);
                    patchWorkout({ location: val });
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
              >
                {locChoices.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
                <option value="__custom__">Custom...</option>
              </select>
              {showCustomLocationInput && (
                <input
                  type="text"
                  value={w.location}
                  onChange={(e) => patchWorkout({ location: e.target.value })}
                  placeholder="Enter custom location..."
                  className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                />
              )}
            </div>

            <div className="flex items-end">
              <label className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={w.isOyo}
                  onChange={(e) => {
                    setForceCustomTime(false);
                    setForceCustomLocation(false);
                    patchWorkout({
                      isOyo: e.target.checked,
                      practiceTime: e.target.checked ? 'On Your Own' : (timeChoices[0] ?? '3:30 – 5:00p'),
                      location: e.target.checked ? 'OYO' : (locChoices[0] ?? 'Track'),
                    });
                  }}
                />
                OYO Day
              </label>
            </div>
          </div>
          )}

          {/* Category / Primary Pace Zone / Conditional Rep Distance */}
          <div
            className={`grid grid-cols-1 ${
              showRepDistanceField ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
            } gap-3`}
          >
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Workout Category
              </label>
              <select
                value={w.workoutCategory}
                onChange={(e) =>
                  onChangeDay(
                    changeDayCategoryInDraft(
                      day,
                      e.target.value as WorkoutCategory,
                      trainingBands,
                      workoutTypes
                    )
                  )
                }
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              >
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Primary Pace Zone
              </label>
              <select
                value={w.primaryPaceZone}
                onChange={(e) => patchWorkout({ primaryPaceZone: e.target.value as PaceZone })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              >
                {PACE_ZONES.map((z) => (
                  <option key={z.value} value={z.value}>
                    {z.label}
                  </option>
                ))}
              </select>
            </div>

            {showRepDistanceField && (
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Rep Distance (m)
                </label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={50}
                  value={w.repDistanceM ?? ''}
                  onChange={(e) =>
                    patchWorkout({
                      repDistanceM: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="1000"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm tabular-nums"
                />
              </div>
            )}
          </div>

          {/* Opt-in Strides Control */}
          {showStridesSection && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Strides</span>
                <div className="flex rounded-lg border border-[var(--border-subtle)] overflow-hidden text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => updateStrides('')}
                    className={`px-2.5 py-1 ${
                      !hasStrides
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                    }`}
                  >
                    None
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!hasStrides || hasLegacyStridesRoutine) {
                        updateStrides(
                          `${strideParsed.reps} x ${strideParsed.seconds} seconds at ${strideParsed.effort}`
                        );
                      }
                    }}
                    className={`px-2.5 py-1 ${
                      hasStrides
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Add Strides
                  </button>
                </div>
              </div>

              {!hasStrides ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No strides scheduled. Click &ldquo;Add Strides&rdquo; to include them for this day.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={strideParsed.reps}
                    onChange={(e) => {
                      const reps = Math.max(1, Number(e.target.value) || 1);
                      updateStrides(
                        `${reps} x ${strideParsed.seconds} seconds at ${strideParsed.effort}`
                      );
                    }}
                    className="w-12 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-center font-bold tabular-nums"
                  />
                  <span className="font-bold">×</span>
                  <input
                    type="number"
                    min={5}
                    max={60}
                    step={5}
                    value={strideParsed.seconds}
                    onChange={(e) => {
                      const secs = Math.max(5, Number(e.target.value) || 15);
                      updateStrides(
                        `${strideParsed.reps} x ${secs} seconds at ${strideParsed.effort}`
                      );
                    }}
                    className="w-14 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-center font-bold tabular-nums"
                  />
                  <span className="text-[var(--text-secondary)] font-semibold">sec at</span>
                  <select
                    value={strideParsed.effort}
                    onChange={(e) =>
                      updateStrides(
                        `${strideParsed.reps} x ${strideParsed.seconds} seconds at ${e.target.value}`
                      )
                    }
                    className="flex-1 min-w-[130px] px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] font-semibold"
                  >
                    {STRIDE_EFFORT_PRESETS.map((eff) => (
                      <option key={eff} value={eff}>
                        {eff}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Routines & Chronological Practice Flow */}
          <PracticeFlowEditor
            routines={w.routines}
            practiceFlow={w.practiceFlow}
            hasWorkout={w.workoutCategory !== 'Off'}
            hasStrides={hasStrides}
            stridesRx={activeStridesRx}
            availableRoutines={routines}
            scopedDisciplines={scopedDisciplines}
            onChange={({ routines: nextRoutines, practiceFlow: nextFlow }) =>
              patchWorkout({ routines: nextRoutines, practiceFlow: nextFlow })
            }
          />

          {/* Watch Step-Blocks with Minutes / Seconds ergonomic units */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Watch Step Blocks ({normalizedSteps.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => addSimpleStep('warmup')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  <Plus className="w-3 h-3" /> WU
                </button>
                <button
                  type="button"
                  onClick={() => addSimpleStep('active')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  <Plus className="w-3 h-3" /> Block
                </button>
                <button
                  type="button"
                  onClick={addRepeatBlock}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-semibold"
                >
                  <Repeat className="w-3 h-3 text-[var(--brand-accent)]" /> Repeat Nx
                </button>
                <button
                  type="button"
                  onClick={() => addSimpleStep('cooldown')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  <Plus className="w-3 h-3" /> CD
                </button>
              </div>
            </div>

            {normalizedSteps.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                Leave empty to auto-compile Garmin .FIT &amp; Foundry Sync from your numeric cell
                inputs above.
              </p>
            ) : (
              <div className="space-y-2">
                {normalizedSteps.map((node) =>
                  node.kind === 'repeat' ? (
                    <div
                      key={node.id}
                      className="p-2.5 rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <span>Repeat</span>
                          <input
                            type="number"
                            min={2}
                            max={30}
                            value={node.repeatCount ?? 4}
                            onChange={(e) =>
                              updateStepNode(node.id, (cur) =>
                                cur.kind === 'repeat'
                                  ? {
                                      ...cur,
                                      repeatCount: Math.max(2, Number(e.target.value) || 2),
                                    }
                                  : cur
                              )
                            }
                            className="w-14 px-2 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center tabular-nums"
                          />
                          <span>times</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeStepNode(node.id)}
                          className="p-1 text-[var(--rose)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {node.steps.map((child, cIdx) => {
                        const isDist = child.durationType === 'distance';
                        const isOpen = child.durationType === 'open';
                        const childUnit = getStepTimeUnit(child.id, child.durationValue ?? 60);
                        const distUnit: RunStepDistanceUnit = child.durationUnit ?? 'm';
                        const displayVal = isDist
                          ? child.durationValue ?? (distUnit === 'm' ? 400 : 1)
                          : childUnit === 'min'
                            ? Math.round(((child.durationValue ?? 60) / 60) * 10) / 10
                            : child.durationValue ?? 60;

                        const patchChild = (patch: Partial<RunLeafStep>) => {
                          updateStepNode(node.id, (cur) =>
                            cur.kind === 'repeat'
                              ? {
                                  ...cur,
                                  steps: cur.steps.map((c, idx) =>
                                    idx === cIdx ? { ...c, ...patch } : c
                                  ),
                                }
                              : cur
                          );
                        };

                        return (
                          <div key={child.id} className="grid grid-cols-12 gap-1.5 text-xs items-center">
                            <input
                              type="text"
                              value={child.label ?? intensityLabel(child.intensity)}
                              onChange={(e) => patchChild({ label: e.target.value })}
                              aria-label="Repeat step label"
                              className="col-span-3 px-2 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] font-semibold truncate"
                            />
                            {!isOpen ? (
                              <input
                                type="number"
                                min={0.1}
                                step="any"
                                value={displayVal}
                                onChange={(e) => {
                                  const rawNum = Math.max(0.1, Number(e.target.value) || 1);
                                  const nextVal = isDist
                                    ? distUnit === 'm'
                                      ? Math.round(rawNum)
                                      : Math.round(rawNum * 100) / 100
                                    : childUnit === 'min'
                                      ? Math.round(rawNum * 60)
                                      : Math.round(rawNum);
                                  patchChild({ durationValue: nextVal });
                                }}
                                className="col-span-2 px-1.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center tabular-nums"
                              />
                            ) : (
                              <span className="col-span-2 text-center text-[10px] text-[var(--text-muted)]">
                                Lap
                              </span>
                            )}
                            <select
                              value={isDist ? `dist:${distUnit}` : isOpen ? 'open' : childUnit}
                              onChange={(e) => {
                                const mode = e.target.value;
                                if (mode === 'open') {
                                  patchChild({
                                    durationType: 'open',
                                    durationValue: undefined,
                                    durationUnit: undefined,
                                  });
                                } else if (mode.startsWith('dist:')) {
                                  const nextDistUnit = mode.slice(5) as RunStepDistanceUnit;
                                  patchChild({
                                    durationType: 'distance',
                                    durationUnit: nextDistUnit,
                                    durationValue:
                                      child.durationType === 'distance' && child.durationValue
                                        ? child.durationValue
                                        : nextDistUnit === 'm'
                                          ? 400
                                          : 1,
                                  });
                                } else {
                                  const nextUnit = mode as 'min' | 'sec';
                                  setStepTimeUnitOverride((prev) => ({
                                    ...prev,
                                    [child.id]: nextUnit,
                                  }));
                                  patchChild({
                                    durationType: 'time',
                                    durationUnit: undefined,
                                    durationValue:
                                      child.durationType === 'time' && child.durationValue
                                        ? child.durationValue
                                        : nextUnit === 'min'
                                          ? 120
                                          : 60,
                                  });
                                }
                              }}
                              className="col-span-2 px-1 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px] font-semibold"
                            >
                              <option value="min">min</option>
                              <option value="sec">sec</option>
                              <option value="dist:m">m</option>
                              <option value="dist:km">km</option>
                              <option value="dist:mi">mi</option>
                              <option value="open">open</option>
                            </select>
                            {renderTargetControls(child, patchChild, true)}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    (() => {
                      const dType = node.durationType ?? 'time';
                      const distUnit: RunStepDistanceUnit = node.durationUnit ?? 'm';
                      const stepUnit = getStepTimeUnit(node.id, node.durationValue ?? 600);
                      const displayVal =
                        dType === 'distance'
                          ? node.durationValue ?? (distUnit === 'm' ? 1000 : 1)
                          : dType === 'time'
                            ? stepUnit === 'min'
                              ? Math.round(((node.durationValue ?? 600) / 60) * 10) / 10
                              : node.durationValue ?? 60
                            : 0;

                      const patchLeaf = (patch: Partial<RunLeafStep>) => {
                        updateStepNode(node.id, (cur) =>
                          cur.kind === 'step' ? { ...cur, ...patch } : cur
                        );
                      };

                      return (
                        <div
                          key={node.id}
                          className="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                        >
                          <input
                            type="text"
                            value={node.label ?? intensityLabel(node.intensity)}
                            onChange={(e) => patchLeaf({ label: e.target.value })}
                            aria-label="Step label"
                            className="font-bold w-24 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                          />
                          {dType !== 'open' && (
                            <input
                              type="number"
                              min={0.1}
                              step="any"
                              value={displayVal}
                              onChange={(e) => {
                                const rawNum = Math.max(0.1, Number(e.target.value) || 1);
                                const nextVal =
                                  dType === 'distance'
                                    ? distUnit === 'm'
                                      ? Math.round(rawNum)
                                      : Math.round(rawNum * 100) / 100
                                    : stepUnit === 'min'
                                      ? Math.round(rawNum * 60)
                                      : Math.round(rawNum);
                                patchLeaf({ durationValue: nextVal });
                              }}
                              className="w-16 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center tabular-nums"
                            />
                          )}
                          <select
                            value={
                              dType === 'time'
                                ? stepUnit
                                : dType === 'distance'
                                  ? `dist:${distUnit}`
                                  : 'open'
                            }
                            onChange={(e) => {
                              const mode = e.target.value;
                              if (mode === 'open') {
                                patchLeaf({
                                  durationType: 'open',
                                  durationValue: undefined,
                                  durationUnit: undefined,
                                });
                              } else if (mode.startsWith('dist:')) {
                                const nextDistUnit = mode.slice(5) as RunStepDistanceUnit;
                                patchLeaf({
                                  durationType: 'distance',
                                  durationUnit: nextDistUnit,
                                  durationValue:
                                    node.durationType === 'distance' && node.durationValue
                                      ? node.durationValue
                                      : nextDistUnit === 'm'
                                        ? 1000
                                        : 1,
                                });
                              } else {
                                const nextUnit = mode as 'min' | 'sec';
                                setStepTimeUnitOverride((prev) => ({
                                  ...prev,
                                  [node.id]: nextUnit,
                                }));
                                patchLeaf({
                                  durationType: 'time',
                                  durationUnit: undefined,
                                  durationValue:
                                    node.durationType === 'time' && node.durationValue
                                      ? node.durationValue
                                      : nextUnit === 'min'
                                        ? 600
                                        : 60,
                                });
                              }
                            }}
                            className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                          >
                            <option value="min">Minutes</option>
                            <option value="sec">Seconds</option>
                            <option value="dist:m">Meters</option>
                            <option value="dist:km">Kilometers</option>
                            <option value="dist:mi">Miles</option>
                            <option value="open">Open</option>
                          </select>
                          {renderTargetControls(node, patchLeaf, false)}
                          <button
                            type="button"
                            onClick={() => removeStepNode(node.id)}
                            className="p-1 text-[var(--rose)]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })()
                  )
                )}
              </div>
            )}
          </div>

          {/* Coach Notes */}
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Coach Notes
            </label>
            <textarea
              rows={2}
              value={w.coachNotes}
              onChange={(e) => patchWorkout({ coachNotes: e.target.value })}
              placeholder="Optional instructions visible under the workout details..."
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--text-muted)]">
            Changes apply to the weekly draft; click Save Week when ready.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-semibold hover:opacity-95"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

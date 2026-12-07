import { useState } from 'react';
import { Calendar, Plus, Repeat, Trash2, X } from 'lucide-react';
import type {
  CoachingMode,
  PaceZone,
  Routine,
  StructuredStepNode,
  TenantWorkoutType,
  TrainingBand,
  WorkoutCategory,
} from '../../types/domain';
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

  const toggleRoutine = (rName: string) => {
    const next = w.routines.includes(rName)
      ? w.routines.filter((item) => item !== rName)
      : [...w.routines, rName];
    patchWorkout({ routines: next });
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
  const autoStrides = getAutoStridesForWeek(w.weekNum, w.workoutCategory);
  const showStridesSection = Boolean(autoStrides) || Boolean(w.stridesRx);
  const strideParsed = parseStrideSpec(w.stridesRx || autoStrides);

  const getStepTimeUnit = (stepId: string, durationSec: number): 'min' | 'sec' => {
    const overridden = stepTimeUnitOverride[stepId];
    if (overridden) return overridden;
    return durationSec >= 60 && durationSec % 60 === 0 ? 'min' : 'sec';
  };

  const addSimpleStep = (phase: 'Warmup' | 'Active' | 'Cooldown') => {
    const newNode: StructuredStepNode = {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'step',
      phase,
      durationType: 'time',
      durationValue: phase === 'Active' ? 1200 : 600,
      paceZone: phase === 'Active' ? w.primaryPaceZone : 'Easy',
    };
    patchWorkout({ structuredSteps: [...w.structuredSteps, newNode] });
  };

  const addRepeatBlock = () => {
    const newNode: StructuredStepNode = {
      id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'repeat',
      repeatCount: 4,
      children: [
        {
          id: `ch1-${Date.now()}`,
          kind: 'step',
          phase: 'Active',
          durationType: 'distance',
          durationValue: w.repDistanceM ?? 1000,
          paceZone: w.primaryPaceZone || defaultPaceZoneForCategory(w.workoutCategory),
        },
        {
          id: `ch2-${Date.now()}`,
          kind: 'step',
          phase: 'Recovery',
          durationType: 'time',
          durationValue: 120,
          paceZone: 'Easy',
        },
      ],
    };
    patchWorkout({ structuredSteps: [...w.structuredSteps, newNode] });
  };

  const updateStepNode = (
    nodeId: string,
    updater: (node: StructuredStepNode) => StructuredStepNode
  ) => {
    patchWorkout({
      structuredSteps: w.structuredSteps.map((n) => (n.id === nodeId ? updater(n) : n)),
    });
  };

  const removeStepNode = (nodeId: string) => {
    patchWorkout({
      structuredSteps: w.structuredSteps.filter((n) => n.id !== nodeId),
    });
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

          {/* Numeric Strides Override (only shown on Easy / Long / Premeet / Progression / PPM) */}
          {showStridesSection && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Strides</span>
                <div className="flex rounded-lg border border-[var(--border-subtle)] overflow-hidden text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => patchWorkout({ stridesRx: '' })}
                    className={`px-2.5 py-1 ${
                      !w.stridesRx
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Auto (Wk {w.weekNum})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchWorkout({
                        stridesRx: `${strideParsed.reps} x ${strideParsed.seconds} seconds at ${strideParsed.effort}`,
                      })
                    }
                    className={`px-2.5 py-1 ${
                      Boolean(w.stridesRx)
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Custom #
                  </button>
                </div>
              </div>

              {!w.stridesRx ? (
                <p className="text-xs text-[var(--text-muted)]">{autoStrides}</p>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={strideParsed.reps}
                    onChange={(e) => {
                      const reps = Math.max(1, Number(e.target.value) || 1);
                      patchWorkout({
                        stridesRx: `${reps} x ${strideParsed.seconds} seconds at ${strideParsed.effort}`,
                      });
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
                      patchWorkout({
                        stridesRx: `${strideParsed.reps} x ${secs} seconds at ${strideParsed.effort}`,
                      });
                    }}
                    className="w-14 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-center font-bold tabular-nums"
                  />
                  <span className="text-[var(--text-secondary)] font-semibold">sec at</span>
                  <select
                    value={strideParsed.effort}
                    onChange={(e) =>
                      patchWorkout({
                        stridesRx: `${strideParsed.reps} x ${strideParsed.seconds} seconds at ${e.target.value}`,
                      })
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

          {/* Routines */}
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Routines
            </label>
            <div className="flex flex-wrap gap-1.5">
              {routines.map((r) => {
                const selected = w.routines.includes(r.name);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleRoutine(r.name)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                      selected
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                        : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                    }`}
                  >
                    {r.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Watch Step-Blocks with Minutes / Seconds ergonomic units */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Watch Step Blocks ({w.structuredSteps.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => addSimpleStep('Warmup')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  <Plus className="w-3 h-3" /> WU
                </button>
                <button
                  type="button"
                  onClick={() => addSimpleStep('Active')}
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
                  onClick={() => addSimpleStep('Cooldown')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  <Plus className="w-3 h-3" /> CD
                </button>
              </div>
            </div>

            {w.structuredSteps.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                Leave empty to auto-compile Garmin .FIT &amp; Intervals.icu from your numeric
                cell inputs above.
              </p>
            ) : (
              <div className="space-y-2">
                {w.structuredSteps.map((node) =>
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
                              updateStepNode(node.id, (cur) => ({
                                ...cur,
                                repeatCount: Math.max(2, Number(e.target.value) || 2),
                              }))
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

                      {(node.children ?? []).map((child, cIdx) => {
                        const isDist = child.durationType === 'distance';
                        const childUnit = getStepTimeUnit(child.id, child.durationValue ?? 60);
                        const displayVal = isDist
                          ? child.durationValue ?? 400
                          : childUnit === 'min'
                            ? Math.round(((child.durationValue ?? 60) / 60) * 10) / 10
                            : child.durationValue ?? 60;

                        return (
                          <div key={child.id} className="grid grid-cols-12 gap-1.5 text-xs items-center">
                            <span className="col-span-3 px-2 py-1.5 rounded-lg bg-[var(--bg-card)] font-semibold truncate">
                              {child.phase ?? 'Active'}
                            </span>
                            <input
                              type="number"
                              min={1}
                              step="any"
                              value={displayVal}
                              onChange={(e) => {
                                const rawNum = Math.max(1, Number(e.target.value) || 1);
                                const nextVal = isDist
                                  ? Math.round(rawNum)
                                  : childUnit === 'min'
                                    ? Math.round(rawNum * 60)
                                    : Math.round(rawNum);
                                updateStepNode(node.id, (cur) => ({
                                  ...cur,
                                  children: (cur.children ?? []).map((c, idx) =>
                                    idx === cIdx ? { ...c, durationValue: nextVal } : c
                                  ),
                                }));
                              }}
                              className="col-span-3 px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-center tabular-nums"
                            />
                            <select
                              value={isDist ? 'distance' : childUnit}
                              onChange={(e) => {
                                const mode = e.target.value;
                                if (mode === 'distance') {
                                  updateStepNode(node.id, (cur) => ({
                                    ...cur,
                                    children: (cur.children ?? []).map((c, idx) =>
                                      idx === cIdx
                                        ? { ...c, durationType: 'distance', durationValue: 400 }
                                        : c
                                    ),
                                  }));
                                } else {
                                  const nextUnit = mode as 'min' | 'sec';
                                  setStepTimeUnitOverride((prev) => ({
                                    ...prev,
                                    [child.id]: nextUnit,
                                  }));
                                  updateStepNode(node.id, (cur) => ({
                                    ...cur,
                                    children: (cur.children ?? []).map((c, idx) =>
                                      idx === cIdx ? { ...c, durationType: 'time' } : c
                                    ),
                                  }));
                                }
                              }}
                              className="col-span-2 px-1 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px] font-semibold"
                            >
                              <option value="min">min</option>
                              <option value="sec">sec</option>
                              <option value="distance">m</option>
                            </select>
                            <select
                              value={child.paceZone ?? 'Easy'}
                              onChange={(e) =>
                                updateStepNode(node.id, (cur) => ({
                                  ...cur,
                                  children: (cur.children ?? []).map((c, idx) =>
                                    idx === cIdx
                                      ? { ...c, paceZone: e.target.value as PaceZone }
                                      : c
                                  ),
                                }))
                              }
                              className="col-span-4 px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                            >
                              {PACE_ZONES.map((z) => (
                                <option key={z.value} value={z.value}>
                                  {z.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    (() => {
                      const dType = node.durationType ?? 'time';
                      const stepUnit = getStepTimeUnit(node.id, node.durationValue ?? 600);
                      const displayVal =
                        dType === 'distance'
                          ? node.durationValue ?? 1000
                          : dType === 'time'
                            ? stepUnit === 'min'
                              ? Math.round(((node.durationValue ?? 600) / 60) * 10) / 10
                              : node.durationValue ?? 60
                            : 0;

                      return (
                        <div
                          key={node.id}
                          className="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                        >
                          <span className="font-bold w-16">{node.phase}</span>
                          {dType !== 'open' && (
                            <input
                              type="number"
                              min={1}
                              step="any"
                              value={displayVal}
                              onChange={(e) => {
                                const rawNum = Math.max(1, Number(e.target.value) || 1);
                                const nextVal =
                                  dType === 'distance'
                                    ? Math.round(rawNum)
                                    : stepUnit === 'min'
                                      ? Math.round(rawNum * 60)
                                      : Math.round(rawNum);
                                updateStepNode(node.id, (cur) => ({
                                  ...cur,
                                  durationValue: nextVal,
                                }));
                              }}
                              className="w-16 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center tabular-nums"
                            />
                          )}
                          <select
                            value={dType === 'time' ? stepUnit : dType}
                            onChange={(e) => {
                              const mode = e.target.value;
                              if (mode === 'open' || mode === 'distance') {
                                updateStepNode(node.id, (cur) => ({
                                  ...cur,
                                  durationType: mode,
                                }));
                              } else {
                                setStepTimeUnitOverride((prev) => ({
                                  ...prev,
                                  [node.id]: mode as 'min' | 'sec',
                                }));
                                updateStepNode(node.id, (cur) => ({
                                  ...cur,
                                  durationType: 'time',
                                }));
                              }
                            }}
                            className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                          >
                            <option value="min">Minutes</option>
                            <option value="sec">Seconds</option>
                            <option value="distance">Meters</option>
                            <option value="open">Open</option>
                          </select>
                          <select
                            value={node.paceZone ?? 'Easy'}
                            onChange={(e) =>
                              updateStepNode(node.id, (cur) => ({
                                ...cur,
                                paceZone: e.target.value as PaceZone,
                              }))
                            }
                            className="flex-1 min-w-[110px] px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                          >
                            {PACE_ZONES.map((z) => (
                              <option key={z.value} value={z.value}>
                                {z.label}
                              </option>
                            ))}
                          </select>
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

import { Calendar, Plus, Repeat, Trash2, X } from 'lucide-react';
import type {
  PaceZone,
  Routine,
  StructuredStepNode,
  WorkoutCategory,
} from '../../types/domain';
import { defaultPaceZoneForCategory } from '../../engine/vdot';
import { changeDayCategoryInDraft, type WeeklyDraftDay } from '../../engine/weeklyPlanner';

const CATEGORIES: WorkoutCategory[] = [
  'Easy / Base Run',
  'Long Run',
  'Tempo',
  'Progression',
  'PPM',
  'Intervals',
  'Premeet',
  'Race / Meet',
  'Recovery / XT',
  'Off',
];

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
];

interface DaySettingsDrawerProps {
  open: boolean;
  day: WeeklyDraftDay | null;
  routines: Routine[];
  onChangeDay: (updated: WeeklyDraftDay) => void;
  onClose: () => void;
}

export function DaySettingsDrawer({
  open,
  day,
  routines,
  onChangeDay,
  onClose,
}: DaySettingsDrawerProps) {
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
        <div className="flex items-center justify-between px-5 py-4 bg-[#0B1D3A] text-white border-b-2 border-[#C8A951]">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#C8A951]" />
            <div>
              <span className="text-[11px] uppercase tracking-wider text-[#C8A951] font-semibold">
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Practice Time
              </label>
              <input
                type="text"
                value={w.practiceTime}
                onChange={(e) => patchWorkout({ practiceTime: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Location
              </label>
              <input
                type="text"
                value={w.location}
                onChange={(e) => patchWorkout({ location: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>

            <div className="flex items-end">
              <label className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={w.isOyo}
                  onChange={(e) =>
                    patchWorkout({
                      isOyo: e.target.checked,
                      practiceTime: e.target.checked ? 'On Your Own' : '3:30 – 5:00p',
                      location: e.target.checked ? 'OYO' : 'Cathedral Track',
                    })
                  }
                />
                OYO Day
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Workout Category
              </label>
              <select
                value={w.workoutCategory}
                onChange={(e) =>
                  onChangeDay(changeDayCategoryInDraft(day, e.target.value as WorkoutCategory))
                }
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              >
                {CATEGORIES.map((c) => (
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

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Rep Distance (m)
              </label>
              <input
                type="number"
                min={0}
                max={5000}
                value={w.repDistanceM ?? ''}
                onChange={(e) =>
                  patchWorkout({
                    repDistanceM: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="e.g. 1000"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Strides Override (optional)
            </label>
            <input
              type="text"
              value={w.stridesRx}
              onChange={(e) => patchWorkout({ stridesRx: e.target.value })}
              placeholder="Leave blank to auto-prescribe by week"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
            />
          </div>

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
                        ? 'bg-[#0B1D3A] text-white border-[#0B1D3A]'
                        : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                    }`}
                  >
                    {r.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Watch Step-Blocks */}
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
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B1D3A] text-white text-xs font-semibold"
                >
                  <Repeat className="w-3 h-3 text-[#C8A951]" /> Repeat Nx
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
                Leave empty to auto-compile from prescriptions, or add custom Garmin/Intervals.icu
                blocks here.
              </p>
            ) : (
              <div className="space-y-2">
                {w.structuredSteps.map((node) =>
                  node.kind === 'repeat' ? (
                    <div
                      key={node.id}
                      className="p-2.5 rounded-xl bg-[var(--gold-soft)] border border-[#C8A951]/40 space-y-2"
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

                      {(node.children ?? []).map((child, cIdx) => (
                        <div key={child.id} className="grid grid-cols-3 gap-1.5 text-xs">
                          <span className="px-2 py-1.5 rounded-lg bg-[var(--bg-card)] font-semibold">
                            {child.phase ?? 'Active'}
                          </span>
                          <input
                            type="number"
                            min={10}
                            value={child.durationValue ?? 400}
                            onChange={(e) =>
                              updateStepNode(node.id, (cur) => ({
                                ...cur,
                                children: (cur.children ?? []).map((c, idx) =>
                                  idx === cIdx
                                    ? {
                                        ...c,
                                        durationValue: Math.max(10, Number(e.target.value) || 10),
                                      }
                                    : c
                                ),
                              }))
                            }
                            className="px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
                          />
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
                            className="px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                          >
                            {PACE_ZONES.map((z) => (
                              <option key={z.value} value={z.value}>
                                {z.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div
                      key={node.id}
                      className="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                    >
                      <span className="font-bold w-16">{node.phase}</span>
                      <select
                        value={node.durationType ?? 'time'}
                        onChange={(e) =>
                          updateStepNode(node.id, (cur) => ({
                            ...cur,
                            durationType: e.target.value as 'time' | 'distance' | 'open',
                          }))
                        }
                        className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                      >
                        <option value="time">Seconds</option>
                        <option value="distance">Meters</option>
                        <option value="open">Open</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={node.durationValue ?? 600}
                        onChange={(e) =>
                          updateStepNode(node.id, (cur) => ({
                            ...cur,
                            durationValue: Math.max(1, Number(e.target.value) || 60),
                          }))
                        }
                        className="w-20 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] tabular-nums"
                      />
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
                  )
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Coach Notes
            </label>
            <textarea
              rows={2}
              value={w.coachNotes}
              onChange={(e) => patchWorkout({ coachNotes: e.target.value })}
              placeholder="Visible to athletes under the workout details..."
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
            className="px-5 py-2.5 rounded-xl bg-[#0B1D3A] text-white text-sm font-semibold hover:opacity-95"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

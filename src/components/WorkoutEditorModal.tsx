import { useEffect, useState } from 'react';
import { Calendar, Plus, Repeat, Trash2, X } from 'lucide-react';
import type {
  AnyTrainingGroup,
  CoachingMode,
  PaceZone,
  Routine,
  Season,
  StructuredStepNode,
  TrainingBand,
  Workout,
  WorkoutCategory,
} from '../types/domain';
import {
  POSTSEASON_GROUPS,
  computeSeasonPhase,
  sanitizeWorkoutOnCategoryChange,
} from '../engine/schedule';
import { defaultPaceZoneForCategory } from '../engine/vdot';
import { ALL_WORKOUT_CATEGORIES } from '../engine/cellFormatter';
import { getBandDisplayName, getBandToggleProps } from '../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';

const PACE_ZONES: { value: PaceZone; label: string }[] = [
  { value: 'Easy', label: 'Easy / Long' },
  { value: 'Marathon', label: 'Marathon Pace' },
  { value: 'Half_Marathon', label: 'Half Marathon Pace' },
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

interface WorkoutEditorModalProps {
  open: boolean;
  season: Season | null;
  seasonId: string;
  initialWorkout: Workout | null;
  existingWorkouts: Workout[];
  routines: Routine[];
  defaultDate: string;
  defaultWeekNum: number;
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  practiceLocations?: string[];
  practiceTimes?: string[];
  onClose: () => void;
  onSave: (workout: Workout) => void;
}

export function WorkoutEditorModal({
  open,
  season,
  seasonId,
  initialWorkout,
  existingWorkouts,
  routines,
  defaultDate,
  defaultWeekNum,
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
  practiceLocations,
  practiceTimes,
  onClose,
  onSave,
}: WorkoutEditorModalProps) {
  const isAdult = coachingMode === 'adult';
  const defaultLoc = practiceLocations?.[0] ?? 'Track';
  const defaultTime = practiceTimes?.[0] ?? '3:30 – 5:00p';
  const leaderId = isAdult ? 'Individual' : trainingBands[0]?.id ?? 'Blue';
  const leaderName = isAdult ? 'Individual' : getBandDisplayName(leaderId, trainingBands);
  const allGroupTabs: AnyTrainingGroup[] = isAdult
    ? ['Individual']
    : [...trainingBands.map((b) => b.id), ...POSTSEASON_GROUPS];
  const [draft, setDraft] = useState<Workout | null>(null);
  const [activeGroupTab, setActiveGroupTab] = useState<AnyTrainingGroup>(leaderId);

  useEffect(() => {
    if (!open) return;
    if (initialWorkout) {
      setDraft({ ...initialWorkout });
    } else {
      setDraft({
        id: `W-${defaultDate}`,
        workoutDate: defaultDate,
        seasonId,
        weekNum: defaultWeekNum,
        phase: computeSeasonPhase(defaultDate, season).phase,
        practiceTime: isAdult ? '' : defaultTime,
        location: isAdult ? '' : defaultLoc,
        isOyo: false,
        workoutCategory: 'Easy / Base Run',
        primaryPaceZone: 'Easy',
        repDistanceM: null,
        groupPrescriptions: { [leaderId]: { title: '40 min Easy Run', details: '' } },
        structuredSteps: [],
        stridesRx: '',
        routines: ['Alpha Easy'],
        customAthletePaces: {},
        coachNotes: '',
      });
    }
    setActiveGroupTab(leaderId);
  }, [open, initialWorkout, defaultDate, defaultWeekNum, season, seasonId, leaderId, isAdult, defaultTime, defaultLoc]);

  if (!open || !draft) return null;

  const handleCategoryChange = (nextCategory: WorkoutCategory) => {
    setDraft((prev) => (prev ? sanitizeWorkoutOnCategoryChange(prev, nextCategory) : prev));
  };

  const updateGroupField = (field: 'title' | 'details', value: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const cur = prev.groupPrescriptions[activeGroupTab] ?? { title: '', details: '' };
      return {
        ...prev,
        groupPrescriptions: {
          ...prev.groupPrescriptions,
          [activeGroupTab]: { ...cur, [field]: value },
        },
      };
    });
  };

  const toggleRoutine = (rName: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = prev.routines.includes(rName)
        ? prev.routines.filter((item) => item !== rName)
        : [...prev.routines, rName];
      return { ...prev, routines: next };
    });
  };

  const addSimpleStep = (phase: 'Warmup' | 'Active' | 'Cooldown') => {
    const newNode: StructuredStepNode = {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'step',
      phase,
      durationType: 'time',
      durationValue: phase === 'Active' ? 1200 : 600,
      paceZone: phase === 'Active' ? draft.primaryPaceZone : 'Easy',
    };
    setDraft((prev) =>
      prev ? { ...prev, structuredSteps: [...prev.structuredSteps, newNode] } : prev
    );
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
          durationValue: draft.repDistanceM ?? 1000,
          paceZone:
            draft.primaryPaceZone || defaultPaceZoneForCategory(draft.workoutCategory),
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
    setDraft((prev) =>
      prev ? { ...prev, structuredSteps: [...prev.structuredSteps, newNode] } : prev
    );
  };

  const updateStepNode = (nodeId: string, updater: (node: StructuredStepNode) => StructuredStepNode) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            structuredSteps: prev.structuredSteps.map((n) => (n.id === nodeId ? updater(n) : n)),
          }
        : prev
    );
  };

  const removeStepNode = (nodeId: string) => {
    setDraft((prev) =>
      prev
        ? { ...prev, structuredSteps: prev.structuredSteps.filter((n) => n.id !== nodeId) }
        : prev
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sameDateExisting = existingWorkouts.find(
      (w) => w.seasonId === draft.seasonId && w.workoutDate === draft.workoutDate
    );
    const id = initialWorkout?.id ?? sameDateExisting?.id ?? `W-${draft.workoutDate}`;
    const { phase } = computeSeasonPhase(draft.workoutDate, season);
    onSave({ ...draft, id, phase });
  };

  const currentRx = draft.groupPrescriptions[activeGroupTab] ?? { title: '', details: '' };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[var(--brand-accent)]" />
            <div>
              <span className="text-[11px] uppercase tracking-wider text-[var(--brand-accent)] font-semibold">
                Coach Workout Builder
              </span>
              <h3 className="text-base font-bold">
                {initialWorkout ? `Edit ${draft.workoutDate}` : 'Create Daily Workout'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workout editor"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2 sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Date
              </label>
              <input
                type="date"
                required
                value={draft.workoutDate}
                onChange={(e) => setDraft({ ...draft, workoutDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Week #
              </label>
              <input
                type="number"
                min={1}
                max={30}
                required
                value={draft.weekNum}
                onChange={(e) =>
                  setDraft({ ...draft, weekNum: Math.max(1, Number(e.target.value) || 1) })
                }
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm tabular-nums"
              />
            </div>

            {!isAdult && (
            <div className="flex items-end">
              <label className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isOyo}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      isOyo: e.target.checked,
                      practiceTime: e.target.checked ? 'On Your Own' : defaultTime,
                      location: e.target.checked ? 'OYO' : defaultLoc,
                    })
                  }
                />
                OYO Day
              </label>
            </div>
            )}
          </div>

          {!isAdult && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Practice Time
              </label>
              <input
                type="text"
                value={draft.practiceTime}
                onChange={(e) => setDraft({ ...draft, practiceTime: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Location
              </label>
              <input
                type="text"
                value={draft.location}
                onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>
          </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Workout Category
              </label>
              <select
                value={draft.workoutCategory}
                onChange={(e) => handleCategoryChange(e.target.value as WorkoutCategory)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              >
                {ALL_WORKOUT_CATEGORIES.map((c) => (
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
                value={draft.primaryPaceZone}
                onChange={(e) => setDraft({ ...draft, primaryPaceZone: e.target.value as PaceZone })}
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
                value={draft.repDistanceM ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    repDistanceM: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="e.g. 1000"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm tabular-nums"
              />
            </div>
          </div>

          {/* Group Prescriptions */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)] mr-1">
                Group Rx:
              </span>
              {allGroupTabs.map((grp) => {
                const toggle = getBandToggleProps(grp, activeGroupTab === grp, trainingBands);
                return (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => setActiveGroupTab(grp)}
                    style={toggle.style}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${toggle.className}`}
                  >
                    {getBandDisplayName(grp, trainingBands)}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              value={currentRx.title}
              onChange={(e) => updateGroupField('title', e.target.value)}
              placeholder={`${getBandDisplayName(activeGroupTab, trainingBands)} headline (e.g. 40 min Easy Run or 4 x 1K Repeats)`}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm font-medium"
            />
            <input
              type="text"
              value={currentRx.details}
              onChange={(e) => updateGroupField('details', e.target.value)}
              placeholder={`${getBandDisplayName(activeGroupTab, trainingBands)} details (leave empty on lower bands to auto step-down from ${leaderName})`}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
          </div>

          {/* Canonical Step-Block Builder */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Structured Watch Step Blocks ({draft.structuredSteps.length})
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

            {draft.structuredSteps.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                Optional: leave empty to auto-compile from the prescription above, or add custom
                blocks for Garmin .FIT &amp; Intervals.icu export.
              </p>
            ) : (
              <div className="space-y-2">
                {draft.structuredSteps.map((node) =>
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
                                    ? { ...c, durationValue: Math.max(10, Number(e.target.value) || 10) }
                                    : c
                                ),
                              }))
                            }
                            title={child.durationType === 'distance' ? 'Meters' : 'Seconds'}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Strides Override (optional)
              </label>
              <input
                type="text"
                value={draft.stridesRx}
                onChange={(e) => setDraft({ ...draft, stridesRx: e.target.value })}
                placeholder="Blank = auto-prescribe by week"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Routines
              </label>
              <div className="flex flex-wrap gap-1.5">
                {routines.map((r) => {
                  const selected = draft.routines.includes(r.name);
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
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Coach Notes
            </label>
            <textarea
              rows={2}
              value={draft.coachNotes}
              onChange={(e) => setDraft({ ...draft, coachNotes: e.target.value })}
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
            Save Workout to Cloud
          </button>
        </div>
      </form>
    </div>
  );
}

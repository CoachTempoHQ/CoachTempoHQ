import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CalendarPlus,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Flag,
  Gauge,
  LayoutGrid,
  Minus,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Undo2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  Athlete,
  PlanTemplate,
  RaceResult,
  Routine,
  Season,
  TeamEvent,
  TenantWorkoutType,
  TrainingBand,
  VdotEntry,
  VolumeUnit,
  Workout,
  WorkoutCategory,
} from '../../types/domain';
import { computeNextGoalRaceCountdown } from '../../engine/schedule';
import { ADULT_RACE_DISTANCES, ALL_WORKOUT_CATEGORIES } from '../../engine/cellFormatter';
import {
  applyAthletePaceOverrides,
  countActivePaceOverrides,
  deriveRoadRaceTimesAndPaces,
  formatSeconds,
  getVdotEntry,
  resolveAthleteVdot,
} from '../../engine/vdot';
import {
  createUndoHistory,
  pushUndoSnapshot,
  stepRedo,
  stepUndo,
  type UndoHistoryState,
} from '../../lib/undoHistory';
import {
  addDaysIso,
  buildSeasonWeekOptions,
  draftWeekToTemplate,
  type WeeklyDraftDay,
} from '../../engine/weeklyPlanner';
import {
  buildAdultCopySources,
  buildAdultDraftWeek,
  buildAdultMultiRunnerOverview,
  changeAdultDayCategory,
  computeAdultWeeklySummary,
  copyWorkoutsIntoAdultDraft,
  resolveAdultWorkoutPrescription,
  updateAdultDayStructuredCell,
  type AdultDraftDay,
} from '../../engine/adultPlanner';
import {
  getBandDisplayName,
  getBandPillProps,
  getBandToggleProps,
} from '../../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../../lib/teamSettings';
import { AthletePaceOverridesModal } from './AthletePaceOverridesModal';
import { DaySettingsDrawer } from './DaySettingsDrawer';
import { PlannerCellEditor } from './PlannerCellEditor';

interface AdultWeeklyPlannerProps {
  season: Season | null;
  allWorkouts: Workout[];
  routines: Routine[];
  vdotTable: VdotEntry[];
  athletes: Athlete[];
  results: RaceResult[];
  events: TeamEvent[];
  planTemplates: PlanTemplate[];
  todayIso: string;
  trainingBands?: TrainingBand[];
  workoutTypes?: TenantWorkoutType[];
  defaultVolumeUnit?: VolumeUnit;
  initialWeekNum?: number | null;
  initialAthleteId?: string | null;
  navNonce?: number;
  onSaveWeekBatch: (workouts: Workout[], label?: string) => void;
  onSaveTemplate: (tpl: PlanTemplate) => void;
  onUpdateAthlete?: (athlete: Athlete) => void;
  onOpenCalendarSubscribe?: (initialOnly?: 'all' | 'events') => void;
}

function formatDayHeader(isoDate: string): { weekday: string; md: string } {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  return {
    weekday: dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    md: `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`,
  };
}

export function AdultWeeklyPlanner({
  season,
  allWorkouts,
  routines,
  vdotTable,
  athletes,
  results,
  events,
  planTemplates,
  todayIso,
  trainingBands = DEFAULT_TRAINING_BANDS,
  workoutTypes,
  defaultVolumeUnit = 'min',
  initialWeekNum,
  initialAthleteId,
  navNonce,
  onSaveWeekBatch,
  onSaveTemplate,
  onUpdateAthlete,
  onOpenCalendarSubscribe,
}: AdultWeeklyPlannerProps) {
  const activeAthletes = useMemo(
    () =>
      athletes
        .filter((a) => a.isActive)
        .sort((a, b) => a.lastName.localeCompare(b.lastName)),
    [athletes]
  );

  const weekOptions = useMemo(
    () => buildSeasonWeekOptions(season, allWorkouts, todayIso),
    [season, allWorkouts, todayIso]
  );
  const defaultCurrentWeek =
    weekOptions.find((w) => w.isCurrentWeek)?.weekNum ?? weekOptions[0]?.weekNum ?? 1;

  const [viewMode, setViewMode] = useState<'single' | 'overview'>('single');
  const [selectedWeekNum, setSelectedWeekNum] = useState<number>(
    () => initialWeekNum ?? defaultCurrentWeek
  );
  const [selectedCohortFilter, setSelectedCohortFilter] = useState<string>('ALL');
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    () => activeAthletes[0]?.id ?? ''
  );

  const [draftDays, setDraftDays] = useState<AdultDraftDay[]>([]);
  const draftDaysRef = useRef<AdultDraftDay[]>([]);
  draftDaysRef.current = draftDays;
  const [undoHistory, setUndoHistory] = useState<UndoHistoryState<AdultDraftDay[]>>(() =>
    createUndoHistory()
  );
  const [isDirty, setIsDirty] = useState(false);
  const [selectedCopyKey, setSelectedCopyKey] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [drawerDayIndex, setDrawerDayIndex] = useState<number | null>(null);
  const [showTemplateInput, setShowTemplateInput] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [showVdotPopover, setShowVdotPopover] = useState(false);
  const [vdotDraftInput, setVdotDraftInput] = useState<string>('');
  const [showPaceOverrideModal, setShowPaceOverrideModal] = useState(false);

  // Overview matrix filters
  const [overviewSearch, setOverviewSearch] = useState('');
  const [overviewCohortFilter, setOverviewCohortFilter] = useState<string>('ALL');
  const [overviewGenderFilter, setOverviewGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [quickCopyTargets, setQuickCopyTargets] = useState<Record<string, string>>({});

  useEffect(() => {
    if (navNonce == null) return;
    if (initialWeekNum != null) {
      setSelectedWeekNum(initialWeekNum);
    }
    if (initialAthleteId) {
      setSelectedAthleteId(initialAthleteId);
      setViewMode('single');
    }
  }, [initialWeekNum, initialAthleteId, navNonce]);

  const cohortFilteredAthletes = useMemo(
    () =>
      selectedCohortFilter === 'ALL'
        ? activeAthletes
        : activeAthletes.filter((a) => a.trainingGroup === selectedCohortFilter),
    [activeAthletes, selectedCohortFilter]
  );

  const selectedAthlete = useMemo(() => {
    const match = cohortFilteredAthletes.find((a) => a.id === selectedAthleteId);
    if (match) return match;
    return (
      activeAthletes.find((a) => a.id === selectedAthleteId) ??
      cohortFilteredAthletes[0] ??
      activeAthletes[0] ??
      null
    );
  }, [cohortFilteredAthletes, activeAthletes, selectedAthleteId]);

  const activeWeekMeta = useMemo(
    () =>
      weekOptions.find((w) => w.weekNum === selectedWeekNum) ??
      weekOptions[0] ?? {
        weekNum: selectedWeekNum,
        mondayIso: todayIso,
        label: `Week ${selectedWeekNum}`,
        existingCount: 0,
        isCurrentWeek: true,
      },
    [weekOptions, selectedWeekNum, todayIso]
  );

  const lastKeyRef = useRef<string>('');
  useEffect(() => {
    if (!selectedAthlete) {
      setDraftDays([]);
      return;
    }
    const key = `${selectedAthlete.id}:${activeWeekMeta.mondayIso}`;
    const changed = lastKeyRef.current !== key;
    lastKeyRef.current = key;

    const nextDraft = buildAdultDraftWeek({
      athleteId: selectedAthlete.id,
      targetMondayIso: activeWeekMeta.mondayIso,
      targetWeekNum: activeWeekMeta.weekNum,
      season,
      allWorkouts,
    });
    setDraftDays(nextDraft);
    setIsDirty(false);
    if (changed) {
      setStatusNotice(null);
      setSelectedCopyKey('');
      setUndoHistory(createUndoHistory());
      setShowVdotPopover(false);
      setShowPaceOverrideModal(false);
    }
  }, [selectedAthlete, activeWeekMeta.mondayIso, activeWeekMeta.weekNum, season, allWorkouts]);

  const activeCategoryLabels = useMemo<string[]>(() => {
    if (workoutTypes && workoutTypes.length > 0) {
      const enabled = workoutTypes.filter((wt) => wt.enabled);
      const distanceEnabled = enabled.filter(
        (wt) => wt.disciplines.length === 0 || wt.disciplines.includes('distance')
      );
      const list = distanceEnabled.length > 0 ? distanceEnabled : enabled;
      if (list.length > 0) return list.map((wt) => wt.label);
    }
    return [...ALL_WORKOUT_CATEGORIES];
  }, [workoutTypes]);

  const selectedAthleteVdot = useMemo(
    () =>
      selectedAthlete ? resolveAthleteVdot(selectedAthlete, results, season?.id ?? null) : null,
    [selectedAthlete, results, season?.id]
  );

  const selectedAutoVdot = useMemo(() => {
    if (!selectedAthlete) return null;
    return resolveAthleteVdot(
      { ...selectedAthlete, manualVdot: null },
      results,
      season?.id ?? null
    );
  }, [selectedAthlete, results, season?.id]);

  const copySources = useMemo(() => {
    if (!selectedAthlete) {
      return {
        sameWeekOtherAthletes: [],
        otherAthleteWeeks: [],
        ownPriorWeeks: [],
        templates: [],
      };
    }
    return buildAdultCopySources({
      targetAthleteId: selectedAthlete.id,
      athletes: activeAthletes,
      allWorkouts,
      planTemplates,
      currentMondayIso: activeWeekMeta.mondayIso,
    });
  }, [selectedAthlete, activeAthletes, allWorkouts, planTemplates, activeWeekMeta.mondayIso]);

  const prevWeekWorkouts = useMemo(() => {
    if (!selectedAthlete) return [];
    const prevMonday = addDaysIso(activeWeekMeta.mondayIso, -7);
    const prevEnd = addDaysIso(prevMonday, 6);
    return allWorkouts.filter(
      (w) =>
        w.athleteId === selectedAthlete.id &&
        w.workoutDate >= prevMonday &&
        w.workoutDate <= prevEnd
    );
  }, [allWorkouts, selectedAthlete, activeWeekMeta.mondayIso]);

  const existingTargetByDate = useMemo(() => {
    const map: Record<string, Workout> = {};
    if (!selectedAthlete) return map;
    for (const w of allWorkouts) {
      if (w.athleteId === selectedAthlete.id) {
        map[w.workoutDate] = w;
      }
    }
    return map;
  }, [allWorkouts, selectedAthlete]);

  const weeklySummary = useMemo(() => {
    if (!selectedAthlete) {
      return {
        totalMinutes: 0,
        estMiles: 0,
        prevMiles: null,
        deltaPct: null,
        hasJumpWarning: false,
      };
    }
    return computeAdultWeeklySummary(
      draftDays,
      prevWeekWorkouts,
      selectedAthlete,
      results,
      season?.id ?? null,
      vdotTable
    );
  }, [draftDays, prevWeekWorkouts, selectedAthlete, results, season?.id, vdotTable]);

  const nextGoalCountdown = useMemo(
    () =>
      selectedAthlete
        ? computeNextGoalRaceCountdown(events, selectedAthlete.id, todayIso)
        : null,
    [events, selectedAthlete, todayIso]
  );

  const overviewRows = useMemo(() => {
    if (viewMode !== 'overview') return [];
    const rows = buildAdultMultiRunnerOverview({
      athletes: activeAthletes,
      allWorkouts,
      targetMondayIso: activeWeekMeta.mondayIso,
      targetWeekNum: activeWeekMeta.weekNum,
      season,
      results,
      activeSeasonId: season?.id ?? null,
      vdotTable,
    });
    const q = overviewSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (overviewCohortFilter !== 'ALL' && r.athlete.trainingGroup !== overviewCohortFilter) {
        return false;
      }
      if (overviewGenderFilter !== 'ALL' && r.athlete.gender !== overviewGenderFilter) {
        return false;
      }
      if (q && !r.athlete.displayName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [
    viewMode,
    activeAthletes,
    allWorkouts,
    activeWeekMeta.mondayIso,
    activeWeekMeta.weekNum,
    season,
    results,
    vdotTable,
    overviewSearch,
    overviewCohortFilter,
    overviewGenderFilter,
  ]);

  const confirmDiscardIfDirty = (nextLabel: string) => {
    if (!isDirty) return true;
    return window.confirm(`Discard unsaved edits and switch to ${nextLabel}?`);
  };

  const handleSelectAthlete = (athId: string) => {
    if (!athId || athId === selectedAthlete?.id) return;
    const ath = activeAthletes.find((a) => a.id === athId);
    if (!confirmDiscardIfDirty(ath?.displayName ?? 'next runner')) return;
    setSelectedAthleteId(athId);
  };

  const handleStepAthlete = (delta: -1 | 1) => {
    const list = cohortFilteredAthletes.length > 0 ? cohortFilteredAthletes : activeAthletes;
    if (list.length <= 1 || !selectedAthlete) return;
    const curIdx = list.findIndex((a) => a.id === selectedAthlete.id);
    const nextIdx = (curIdx + delta + list.length) % list.length;
    handleSelectAthlete(list[nextIdx].id);
  };

  const handleSelectWeek = (nextWk: number) => {
    if (nextWk === selectedWeekNum) return;
    if (!confirmDiscardIfDirty(`Week ${nextWk}`)) return;
    setSelectedWeekNum(nextWk);
  };

  const updateDay = (
    dayIndex: number,
    updater: (cur: AdultDraftDay) => AdultDraftDay,
    coalesceKey?: string
  ) => {
    setUndoHistory((h) =>
      pushUndoSnapshot(h, draftDaysRef.current, coalesceKey ? { coalesceKey } : undefined)
    );
    setDraftDays((prev) => prev.map((d) => (d.dayIndex === dayIndex ? updater(d) : d)));
    setIsDirty(true);
    setStatusNotice(null);
  };

  const handleUndo = () => {
    const res = stepUndo(undoHistory, draftDaysRef.current);
    if (!res) return;
    setUndoHistory(res.history);
    setDraftDays(res.restored);
    setIsDirty(res.history.past.length > 0);
    setStatusNotice('Undid last change.');
  };

  const handleRedo = () => {
    const res = stepRedo(undoHistory, draftDaysRef.current);
    if (!res) return;
    setUndoHistory(res.history);
    setDraftDays(res.restored);
    setIsDirty(true);
    setStatusNotice('Redid change.');
  };

  useEffect(() => {
    if (viewMode !== 'single') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (undoHistory.past.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      } else if ((key === 'z' && e.shiftKey) || (e.ctrlKey && key === 'y')) {
        if (undoHistory.future.length > 0) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleApplyCopyKey = (key: string) => {
    if (!key || !selectedAthlete) return;
    if (key.startsWith('ath:')) {
      const allAthSources = [
        ...copySources.sameWeekOtherAthletes,
        ...copySources.otherAthleteWeeks,
        ...copySources.ownPriorWeeks,
      ];
      const match = allAthSources.find((s) => s.key === key);
      if (!match?.workouts) return;
      const copied = copyWorkoutsIntoAdultDraft({
        sourceWorkouts: match.workouts,
        targetAthleteId: selectedAthlete.id,
        targetMondayIso: activeWeekMeta.mondayIso,
        targetWeekNum: activeWeekMeta.weekNum,
        season,
        existingTargetByDate,
      });
      setUndoHistory((h) => pushUndoSnapshot(h, draftDaysRef.current));
      setDraftDays(copied);
      setIsDirty(true);
      setStatusNotice(
        `Loaded ${match.label} into ${selectedAthlete.displayName}'s draft — adjust as needed, then Save Week.`
      );
      return;
    }

    if (key.startsWith('tpl:')) {
      const tplId = key.slice(4);
      const tpl = planTemplates.find((t) => t.id === tplId);
      if (!tpl) return;
      const copied = copyWorkoutsIntoAdultDraft({
        template: tpl,
        targetAthleteId: selectedAthlete.id,
        targetMondayIso: activeWeekMeta.mondayIso,
        targetWeekNum: activeWeekMeta.weekNum,
        season,
        existingTargetByDate,
      });
      setUndoHistory((h) => pushUndoSnapshot(h, draftDaysRef.current));
      setDraftDays(copied);
      setIsDirty(true);
      setStatusNotice(
        `Loaded template "${tpl.name}" into ${selectedAthlete.displayName}'s week.`
      );
    }
  };

  const handleQuickCopyBetweenRunners = (sourceAthleteId: string, targetAthleteId: string) => {
    if (!sourceAthleteId || !targetAthleteId || sourceAthleteId === targetAthleteId) return;
    const sourceAth = activeAthletes.find((a) => a.id === sourceAthleteId);
    const targetAth = activeAthletes.find((a) => a.id === targetAthleteId);
    const srcWorkouts = allWorkouts.filter(
      (w) =>
        w.athleteId === sourceAthleteId &&
        w.workoutDate >= activeWeekMeta.mondayIso &&
        w.workoutDate <= addDaysIso(activeWeekMeta.mondayIso, 6)
    );
    if (srcWorkouts.length === 0) {
      setStatusNotice(`${sourceAth?.displayName ?? 'Runner'} has no saved workouts this week.`);
      return;
    }

    const existingForTarget: Record<string, Workout> = {};
    for (const w of allWorkouts) {
      if (w.athleteId === targetAthleteId) existingForTarget[w.workoutDate] = w;
    }

    const copied = copyWorkoutsIntoAdultDraft({
      sourceWorkouts: srcWorkouts,
      targetAthleteId,
      targetMondayIso: activeWeekMeta.mondayIso,
      targetWeekNum: activeWeekMeta.weekNum,
      season,
      existingTargetByDate: existingForTarget,
    });
    onSaveWeekBatch(
      copied.map((d) => d.workout),
      `${targetAth?.displayName ?? 'Runner'} Wk ${activeWeekMeta.weekNum}`
    );
    setStatusNotice(
      `Copied ${sourceAth?.displayName ?? 'source'}'s Week ${activeWeekMeta.weekNum} directly to ${targetAth?.displayName ?? 'runner'}.`
    );
  };

  const handleSaveWeek = () => {
    if (!selectedAthlete) return;
    onSaveWeekBatch(
      draftDays.map((d) => d.workout),
      `${selectedAthlete.displayName} • Wk ${activeWeekMeta.weekNum}`
    );
    setUndoHistory(createUndoHistory());
    setIsDirty(false);
    setStatusNotice(`Saved all 7 days for ${selectedAthlete.displayName}.`);
  };

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const asWeeklyDraft: WeeklyDraftDay[] = draftDays.map((d) => ({
      ...d,
      linkedGroups: {},
    }));
    const tpl = draftWeekToTemplate(
      asWeeklyDraft,
      templateName || `${selectedAthlete?.displayName ?? 'Runner'} Wk ${activeWeekMeta.weekNum}`,
      season
    );
    onSaveTemplate(tpl);
    setTemplateName('');
    setShowTemplateInput(false);
    setStatusNotice(`Saved template "${tpl.name}".`);
  };

  const activeDrawerDay =
    drawerDayIndex != null ? draftDays.find((d) => d.dayIndex === drawerDayIndex) ?? null : null;

  if (activeAthletes.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center space-y-2">
        <Users className="w-8 h-8 mx-auto text-[var(--brand-accent)]" />
        <p className="text-sm font-bold">No active runners in this workspace yet</p>
        <p className="text-xs text-[var(--text-muted)]">
          Add a runner in the <strong>Roster &amp; Invites</strong> tab to start building 1-on-1
          weekly training plans.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarRange className="w-5 h-5 text-[var(--brand-accent)]" />
            <h2 className="text-base font-bold">1-on-1 Weekly Planner</h2>

            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  viewMode === 'single'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                1-on-1 Builder
              </button>
              <button
                type="button"
                onClick={() => setViewMode('overview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  viewMode === 'overview'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                All Runners ({activeAthletes.length})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSelectWeek(Math.max(1, selectedWeekNum - 1))}
              disabled={selectedWeekNum <= 1}
              aria-label="Previous week"
              className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <select
              value={selectedWeekNum}
              onChange={(e) => handleSelectWeek(Number(e.target.value))}
              aria-label="Target training week"
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold"
            >
              {weekOptions.map((opt) => (
                <option key={opt.weekNum} value={opt.weekNum}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => handleSelectWeek(selectedWeekNum + 1)}
              aria-label="Next week"
              className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {viewMode === 'single' && (
              <>
                <div className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={undoHistory.past.length === 0}
                    title="Undo last edit (⌘Z / Ctrl+Z)"
                    aria-label="Undo last edit"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--bg-card)] disabled:opacity-35 transition"
                  >
                    <Undo2 className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Undo
                    {undoHistory.past.length > 0 && (
                      <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                        ({undoHistory.past.length})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={undoHistory.future.length === 0}
                    title="Redo (⇧⌘Z / Ctrl+Y)"
                    aria-label="Redo last undone edit"
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--bg-card)] disabled:opacity-35 transition"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowTemplateInput((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Template
                </button>
                <button
                  type="button"
                  onClick={handleSaveWeek}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold ${
                    isDirty ? 'ring-2 ring-[var(--brand-accent)]/60' : ''
                  }`}
                >
                  <Save className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Save Week (7 Days)
                </button>
              </>
            )}

            {onOpenCalendarSubscribe && (
              <button
                type="button"
                onClick={() => onOpenCalendarSubscribe('all')}
                title="Subscribe to training schedule in Apple Calendar or Google Calendar"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Subscribe
              </button>
            )}
          </div>
        </div>

        {/* Single-Runner Switcher & Copy-From Bar */}
        {viewMode === 'single' && selectedAthlete && (
          <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
            {/* Cohort Filter Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="text-[11px] font-bold uppercase text-[var(--text-muted)] shrink-0">
                Cohort:
              </span>
              <button
                type="button"
                onClick={() => setSelectedCohortFilter('ALL')}
                className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                  selectedCohortFilter === 'ALL'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                All ({activeAthletes.length})
              </button>
              {trainingBands.map((band) => {
                const cnt = activeAthletes.filter((a) => a.trainingGroup === band.id).length;
                const toggle = getBandToggleProps(
                  band.id,
                  selectedCohortFilter === band.id,
                  trainingBands
                );
                return (
                  <button
                    key={band.id}
                    type="button"
                    onClick={() => setSelectedCohortFilter(band.id)}
                    style={toggle.style}
                    className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-bold border tabular-nums ${toggle.className}`}
                  >
                    {band.name} ({cnt})
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
              {/* Runner Switcher */}
              <div className="lg:col-span-6 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleStepAthlete(-1)}
                  aria-label="Previous runner"
                  className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={selectedAthlete.id}
                  onChange={(e) => handleSelectAthlete(e.target.value)}
                  aria-label="Select runner"
                  className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold"
                >
                  {(cohortFilteredAthletes.length > 0 ? cohortFilteredAthletes : activeAthletes).map(
                    (a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName} ({getBandDisplayName(a.trainingGroup, trainingBands)})
                      </option>
                    )
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => handleStepAthlete(1)}
                  aria-label="Next runner"
                  className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                {(() => {
                  const pill = getBandPillProps(selectedAthlete.trainingGroup, trainingBands);
                  return (
                    <span
                      style={pill.style}
                      className={`px-2.5 py-1 rounded-full border text-xs font-bold ${pill.className}`}
                    >
                      {getBandDisplayName(selectedAthlete.trainingGroup, trainingBands)}
                    </span>
                  );
                })()}

                {selectedAthleteVdot && (
                  <div className="relative">
                    <button
                      type="button"
                      disabled={!onUpdateAthlete}
                      onClick={() => {
                        if (!onUpdateAthlete) return;
                        setVdotDraftInput(
                          String(selectedAthlete.manualVdot ?? selectedAthleteVdot.activeVdot)
                        );
                        setShowVdotPopover((v) => !v);
                      }}
                      title={
                        onUpdateAthlete
                          ? 'Click to adjust runner VDOT and preview training paces'
                          : selectedAthleteVdot.sourceLabel
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-bold tabular-nums transition ${
                        selectedAthlete.manualVdot != null
                          ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--brand-accent)]'
                      } disabled:cursor-default`}
                    >
                      <Gauge className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                      <span>
                        VDOT {selectedAthleteVdot.activeVdot} •{' '}
                        {selectedAthlete.manualVdot != null ? 'Manual' : 'Auto'}
                      </span>
                    </button>

                    {showVdotPopover && onUpdateAthlete && (
                      <div className="absolute left-0 top-full mt-2 z-30 w-72 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 shadow-xl space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-[var(--text-primary)]">
                              Adjust {selectedAthlete.firstName}'s VDOT
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)]">
                              {selectedAutoVdot
                                ? `Auto-derived from race/baseline: VDOT ${selectedAutoVdot.activeVdot}`
                                : 'Manual override sets pace zones directly'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowVdotPopover(false)}
                            aria-label="Close VDOT adjustment"
                            className="p-1 rounded-lg hover:bg-[var(--bg-input)] text-[var(--text-muted)]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {(() => {
                          const parsedDraft = Math.round(Number(vdotDraftInput));
                          const previewVdot =
                            Number.isFinite(parsedDraft) && parsedDraft >= 30 && parsedDraft <= 85
                              ? parsedDraft
                              : selectedAthleteVdot.activeVdot;
                          const entry = applyAthletePaceOverrides(
                            getVdotEntry(previewVdot, vdotTable),
                            selectedAthlete.customPaceOverrides
                          );
                          const road = deriveRoadRaceTimesAndPaces(entry);

                          const stepDraft = (delta: number) => {
                            const next = Math.max(30, Math.min(85, previewVdot + delta));
                            setVdotDraftInput(String(next));
                          };

                          return (
                            <>
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => stepDraft(-1)}
                                  disabled={previewVdot <= 30}
                                  aria-label="Decrease VDOT"
                                  className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] disabled:opacity-40"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <input
                                  type="number"
                                  min={30}
                                  max={85}
                                  value={vdotDraftInput}
                                  onChange={(e) => setVdotDraftInput(e.target.value)}
                                  aria-label="Runner VDOT value"
                                  className="w-20 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center text-base font-extrabold tabular-nums focus:outline-none focus:border-[var(--brand-accent)]"
                                />
                                <button
                                  type="button"
                                  onClick={() => stepDraft(1)}
                                  disabled={previewVdot >= 85}
                                  aria-label="Increase VDOT"
                                  className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] disabled:opacity-40"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--bg-input)] p-2 text-[11px] tabular-nums">
                                <div>
                                  <span className="text-[var(--text-muted)]">Easy:</span>{' '}
                                  <strong className="font-bold">
                                    {formatSeconds(entry.easyLowSec)}–{formatSeconds(entry.easyHighSec)}
                                  </strong>
                                </div>
                                <div>
                                  <span className="text-[var(--text-muted)]">Tempo:</span>{' '}
                                  <strong className="font-bold">{formatSeconds(entry.tempo30Sec)}</strong>
                                </div>
                                <div>
                                  <span className="text-[var(--text-muted)]">Marathon:</span>{' '}
                                  <strong className="font-bold">
                                    {formatSeconds(road.paceMarathonMileSec)}
                                  </strong>
                                </div>
                                <div>
                                  <span className="text-[var(--text-muted)]">5K Pace:</span>{' '}
                                  <strong className="font-bold">{formatSeconds(entry.pace5kMileSec)}</strong>
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={selectedAthlete.manualVdot == null}
                                  onClick={() => {
                                    onUpdateAthlete({ ...selectedAthlete, manualVdot: null });
                                    setShowVdotPopover(false);
                                    setStatusNotice(
                                      `Reset ${selectedAthlete.displayName}'s VDOT to Auto.`
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px] font-semibold disabled:opacity-40"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  Reset Auto
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateAthlete({
                                      ...selectedAthlete,
                                      manualVdot: previewVdot,
                                    });
                                    setShowVdotPopover(false);
                                    setStatusNotice(
                                      `Updated ${selectedAthlete.displayName}'s VDOT to ${previewVdot}.`
                                    );
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold"
                                >
                                  Save VDOT
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowVdotPopover(false);
                                  setShowPaceOverrideModal(true);
                                }}
                                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-bold text-[var(--text-primary)]"
                              >
                                <SlidersHorizontal className="w-3 h-3 text-[var(--brand-accent)]" />
                                Customize individual pace zones →
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

                {selectedAthleteVdot && onUpdateAthlete && (() => {
                  const overrideCount = countActivePaceOverrides(
                    selectedAthlete.customPaceOverrides
                  );
                  return (
                    <button
                      type="button"
                      onClick={() => setShowPaceOverrideModal(true)}
                      title={`Customize individual pace categories for ${selectedAthlete.displayName}`}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-bold transition ${
                        overrideCount > 0
                          ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--brand-accent)]'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                      <span>
                        Custom Paces{overrideCount > 0 ? ` (${overrideCount})` : ''}
                      </span>
                    </button>
                  );
                })()}
              </div>

              {/* Copy From Other Athlete / Week / Template */}
              <div className="lg:col-span-6 flex flex-wrap items-center gap-1.5">
                <select
                  value={selectedCopyKey}
                  onChange={(e) => setSelectedCopyKey(e.target.value)}
                  aria-label="Copy workouts from another runner or week"
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
                >
                  <option value="">Copy from another runner, prior week, or template...</option>

                  {copySources.sameWeekOtherAthletes.length > 0 && (
                    <optgroup label="This Week — Other Runners">
                      {copySources.sameWeekOtherAthletes.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </optgroup>
                  )}

                  {copySources.ownPriorWeeks.length > 0 && (
                    <optgroup label={`${selectedAthlete.displayName} — Prior Weeks`}>
                      {copySources.ownPriorWeeks.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </optgroup>
                  )}

                  {copySources.otherAthleteWeeks.length > 0 && (
                    <optgroup label="Other Runners — Other Weeks">
                      {copySources.otherAthleteWeeks.slice(0, 20).map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </optgroup>
                  )}

                  {copySources.templates.length > 0 && (
                    <optgroup label="Saved Templates">
                      {copySources.templates.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                <button
                  type="button"
                  disabled={!selectedCopyKey}
                  onClick={() => handleApplyCopyKey(selectedCopyKey)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-40"
                >
                  <CopyPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Load Copy
                </button>
              </div>
            </div>

            {/* Volume + Goal Race Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-input)] px-3.5 py-2 border border-[var(--border-subtle)] text-xs">
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span>
                  <strong>~{weeklySummary.estMiles} mi</strong> ({weeklySummary.totalMinutes} min)
                </span>
                {weeklySummary.deltaPct != null && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      weeklySummary.hasJumpWarning
                        ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {weeklySummary.hasJumpWarning && <AlertTriangle className="w-3 h-3" />}
                    {weeklySummary.deltaPct >= 0
                      ? `+${weeklySummary.deltaPct}%`
                      : `${weeklySummary.deltaPct}%`}{' '}
                    vs Wk {Math.max(1, activeWeekMeta.weekNum - 1)}
                  </span>
                )}
              </div>

              {nextGoalCountdown && (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                  <Flag className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  {nextGoalCountdown.weeksUntil} wks to {nextGoalCountdown.event.title}
                  {nextGoalCountdown.event.goalTime ? ` (${nextGoalCountdown.event.goalTime})` : ''}
                </span>
              )}
            </div>
          </div>
        )}

        {showTemplateInput && viewMode === 'single' && (
          <form
            onSubmit={handleSaveTemplate}
            className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)]"
          >
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder={`Template name (default: ${selectedAthlete?.displayName ?? 'Runner'} Wk ${activeWeekMeta.weekNum})`}
              className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
            >
              Confirm Save
            </button>
          </form>
        )}

        {statusNotice && (
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--emerald)] bg-[var(--emerald-soft)] px-3 py-2 rounded-xl">
            <Check className="w-4 h-4 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}
      </section>

      {/* Single Runner 7-Day Card Grid */}
      {viewMode === 'single' && selectedAthlete && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {draftDays.map((day) => {
            const w = day.workout;
            const rx = resolveAdultWorkoutPrescription(w);
            const { weekday, md } = formatDayHeader(day.date);
            const isToday = day.date === todayIso;

            return (
              <div
                key={day.date}
                className={`rounded-2xl border bg-[var(--bg-card)] p-3.5 space-y-2.5 shadow-xs ${
                  isToday ? 'border-[var(--brand-accent)]' : 'border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-extrabold">{weekday}</span>
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">{md}</span>
                    {isToday && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--brand-accent)] text-[var(--brand-on-accent)]">
                        Today
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setDrawerDayIndex(day.dayIndex)}
                    title="Day paces, strides, routines & notes"
                    aria-label={`Day settings for ${day.date}`}
                    className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  </button>
                </div>

                <select
                  value={w.workoutCategory}
                  aria-label={`Category for ${day.date}`}
                  onChange={(e) =>
                    updateDay(day.dayIndex, (cur) =>
                      changeAdultDayCategory(
                        cur,
                        e.target.value as WorkoutCategory,
                        workoutTypes,
                        defaultVolumeUnit
                      )
                    )
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold"
                >
                  {Array.from(new Set([...activeCategoryLabels, w.workoutCategory])).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <PlannerCellEditor
                  category={w.workoutCategory}
                  prescription={rx}
                  group={selectedAthlete.displayName}
                  isLinked={false}
                  isEdited={false}
                  allowMilesOnEasyLong
                  defaultVolumeUnit={defaultVolumeUnit}
                  raceDistances={ADULT_RACE_DISTANCES}
                  workoutTypes={workoutTypes}
                  onUpdateFields={(patch) =>
                    updateDay(
                      day.dayIndex,
                      (cur) => updateAdultDayStructuredCell(cur, patch, workoutTypes),
                      `cell:${day.dayIndex}`
                    )
                  }
                />

                {w.workoutCategory !== 'Off' && (
                  <input
                    type="text"
                    value={w.coachNotes}
                    onChange={(e) =>
                      updateDay(
                        day.dayIndex,
                        (cur) => ({
                          ...cur,
                          workout: { ...cur.workout, coachNotes: e.target.value },
                        }),
                        `notes:${day.dayIndex}`
                      )
                    }
                    placeholder="Coach notes..."
                    aria-label={`Coach notes for ${day.date}`}
                    className="w-full px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px]"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Multi-Runner Weekly Overview Matrix */}
      {viewMode === 'overview' && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[var(--text-muted)]" />
              <input
                type="text"
                value={overviewSearch}
                onChange={(e) => setOverviewSearch(e.target.value)}
                placeholder="Filter runners..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={overviewCohortFilter}
                onChange={(e) => setOverviewCohortFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
              >
                <option value="ALL">All Cohorts</option>
                {trainingBands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                value={overviewGenderFilter}
                onChange={(e) => setOverviewGenderFilter(e.target.value as 'ALL' | 'F' | 'M')}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
              >
                <option value="ALL">All Runners</option>
                <option value="F">Women</option>
                <option value="M">Men</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] uppercase text-[var(--text-muted)]">
                  <th className="sticky left-0 z-10 bg-[var(--bg-surface)] py-2.5 px-3 min-w-[155px] border-r border-[var(--border-subtle)]">
                    Runner
                  </th>
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <th key={d} className="py-2.5 px-2 min-w-[115px] border-r border-[var(--border-subtle)]">
                      {d}
                    </th>
                  ))}
                  <th className="py-2.5 px-2.5 min-w-[110px]">Total / Copy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {overviewRows.map((row) => {
                  const pill = getBandPillProps(row.athlete.trainingGroup, trainingBands);
                  const quickTarget = quickCopyTargets[row.athlete.id] ?? '';
                  return (
                    <tr
                      key={row.athlete.id}
                      className="hover:bg-[var(--bg-surface)]/40 transition-colors"
                    >
                      <td className="sticky left-0 z-10 bg-[var(--bg-card)] py-2 px-3 border-r border-[var(--border-subtle)] align-top">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAthleteId(row.athlete.id);
                            setViewMode('single');
                          }}
                          className="text-left group"
                        >
                          <p className="font-bold group-hover:underline">{row.athlete.displayName}</p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span
                              style={pill.style}
                              className={`inline-block px-1.5 py-0.2 rounded-full border text-[10px] font-bold ${pill.className}`}
                            >
                              {getBandDisplayName(row.athlete.trainingGroup, trainingBands)}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                              VDOT {row.activeVdot}
                            </span>
                          </div>
                        </button>
                      </td>

                      {row.days.map((d) => {
                        const rx = resolveAdultWorkoutPrescription(d.workout);
                        const label =
                          d.workout.workoutCategory === 'Off'
                            ? 'Off'
                            : rx.title || d.workout.workoutCategory;
                        return (
                          <td
                            key={d.date}
                            onClick={() => {
                              setSelectedAthleteId(row.athlete.id);
                              setViewMode('single');
                            }}
                            className="py-2 px-2 border-r border-[var(--border-subtle)] align-top cursor-pointer"
                          >
                            <p className="text-[10px] uppercase font-bold text-[var(--text-muted)]">
                              {d.workout.workoutCategory}
                            </p>
                            <p className="font-semibold text-[var(--text-primary)] line-clamp-2">
                              {label}
                            </p>
                          </td>
                        );
                      })}

                      <td className="py-2 px-2.5 align-top space-y-1.5">
                        <div className="tabular-nums">
                          <p className="font-bold">~{row.summary.estMiles} mi</p>
                          <p className="text-[10px] text-[var(--text-muted)]">
                            {row.summary.totalMinutes} min
                            {row.summary.deltaPct != null
                              ? ` (${row.summary.deltaPct >= 0 ? '+' : ''}${row.summary.deltaPct}%)`
                              : ''}
                          </p>
                        </div>

                        {activeAthletes.length > 1 && (
                          <div className="flex items-center gap-1">
                            <select
                              value={quickTarget}
                              aria-label={`Copy ${row.athlete.displayName} week to runner`}
                              onChange={(e) => {
                                const targetId = e.target.value;
                                setQuickCopyTargets((prev) => ({
                                  ...prev,
                                  [row.athlete.id]: '',
                                }));
                                handleQuickCopyBetweenRunners(row.athlete.id, targetId);
                              }}
                              className="max-w-[115px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[10px] font-semibold"
                            >
                              <option value="">Copy to...</option>
                              {activeAthletes
                                .filter((other) => other.id !== row.athlete.id)
                                .map((other) => (
                                  <option key={other.id} value={other.id}>
                                    {other.displayName}
                                  </option>
                                ))}
                            </select>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Day Settings Drawer */}
      <DaySettingsDrawer
        open={drawerDayIndex != null}
        day={activeDrawerDay ? { ...activeDrawerDay, linkedGroups: {} } : null}
        routines={routines}
        coachingMode="adult"
        onChangeDay={(updated) => {
          if (drawerDayIndex == null) return;
          updateDay(
            drawerDayIndex,
            (cur) => ({
              ...cur,
              workout: updated.workout,
            }),
            `drawer:${drawerDayIndex}`
          );
        }}
        onClose={() => setDrawerDayIndex(null)}
      />

      {showPaceOverrideModal && selectedAthlete && selectedAthleteVdot && onUpdateAthlete && (
        <AthletePaceOverridesModal
          athlete={selectedAthlete}
          activeVdot={selectedAthleteVdot.activeVdot}
          vdotSourceLabel={selectedAthleteVdot.sourceLabel}
          vdotTable={vdotTable}
          coachingMode="adult"
          onSave={(nextOverrides) => {
            onUpdateAthlete({
              ...selectedAthlete,
              customPaceOverrides: nextOverrides,
            });
            const cnt = countActivePaceOverrides(nextOverrides);
            setStatusNotice(
              cnt > 0
                ? `Saved ${cnt} custom pace override${cnt === 1 ? '' : 's'} for ${selectedAthlete.displayName}.`
                : `Cleared custom pace overrides for ${selectedAthlete.displayName} (following VDOT).`
            );
          }}
          onClose={() => setShowPaceOverrideModal(false)}
        />
      )}
    </div>
  );
}

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  BookmarkPlus,
  CalendarPlus,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Redo2,
  Save,
  SlidersHorizontal,
  Sparkles,
  Undo2,
} from 'lucide-react';
import type {
  AnyTrainingGroup,
  Athlete,
  DisciplineId,
  PlanTemplate,
  RaceResult,
  Routine,
  Season,
  TenantWorkoutType,
  TrainingBand,
  TrainingGroup,
  VdotEntry,
  VolumeUnit,
  Workout,
  WorkoutCategory,
} from '../../types/domain';
import {
  POSTSEASON_GROUPS,
  computeSeasonPhase,
  getBandCutdownMinutes,
  getUniformBandStep,
  isAutoLevelCategory,
} from '../../engine/schedule';
import { ALL_WORKOUT_CATEGORIES } from '../../engine/cellFormatter';
import {
  addDaysIso,
  buildCopySources,
  buildDraftWeek,
  buildSeasonWeekOptions,
  changeDayCategoryInDraft,
  computeWeeklyGroupTotals,
  copyTemplateIntoDraft,
  copyWeekIntoDraft,
  draftWeekToTemplate,
  relinkSingleGroup,
  resyncOrCopyBlueDown,
  setGroupCategoryOverrideInDraft,
  setGroupPaceZoneOverrideInDraft,
  updateStructuredCellInDraft,
  type WeeklyDraftDay,
} from '../../engine/weeklyPlanner';
import { DaySettingsDrawer } from './DaySettingsDrawer';
import { PlannerCellEditor } from './PlannerCellEditor';
import {
  getBandAccentBorderProps,
  getBandDisplayName,
  getBandPillProps,
} from '../../lib/groupColors';
import {
  DISCIPLINE_DISPLAY_ORDER,
  doesBandAutoCascade,
  getBandDiscipline,
  getDisciplineLeaderBandId,
  getDisciplineMeta,
} from '../../lib/disciplines';
import { DEFAULT_TRAINING_BANDS } from '../../lib/teamSettings';
import {
  createUndoHistory,
  pushUndoSnapshot,
  stepRedo,
  stepUndo,
  type UndoHistoryState,
} from '../../lib/undoHistory';

interface WeeklyWorkoutPlannerProps {
  season: Season | null;
  seasons: Season[];
  allWorkouts: Workout[];
  seasonWorkouts: Workout[];
  routines: Routine[];
  vdotTable: VdotEntry[];
  athletes: Athlete[];
  results: RaceResult[];
  planTemplates: PlanTemplate[];
  todayIso: string;
  trainingBands?: TrainingBand[];
  workoutTypes?: TenantWorkoutType[];
  defaultVolumeUnit?: VolumeUnit;
  enabledEvents?: string[];
  scopedDisciplines?: DisciplineId[];
  practiceLocations?: string[];
  practiceTimes?: string[];
  initialWeekNum?: number | null;
  initialOpenDate?: string | null;
  navNonce?: number;
  onSaveWeekBatch: (workouts: Workout[], label?: string) => void;
  onSaveTemplate: (tpl: PlanTemplate) => void;
  onOpenCalendarSubscribe?: (initialOnly?: 'all' | 'events') => void;
}

function formatDayColumnHeader(isoDate: string): { weekday: string; md: string } {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  return {
    weekday: dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    md: `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`,
  };
}

let lastConsumedOpenDateNonce: number | null = null;

export function WeeklyWorkoutPlanner({
  season,
  seasons,
  allWorkouts,
  seasonWorkouts,
  routines,
  vdotTable,
  athletes,
  results,
  planTemplates,
  todayIso,
  trainingBands = DEFAULT_TRAINING_BANDS,
  workoutTypes,
  defaultVolumeUnit = 'min',
  enabledEvents,
  scopedDisciplines,
  practiceLocations,
  practiceTimes,
  initialWeekNum,
  initialOpenDate,
  navNonce,
  onSaveWeekBatch,
  onSaveTemplate,
  onOpenCalendarSubscribe,
}: WeeklyWorkoutPlannerProps) {
  const bandIds = useMemo(() => trainingBands.map((b) => b.id), [trainingBands]);
  const leaderId = bandIds[0] ?? 'Blue';
  const leaderName = getBandDisplayName(leaderId, trainingBands);
  const lastBandName = getBandDisplayName(
    bandIds[bandIds.length - 1] ?? leaderId,
    trainingBands
  );
  const midBandId =
    bandIds[Math.min(2, Math.max(0, bandIds.length - 1))] ?? leaderId;
  const midBandName = getBandDisplayName(midBandId, trainingBands);
  const activeWorkoutTypes = useMemo<TenantWorkoutType[]>(
    () =>
      workoutTypes && workoutTypes.length > 0
        ? workoutTypes
        : ALL_WORKOUT_CATEGORIES.map((label, idx) => ({
            id: `builtin-${idx}`,
            label,
            template: 'freeform',
            enabled: true,
            disciplines: ['distance'],
          })),
    [workoutTypes]
  );
  const scopedWorkoutTypes = useMemo<TenantWorkoutType[]>(() => {
    if (!scopedDisciplines || scopedDisciplines.length === 0) return activeWorkoutTypes;
    const filtered = activeWorkoutTypes.filter((wt) =>
      wt.disciplines.some((d) => scopedDisciplines.includes(d))
    );
    return filtered.length > 0 ? filtered : activeWorkoutTypes;
  }, [activeWorkoutTypes, scopedDisciplines]);
  const easyStep = useMemo(() => getUniformBandStep(trainingBands, false), [trainingBands]);
  const longStep = useMemo(() => getUniformBandStep(trainingBands, true), [trainingBands]);
  const weekOptions = useMemo(
    () => buildSeasonWeekOptions(season, seasonWorkouts, todayIso),
    [season, seasonWorkouts, todayIso]
  );

  const defaultCurrentWeek =
    weekOptions.find((w) => w.isCurrentWeek)?.weekNum ?? weekOptions[0]?.weekNum ?? 1;

  const [selectedWeekNum, setSelectedWeekNum] = useState<number>(
    () => initialWeekNum ?? defaultCurrentWeek
  );
  const [draftDays, setDraftDays] = useState<WeeklyDraftDay[]>([]);
  const draftDaysRef = useRef<WeeklyDraftDay[]>([]);
  draftDaysRef.current = draftDays;
  const [undoHistory, setUndoHistory] = useState<UndoHistoryState<WeeklyDraftDay[]>>(() =>
    createUndoHistory()
  );
  const [isDirty, setIsDirty] = useState(false);
  const [showPostseason, setShowPostseason] = useState(false);
  const [selectedCopyKey, setSelectedCopyKey] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [drawerDayIndex, setDrawerDayIndex] = useState<number | null>(null);
  const [showToolsBar, setShowToolsBar] = useState(false);
  const [showTemplateInput, setShowTemplateInput] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [showSavedTemplates, setShowSavedTemplates] = useState(false);
  const selectedWeekNumRef = useRef<number>(selectedWeekNum);
  selectedWeekNumRef.current = selectedWeekNum;
  const lastHandledNavNonceRef = useRef<number | null>(navNonce ?? null);
  const pendingOpenDateRef = useRef<string | null>(
    initialOpenDate && (navNonce == null || navNonce !== lastConsumedOpenDateNonce)
      ? initialOpenDate
      : null
  );

  // Sync week selection and optional target day drawer ONCE per new navNonce jump
  useEffect(() => {
    if (navNonce == null || navNonce === lastHandledNavNonceRef.current) return;
    lastHandledNavNonceRef.current = navNonce;

    if (initialWeekNum != null && initialWeekNum !== selectedWeekNumRef.current) {
      pendingOpenDateRef.current = initialOpenDate ?? null;
      setSelectedWeekNum(initialWeekNum);
      return;
    }

    if (initialOpenDate && navNonce !== lastConsumedOpenDateNonce) {
      const idx = draftDaysRef.current.findIndex((d) => d.date === initialOpenDate);
      if (idx >= 0) {
        setDrawerDayIndex(idx);
        pendingOpenDateRef.current = null;
        lastConsumedOpenDateNonce = navNonce;
      } else {
        pendingOpenDateRef.current = initialOpenDate;
      }
    }
  }, [navNonce, initialWeekNum, initialOpenDate]);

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

  const lastWeekKeyRef = useRef<string>('');

  // Rebuild draft when changing week or season; preserve statusNotice on same-week save refresh
  useEffect(() => {
    const weekKey = `${season?.id ?? 'none'}:${activeWeekMeta.mondayIso}`;
    const weekChanged = lastWeekKeyRef.current !== weekKey;
    lastWeekKeyRef.current = weekKey;

    const nextDraft = buildDraftWeek({
      targetMondayIso: activeWeekMeta.mondayIso,
      targetWeekNum: activeWeekMeta.weekNum,
      season,
      seasonWorkouts,
      trainingBands,
      workoutTypes,
      scopedDisciplines,
      defaultLocation: practiceLocations?.[0] ?? 'Track',
    });
    setDraftDays(nextDraft);
    setIsDirty(false);
    if (pendingOpenDateRef.current) {
      const matchIdx = nextDraft.findIndex((d) => d.date === pendingOpenDateRef.current);
      setDrawerDayIndex(matchIdx >= 0 ? matchIdx : null);
      pendingOpenDateRef.current = null;
      if (lastHandledNavNonceRef.current != null) {
        lastConsumedOpenDateNonce = lastHandledNavNonceRef.current;
      }
    } else if (weekChanged) {
      setDrawerDayIndex(null);
    }
    if (weekChanged) {
      setStatusNotice(null);
      setUndoHistory(createUndoHistory());
    }
  }, [activeWeekMeta.mondayIso, activeWeekMeta.weekNum, season, seasonWorkouts, trainingBands, workoutTypes, scopedDisciplines]);

  const { phase: activeWeekPhase } = useMemo(
    () => computeSeasonPhase(activeWeekMeta.mondayIso, season),
    [activeWeekMeta.mondayIso, season]
  );

  const copySources = useMemo(
    () => buildCopySources(seasons, allWorkouts, season?.id ?? null, planTemplates),
    [seasons, allWorkouts, season?.id, planTemplates]
  );

  const prevWeekWorkouts = useMemo(() => {
    const prevMonday = addDaysIso(activeWeekMeta.mondayIso, -7);
    const prevEnd = addDaysIso(prevMonday, 6);
    return seasonWorkouts.filter(
      (w) =>
        (!season || w.seasonId === season.id) &&
        w.workoutDate >= prevMonday &&
        w.workoutDate <= prevEnd
    );
  }, [seasonWorkouts, season, activeWeekMeta.mondayIso]);

  const weeklyTotals = useMemo(
    () =>
      computeWeeklyGroupTotals(
        draftDays,
        prevWeekWorkouts,
        vdotTable,
        athletes,
        results,
        season?.id ?? null,
        trainingBands
      ),
    [draftDays, prevWeekWorkouts, vdotTable, athletes, results, season?.id, trainingBands]
  );

  const existingTargetByDate = useMemo(() => {
    const map: Record<string, Workout> = {};
    for (const w of seasonWorkouts) {
      if (!season || w.seasonId === season.id) {
        map[w.workoutDate] = w;
      }
    }
    return map;
  }, [seasonWorkouts, season]);

  const disciplineLeaderInfo = useMemo(() => {
    const map = new Map<
      DisciplineId,
      { leaderId: string; leaderName: string; cascadingCount: number }
    >();
    for (const disc of DISCIPLINE_DISPLAY_ORDER) {
      const inDisc = trainingBands.filter((b) => getBandDiscipline(b) === disc);
      if (inDisc.length === 0) continue;
      const dLeaderId = getDisciplineLeaderBandId(trainingBands, disc) ?? inDisc[0].id;
      const cascadingCount = inDisc.filter((b) => doesBandAutoCascade(b)).length;
      map.set(disc, {
        leaderId: dLeaderId,
        leaderName: getBandDisplayName(dLeaderId, trainingBands),
        cascadingCount,
      });
    }
    return map;
  }, [trainingBands]);

  const visibleBandSections = useMemo(() => {
    const sections: Array<{ id: string; label: string; groups: AnyTrainingGroup[] }> = [];
    for (const disc of DISCIPLINE_DISPLAY_ORDER) {
      const inDisc = trainingBands.filter((b) => getBandDiscipline(b) === disc);
      if (inDisc.length > 0) {
        sections.push({
          id: disc,
          label: getDisciplineMeta(disc).label,
          groups: inDisc.map((b) => b.id),
        });
      }
    }
    if (sections.length === 0 && bandIds.length > 0) {
      sections.push({ id: 'distance', label: 'Distance', groups: [...bandIds] });
    }
    if (showPostseason) {
      sections.push({
        id: 'postseason',
        label: 'Postseason Tiers',
        groups: [...POSTSEASON_GROUPS],
      });
    }
    return sections;
  }, [trainingBands, bandIds, showPostseason]);

  const hasMultipleDisciplineSections =
    visibleBandSections.filter((s) => s.id !== 'postseason').length > 1;

  const handleSelectWeek = (nextWk: number) => {
    if (nextWk === selectedWeekNum) return;
    if (
      isDirty &&
      !window.confirm(
        `Discard unsaved edits to Week ${selectedWeekNum} and load Week ${nextWk}?`
      )
    ) {
      return;
    }
    setSelectedWeekNum(nextWk);
  };

  const updateDayInState = (
    dayIndex: number,
    updater: (cur: WeeklyDraftDay) => WeeklyDraftDay,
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

  const applyCopyKey = (copyKey: string) => {
    if (!copyKey) return;

    if (copyKey.startsWith('week:')) {
      const match =
        copySources.currentSeasonWeeks.find((w) => w.key === copyKey) ??
        copySources.pastSeasonGroups
          .flatMap((g) => g.weeks)
          .find((w) => w.key === copyKey);
      if (!match) return;

      const copied = copyWeekIntoDraft({
        sourceWorkouts: match.workouts,
        targetMondayIso: activeWeekMeta.mondayIso,
        targetWeekNum: activeWeekMeta.weekNum,
        season,
        existingTargetWorkouts: existingTargetByDate,
        trainingBands,
        workoutTypes: activeWorkoutTypes,
      });
      setUndoHistory((h) => pushUndoSnapshot(h, draftDaysRef.current));
      setDraftDays(copied);
      setIsDirty(true);
      setStatusNotice(
        `Loaded ${match.label} into Week ${activeWeekMeta.weekNum} draft — adjust as needed, then click Save Week.`
      );
      return;
    }

    if (copyKey.startsWith('tpl:')) {
      const tplId = copyKey.slice(4);
      const tpl = planTemplates.find((t) => t.id === tplId);
      if (!tpl) return;
      const stamped = copyTemplateIntoDraft({
        template: tpl,
        targetMondayIso: activeWeekMeta.mondayIso,
        targetWeekNum: activeWeekMeta.weekNum,
        season,
        existingTargetWorkouts: existingTargetByDate,
        trainingBands,
        workoutTypes: activeWorkoutTypes,
      });
      setUndoHistory((h) => pushUndoSnapshot(h, draftDaysRef.current));
      setDraftDays(stamped);
      setIsDirty(true);
      setStatusNotice(
        `Loaded template "${tpl.name}" into Week ${activeWeekMeta.weekNum} draft — click Save Week to publish.`
      );
    }
  };

  const handleSaveWeek = () => {
    const workoutsToSave = draftDays.map((d) => d.workout);
    onSaveWeekBatch(workoutsToSave, `Week ${activeWeekMeta.weekNum}`);
    setUndoHistory(createUndoHistory());
    setIsDirty(false);
    setStatusNotice(`Saved all 7 days for Week ${activeWeekMeta.weekNum}.`);
  };

  const handleSaveAsTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const tpl = draftWeekToTemplate(draftDays, templateName, season);
    onSaveTemplate(tpl);
    setTemplateName('');
    setShowTemplateInput(false);
    setStatusNotice(`Saved Week ${activeWeekMeta.weekNum} as template "${tpl.name}".`);
  };

  const activeDrawerDay =
    drawerDayIndex != null ? draftDays.find((d) => d.dayIndex === drawerDayIndex) ?? null : null;

  return (
    <div className="space-y-4">
      {/* Top Planner Control Bar */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CalendarRange className="w-5 h-5 text-[var(--brand-accent)]" />
              <h2 className="text-base font-bold">Weekly Workout Planner</h2>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-accent)]">
                {trainingBands.length} {trainingBands.length === 1 ? 'Group' : 'Groups'} × 7 Days
              </span>
              {season && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                  {activeWeekPhase}
                </span>
              )}
              {activeWeekMeta.existingCount === 0 && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)]">
                  Unpublished Draft
                </span>
              )}
              {isDirty && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--rose-soft)] text-[var(--rose)]">
                  Unsaved Changes
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Easy &amp; Long Runs auto-level{' '}
              {easyStep != null && longStep != null ? (
                <>
                  <strong className="font-semibold">-{easyStep} min easy</strong> &amp;{' '}
                  <strong className="font-semibold">-{longStep} min long</strong> per band
                </>
              ) : (
                'using your Settings band cutdowns'
              )}{' '}
              from {leaderName} downward; sprint/hurdle bands stay independent.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              onClick={() => setShowToolsBar((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition ${
                showToolsBar || showPostseason || showTemplateInput
                  ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] border-[var(--brand-accent)]/50'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Tools
            </button>

            {onOpenCalendarSubscribe && (
              <button
                type="button"
                onClick={() => onOpenCalendarSubscribe('all')}
                title="Subscribe to Coach Master Calendar in Apple Calendar or Google Calendar"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold text-[var(--text-primary)] transition"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Subscribe
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveWeek}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs ${
                isDirty || activeWeekMeta.existingCount === 0
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] ring-2 ring-[var(--brand-accent)]/60'
                  : 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] opacity-90 hover:opacity-100'
              }`}
            >
              <Save className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Save Week (7 Days)
            </button>
          </div>
        </div>

        {/* Row 2: Week Selector Bar */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 pt-2 border-t border-[var(--border-subtle)]">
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
            aria-label="Target week"
            className="flex-1 min-w-[200px] sm:max-w-xs px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold"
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

          <button
            type="button"
            onClick={() => handleSelectWeek(defaultCurrentWeek + 1)}
            className="px-3 py-2 rounded-xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] text-xs font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]"
          >
            Next Wk (Wk {defaultCurrentWeek + 1})
          </button>
        </div>

        {/* Collapsible Tools Strip: Copy Week / Template, Save Template, Postseason */}
        {(showToolsBar || showTemplateInput) && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <div className="lg:col-span-7 flex flex-wrap items-center gap-1.5">
            <select
              value={selectedCopyKey}
              onChange={(e) => setSelectedCopyKey(e.target.value)}
              aria-label="Copy workouts from week or template"
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="">Copy from Week X or Template...</option>

              {copySources.currentSeasonWeeks.length > 0 && (
                <optgroup label={`Current: ${season?.name ?? 'Active Season'}`}>
                  {copySources.currentSeasonWeeks.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              )}

              {copySources.pastSeasonGroups.map((grp) => (
                <optgroup key={grp.season.id} label={`Past: ${grp.season.name}`}>
                  {grp.weeks.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              ))}

              {copySources.templates.length > 0 && (
                <optgroup label="Saved Templates">
                  {copySources.templates.map((tpl) => (
                    <option key={tpl.id} value={`tpl:${tpl.id}`}>
                      Template: {tpl.name} ({tpl.days.length}d)
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <button
              type="button"
              disabled={!selectedCopyKey}
              onClick={() => applyCopyKey(selectedCopyKey)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-40"
            >
              <CopyPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Load Copy
            </button>
          </div>

            <div className="lg:col-span-5 flex flex-wrap items-center lg:justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTemplateInput((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Save Template
              </button>

              <button
                type="button"
                onClick={() => setShowPostseason((v) => !v)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition ${
                  showPostseason
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                Postseason (Varsity / JV)
              </button>
            </div>
          </div>
        )}

        {/* Inline Save-As-Template form */}
        {showTemplateInput && (
          <form
            onSubmit={handleSaveAsTemplate}
            className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)]"
          >
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder={`Template name (default: ${season?.name ?? 'Season'} Week ${activeWeekMeta.weekNum})`}
              className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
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

      {/* Main 5 Groups × 7 Days Horizontal Spreadsheet Grid */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] align-top">
                <th className="sticky left-0 z-20 bg-[var(--bg-surface)] px-3 py-3 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] min-w-[96px] border-r border-[var(--border-subtle)]">
                  Group
                </th>

                {draftDays.map((day) => {
                  const w = day.workout;
                  const { weekday, md } = formatDayColumnHeader(day.date);
                  const isToday = day.date === todayIso;
                  const isAuto = isAutoLevelCategory(w.workoutCategory);
                  const isLong = w.workoutCategory === 'Long Run';

                  return (
                    <th
                      key={day.date}
                      className={`p-2.5 min-w-[230px] border-r border-[var(--border-subtle)] ${
                        isToday ? 'bg-[var(--gold-soft)]/50' : ''
                      }`}
                    >
                      <div className="space-y-1.5">
                        {/* Day Top Line + Drawer Trigger */}
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-extrabold text-[var(--text-primary)]">
                              {weekday}
                            </span>
                            <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                              {md}
                            </span>
                            {isToday && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-[var(--brand-accent)] text-[var(--brand-on-accent)]">
                                Today
                              </span>
                            )}
                            {w.isOyo && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-[var(--amber-soft)] text-[var(--amber)]">
                                OYO
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setDrawerDayIndex(day.dayIndex)}
                            title="Day time, location, routines, strides & watch blocks"
                            aria-label={`Day settings for ${day.date}`}
                            className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-[var(--text-secondary)]"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          </button>
                        </div>

                        {/* Category Dropdown */}
                        {(() => {
                          const catLabels = Array.from(
                            new Set([
                              ...scopedWorkoutTypes.map((wt) => wt.label),
                              w.workoutCategory,
                            ])
                          );
                          return (
                            <select
                              value={w.workoutCategory}
                              aria-label={`Category for ${day.date}`}
                              onChange={(e) =>
                                updateDayInState(day.dayIndex, (cur) =>
                                  changeDayCategoryInDraft(
                                    cur,
                                    e.target.value as WorkoutCategory,
                                    trainingBands,
                                    workoutTypes,
                                    defaultVolumeUnit
                                  )
                                )
                              }
                              className="w-full px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-bold"
                            >
                              {catLabels.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          );
                        })()}

                        {/* Compact Time / Location + Cascade Button */}
                        <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] font-normal">
                          <span className="truncate">
                            {w.practiceTime} • {w.location}
                            {w.structuredSteps.length > 0 ? ` • ${w.structuredSteps.length}blk` : ''}
                          </span>

                          {w.workoutCategory !== 'Off' && (() => {
                            const activeStep = isLong ? longStep : easyStep;
                            const stepBadge =
                              activeStep == null
                                ? null
                                : activeStep === 0
                                  ? '0m'
                                  : `-${activeStep}m`;
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  updateDayInState(day.dayIndex, (cur) =>
                                    resyncOrCopyBlueDown(cur, trainingBands, workoutTypes)
                                  )
                                }
                                className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--brand-primary)]/10 dark:bg-white/10 hover:bg-[var(--brand-accent)]/25 text-[10px] font-bold text-[var(--text-primary)]"
                                title={
                                  isAuto
                                    ? `Re-sync lower bands (${leaderName} → ${lastBandName}${stepBadge ? `, ${stepBadge}` : ', custom band cut-downs'})`
                                    : `Copy ${leaderName} prescription down to all bands`
                                }
                              >
                                <ArrowDownToLine className="w-2.5 h-2.5 text-[var(--brand-accent)]" />
                                {isAuto ? (stepBadge ? `Re-sync ${stepBadge}` : 'Re-sync bands') : 'Copy ↓'}
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                    </th>
                  );
                })}

                <th className="p-2.5 min-w-[130px] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Week Total
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[var(--border-subtle)]">
              {visibleBandSections.map((section) => (
                <Fragment key={section.id}>
                  {hasMultipleDisciplineSections && (
                    <tr className="bg-[var(--bg-surface)]/80">
                      <td
                        colSpan={9}
                        className="px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)] border-b border-[var(--border-subtle)]"
                      >
                        {section.label}
                      </td>
                    </tr>
                  )}
                  {section.groups.map((group) => {
                    const tot = weeklyTotals[group] ?? {
                      totalMinutes: 0,
                      estMiles: 0,
                      prevMiles: null,
                      deltaPct: null,
                      hasJumpWarning: false,
                      totalMeters: 0,
                      highIntensityMeters: 0,
                      prevMeters: null,
                      meterDeltaPct: null,
                      hasMeterJumpWarning: false,
                    };
                    const isPrimaryBand = bandIds.includes(group as TrainingGroup);
                    const bandDisc = isPrimaryBand
                      ? getBandDiscipline(trainingBands.find((b) => b.id === group))
                      : undefined;
                    const discLeaderMeta = bandDisc
                      ? disciplineLeaderInfo.get(bandDisc)
                      : undefined;
                    const rowLeaderId = discLeaderMeta?.leaderId ?? leaderId;
                    const rowLeaderName = discLeaderMeta?.leaderName ?? leaderName;
                    const isRowLeader =
                      isPrimaryBand &&
                      group === rowLeaderId &&
                      (!hasMultipleDisciplineSections ||
                        (discLeaderMeta?.cascadingCount ?? 0) > 1);
                    const isSprintRollup =
                      bandDisc === 'sprints' ||
                      bandDisc === 'hurdles' ||
                      (tot.totalMeters > 0 && tot.estMiles === 0);
                    const borderProps = getBandAccentBorderProps(group, trainingBands);
                    const pillProps = getBandPillProps(group, trainingBands);

                    return (
                      <tr
                        key={group}
                        style={borderProps.style}
                        className={`${borderProps.className} hover:bg-[var(--bg-surface)]/40 transition-colors`}
                      >
                        {/* Sticky Group Name */}
                        <td className="sticky left-0 z-10 bg-[var(--bg-card)] px-3 py-2.5 border-r border-[var(--border-subtle)] align-top">
                          <span
                            style={pillProps.style}
                            className={`inline-block px-2 py-0.5 rounded-full border text-xs font-extrabold ${pillProps.className}`}
                          >
                            {getBandDisplayName(group, trainingBands)}
                          </span>
                          {isRowLeader && (
                            <p className="text-[10px] text-[var(--text-muted)] mt-1">Leader</p>
                          )}
                        </td>

                        {/* 7 Day Cells */}
                        {draftDays.map((day) => {
                          const w = day.workout;
                          const rx = w.groupPrescriptions[group] ?? { title: '', details: '' };
                          const effectiveCellCategory = rx?.workoutCategory ?? w.workoutCategory;
                          const isOff = effectiveCellCategory === 'Off';
                          const isAuto = isAutoLevelCategory(w.workoutCategory);
                          const isLinked =
                            isPrimaryBand &&
                            group !== rowLeaderId &&
                            isAuto &&
                            Boolean(day.linkedGroups[group as TrainingGroup]);
                          const isEdited =
                            isPrimaryBand &&
                            group !== rowLeaderId &&
                            isAuto &&
                            day.linkedGroups[group as TrainingGroup] === false;

                          return (
                            <td
                              key={`${group}-${day.date}`}
                              className={`p-2 border-r border-[var(--border-subtle)] align-top ${
                                isOff ? 'bg-[var(--bg-surface)]/50' : ''
                              }`}
                            >
                              <PlannerCellEditor
                                category={w.workoutCategory}
                                prescription={rx}
                                group={group}
                                groupLabel={getBandDisplayName(group, trainingBands)}
                                leaderLabel={rowLeaderName}
                                midBandLabel={midBandName}
                                autoCutdownMin={
                                  isPrimaryBand && group !== rowLeaderId && isAuto
                                    ? getBandCutdownMinutes(
                                        group as TrainingGroup,
                                        w.workoutCategory === 'Long Run',
                                        trainingBands
                                      )
                                    : undefined
                                }
                                isLinked={isLinked}
                                isEdited={isEdited}
                                showPostseasonFallback={showPostseason && !isPrimaryBand}
                                defaultVolumeUnit={defaultVolumeUnit}
                                raceDistances={
                                  enabledEvents && enabledEvents.length > 0
                                    ? enabledEvents
                                    : undefined
                                }
                                workoutTypes={workoutTypes}
                                availableCategories={scopedWorkoutTypes}
                                overrideCategory={rx?.workoutCategory ?? null}
                                overridePaceZone={rx?.primaryPaceZone ?? null}
                                bandDiscipline={bandDisc}
                                onUpdateFields={(patch) =>
                                  updateDayInState(
                                    day.dayIndex,
                                    (cur) =>
                                      updateStructuredCellInDraft(
                                        cur,
                                        group,
                                        patch,
                                        trainingBands,
                                        workoutTypes
                                      ),
                                    `cell:${day.dayIndex}:${group}`
                                  )
                                }
                                onRelink={() =>
                                  updateDayInState(day.dayIndex, (cur) =>
                                    relinkSingleGroup(
                                      cur,
                                      group as TrainingGroup,
                                      trainingBands,
                                      workoutTypes
                                    )
                                  )
                                }
                                onChangeOverrideCategory={(nextCat) =>
                                  updateDayInState(day.dayIndex, (cur) =>
                                    setGroupCategoryOverrideInDraft(
                                      cur,
                                      group,
                                      nextCat,
                                      trainingBands,
                                      workoutTypes
                                    )
                                  )
                                }
                                onChangeOverridePaceZone={(nextZone) =>
                                  updateDayInState(day.dayIndex, (cur) =>
                                    setGroupPaceZoneOverrideInDraft(cur, group, nextZone)
                                  )
                                }
                              />
                            </td>
                          );
                        })}

                    {/* Weekly Volume Rollup */}
                    <td className="p-2.5 align-top tabular-nums">
                      {isSprintRollup ? (
                        <>
                          <p className="text-xs font-bold">{tot.totalMeters.toLocaleString()} m</p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            &ge;90%: {tot.highIntensityMeters.toLocaleString()} m
                          </p>
                          {tot.meterDeltaPct != null && (
                            <span
                              className={`mt-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                tot.hasMeterJumpWarning
                                  ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                                  : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                              }`}
                            >
                              {tot.hasMeterJumpWarning && <AlertTriangle className="w-2.5 h-2.5" />}
                              {tot.meterDeltaPct >= 0 ? `+${tot.meterDeltaPct}%` : `${tot.meterDeltaPct}%`} vs Wk{' '}
                              {Math.max(1, activeWeekMeta.weekNum - 1)}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <p className="text-xs font-bold">{tot.totalMinutes} min</p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            ~{tot.estMiles} mi
                          </p>
                          {tot.totalMeters > 0 && (
                            <p className="text-[10px] font-semibold text-[var(--brand-accent)]">
                              +{tot.totalMeters.toLocaleString()}m sprint
                            </p>
                          )}
                          {tot.deltaPct != null && (
                            <span
                              className={`mt-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                tot.hasJumpWarning
                                  ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                                  : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                              }`}
                            >
                              {tot.hasJumpWarning && <AlertTriangle className="w-2.5 h-2.5" />}
                              {tot.deltaPct >= 0 ? `+${tot.deltaPct}%` : `${tot.deltaPct}%`} vs Wk{' '}
                              {Math.max(1, activeWeekMeta.weekNum - 1)}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Collapsible Saved Templates Strip */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowSavedTemplates((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]"
        >
          <span className="flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--brand-accent)]" />
            Saved Weekly Templates ({planTemplates.length})
          </span>
          <span>{showSavedTemplates ? 'Hide' : 'Show'}</span>
        </button>

        {showSavedTemplates && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
            {planTemplates.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No templates saved yet. Click Save Template above to snapshot any week.
              </p>
            ) : (
              planTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{tpl.name}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {tpl.sport} • {tpl.days.length} days
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyCopyKey(`tpl:${tpl.id}`)}
                    className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold"
                  >
                    Load
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* Day Settings & Watch Step-Blocks Slide-over */}
      <DaySettingsDrawer
        open={drawerDayIndex != null}
        day={activeDrawerDay}
        routines={routines}
        trainingBands={trainingBands}
        workoutTypes={scopedWorkoutTypes}
        scopedDisciplines={scopedDisciplines}
        practiceLocations={practiceLocations}
        practiceTimes={practiceTimes}
        onChangeDay={(updated) => {
          if (drawerDayIndex == null) return;
          updateDayInState(drawerDayIndex, () => updated, `drawer:${drawerDayIndex}`);
        }}
        onClose={() => setDrawerDayIndex(null)}
      />
    </div>
  );
}

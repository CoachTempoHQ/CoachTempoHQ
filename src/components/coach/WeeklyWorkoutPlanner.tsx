import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  BookmarkPlus,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Link2,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  AnyTrainingGroup,
  Athlete,
  PlanTemplate,
  RaceResult,
  Routine,
  Season,
  TrainingGroup,
  VdotEntry,
  Workout,
  WorkoutCategory,
} from '../../types/domain';
import { POSTSEASON_GROUPS, TRAINING_GROUPS, isAutoLevelCategory } from '../../engine/schedule';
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
  updateGroupCellInDraft,
  type WeeklyDraftDay,
} from '../../engine/weeklyPlanner';
import { DaySettingsDrawer } from './DaySettingsDrawer';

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

const GROUP_ACCENT: Record<AnyTrainingGroup, string> = {
  Blue: 'border-l-4 border-l-blue-600',
  Red: 'border-l-4 border-l-red-500',
  Gold: 'border-l-4 border-l-[#C8A951]',
  Green: 'border-l-4 border-l-emerald-500',
  Orange: 'border-l-4 border-l-orange-500',
  Varsity: 'border-l-4 border-l-indigo-500',
  JV: 'border-l-4 border-l-slate-400',
  Alt: 'border-l-4 border-l-slate-300',
};

const GROUP_BADGE: Record<AnyTrainingGroup, string> = {
  Blue: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  Red: 'bg-red-500/15 text-red-700 dark:text-red-300',
  Gold: 'bg-[#C8A951]/20 text-[#9A781E] dark:text-[#E2C56A]',
  Green: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  Orange: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  Varsity: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  JV: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  Alt: 'bg-slate-500/15 text-slate-600 dark:text-slate-400',
};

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
  initialWeekNum?: number | null;
  navNonce?: number;
  onSaveWeekBatch: (workouts: Workout[], label?: string) => void;
  onSaveTemplate: (tpl: PlanTemplate) => void;
}

function formatDayColumnHeader(isoDate: string): { weekday: string; md: string } {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  return {
    weekday: dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    md: `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`,
  };
}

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
  initialWeekNum,
  navNonce,
  onSaveWeekBatch,
  onSaveTemplate,
}: WeeklyWorkoutPlannerProps) {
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
  const [isDirty, setIsDirty] = useState(false);
  const [showPostseason, setShowPostseason] = useState(false);
  const [selectedCopyKey, setSelectedCopyKey] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [drawerDayIndex, setDrawerDayIndex] = useState<number | null>(null);
  const [showTemplateInput, setShowTemplateInput] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [showSavedTemplates, setShowSavedTemplates] = useState(false);

  // Sync week selection when jumping directly from ScheduleView ("Plan Week")
  useEffect(() => {
    if (initialWeekNum != null && navNonce != null) {
      setSelectedWeekNum(initialWeekNum);
    }
  }, [initialWeekNum, navNonce]);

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
    });
    setDraftDays(nextDraft);
    setIsDirty(false);
    if (weekChanged) {
      setStatusNotice(null);
    }

    const hasPost = nextDraft.some(
      (d) =>
        d.workout.phase === 'Competition' ||
        d.workout.phase === 'Postseason' ||
        Boolean(d.workout.groupPrescriptions.Varsity?.title) ||
        Boolean(d.workout.groupPrescriptions.JV?.title)
    );
    setShowPostseason(hasPost);
  }, [activeWeekMeta.mondayIso, activeWeekMeta.weekNum, season, seasonWorkouts]);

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
        season?.id ?? null
      ),
    [draftDays, prevWeekWorkouts, vdotTable, athletes, results, season?.id]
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

  const visibleGroups: AnyTrainingGroup[] = showPostseason
    ? [...TRAINING_GROUPS, ...POSTSEASON_GROUPS]
    : [...TRAINING_GROUPS];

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

  const updateDayInState = (dayIndex: number, updater: (cur: WeeklyDraftDay) => WeeklyDraftDay) => {
    setDraftDays((prev) => prev.map((d) => (d.dayIndex === dayIndex ? updater(d) : d)));
    setIsDirty(true);
    setStatusNotice(null);
  };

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
      });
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
      });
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
            <div className="flex items-center gap-2">
              <CalendarRange className="w-5 h-5 text-[#C8A951]" />
              <h2 className="text-base font-bold">Weekly Workout Planner</h2>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#0B1D3A] text-[#C8A951]">
                5 Groups × 7 Days
              </span>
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
              Easy Runs auto-level <strong className="font-semibold">-3 min</strong> &amp; Long Runs{' '}
              <strong className="font-semibold">-5 min</strong> from Blue downward. Edit any cell to
              override individually.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPostseason((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                showPostseason
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              Postseason (Varsity / JV)
            </button>

            <button
              type="button"
              onClick={() => setShowTemplateInput((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[#C8A951] text-xs font-semibold"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-[#C8A951]" />
              Save Template
            </button>

            <button
              type="button"
              onClick={handleSaveWeek}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs ${
                isDirty || activeWeekMeta.existingCount === 0
                  ? 'bg-[#0B1D3A] text-white ring-2 ring-[#C8A951]/60'
                  : 'bg-[#0B1D3A] text-white opacity-90 hover:opacity-100'
              }`}
            >
              <Save className="w-3.5 h-3.5 text-[#C8A951]" />
              Save Week (7 Days)
            </button>
          </div>
        </div>

        {/* Week Selector + Copy from Week X */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
          <div className="lg:col-span-6 flex flex-wrap items-center gap-1.5">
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
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold"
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
              className="px-3 py-2 rounded-xl border border-[#C8A951]/50 bg-[var(--gold-soft)] text-xs font-bold text-[#0B1D3A] dark:text-[#E2C56A]"
            >
              Plan Next Week (Wk {defaultCurrentWeek + 1})
            </button>
          </div>

          <div className="lg:col-span-6 flex flex-wrap items-center gap-1.5">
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B1D3A] text-white text-xs font-bold disabled:opacity-40"
            >
              <CopyPlus className="w-3.5 h-3.5 text-[#C8A951]" />
              Load Copy
            </button>
          </div>
        </div>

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
              className="px-3 py-1.5 rounded-lg bg-[#0B1D3A] text-white text-xs font-bold"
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
                      className={`p-2.5 min-w-[205px] border-r border-[var(--border-subtle)] ${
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
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-[#C8A951] text-[#0B1D3A]">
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
                            className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[#C8A951] text-[var(--text-secondary)]"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C8A951]" />
                          </button>
                        </div>

                        {/* Category Dropdown */}
                        <select
                          value={w.workoutCategory}
                          aria-label={`Category for ${day.date}`}
                          onChange={(e) =>
                            updateDayInState(day.dayIndex, (cur) =>
                              changeDayCategoryInDraft(cur, e.target.value as WorkoutCategory)
                            )
                          }
                          className="w-full px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-bold"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>

                        {/* Compact Time / Location + Cascade Button */}
                        <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] font-normal">
                          <span className="truncate">
                            {w.practiceTime} • {w.location}
                            {w.structuredSteps.length > 0 ? ` • ${w.structuredSteps.length}blk` : ''}
                          </span>

                          {w.workoutCategory !== 'Off' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDayInState(day.dayIndex, (cur) => resyncOrCopyBlueDown(cur))
                              }
                              className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#0B1D3A]/10 dark:bg-white/10 hover:bg-[#C8A951]/25 text-[10px] font-bold text-[var(--text-primary)]"
                              title={
                                isAuto
                                  ? `Re-sync Red–Orange from Blue (${isLong ? '-5m' : '-3m'})`
                                  : 'Copy Blue prescription down to Red–Orange'
                              }
                            >
                              <ArrowDownToLine className="w-2.5 h-2.5 text-[#C8A951]" />
                              {isAuto ? `Re-sync ${isLong ? '-5m' : '-3m'}` : 'Copy ↓'}
                            </button>
                          )}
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
              {visibleGroups.map((group) => {
                const tot = weeklyTotals[group];
                const isPrimaryFive = TRAINING_GROUPS.includes(group as TrainingGroup);

                return (
                  <tr
                    key={group}
                    className={`${GROUP_ACCENT[group]} hover:bg-[var(--bg-surface)]/40 transition-colors`}
                  >
                    {/* Sticky Group Name */}
                    <td className="sticky left-0 z-10 bg-[var(--bg-card)] px-3 py-2.5 border-r border-[var(--border-subtle)] align-top">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-extrabold ${GROUP_BADGE[group]}`}
                      >
                        {group}
                      </span>
                      {group === 'Blue' && (
                        <p className="text-[10px] text-[var(--text-muted)] mt-1">Leader</p>
                      )}
                    </td>

                    {/* 7 Day Cells */}
                    {draftDays.map((day) => {
                      const w = day.workout;
                      const rx = w.groupPrescriptions[group] ?? { title: '', details: '' };
                      const isOff = w.workoutCategory === 'Off';
                      const isAuto = isAutoLevelCategory(w.workoutCategory);
                      const isLinked =
                        isPrimaryFive &&
                        group !== 'Blue' &&
                        isAuto &&
                        day.linkedGroups[group as TrainingGroup];
                      const isEdited =
                        isPrimaryFive &&
                        group !== 'Blue' &&
                        isAuto &&
                        !day.linkedGroups[group as TrainingGroup];

                      return (
                        <td
                          key={`${group}-${day.date}`}
                          className={`p-2 border-r border-[var(--border-subtle)] align-top ${
                            isOff ? 'bg-[var(--bg-surface)]/50' : ''
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={rx.title}
                                disabled={isOff && group !== 'Blue'}
                                onChange={(e) =>
                                  updateDayInState(day.dayIndex, (cur) =>
                                    updateGroupCellInDraft(cur, group, 'title', e.target.value)
                                  )
                                }
                                placeholder={
                                  group === 'Blue'
                                    ? isAuto
                                      ? w.workoutCategory === 'Long Run'
                                        ? 'e.g. 60 min Long Run'
                                        : 'e.g. 40 min Easy Run'
                                      : 'Headline...'
                                    : showPostseason && !isPrimaryFive
                                      ? `Fallback (${group === 'Varsity' ? 'Blue' : 'Gold'})`
                                      : 'Headline...'
                                }
                                className={`w-full px-2 py-1 rounded-lg border text-xs font-semibold bg-[var(--bg-input)] focus:outline-none focus:border-[#C8A951] ${
                                  isEdited
                                    ? 'border-[#C8A951]/60'
                                    : 'border-[var(--border-subtle)]'
                                } ${isOff ? 'text-[var(--text-muted)] opacity-75' : ''}`}
                              />
                            </div>

                            {!isOff && (
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={rx.details}
                                  onChange={(e) =>
                                    updateDayInState(day.dayIndex, (cur) =>
                                      updateGroupCellInDraft(cur, group, 'details', e.target.value)
                                    )
                                  }
                                  placeholder="Details / WU / CD..."
                                  className="flex-1 min-w-0 px-2 py-0.5 rounded-md border border-[var(--border-subtle)]/70 bg-transparent text-[11px] text-[var(--text-secondary)] focus:bg-[var(--bg-input)] focus:outline-none focus:border-[#C8A951]"
                                />

                                {isLinked && (
                                  <span
                                    title="Auto-synced from Blue"
                                    className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-[var(--blue-soft)] text-[var(--blue)]"
                                  >
                                    Auto
                                  </span>
                                )}

                                {isEdited && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateDayInState(day.dayIndex, (cur) =>
                                        relinkSingleGroup(cur, group as TrainingGroup)
                                      )
                                    }
                                    title="Manually edited — click to re-sync from Blue"
                                    className="shrink-0 inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-[var(--gold-soft)] text-[#9A781E] dark:text-[#E2C56A] hover:underline"
                                  >
                                    <Link2 className="w-2.5 h-2.5" />
                                    Sync
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      );
                    })}

                    {/* Weekly Volume Rollup */}
                    <td className="p-2.5 align-top tabular-nums">
                      <p className="text-xs font-bold">{tot.totalMinutes} min</p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        ~{tot.estMiles} mi
                      </p>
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
                    </td>
                  </tr>
                );
              })}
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
            <Sparkles className="w-4 h-4 text-[#C8A951]" />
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
                    className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#0B1D3A] text-white text-[11px] font-bold"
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
        onChangeDay={(updated) => {
          if (drawerDayIndex == null) return;
          updateDayInState(drawerDayIndex, () => updated);
        }}
        onClose={() => setDrawerDayIndex(null)}
      />
    </div>
  );
}

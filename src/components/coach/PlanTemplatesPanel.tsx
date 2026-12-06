import { useMemo, useState } from 'react';
import { CalendarRange, CopyPlus, Save } from 'lucide-react';
import type { PlanTemplate, PlanTemplateDay, Season, Workout } from '../../types/domain';
import { instantiateTemplateToWorkouts } from '../../engine/coachTools';

interface PlanTemplatesPanelProps {
  season: Season | null;
  workouts: Workout[];
  planTemplates: PlanTemplate[];
  todayIso: string;
  onSaveTemplate: (tpl: PlanTemplate) => void;
  onApplyWorkouts: (workouts: Workout[]) => void;
}

export function PlanTemplatesPanel({
  season,
  workouts,
  planTemplates,
  todayIso,
  onSaveTemplate,
  onApplyWorkouts,
}: PlanTemplatesPanelProps) {
  const weeks = useMemo(
    () => Array.from(new Set(workouts.map((w) => w.weekNum))).sort((a, b) => a - b),
    [workouts]
  );

  const [sourceWeek, setSourceWeek] = useState<number>(weeks[0] ?? 1);
  const [templateName, setTemplateName] = useState('');
  const [applyStartDate, setApplyStartDate] = useState(todayIso);
  const [applyStartWeek, setApplyStartWeek] = useState<number>((weeks[weeks.length - 1] ?? 1) + 1);

  const handleSaveWeekAsTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const weekRows = workouts
      .filter((w) => w.weekNum === sourceWeek)
      .sort((a, b) => a.workoutDate.localeCompare(b.workoutDate));
    if (weekRows.length === 0) return;

    const firstDt = new Date(`${weekRows[0].workoutDate}T12:00:00Z`).getTime();
    const days: PlanTemplateDay[] = weekRows.map((w) => {
      const diff = Math.max(
        0,
        Math.round((new Date(`${w.workoutDate}T12:00:00Z`).getTime() - firstDt) / 86400000)
      );
      return {
        dayOffset: diff,
        practiceTime: w.practiceTime,
        location: w.location,
        isOyo: w.isOyo,
        workoutCategory: w.workoutCategory,
        primaryPaceZone: w.primaryPaceZone,
        repDistanceM: w.repDistanceM,
        groupPrescriptions: w.groupPrescriptions,
        structuredSteps: w.structuredSteps,
        stridesRx: w.stridesRx,
        routines: w.routines,
        coachNotes: w.coachNotes,
      };
    });

    const newTpl: PlanTemplate = {
      id: `TPL-${Date.now()}`,
      name: templateName.trim() || `${season?.name ?? 'Season'} Week ${sourceWeek}`,
      sport: season?.sport ?? 'Track',
      durationWeeks: 1,
      days,
      updatedAt: new Date().toISOString(),
    };
    onSaveTemplate(newTpl);
    setTemplateName('');
  };

  const handleApply = (tpl: PlanTemplate) => {
    if (!season) return;
    const stamped = instantiateTemplateToWorkouts(
      tpl,
      applyStartDate,
      season,
      season.id,
      applyStartWeek
    );
    onApplyWorkouts(stamped);
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSaveWeekAsTemplate}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <Save className="w-4 h-4 text-[var(--brand-accent)]" />
          <h3 className="text-sm font-bold uppercase tracking-wide">
            Save Existing Week as Reusable Template
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            value={sourceWeek}
            onChange={(e) => setSourceWeek(Number(e.target.value))}
            className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-semibold"
          >
            {weeks.map((wk) => (
              <option key={wk} value={wk}>
                Week {wk}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            placeholder="Template name (e.g. Peak 1K + Tempo Week)"
            className="sm:col-span-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={weeks.length === 0}
          className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
        >
          Save Week {sourceWeek} Template
        </button>
      </form>

      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wide flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-[var(--brand-accent)]" />
            Saved Plan Templates ({planTemplates.length})
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="block font-semibold text-[var(--text-muted)] mb-1">
              Target Start Date (Monday)
            </label>
            <input
              type="date"
              value={applyStartDate}
              onChange={(e) => setApplyStartDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--text-muted)] mb-1">
              Target Week #
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={applyStartWeek}
              onChange={(e) => setApplyStartWeek(Math.max(1, Number(e.target.value) || 1))}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] tabular-nums"
            />
          </div>
        </div>

        {planTemplates.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No saved templates yet. Save any week above to stamp it onto future calendar weeks cleanly.
          </p>
        ) : (
          <div className="space-y-2">
            {planTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <p className="text-sm font-bold">{tpl.name}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {tpl.sport} • {tpl.days.length} workouts ({tpl.durationWeeks} wk)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleApply(tpl)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
                >
                  <CopyPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Apply to Wk {applyStartWeek}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

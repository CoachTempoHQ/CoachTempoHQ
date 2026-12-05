import { useState } from 'react';
import { CalendarDays, Flame } from 'lucide-react';
import type { ConsistencyStats, HeatmapDay } from '../engine/progress';

interface ConsistencyHeatmapProps {
  stats: ConsistencyStats;
}

const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function formatWeekRowLabel(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function ConsistencyHeatmap({ stats }: ConsistencyHeatmapProps) {
  const [selectedDay, setSelectedDay] = useState<HeatmapDay | null>(null);

  // Newest week (current week) at top -> older weeks downward
  const orderedWeeks = [...stats.weeks].reverse();

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold flex items-center gap-1.5">
          <CalendarDays className="w-4 h-4 text-[var(--emerald)]" />
          12-Week Running Consistency
        </h3>
        <div className="flex items-center gap-2 text-[11px] font-bold tabular-nums">
          <span className="px-2.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[#B8922E] inline-flex items-center gap-1">
            <Flame className="w-3 h-3" />
            {stats.currentWeeklyStreak}w streak
          </span>
          <span className="text-[var(--text-muted)]">Best: {stats.longestWeeklyStreak}w</span>
        </div>
      </div>

      {/* X-axis = Mon–Sun columns, Y-axis = Weeks (newest at top) */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <div className="w-12 shrink-0" />
          <div className="grid grid-cols-7 gap-1.5 flex-1 text-center text-[10px] font-semibold text-[var(--text-muted)] select-none">
            {DAY_LABELS.map((lbl, idx) => (
              <div key={idx}>{lbl}</div>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          {orderedWeeks.map((week, wIdx) => (
            <div key={week[0]?.dateKey ?? wIdx} className="flex items-center gap-2">
              <span className="w-12 shrink-0 text-[10px] text-[var(--text-muted)] tabular-nums text-right pr-1">
                {week[0] ? formatWeekRowLabel(week[0].dateKey) : ''}
              </span>

              <div className="grid grid-cols-7 gap-1.5 flex-1">
                {week.map((day) => {
                  let bg = 'bg-[var(--bg-surface)]';
                  if (day.isFuture) bg = 'bg-[var(--bg-input)] opacity-40';
                  else if (day.miles >= 6 || day.count >= 2) bg = 'bg-[var(--emerald)]';
                  else if (day.count >= 1) bg = 'bg-[var(--emerald)]/65';

                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      disabled={day.isFuture}
                      onClick={() => setSelectedDay(day)}
                      title={`${day.dateKey}: ${day.miles} mi`}
                      className={`h-4 sm:h-5 w-full rounded-[4px] transition ${bg} ${
                        day.isToday ? 'ring-2 ring-[#C8A951]' : ''
                      } ${
                        selectedDay?.dateKey === day.dateKey
                          ? 'ring-2 ring-[#0B1D3A] dark:ring-white'
                          : ''
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-2 border-t border-[var(--border-subtle)] tabular-nums">
        {selectedDay ? (
          <>
            <span>
              <strong className="text-[var(--text-primary)]">{selectedDay.dateKey}:</strong>{' '}
              {selectedDay.count > 0
                ? `${selectedDay.status} • ${selectedDay.miles} mi / ${selectedDay.minutes} min${
                    selectedDay.rpe ? ` • RPE ${selectedDay.rpe}` : ''
                  }`
                : 'Rest / No log recorded'}
            </span>
            <button
              type="button"
              onClick={() => setSelectedDay(null)}
              className="text-[var(--text-muted)] underline ml-2 shrink-0"
            >
              Clear
            </button>
          </>
        ) : (
          <>
            <span>{stats.totalLoggedSessions} total active logs</span>
            <span>Tap any square for run details</span>
          </>
        )}
      </div>
    </section>
  );
}

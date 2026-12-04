import { useState } from 'react';
import { CalendarDays, Flame } from 'lucide-react';
import type { ConsistencyStats, HeatmapDay } from '../engine/progress';

interface ConsistencyHeatmapProps {
  stats: ConsistencyStats;
}

const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function ConsistencyHeatmap({ stats }: ConsistencyHeatmapProps) {
  const [selectedDay, setSelectedDay] = useState<HeatmapDay | null>(null);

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

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        <div className="grid grid-rows-7 gap-1 text-[9px] text-[var(--text-muted)] pr-1 select-none">
          {DAY_LABELS.map((lbl, idx) => (
            <div key={idx} className="h-4 flex items-center">
              {idx % 2 === 0 ? lbl : ''}
            </div>
          ))}
        </div>

        <div className="flex gap-1.5 flex-1 justify-between">
          {stats.weeks.map((week, wIdx) => (
            <div key={wIdx} className="grid grid-rows-7 gap-1">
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
                    className={`h-4 w-4 sm:h-4.5 sm:w-4.5 rounded-[4px] transition ${bg} ${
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

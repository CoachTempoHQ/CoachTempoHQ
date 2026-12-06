import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck } from 'lucide-react';
import type { Athlete, CoachingMode, TrainingBand, WorkoutLog } from '../../types/domain';
import { buildAccountabilityMatrix } from '../../engine/coachTools';
import { getBandDisplayName, getBandPillProps } from '../../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../../lib/teamSettings';

interface AccountabilityMatrixProps {
  athletes: Athlete[];
  workoutLogs: WorkoutLog[];
  todayIso: string;
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
}

export function AccountabilityMatrix({
  athletes,
  workoutLogs,
  todayIso,
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
}: AccountabilityMatrixProps) {
  const isAdultMode = coachingMode === 'adult';
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');

  const matrix = useMemo(
    () => buildAccountabilityMatrix(athletes, workoutLogs, todayIso),
    [athletes, workoutLogs, todayIso]
  );

  const visibleRows = useMemo(
    () =>
      matrix.rows
        .filter((r) => genderFilter === 'ALL' || r.athlete.gender === genderFilter)
        .filter((r) => groupFilter === 'ALL' || r.athlete.trainingGroup === groupFilter)
        .sort((a, b) => b.loggedDaysCount - a.loggedDaysCount || b.current7dMiles - a.current7dMiles),
    [matrix.rows, genderFilter, groupFilter]
  );

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-[var(--brand-accent)]" />
          <h3 className="text-sm font-bold uppercase tracking-wide">
            7-Day Accountability &amp; Mileage Matrix ({visibleRows.length})
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'F', 'M'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGenderFilter(g)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                genderFilter === g
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              {g === 'ALL' ? 'All' : g === 'F' ? (isAdultMode ? 'Women' : 'Girls') : (isAdultMode ? 'Men' : 'Boys')}
            </button>
          ))}

          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="px-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
          >
            <option value="ALL">{isAdultMode ? 'All Cohorts' : 'All Groups'}</option>
            {trainingBands.map((band) => (
              <option key={band.id} value={band.id}>
                {band.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
              <th className="py-2 pr-3">Athlete</th>
              {matrix.dates.map((d) => (
                <th key={d} className="py-2 px-1 text-center tabular-nums">
                  {d.slice(5)}
                </th>
              ))}
              <th className="py-2 pl-2 text-right">7d Mi</th>
              <th className="py-2 pl-2 text-right">Prev</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {visibleRows.map((row) => {
              const pill = getBandPillProps(row.athlete.trainingGroup, trainingBands);
              return (
              <tr key={row.athlete.id}>
                <td className="py-2 pr-3 whitespace-nowrap">
                  <span className="font-semibold">{row.athlete.displayName}</span>{' '}
                  <span
                    style={pill.style}
                    className={`inline-block px-1.5 py-0.2 rounded-full border text-[10px] font-bold ${pill.className}`}
                  >
                    {getBandDisplayName(row.athlete.trainingGroup, trainingBands)}
                  </span>
                </td>
                {row.cells.map((cell) => (
                  <td key={cell.date} className="py-2 px-1 text-center">
                    {cell.status ? (
                      <span
                        title={`${cell.date}: ${cell.status} (${cell.miles} mi)`}
                        className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-[10px] font-bold tabular-nums ${
                          cell.injuryFlag !== 'None'
                            ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                            : 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                        }`}
                      >
                        {cell.miles > 0 ? cell.miles : <CheckCircle2 className="w-3.5 h-3.5" />}
                      </span>
                    ) : (
                      <span className="inline-block w-6 h-6 rounded-md bg-[var(--bg-surface)] opacity-45" />
                    )}
                  </td>
                ))}
                <td className="py-2 pl-2 text-right font-bold tabular-nums whitespace-nowrap">
                  {row.current7dMiles}
                  {row.hasJumpWarning && (
                    <span
                      title={`Volume jump +${row.jumpPct}% vs prior 7 days`}
                      className="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] text-[10px]"
                    >
                      <AlertTriangle className="w-2.5 h-2.5" />+{row.jumpPct}%
                    </span>
                  )}
                </td>
                <td className="py-2 pl-2 text-right text-[var(--text-muted)] tabular-nums">
                  {row.prev7dMiles}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

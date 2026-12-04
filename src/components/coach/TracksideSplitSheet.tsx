import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Printer, Timer } from 'lucide-react';
import type { Athlete, PaceZone, RaceResult, VdotEntry } from '../../types/domain';
import { TRAINING_GROUPS } from '../../engine/schedule';
import { buildTracksideSplitRows } from '../../engine/coachTools';
import { getGroupPillClasses } from '../../lib/groupColors';

interface TracksideSplitSheetProps {
  athletes: Athlete[];
  results: RaceResult[];
  activeSeasonId: string | null;
  vdotTable: VdotEntry[];
}

const SPLIT_ZONES: { value: PaceZone; label: string }[] = [
  { value: 'vVO2_1K', label: 'Intervals (vVO2)' },
  { value: 'Tempo_30', label: 'Cruise Tempo (30m)' },
  { value: '5K_1K', label: '5K Race Pace' },
  { value: '1600m', label: '1600m Pace' },
  { value: '3200m', label: '3200m Pace' },
  { value: '800m', label: '800m Pace' },
  { value: 'Easy', label: 'Easy / Long Pace' },
];

const REP_DISTANCES = [
  { label: 'No Rep Split', value: 0 },
  { label: '200m', value: 200 },
  { label: '400m', value: 400 },
  { label: '800m', value: 800 },
  { label: '1000m', value: 1000 },
  { label: '1200m', value: 1200 },
  { label: '1600m', value: 1600 },
];

export function TracksideSplitSheet({
  athletes,
  results,
  activeSeasonId,
  vdotTable,
}: TracksideSplitSheetProps) {
  const [expanded, setExpanded] = useState(true);
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [paceZone, setPaceZone] = useState<PaceZone>('vVO2_1K');
  const [repDistanceM, setRepDistanceM] = useState<number>(1000);

  const rows = useMemo(() => {
    const filtered = athletes.filter((a) => {
      if (genderFilter !== 'ALL' && a.gender !== genderFilter) return false;
      if (groupFilter !== 'ALL' && a.trainingGroup !== groupFilter) return false;
      return true;
    });
    return buildTracksideSplitRows(
      filtered,
      results,
      activeSeasonId,
      paceZone,
      repDistanceM > 0 ? repDistanceM : null,
      vdotTable
    );
  }, [athletes, results, activeSeasonId, genderFilter, groupFilter, paceZone, repDistanceM, vdotTable]);

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-left"
        >
          <Timer className="w-4 h-4 text-[#C8A951]" />
          Trackside Clipboard Split Sheet ({rows.length})
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {expanded && (
          <button
            type="button"
            onClick={() => window.print()}
            className="print-hide inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[#C8A951]"
          >
            <Printer className="w-3.5 h-3.5 text-[#C8A951]" />
            Print Split Sheet
          </button>
        )}
      </div>

      {expanded && (
        <>
          <div className="print-hide grid grid-cols-2 sm:grid-cols-4 gap-2">
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as 'ALL' | 'F' | 'M')}
              className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">All Genders</option>
              <option value="F">Girls</option>
              <option value="M">Boys</option>
            </select>

            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">All Groups</option>
              {TRAINING_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              value={paceZone}
              onChange={(e) => setPaceZone(e.target.value as PaceZone)}
              className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              {SPLIT_ZONES.map((z) => (
                <option key={z.value} value={z.value}>
                  {z.label}
                </option>
              ))}
            </select>

            <select
              value={repDistanceM}
              onChange={(e) => setRepDistanceM(Number(e.target.value))}
              className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              {REP_DISTANCES.map((d) => (
                <option key={d.label} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                  <th className="py-2 pr-3">Athlete</th>
                  <th className="py-2 pr-2">Group</th>
                  <th className="py-2 pr-2">VDOT</th>
                  <th className="py-2 pr-2">Zone Pace</th>
                  {repDistanceM > 0 && <th className="py-2">{repDistanceM}m Split</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rows.map((r) => (
                  <tr key={r.athlete.id}>
                    <td className="py-2 pr-3 font-semibold">{r.athlete.displayName}</td>
                    <td className="py-2 pr-2">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-bold ${getGroupPillClasses(
                          r.athlete.trainingGroup
                        )}`}
                      >
                        {r.athlete.trainingGroup}
                      </span>
                    </td>
                    <td className="py-2 pr-2 font-bold tabular-nums">{r.activeVdot}</td>
                    <td className="py-2 pr-2 tabular-nums">{r.paceDisplay}</td>
                    {repDistanceM > 0 && (
                      <td className="py-2 font-black tabular-nums text-[#0B1D3A] dark:text-[#C8A951]">
                        {r.repSplitDisplay}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

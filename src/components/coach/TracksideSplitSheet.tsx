import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Printer, Timer } from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  DisciplineId,
  PaceZone,
  RaceResult,
  TrainingBand,
  VdotEntry,
} from '../../types/domain';
import { buildTracksideSplitRows } from '../../engine/coachTools';
import {
  computeFlyZoneMetrics,
  computeSprintTargetTime,
  estimatePrSecondsForDistance,
  extractAthleteSprintPrs,
  formatSprintSeconds,
  sprintPrsToAnchors,
} from '../../engine/sprintPaces';
import { getBandDisplayName, getBandPillProps } from '../../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../../lib/teamSettings';

interface TracksideSplitSheetProps {
  athletes: Athlete[];
  results: RaceResult[];
  activeSeasonId: string | null;
  vdotTable: VdotEntry[];
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  scopedDisciplines?: DisciplineId[];
}

const SPLIT_ZONES: { value: PaceZone; label: string }[] = [
  { value: 'vVO2_1K', label: 'Intervals (vVO2)' },
  { value: 'Tempo_30', label: 'Cruise Tempo (30m)' },
  { value: 'Half_Marathon', label: 'Half Marathon Pace' },
  { value: 'Marathon', label: 'Marathon Pace' },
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
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
  scopedDisciplines,
}: TracksideSplitSheetProps) {
  const isAdult = coachingMode === 'adult';
  const defaultSprintMode =
    !isAdult &&
    Boolean(scopedDisciplines?.length) &&
    scopedDisciplines!.every((d) => d === 'sprints' || d === 'hurdles');
  const [sheetMode, setSheetMode] = useState<'vdot' | 'sprint'>(() =>
    defaultSprintMode ? 'sprint' : 'vdot'
  );
  const [expanded, setExpanded] = useState(true);
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [paceZone, setPaceZone] = useState<PaceZone>('vVO2_1K');
  const [repDistanceM, setRepDistanceM] = useState<number>(1000);
  const [sprintDistM, setSprintDistM] = useState<number>(150);
  const [sprintPct, setSprintPct] = useState<number>(95);

  const filteredAthletes = useMemo(
    () =>
      athletes.filter((a) => {
        if (genderFilter !== 'ALL' && a.gender !== genderFilter) return false;
        if (groupFilter !== 'ALL' && a.trainingGroup !== groupFilter) return false;
        return true;
      }),
    [athletes, genderFilter, groupFilter]
  );

  const rows = useMemo(
    () =>
      buildTracksideSplitRows(
        filteredAthletes,
        results,
        activeSeasonId,
        paceZone,
        repDistanceM > 0 ? repDistanceM : null,
        vdotTable
      ),
    [filteredAthletes, results, activeSeasonId, paceZone, repDistanceM, vdotTable]
  );

  const sprintRows = useMemo(() => {
    return filteredAthletes
      .filter((a) => a.isActive)
      .map((athlete) => {
        const prs = extractAthleteSprintPrs(results, athlete.id);
        const anchors = sprintPrsToAnchors(prs);
        const est = estimatePrSecondsForDistance(sprintDistM, anchors);
        const targetSec = est ? computeSprintTargetTime(est.prSeconds, sprintPct) : null;
        const fly = computeFlyZoneMetrics(anchors);
        return {
          athlete,
          basePrLabel: prs.primaryPr
            ? `${prs.primaryPr.distance}: ${prs.primaryPr.formattedTime}`
            : 'No Sprint PR',
          targetDisplay: targetSec ? formatSprintSeconds(targetSec) : '—',
          flyDisplay: fly
            ? `${fly.fly10Sec.toFixed(2)}s / ${fly.fly20Sec.toFixed(2)}s`
            : '—',
          topSpeedDisplay: fly ? `${fly.topSpeedMph} mph` : '—',
          sortKey: targetSec ?? 9999,
        };
      })
      .sort((a, b) => a.sortKey - b.sortKey || a.athlete.lastName.localeCompare(b.athlete.lastName));
  }, [filteredAthletes, results, sprintDistM, sprintPct]);

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-left"
        >
          <Timer className="w-4 h-4 text-[var(--brand-accent)]" />
          Trackside Clipboard Split Sheet ({rows.length})
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {expanded && (
          <div className="print-hide flex items-center gap-2">
            {!isAdult && (
              <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setSheetMode('vdot')}
                  className={`px-2 py-1 rounded-md ${
                    sheetMode === 'vdot'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Distance VDOT
                </button>
                <button
                  type="button"
                  onClick={() => setSheetMode('sprint')}
                  className={`px-2 py-1 rounded-md ${
                    sheetMode === 'sprint'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Sprint % PR
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[var(--brand-accent)]"
            >
              <Printer className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Print Split Sheet
            </button>
          </div>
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
              <option value="F">{isAdult ? 'Women' : 'Girls'}</option>
              <option value="M">{isAdult ? 'Men' : 'Boys'}</option>
            </select>

            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">{isAdult ? 'All Cohorts' : 'All Groups'}</option>
              {trainingBands.map((band) => (
                <option key={band.id} value={band.id}>
                  {band.name}
                </option>
              ))}
            </select>

            {sheetMode === 'sprint' && !isAdult ? (
              <>
                <select
                  value={sprintDistM}
                  onChange={(e) => setSprintDistM(Number(e.target.value))}
                  aria-label="Sprint rep distance"
                  className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
                >
                  {[60, 100, 150, 200, 300, 400].map((d) => (
                    <option key={d} value={d}>
                      {d}m Rep Target
                    </option>
                  ))}
                </select>
                <select
                  value={sprintPct}
                  onChange={(e) => setSprintPct(Number(e.target.value))}
                  aria-label="Sprint effort percent"
                  className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
                >
                  {[100, 95, 90, 85, 80, 75].map((pct) => (
                    <option key={pct} value={pct}>
                      @ {pct}% of PR
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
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
              </>
            )}
          </div>

          <div className="overflow-x-auto">
            {sheetMode === 'sprint' && !isAdult ? (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                    <th className="py-2 pr-3">Athlete</th>
                    <th className="py-2 pr-2">Group</th>
                    <th className="py-2 pr-2">Base PR</th>
                    <th className="py-2 pr-2">
                      {sprintDistM}m @ {sprintPct}%
                    </th>
                    <th className="py-2 pr-2">10m / 20m Fly</th>
                    <th className="py-2">Top Speed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {sprintRows.map((sr) => {
                    const pill = getBandPillProps(sr.athlete.trainingGroup, trainingBands);
                    return (
                      <tr key={sr.athlete.id}>
                        <td className="py-2 pr-3 font-semibold">{sr.athlete.displayName}</td>
                        <td className="py-2 pr-2">
                          <span
                            style={pill.style}
                            className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-bold ${pill.className}`}
                          >
                            {getBandDisplayName(sr.athlete.trainingGroup, trainingBands)}
                          </span>
                        </td>
                        <td className="py-2 pr-2 font-semibold tabular-nums text-[var(--text-secondary)]">
                          {sr.basePrLabel}
                        </td>
                        <td className="py-2 pr-2 font-black tabular-nums text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                          {sr.targetDisplay}
                        </td>
                        <td className="py-2 pr-2 tabular-nums">{sr.flyDisplay}</td>
                        <td className="py-2 font-semibold tabular-nums">{sr.topSpeedDisplay}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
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
                  {rows.map((r) => {
                    const pill = getBandPillProps(r.athlete.trainingGroup, trainingBands);
                    return (
                      <tr key={r.athlete.id}>
                        <td className="py-2 pr-3 font-semibold">{r.athlete.displayName}</td>
                        <td className="py-2 pr-2">
                          <span
                            style={pill.style}
                            className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-bold ${pill.className}`}
                          >
                            {getBandDisplayName(r.athlete.trainingGroup, trainingBands)}
                          </span>
                        </td>
                        <td className="py-2 pr-2 font-bold tabular-nums">{r.activeVdot}</td>
                        <td className="py-2 pr-2 tabular-nums">
                          <span>{r.paceDisplay}</span>
                          {r.isCustomPace && (
                            <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                              Custom
                            </span>
                          )}
                        </td>
                        {repDistanceM > 0 && (
                          <td className="py-2 font-black tabular-nums text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                            {r.repSplitDisplay}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}

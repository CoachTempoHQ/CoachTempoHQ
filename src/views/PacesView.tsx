import { useMemo, useState } from 'react';
import { Calculator, Gauge, Minus, Plus, RotateCcw } from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  DisciplineId,
  PaceZone,
  RaceResult,
  TrainingBand,
  VdotEntry,
  VdotPreferenceMode,
} from '../types/domain';
import { extractAthleteSprintPrs } from '../engine/sprintPaces';
import { getAthleteDisciplines } from '../lib/disciplines';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import { SprintPacesPanel } from '../components/SprintPacesPanel';
import {
  computeCustomSplit,
  deriveRoadRaceTimesAndPaces,
  formatDurationHms,
  formatSeconds,
  getVdotEntry,
  type ResolvedAthleteVdot,
} from '../engine/vdot';

interface PacesViewProps {
  resolvedVdot: ResolvedAthleteVdot;
  vdotTable: VdotEntry[];
  vdotMode: VdotPreferenceMode;
  customVdot: number | null;
  coachingMode?: CoachingMode;
  athlete?: Athlete;
  results?: RaceResult[];
  trainingBands?: TrainingBand[];
  focusMode?: 'auto' | 'sprint' | 'distance';
  onChangeFocusMode?: (mode: 'auto' | 'sprint' | 'distance') => void;
  onChangeVdotMode: (mode: VdotPreferenceMode, customVdot: number | null) => void;
}

const HS_SPLIT_DISTANCES = [
  { label: '150m', meters: 150 },
  { label: '200m', meters: 200 },
  { label: '300m', meters: 300 },
  { label: '400m', meters: 400 },
  { label: '600m', meters: 600 },
  { label: '800m', meters: 800 },
  { label: '1000m', meters: 1000 },
  { label: '1200m', meters: 1200 },
  { label: '1600m', meters: 1600 },
  { label: '1 Mile', meters: 1609.344 },
];

const ADULT_SPLIT_DISTANCES = [
  ...HS_SPLIT_DISTANCES,
  { label: '5K', meters: 5000 },
  { label: '10K', meters: 10000 },
  { label: 'Half Marathon', meters: 21097.5 },
  { label: 'Marathon', meters: 42195 },
];

const HS_PACE_ZONE_OPTIONS: { value: PaceZone; label: string }[] = [
  { value: 'Easy', label: 'Easy / Recovery' },
  { value: 'Tempo_Low', label: 'Tempo Low' },
  { value: 'Tempo_30', label: '30-Min Cruise Tempo' },
  { value: 'Tempo_High', label: 'Tempo High' },
  { value: '5K_Mile', label: '5K Race Effort' },
  { value: 'vVO2_1K', label: 'Interval / vVO2 Effort' },
  { value: '3200m', label: '3200m Race Pace' },
  { value: '1600m', label: '1600m Race Pace' },
  { value: '800m', label: '800m Race Pace' },
];

const ADULT_PACE_ZONE_OPTIONS: { value: PaceZone; label: string }[] = [
  { value: 'Easy', label: 'Easy / Recovery' },
  { value: 'Marathon', label: 'Marathon Pace' },
  { value: 'Half_Marathon', label: 'Half Marathon Pace' },
  { value: 'Tempo_Low', label: 'Tempo Low' },
  { value: 'Tempo_30', label: '30-Min Cruise Tempo' },
  { value: 'Tempo_High', label: 'Tempo High' },
  { value: '5K_Mile', label: '5K Race Effort' },
  { value: 'vVO2_1K', label: 'Interval / vVO2 Effort' },
  { value: '1600m', label: '1600m / Mile Pace' },
];

export function PacesView({
  resolvedVdot,
  vdotTable,
  vdotMode,
  customVdot,
  coachingMode = 'high_school',
  athlete,
  results = [],
  trainingBands = DEFAULT_TRAINING_BANDS,
  focusMode,
  onChangeFocusMode,
  onChangeVdotMode,
}: PacesViewProps) {
  const isAdult = coachingMode === 'adult';
  const athleteDisciplines = useMemo(
    () => (athlete ? getAthleteDisciplines(athlete, trainingBands) : (['distance'] as DisciplineId[])),
    [athlete, trainingBands]
  );
  const hasSprintDisc =
    !isAdult &&
    athleteDisciplines.some((d) => d === 'sprints' || d === 'hurdles' || d === 'mid_distance');
  const isSprintOnly =
    !isAdult &&
    !athleteDisciplines.includes('distance') &&
    !athleteDisciplines.includes('mid_distance');
  const [paceEngineTab, setPaceEngineTab] = useState<'vdot' | 'sprint'>(() =>
    isSprintOnly ? 'sprint' : 'vdot'
  );
  const sprintPrs = useMemo(
    () => (athlete ? extractAthleteSprintPrs(results, athlete.id) : extractAthleteSprintPrs([], '')),
    [results, athlete]
  );
  const resolvedEngineTab: 'vdot' | 'sprint' =
    focusMode === 'sprint'
      ? 'sprint'
      : focusMode === 'distance'
        ? 'vdot'
        : focusMode === 'auto'
          ? isSprintOnly
            ? 'sprint'
            : 'vdot'
          : paceEngineTab;
  const activeEngineTab = !hasSprintDisc ? 'vdot' : resolvedEngineTab;
  const splitDistances = isAdult ? ADULT_SPLIT_DISTANCES : HS_SPLIT_DISTANCES;
  const paceZoneOptions = isAdult ? ADULT_PACE_ZONE_OPTIONS : HS_PACE_ZONE_OPTIONS;
  const [splitDist, setSplitDist] = useState<number>(isAdult ? 1609.344 : 400);
  const [splitZone, setSplitZone] = useState<PaceZone>(isAdult ? 'Marathon' : '1600m');

  const displayVdot = resolvedVdot.effectiveVdot;
  const entry = useMemo(() => getVdotEntry(displayVdot, vdotTable), [displayVdot, vdotTable]);
  const roadPaces = useMemo(() => deriveRoadRaceTimesAndPaces(entry), [entry]);
  const customSplit = useMemo(
    () => computeCustomSplit(splitDist, splitZone, entry),
    [splitDist, splitZone, entry]
  );

  const stepCustomVdot = (delta: number) => {
    const base = customVdot ?? displayVdot;
    const next = Math.max(30, Math.min(70, base + delta));
    onChangeVdotMode('custom', next);
  };

  return (
    <div className="space-y-4">
      {hasSprintDisc && (
        <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setPaceEngineTab('sprint');
              onChangeFocusMode?.('sprint');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              activeEngineTab === 'sprint'
                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Sprint % PR &amp; Flys
          </button>
          <button
            type="button"
            onClick={() => {
              setPaceEngineTab('vdot');
              onChangeFocusMode?.('distance');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              activeEngineTab === 'vdot'
                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            VDOT Distance Paces
          </button>
        </div>
      )}

      {activeEngineTab === 'sprint' ? (
        <SprintPacesPanel athletePrs={sprintPrs} />
      ) : (
        <>
          {/* VDOT Hero Card */}
      <div className="rounded-2xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] p-5 border-b-4 border-[var(--brand-accent)] shadow-md space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-accent)] flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5" />
              Training Paces &amp; VDOT Engine
            </span>
            <div className="flex items-baseline gap-3 mt-1">
              <span className="text-4xl font-black tabular-nums text-white">{entry.vdot}</span>
              <span className="text-xs text-slate-300">
                {vdotMode === 'custom'
                  ? `What-If Preview (Active is ${resolvedVdot.activeVdot})`
                  : vdotMode === 'season_best' && resolvedVdot.seasonBestRace
                    ? `Season Best: ${resolvedVdot.seasonBestRace.formattedTime} (${resolvedVdot.seasonBestRace.meetName})`
                    : `Source: ${resolvedVdot.sourceLabel}`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-white/10 rounded-xl p-1">
            <button
              type="button"
              onClick={() => stepCustomVdot(-1)}
              aria-label="Decrease preview VDOT"
              className="p-2 rounded-lg hover:bg-white/15"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-bold tabular-nums">Goal VDOT</span>
            <button
              type="button"
              onClick={() => stepCustomVdot(1)}
              aria-label="Increase preview VDOT"
              className="p-2 rounded-lg hover:bg-white/15"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => onChangeVdotMode('recent', null)}
            className={`px-3 py-1.5 rounded-full font-semibold transition ${
              vdotMode === 'recent'
                ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)]'
                : 'bg-white/10 text-slate-200 hover:bg-white/15'
            }`}
          >
            Most Recent Race ({resolvedVdot.activeVdot})
          </button>

          {resolvedVdot.seasonBestVdot != null && (
            <button
              type="button"
              onClick={() => onChangeVdotMode('season_best', null)}
              className={`px-3 py-1.5 rounded-full font-semibold transition ${
                vdotMode === 'season_best'
                  ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)]'
                  : 'bg-white/10 text-slate-200 hover:bg-white/15'
              }`}
            >
              Season Best ({resolvedVdot.seasonBestVdot})
            </button>
          )}

          {vdotMode === 'custom' && (
            <button
              type="button"
              onClick={() => onChangeVdotMode('recent', null)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/15 text-white hover:bg-white/25 font-semibold"
            >
              <RotateCcw className="w-3 h-3" />
              Reset to Active
            </button>
          )}
        </div>
      </div>

      {/* Pace Zones Grid */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
          Training Pace Zones
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
          <div className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-between">
            <div>
              <p className="font-semibold">Easy / Long Run</p>
              <p className="text-xs text-[var(--text-muted)]">Conversational aerobic pace</p>
            </div>
            <span className="font-bold tabular-nums">
              {formatSeconds(entry.easyLowSec)} – {formatSeconds(entry.easyHighSec)} /mi
            </span>
          </div>

          <div className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-between">
            <div>
              <p className="font-semibold">Tempo (Low → High)</p>
              <p className="text-xs text-[var(--text-muted)]">
                25m: {formatSeconds(entry.tempo25Sec)} • 30m: {formatSeconds(entry.tempo30Sec)}
              </p>
            </div>
            <span className="font-bold tabular-nums">
              {formatSeconds(entry.tempoLowSec)} – {formatSeconds(entry.tempoHighSec)} /mi
            </span>
          </div>

          <div className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-between">
            <div>
              <p className="font-semibold">5K Race Pace</p>
              <p className="text-xs text-[var(--text-muted)]">1K split: {formatSeconds(entry.pace5k1kSec)}</p>
            </div>
            <span className="font-bold tabular-nums">{formatSeconds(entry.pace5kMileSec)} /mi</span>
          </div>

          <div className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-between">
            <div>
              <p className="font-semibold">Interval / vVO2</p>
              <p className="text-xs text-[var(--text-muted)]">1K split: {formatSeconds(entry.vvo21kSec)}</p>
            </div>
            <span className="font-bold tabular-nums">{formatSeconds(entry.vvo2MileSec)} /mi</span>
          </div>

          {isAdult && (
            <>
              <div className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-between">
                <div>
                  <p className="font-semibold">Half Marathon Pace (HMP)</p>
                  <p className="text-xs text-[var(--text-muted)]">Projected threshold race effort</p>
                </div>
                <span className="font-bold tabular-nums">
                  {formatSeconds(roadPaces.paceHalfMileSec)} /mi
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-between">
                <div>
                  <p className="font-semibold">Marathon Pace (MP)</p>
                  <p className="text-xs text-[var(--text-muted)]">Steady marathon aerobic effort</p>
                </div>
                <span className="font-bold tabular-nums">
                  {formatSeconds(roadPaces.paceMarathonMileSec)} /mi
                </span>
              </div>
            </>
          )}
        </div>

        {/* Race Equivalencies */}
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2">
            Equivalent Race Performances (VDOT {entry.vdot})
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {(isAdult
              ? [
                  { label: '5K', val: formatDurationHms(entry.race5kSec) },
                  { label: '10K', val: formatDurationHms(roadPaces.race10kSec) },
                  { label: 'Half Marathon', val: formatDurationHms(roadPaces.raceHalfSec) },
                  { label: 'Marathon', val: formatDurationHms(roadPaces.raceMarathonSec) },
                ]
              : [
                  { label: '5K', val: formatSeconds(entry.race5kSec) },
                  { label: '3200m', val: formatSeconds(entry.race3200mSec) },
                  { label: '1600m', val: formatSeconds(entry.race1600mSec) },
                  { label: '800m', val: formatSeconds(entry.race800mSec) },
                ]
            ).map((item) => (
              <div
                key={item.label}
                className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
              >
                <p className="text-[11px] font-semibold text-[var(--text-muted)]">{item.label}</p>
                <p className="text-sm font-bold tabular-nums mt-0.5">{item.val}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Custom Split Calculator */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Calculator className="w-4 h-4 text-[var(--brand-accent)]" />
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            Custom Split Calculator
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Rep / Split Distance
            </label>
            <select
              value={splitDist}
              onChange={(e) => setSplitDist(Number(e.target.value))}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
            >
              {splitDistances.map((d) => (
                <option key={d.label} value={d.meters}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Target Effort Zone
            </label>
            <select
              value={splitZone}
              onChange={(e) => setSplitZone(e.target.value as PaceZone)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
            >
              {paceZoneOptions.map((z) => (
                <option key={z.value} value={z.value}>
                  {z.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-[var(--text-secondary)]">Target Split Time</p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
              {customSplit.pacePerMileOrKm}
            </p>
          </div>
          <span className="text-2xl font-black tabular-nums text-[var(--text-primary)]">
            {customSplit.splitDisplay}
          </span>
        </div>
      </div>
        </>
      )}
    </div>
  );
}

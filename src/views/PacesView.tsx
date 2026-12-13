import { useMemo, useState } from 'react';
import { Calculator, Gauge, Minus, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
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
import { AthletePaceOverridesModal } from '../components/coach/AthletePaceOverridesModal';
import {
  applyAthletePaceOverrides,
  computeCustomSplit,
  countActivePaceOverrides,
  deriveRoadRaceTimesAndPaces,
  formatDurationHms,
  formatSeconds,
  getVdotEntry,
  hasActivePaceOverrides,
  isZoneOverridden,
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
  isCoach?: boolean;
  readOnly?: boolean;
  onUpdateAthlete?: (athlete: Athlete) => void;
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
  isCoach = false,
  readOnly = false,
  onUpdateAthlete,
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
  const [showOverrideModal, setShowOverrideModal] = useState(false);

  const displayVdot = resolvedVdot.effectiveVdot;
  const baseEntry = useMemo(() => getVdotEntry(displayVdot, vdotTable), [displayVdot, vdotTable]);
  const baseRoadPaces = useMemo(() => deriveRoadRaceTimesAndPaces(baseEntry), [baseEntry]);
  const entry = useMemo(
    () =>
      vdotMode === 'custom'
        ? baseEntry
        : applyAthletePaceOverrides(baseEntry, athlete?.customPaceOverrides),
    [baseEntry, vdotMode, athlete?.customPaceOverrides]
  );
  const roadPaces = useMemo(() => deriveRoadRaceTimesAndPaces(entry), [entry]);
  const overrideCount = countActivePaceOverrides(athlete?.customPaceOverrides);
  const hasCoachOverrides = vdotMode !== 'custom' && overrideCount > 0;
  const anyTempoOverridden =
    isZoneOverridden('Tempo_Low', entry) ||
    isZoneOverridden('Tempo_25', entry) ||
    isZoneOverridden('Tempo_30', entry) ||
    isZoneOverridden('Tempo_45', entry) ||
    isZoneOverridden('Tempo_High', entry);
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
    <div className="space-y-4 lg:space-y-5">
      {/* Desktop Workspace Header */}
      <div className="hidden lg:flex items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Training Paces &amp; VDOT Engine
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            {isAdult
              ? 'Training pace zones, marathon/half-marathon race equivalencies, and custom workout split calculator.'
              : 'Training pace zones, what-if goal VDOT preview, and exact track or road split calculator.'}
          </p>
        </div>

        {hasSprintDisc && (
          <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1 gap-1 shrink-0">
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
      </div>

      {hasSprintDisc && (
        <div className="lg:hidden inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1 gap-1">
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
                  ? `What-If Preview (Active is ${resolvedVdot.activeVdot}${
                      hasActivePaceOverrides(athlete?.customPaceOverrides)
                        ? ' • Coach overrides paused in What-If preview'
                        : ''
                    })`
                  : vdotMode === 'season_best' && resolvedVdot.seasonBestRace
                    ? `Season Best: ${resolvedVdot.seasonBestRace.formattedTime} (${resolvedVdot.seasonBestRace.meetName})`
                    : `Source: ${resolvedVdot.sourceLabel}`}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isCoach && !readOnly && athlete && onUpdateAthlete && (
              <button
                type="button"
                onClick={() => setShowOverrideModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                <span>
                  Customize Paces{overrideCount > 0 ? ` (${overrideCount})` : ''}
                </span>
              </button>
            )}

            {!readOnly ? (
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
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-white/15 text-xs font-semibold">
                Parent View-Only
              </span>
            )}
          </div>
        </div>

        {/* Mode Switcher */}
        {!readOnly && (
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
        )}
      </div>

      {/* 2-Column Desktop Workspace: Zones + Equivalencies | Split Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
      {/* Pace Zones Grid */}
      <div className="lg:col-span-7 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            Training Pace Zones
          </h2>
          {hasCoachOverrides && (
            <span className="px-2 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
              {overrideCount} Coach Override{overrideCount === 1 ? '' : 's'} Active
            </span>
          )}
        </div>

        {hasCoachOverrides && athlete?.customPaceOverrides?.note && (
          <div className="rounded-xl bg-[var(--gold-soft)]/50 border border-[var(--brand-accent)]/40 px-3 py-2 text-xs text-[var(--text-primary)]">
            <span className="font-bold">Coach Note:</span> {athlete.customPaceOverrides.note}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
          <div
            className={`p-3 rounded-xl bg-[var(--bg-input)] border flex items-center justify-between gap-2 ${
              isZoneOverridden('Easy', entry)
                ? 'border-[var(--brand-accent)]/60'
                : 'border-[var(--border-subtle)]'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-semibold">Easy / Long Run</p>
                {isZoneOverridden('Easy', entry) && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                    Coach Override
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                {isZoneOverridden('Easy', entry)
                  ? `VDOT: ${formatSeconds(baseEntry.easyLowSec)}–${formatSeconds(baseEntry.easyHighSec)} /mi`
                  : 'Conversational aerobic pace'}
              </p>
            </div>
            <span className="font-bold tabular-nums text-right">
              {formatSeconds(entry.easyLowSec)} – {formatSeconds(entry.easyHighSec)} /mi
            </span>
          </div>

          <div
            className={`p-3 rounded-xl bg-[var(--bg-input)] border flex items-center justify-between gap-2 ${
              anyTempoOverridden
                ? 'border-[var(--brand-accent)]/60'
                : 'border-[var(--border-subtle)]'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-semibold">Tempo (Low → High)</p>
                {anyTempoOverridden && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                    Coach Override
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                25m: {formatSeconds(entry.tempo25Sec)} • 30m: {formatSeconds(entry.tempo30Sec)}
                {anyTempoOverridden
                  ? ` • VDOT 30m: ${formatSeconds(baseEntry.tempo30Sec)}`
                  : ''}
              </p>
            </div>
            <span className="font-bold tabular-nums text-right">
              {formatSeconds(entry.tempoLowSec)} – {formatSeconds(entry.tempoHighSec)} /mi
            </span>
          </div>

          <div
            className={`p-3 rounded-xl bg-[var(--bg-input)] border flex items-center justify-between gap-2 ${
              isZoneOverridden('5K_Mile', entry)
                ? 'border-[var(--brand-accent)]/60'
                : 'border-[var(--border-subtle)]'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-semibold">5K Race Pace</p>
                {isZoneOverridden('5K_Mile', entry) && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                    Coach Override
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                1K split: {formatSeconds(entry.pace5k1kSec)}
                {isZoneOverridden('5K_Mile', entry)
                  ? ` • VDOT: ${formatSeconds(baseEntry.pace5kMileSec)}`
                  : ''}
              </p>
            </div>
            <span className="font-bold tabular-nums text-right">
              {formatSeconds(entry.pace5kMileSec)} /mi
            </span>
          </div>

          <div
            className={`p-3 rounded-xl bg-[var(--bg-input)] border flex items-center justify-between gap-2 ${
              isZoneOverridden('vVO2_Mile', entry)
                ? 'border-[var(--brand-accent)]/60'
                : 'border-[var(--border-subtle)]'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-semibold">Interval / vVO2</p>
                {isZoneOverridden('vVO2_Mile', entry) && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                    Coach Override
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                1K split: {formatSeconds(entry.vvo21kSec)}
                {isZoneOverridden('vVO2_Mile', entry)
                  ? ` • VDOT: ${formatSeconds(baseEntry.vvo2MileSec)}`
                  : ''}
              </p>
            </div>
            <span className="font-bold tabular-nums text-right">
              {formatSeconds(entry.vvo2MileSec)} /mi
            </span>
          </div>

          {isAdult && (
            <>
              <div
                className={`p-3 rounded-xl bg-[var(--bg-input)] border flex items-center justify-between gap-2 ${
                  isZoneOverridden('Half_Marathon', entry)
                    ? 'border-[var(--brand-accent)]/60'
                    : 'border-[var(--border-subtle)]'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold">Half Marathon Pace (HMP)</p>
                    {isZoneOverridden('Half_Marathon', entry) && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                        Coach Override
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {isZoneOverridden('Half_Marathon', entry)
                      ? `VDOT: ${formatSeconds(baseRoadPaces.paceHalfMileSec)} /mi`
                      : 'Projected threshold race effort'}
                  </p>
                </div>
                <span className="font-bold tabular-nums text-right">
                  {formatSeconds(roadPaces.paceHalfMileSec)} /mi
                </span>
              </div>

              <div
                className={`p-3 rounded-xl bg-[var(--bg-input)] border flex items-center justify-between gap-2 ${
                  isZoneOverridden('Marathon', entry)
                    ? 'border-[var(--brand-accent)]/60'
                    : 'border-[var(--border-subtle)]'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold">Marathon Pace (MP)</p>
                    {isZoneOverridden('Marathon', entry) && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                        Coach Override
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {isZoneOverridden('Marathon', entry)
                      ? `VDOT: ${formatSeconds(baseRoadPaces.paceMarathonMileSec)} /mi`
                      : 'Steady marathon aerobic effort'}
                  </p>
                </div>
                <span className="font-bold tabular-nums text-right">
                  {formatSeconds(roadPaces.paceMarathonMileSec)} /mi
                </span>
              </div>
            </>
          )}
        </div>

        {/* Race Equivalencies */}
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2">
            Equivalent Race Performances (VDOT {baseEntry.vdot})
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {(isAdult
              ? [
                  { label: '5K', val: formatDurationHms(baseEntry.race5kSec) },
                  { label: '10K', val: formatDurationHms(baseRoadPaces.race10kSec) },
                  { label: 'Half Marathon', val: formatDurationHms(baseRoadPaces.raceHalfSec) },
                  { label: 'Marathon', val: formatDurationHms(baseRoadPaces.raceMarathonSec) },
                ]
              : [
                  { label: '5K', val: formatSeconds(baseEntry.race5kSec) },
                  { label: '3200m', val: formatSeconds(baseEntry.race3200mSec) },
                  { label: '1600m', val: formatSeconds(baseEntry.race1600mSec) },
                  { label: '800m', val: formatSeconds(baseEntry.race800mSec) },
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
      <div className="lg:col-span-5 lg:sticky lg:top-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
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
      </div>
        </>
      )}

      {showOverrideModal && athlete && onUpdateAthlete && (
        <AthletePaceOverridesModal
          athlete={athlete}
          activeVdot={resolvedVdot.activeVdot}
          vdotSourceLabel={resolvedVdot.sourceLabel}
          vdotTable={vdotTable}
          coachingMode={coachingMode}
          onSave={(nextOverrides) =>
            onUpdateAthlete({
              ...athlete,
              customPaceOverrides: nextOverrides,
            })
          }
          onClose={() => setShowOverrideModal(false)}
        />
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { Award, BarChart3, Medal, Trophy, Zap } from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  RaceResult,
  Season,
  TrainingBand,
  WorkoutLog,
} from '../types/domain';
import {
  buildConsistencyHeatmap,
  buildVdotProgression,
  buildWeeklyMileageSeries,
  computeCourseAndDistancePrs,
  computeMileageClub,
  computeSprintVolumeStats,
} from '../engine/progress';
import {
  computeFlyZoneMetrics,
  extractAthleteSprintPrs,
  sprintPrsToAnchors,
} from '../engine/sprintPaces';
import { getAthleteDisciplines } from '../lib/disciplines';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import { ConsistencyHeatmap } from '../components/ConsistencyHeatmap';
import { MileageVdotCharts } from '../components/MileageVdotCharts';

interface ProgressViewProps {
  athlete: Athlete;
  activeSeason: Season | null;
  results: RaceResult[];
  workoutLogs: WorkoutLog[];
  todayIso: string;
  coachingMode?: CoachingMode;
  trainingBands?: TrainingBand[];
  enabledEvents?: string[];
  focusMode?: 'auto' | 'sprint' | 'distance';
  onChangeFocusMode?: (mode: 'auto' | 'sprint' | 'distance') => void;
}

export function ProgressView({
  athlete,
  activeSeason,
  results,
  workoutLogs,
  todayIso,
  coachingMode = 'high_school',
  trainingBands = DEFAULT_TRAINING_BANDS,
  enabledEvents,
  focusMode,
  onChangeFocusMode,
}: ProgressViewProps) {
  const isAdult = coachingMode === 'adult';
  const athleteDisciplines = useMemo(
    () => getAthleteDisciplines(athlete, trainingBands),
    [athlete, trainingBands]
  );
  const hasSprintDisc =
    !isAdult &&
    athleteDisciplines.some((d) => d === 'sprints' || d === 'hurdles' || d === 'mid_distance');
  const isSprintPrimary =
    !isAdult &&
    !athleteDisciplines.includes('distance') &&
    !athleteDisciplines.includes('mid_distance');

  const sprintVol = useMemo(
    () => computeSprintVolumeStats(workoutLogs, athlete.id, activeSeason?.id ?? null),
    [workoutLogs, athlete.id, activeSeason]
  );
  const sprintPrs = useMemo(
    () => extractAthleteSprintPrs(results, athlete.id),
    [results, athlete.id]
  );
  const flyMetrics = useMemo(
    () => computeFlyZoneMetrics(sprintPrsToAnchors(sprintPrs)),
    [sprintPrs]
  );

  const showSprintToggle =
    !isAdult && (hasSprintDisc || sprintVol.careerMeters > 0 || sprintPrs.primaryPr != null);
  const [progressFocus, setProgressFocus] = useState<'distance' | 'sprint'>(() =>
    isSprintPrimary ? 'sprint' : 'distance'
  );
  const resolvedFocus: 'distance' | 'sprint' =
    focusMode === 'sprint' || focusMode === 'distance'
      ? focusMode
      : focusMode === 'auto'
        ? isSprintPrimary
          ? 'sprint'
          : 'distance'
        : progressFocus;
  const activeFocus = !showSprintToggle ? 'distance' : resolvedFocus;

  const distanceChips = isAdult
    ? ['ALL', 'Marathon', 'Half', '10K', '5K']
    : activeFocus === 'sprint'
      ? Array.from(
          new Set([
            'ALL',
            ...(enabledEvents?.filter((e) => !/^(5K|3200m|4x800m|DMR|Invite)/i.test(e)) ?? []),
            '100m',
            '200m',
            '400m',
            '100H',
            '110H',
            '300H',
          ])
        )
      : ['ALL', '5K', '3200m', '1600m', '800m'];
  const [distFilter, setDistFilter] = useState<string>('ALL');

  const consistency = useMemo(
    () => buildConsistencyHeatmap(workoutLogs, athlete.id, todayIso, 12),
    [workoutLogs, athlete.id, todayIso]
  );

  const weeklySeries = useMemo(
    () => buildWeeklyMileageSeries(workoutLogs, athlete.id, todayIso, 12),
    [workoutLogs, athlete.id, todayIso]
  );

  const vdotPoints = useMemo(
    () => buildVdotProgression(results, athlete.id),
    [results, athlete.id]
  );

  const mileageClub = useMemo(
    () => computeMileageClub(workoutLogs, athlete.id, activeSeason?.id ?? null),
    [workoutLogs, athlete.id, activeSeason]
  );

  const distancePrs = useMemo(
    () => computeCourseAndDistancePrs(results, athlete.id),
    [results, athlete.id]
  );

  const athleteResults = useMemo(() => {
    return results
      .filter((r) => r.athleteId === athlete.id)
      .filter((r) => distFilter === 'ALL' || r.distance.toLowerCase().includes(distFilter.toLowerCase()))
      .sort((a, b) => b.raceDate.localeCompare(a.raceDate));
  }, [results, athlete.id, distFilter]);

  const maxWeekMeters = Math.max(400, ...weeklySeries.map((w) => w.meters));

  return (
    <div className="space-y-4">
      {showSprintToggle && (
        <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setProgressFocus('sprint');
              onChangeFocusMode?.('sprint');
              setDistFilter('ALL');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              activeFocus === 'sprint'
                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Sprints &amp; Hurdles
          </button>
          <button
            type="button"
            onClick={() => {
              setProgressFocus('distance');
              onChangeFocusMode?.('distance');
              setDistFilter('ALL');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              activeFocus === 'distance'
                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Distance / Mileage
          </button>
        </div>
      )}

      {activeFocus === 'sprint' ? (
        <section className="rounded-2xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] p-5 border-b-4 border-[var(--brand-accent)] shadow-md space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-accent)] flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5" />
                {activeSeason?.name ?? 'Season'} Sprint Volume
              </span>
              <div className="flex items-baseline gap-2.5 mt-1">
                <span className="text-3xl font-black tabular-nums">
                  {sprintVol.seasonMeters.toLocaleString()}m
                </span>
                <span className="text-xs text-slate-300 tabular-nums">
                  &ge;90% High Intensity: {sprintVol.seasonHighIntensityMeters.toLocaleString()}m ({sprintVol.highIntensityPct}%)
                </span>
              </div>
            </div>

            {flyMetrics && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-extrabold tabular-nums">
                Est. Top Speed: {flyMetrics.topSpeedMph} mph
              </span>
            )}
          </div>

          <div className="space-y-1">
            <div className="h-2.5 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                style={{ width: `${sprintVol.highIntensityPct}%` }}
                className="h-full bg-[var(--brand-accent)] rounded-full transition-all"
              />
            </div>
            <p className="text-[11px] text-slate-300 flex justify-between tabular-nums">
              <span>{sprintVol.highIntensityPct}% high-intensity (&ge;90% PR) load this season</span>
              <span>{sprintVol.careerMeters.toLocaleString()}m career logged</span>
            </p>
          </div>
        </section>
      ) : (
        /* Mileage Club Banner */
        <section className="rounded-2xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] p-5 border-b-4 border-[var(--brand-accent)] shadow-md space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-accent)] flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5" />
                {activeSeason?.name ?? 'Season'} Mileage Club
              </span>
              <div className="flex items-baseline gap-2.5 mt-1">
                <span className="text-3xl font-black tabular-nums">{mileageClub.seasonMiles}</span>
                <span className="text-xs text-slate-300">
                  season mi • {mileageClub.careerMiles} career logged mi
                </span>
              </div>
            </div>

            {mileageClub.currentBadge ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-extrabold">
                <Award className="w-4 h-4" />
                {mileageClub.currentBadge}
              </span>
            ) : (
              <span className="text-xs px-3 py-1 rounded-full bg-white/10 text-slate-200">
                Next Goal: {mileageClub.nextMilestone} mi
              </span>
            )}
          </div>

          <div className="space-y-1">
            <div className="h-2.5 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                style={{ width: `${mileageClub.progressPct}%` }}
                className="h-full bg-[var(--brand-accent)] rounded-full transition-all"
              />
            </div>
            <p className="text-[11px] text-slate-300 flex justify-between tabular-nums">
              <span>{mileageClub.progressPct}% toward {mileageClub.nextMilestone} mi milestone</span>
              <span>{[100, 200, 300, 400, 500].map((m) => `${m}`).join(' • ')} mi</span>
            </p>
          </div>
        </section>
      )}

      {/* 12-Week Consistency Heatmap */}
      <ConsistencyHeatmap stats={consistency} />

      {activeFocus === 'sprint' ? (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-[var(--brand-accent)]" />
              12-Week Sprint Meter Volume
            </h3>
            <span className="text-xs font-semibold tabular-nums text-[var(--text-muted)]">
              Peak {maxWeekMeters.toLocaleString()}m (Gold = &ge;90% HI)
            </span>
          </div>

          <div className="h-36 flex items-end gap-1.5 pt-4">
            {weeklySeries.map((wk) => {
              const totalPct = Math.max(4, Math.round((wk.meters / maxWeekMeters) * 100));
              const hiPct =
                wk.meters > 0 ? Math.min(100, Math.round((wk.highIntensityMeters / wk.meters) * 100)) : 0;
              return (
                <div
                  key={wk.weekStart}
                  className="flex-1 flex flex-col items-center gap-1 h-full justify-end"
                  title={`Week of ${wk.weekStart}: ${wk.meters}m (${wk.highIntensityMeters}m ≥90%)`}
                >
                  <span className="text-[9px] font-bold tabular-nums text-[var(--text-secondary)]">
                    {wk.meters > 0 ? `${wk.meters}m` : ''}
                  </span>
                  <div
                    style={{ height: `${wk.meters > 0 ? totalPct : 3}%` }}
                    className={`w-full rounded-t-md overflow-hidden flex flex-col justify-end ${
                      wk.meters > 0 ? 'bg-[var(--brand-primary)]/40' : 'bg-[var(--bg-surface)]'
                    }`}
                  >
                    {wk.meters > 0 && hiPct > 0 && (
                      <div
                        style={{ height: `${hiPct}%` }}
                        className="w-full bg-[var(--brand-accent)]"
                      />
                    )}
                  </div>
                  <span className="text-[9px] tabular-nums text-[var(--text-muted)]">{wk.label}</span>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        /* Weekly Mileage & Race VDOT Charts */
        <MileageVdotCharts weeklySeries={weeklySeries} vdotPoints={vdotPoints} />
      )}

      {/* Personal Records */}
      {distancePrs.length > 0 && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <Medal className="w-4 h-4 text-[var(--brand-accent)]" />
            Career Personal Records
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {distancePrs.map((pr) => (
              <div
                key={pr.distance}
                className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)]"
              >
                <span className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
                  {pr.distance}
                </span>
                <p className="text-lg font-black tabular-nums mt-0.5">{pr.bestTime}</p>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  {pr.vdot != null && pr.vdot > 0 ? `VDOT ${pr.vdot} • ${pr.meetName}` : pr.meetName}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Race History Table */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            Race &amp; Time Trial History ({athleteResults.length})
          </h3>
          <div className="flex gap-1.5">
            {distanceChips.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDistFilter(d)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                  distFilter === d
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                    : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        {athleteResults.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No matching race results found.</p>
        ) : (
          <div className="space-y-2">
            {athleteResults.map((r) => (
              <div
                key={r.id}
                className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold truncate">{r.meetName}</span>
                    {r.isPr && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)]">
                        PR
                      </span>
                    )}
                    {!r.countForVdot && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-muted)]">
                        Excluded VDOT
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {r.raceDate} • {r.distance}
                    {r.teamPlace ? ` • Team #${r.teamPlace}` : ''}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-sm font-black tabular-nums">{r.formattedTime}</p>
                  <p className="text-[11px] font-semibold tabular-nums text-[var(--text-muted)]">
                    {r.calculatedVdot != null && r.calculatedVdot > 0
                      ? `VDOT ${r.calculatedVdot}`
                      : 'Sprint / Hurdle'}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

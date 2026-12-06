import { useMemo, useState } from 'react';
import { Award, Medal, Trophy } from 'lucide-react';
import type { Athlete, CoachingMode, RaceResult, Season, WorkoutLog } from '../types/domain';
import {
  buildConsistencyHeatmap,
  buildVdotProgression,
  buildWeeklyMileageSeries,
  computeCourseAndDistancePrs,
  computeMileageClub,
} from '../engine/progress';
import { ConsistencyHeatmap } from '../components/ConsistencyHeatmap';
import { MileageVdotCharts } from '../components/MileageVdotCharts';

interface ProgressViewProps {
  athlete: Athlete;
  activeSeason: Season | null;
  results: RaceResult[];
  workoutLogs: WorkoutLog[];
  todayIso: string;
  coachingMode?: CoachingMode;
}

export function ProgressView({
  athlete,
  activeSeason,
  results,
  workoutLogs,
  todayIso,
  coachingMode = 'high_school',
}: ProgressViewProps) {
  const isAdult = coachingMode === 'adult';
  const distanceChips = isAdult
    ? ['ALL', 'Marathon', 'Half', '10K', '5K']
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

  return (
    <div className="space-y-4">
      {/* Mileage Club Banner */}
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

      {/* 12-Week Consistency Heatmap */}
      <ConsistencyHeatmap stats={consistency} />

      {/* Weekly Mileage & Race VDOT Charts */}
      <MileageVdotCharts weeklySeries={weeklySeries} vdotPoints={vdotPoints} />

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
                  VDOT {pr.vdot} • {pr.meetName}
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
                    VDOT {r.calculatedVdot}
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

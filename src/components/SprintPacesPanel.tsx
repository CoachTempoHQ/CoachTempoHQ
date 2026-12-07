import { useMemo, useState } from 'react';
import { Calculator, Gauge, RotateCcw, Zap } from 'lucide-react';
import {
  SPRINT_MATRIX_PERCENTS,
  buildSprintPaceMatrix,
  computeFlyZoneMetrics,
  computeSprintTargetTime,
  estimatePrSecondsForDistance,
  formatSprintSeconds,
  type AthleteSprintPrs,
} from '../engine/sprintPaces';

interface SprintPacesPanelProps {
  athletePrs: AthleteSprintPrs;
}

const CUSTOM_SPRINT_DISTANCES = [30, 50, 60, 80, 100, 120, 150, 200, 250, 300, 350, 400];
const CUSTOM_INTENSITIES = [100, 97, 95, 92, 90, 88, 85, 80, 75];

function parsePositiveSec(raw: string): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

export function SprintPacesPanel({ athletePrs }: SprintPacesPanelProps) {
  const [pr100Input, setPr100Input] = useState(() =>
    athletePrs.pr100 ? String(athletePrs.pr100.timeSeconds) : ''
  );
  const [pr200Input, setPr200Input] = useState(() =>
    athletePrs.pr200 ? String(athletePrs.pr200.timeSeconds) : ''
  );
  const [pr400Input, setPr400Input] = useState(() =>
    athletePrs.pr400 ? String(athletePrs.pr400.timeSeconds) : ''
  );
  const [fly10Input, setFly10Input] = useState('');
  const [customDist, setCustomDist] = useState<number>(150);
  const [customPct, setCustomPct] = useState<number>(95);

  const anchors = useMemo(
    () => ({
      pr60Sec: athletePrs.pr60?.timeSeconds ?? null,
      pr100Sec: parsePositiveSec(pr100Input),
      pr200Sec: parsePositiveSec(pr200Input),
      pr400Sec: parsePositiveSec(pr400Input),
    }),
    [athletePrs.pr60, pr100Input, pr200Input, pr400Input]
  );

  const hasAnyAnchor = Boolean(
    anchors.pr60Sec || anchors.pr100Sec || anchors.pr200Sec || anchors.pr400Sec
  );

  const effectiveAnchors = useMemo(
    () =>
      hasAnyAnchor
        ? anchors
        : {
            pr100Sec: 11.8,
            pr200Sec: 24.1,
            pr400Sec: 53.5,
          },
    [hasAnyAnchor, anchors]
  );

  const flyMetrics = useMemo(
    () =>
      computeFlyZoneMetrics({
        ...effectiveAnchors,
        customFly10Sec: parsePositiveSec(fly10Input),
      }),
    [effectiveAnchors, fly10Input]
  );

  const matrix = useMemo(() => buildSprintPaceMatrix(effectiveAnchors), [effectiveAnchors]);

  const customTarget = useMemo(() => {
    const est = estimatePrSecondsForDistance(customDist, effectiveAnchors);
    if (!est) return null;
    return {
      prSec: est.prSeconds,
      sourceLabel: est.sourceLabel,
      targetSec: computeSprintTargetTime(est.prSeconds, customPct),
    };
  }, [customDist, customPct, effectiveAnchors]);

  const isUsingDemoBaseline = !hasAnyAnchor;

  const prBadges = [
    athletePrs.pr60,
    athletePrs.pr100,
    athletePrs.pr200,
    athletePrs.pr400,
    athletePrs.prShortHurdles,
    athletePrs.prLongHurdles,
  ].filter((m): m is NonNullable<typeof m> => m != null);

  return (
    <div className="space-y-4">
      {/* Hero Card: Top Speed & Fly Zones */}
      <div className="rounded-2xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] p-5 border-b-4 border-[var(--brand-accent)] shadow-md space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-accent)] flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" />
              Sprint % PR &amp; Fly-Zone Engine
            </span>
            <div className="flex items-baseline gap-3 mt-1">
              <span className="text-4xl font-black tabular-nums text-white">
                {flyMetrics ? `${flyMetrics.topSpeedMph} mph` : '—'}
              </span>
              <span className="text-xs text-slate-300 tabular-nums">
                {flyMetrics
                  ? `${flyMetrics.topSpeedMps.toFixed(2)} m/s • ${flyMetrics.isEstimated ? 'Est. from PR' : 'Timed 10m Fly'}`
                  : 'Enter a sprint PR below'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setPr100Input(athletePrs.pr100 ? String(athletePrs.pr100.timeSeconds) : '');
              setPr200Input(athletePrs.pr200 ? String(athletePrs.pr200.timeSeconds) : '');
              setPr400Input(athletePrs.pr400 ? String(athletePrs.pr400.timeSeconds) : '');
              setFly10Input('');
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/15 text-white hover:bg-white/25 text-xs font-semibold"
          >
            <RotateCcw className="w-3 h-3" />
            Reset to PRs
          </button>
        </div>

        {prBadges.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {prBadges.map((m) => (
              <span
                key={m.distance}
                className="px-2.5 py-1 rounded-full bg-white/10 text-white font-semibold tabular-nums"
              >
                {m.distance}: <strong>{m.formattedTime}</strong>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-300">
            No sprint marks recorded yet — showing sample HS sprint baseline (11.80 / 24.10 / 53.50) until PRs are entered below.
          </p>
        )}

        {flyMetrics && (
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="p-2.5 rounded-xl bg-white/10">
              <p className="text-[10px] uppercase tracking-wider text-slate-300 font-semibold">
                10m Fly (95–100%)
              </p>
              <p className="text-sm font-black tabular-nums text-white mt-0.5">
                {flyMetrics.fly10MaxZone[0].toFixed(2)}s – {flyMetrics.fly10MaxZone[1].toFixed(2)}s
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-white/10">
              <p className="text-[10px] uppercase tracking-wider text-slate-300 font-semibold">
                20m Fly (95–100%)
              </p>
              <p className="text-sm font-black tabular-nums text-white mt-0.5">
                {flyMetrics.fly20MaxZone[0].toFixed(2)}s – {flyMetrics.fly20MaxZone[1].toFixed(2)}s
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-white/10">
              <p className="text-[10px] uppercase tracking-wider text-slate-300 font-semibold">
                30m Fly (100%)
              </p>
              <p className="text-sm font-black tabular-nums text-white mt-0.5">
                {flyMetrics.fly30Sec.toFixed(2)}s
              </p>
            </div>
          </div>
        )}
      </div>

      {/* PR Inputs / What-If Anchors */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)] flex items-center gap-1.5">
            <Gauge className="w-4 h-4 text-[var(--brand-accent)]" />
            PR Anchors &amp; What-If Targets
          </h2>
          {isUsingDemoBaseline && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--text-primary)]">
              Preview Baseline
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">100m PR (sec)</span>
            <input
              type="number"
              step="0.01"
              min={9}
              max={25}
              value={pr100Input}
              onChange={(e) => setPr100Input(e.target.value)}
              placeholder="11.80"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-bold tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">200m PR (sec)</span>
            <input
              type="number"
              step="0.01"
              min={19}
              max={50}
              value={pr200Input}
              onChange={(e) => setPr200Input(e.target.value)}
              placeholder="24.10"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-bold tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">400m PR (sec)</span>
            <input
              type="number"
              step="0.01"
              min={43}
              max={110}
              value={pr400Input}
              onChange={(e) => setPr400Input(e.target.value)}
              placeholder="53.50"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-bold tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">Timed 10m Fly (sec)</span>
            <input
              type="number"
              step="0.01"
              min={0.8}
              max={2.5}
              value={fly10Input}
              onChange={(e) => setFly10Input(e.target.value)}
              placeholder={flyMetrics ? flyMetrics.fly10Sec.toFixed(2) : '1.05'}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-bold tabular-nums"
            />
          </label>
        </div>
      </section>

      {/* % of PR Split Matrix */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            % of PR Practice Target Matrix
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            95–100% Max Speed / Speed Endurance • 85–90% Intensive Tempo • 75–80% Extensive Tempo
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                <th className="py-2 pr-3">Distance</th>
                <th className="py-2 px-2">100% PR</th>
                {SPRINT_MATRIX_PERCENTS.map((pct) => (
                  <th key={pct} className="py-2 px-2">
                    {pct}%
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {matrix.map((row) => (
                <tr key={row.distanceM}>
                  <td className="py-2 pr-3 font-bold">{row.distanceM}m</td>
                  <td className="py-2 px-2 font-bold text-[var(--brand-accent)]">
                    {formatSprintSeconds(row.prSec)}
                  </td>
                  {SPRINT_MATRIX_PERCENTS.map((pct) => (
                    <td key={pct} className="py-2 px-2 font-medium">
                      {formatSprintSeconds(row.targets[pct])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Custom Sprint Split Calculator */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Calculator className="w-4 h-4 text-[var(--brand-accent)]" />
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
            Custom Sprint Rep Target
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="block">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">Rep Distance</span>
            <select
              value={customDist}
              onChange={(e) => setCustomDist(Number(e.target.value))}
              className="mt-1 w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
            >
              {CUSTOM_SPRINT_DISTANCES.map((d) => (
                <option key={d} value={d}>
                  {d}m
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">Effort (% of PR)</span>
            <select
              value={customPct}
              onChange={(e) => setCustomPct(Number(e.target.value))}
              className="mt-1 w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
            >
              {CUSTOM_INTENSITIES.map((pct) => (
                <option key={pct} value={pct}>
                  {pct}% effort
                </option>
              ))}
            </select>
          </label>

          <div className="p-3 rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-center">
            <p className="text-[11px] uppercase tracking-wide font-semibold text-[var(--text-secondary)]">
              Target {customDist}m @ {customPct}%
            </p>
            <p className="text-2xl font-black tabular-nums">
              {customTarget ? formatSprintSeconds(customTarget.targetSec) : '—'}
            </p>
            {customTarget && (
              <p className="text-[10px] text-[var(--text-muted)]">
                100% PR: {formatSprintSeconds(customTarget.prSec)} ({customTarget.sourceLabel})
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

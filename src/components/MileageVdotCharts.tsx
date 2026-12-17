import { TrendingUp, BarChart3 } from 'lucide-react';
import type { VdotProgressionPoint, WeeklyMileagePoint } from '../engine/progress';

interface MileageVdotChartsProps {
  weeklySeries: WeeklyMileagePoint[];
  vdotPoints: VdotProgressionPoint[];
}

export function MileageVdotCharts({ weeklySeries, vdotPoints }: MileageVdotChartsProps) {
  const maxMiles = Math.max(10, ...weeklySeries.map((w) => w.miles));

  const vdotValues = vdotPoints.map((p) => p.vdot);
  const minVdot = vdotValues.length ? Math.floor(Math.min(...vdotValues) - 2) : 35;
  const maxVdot = vdotValues.length ? Math.ceil(Math.max(...vdotValues) + 2) : 60;
  const vdotSpan = Math.max(4, maxVdot - minVdot);

  const svgWidth = 340;
  const svgHeight = 135;
  const padX = 28;
  const padY = 18;
  const plotW = svgWidth - padX * 2;
  const plotH = svgHeight - padY * 2;

  const polylinePts = vdotPoints
    .map((pt, idx) => {
      const x =
        vdotPoints.length === 1
          ? padX + plotW / 2
          : padX + (idx / (vdotPoints.length - 1)) * plotW;
      const y = padY + plotH - ((pt.vdot - minVdot) / vdotSpan) * plotH;
      return { x, y, pt };
    });

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Weekly Mileage / Sprint Volume Bar Chart */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3 overflow-hidden">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-[var(--brand-accent)]" />
            12-Week Mileage Volume
          </h3>
          <span className="text-xs font-semibold tabular-nums text-[var(--text-muted)]">
            Peak {maxMiles} mi
          </span>
        </div>

        <div className="h-36 lg:h-52 flex items-end gap-1 sm:gap-1.5 pt-4">
          {weeklySeries.map((wk, idx) => {
            const pct = Math.max(4, Math.round((wk.miles / maxMiles) * 100));
            const roundedMiles = Math.round(wk.miles);
            return (
              <div
                key={wk.weekStart}
                className="flex-1 min-w-0 flex flex-col items-center gap-1 h-full justify-end"
                title={`Week of ${wk.weekStart}: ${wk.miles} mi (${wk.runs} runs)`}
              >
                <span className="h-3 leading-3 text-[8px] sm:text-[9px] font-bold tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                  {wk.miles > 0 ? (
                    <>
                      <span className="sm:hidden">{roundedMiles}</span>
                      <span className="hidden sm:inline">{wk.miles}</span>
                    </>
                  ) : null}
                </span>
                <div
                  style={{ height: `${wk.miles > 0 ? pct : 3}%` }}
                  className={`w-full rounded-t-md transition-all ${
                    wk.miles > 0 ? 'bg-[var(--brand-primary)] dark:bg-[var(--brand-accent)]' : 'bg-[var(--bg-surface)]'
                  }`}
                />
                <span className="h-3 leading-3 text-[9px] tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                  <span className={idx % 2 === 0 ? 'hidden sm:inline' : ''}>{wk.label}</span>
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* VDOT Race Progression Line Chart */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3 overflow-hidden">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-[var(--emerald)]" />
            Race VDOT Curve
          </h3>
          <span className="text-[11px] text-[var(--text-muted)]">
            Solid = active • Hollow = excluded
          </span>
        </div>

        {vdotPoints.length === 0 ? (
          <div className="h-36 lg:h-52 flex items-center justify-center text-xs text-[var(--text-muted)]">
            No race marks recorded yet.
          </div>
        ) : (
          <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-36 lg:h-52 overflow-visible">
            {/* Horizontal grid lines */}
            {[0, 0.5, 1].map((frac) => {
              const y = padY + frac * plotH;
              const val = Math.round(maxVdot - frac * vdotSpan);
              return (
                <g key={frac}>
                  <line
                    x1={padX}
                    y1={y}
                    x2={svgWidth - padX}
                    y2={y}
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padX - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-[var(--text-muted)] text-[9px] tabular-nums"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {polylinePts.length >= 2 && (
              <polyline
                fill="none"
                stroke="var(--brand-accent)"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={polylinePts.map((p) => `${p.x},${p.y}`).join(' ')}
              />
            )}

            {polylinePts.map(({ x, y, pt }) => (
              <g key={pt.id}>
                <title>
                  {pt.raceDate} • {pt.meetName}: {pt.formattedTime} ({pt.distance}) — VDOT {pt.vdot}
                  {pt.countForVdot ? '' : ' [Excluded]'}
                </title>
                <circle
                  cx={x}
                  cy={y}
                  r={4.5}
                  fill={pt.countForVdot ? 'var(--brand-primary)' : 'var(--bg-card)'}
                  stroke={pt.countForVdot ? 'var(--brand-accent)' : '#94a3b8'}
                  strokeWidth={2}
                />
                <text
                  x={x}
                  y={y - 8}
                  textAnchor="middle"
                  className="fill-[var(--text-secondary)] text-[9px] font-bold tabular-nums"
                >
                  {pt.vdot}
                </text>
              </g>
            ))}
          </svg>
        )}
      </section>
    </div>
  );
}

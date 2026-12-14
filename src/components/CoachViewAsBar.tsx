import { ChevronLeft, ChevronRight, Eye, ShieldCheck } from 'lucide-react';
import type { Athlete, CoachingMode, TrainingBand } from '../types/domain';
import { getBandDisplayName, getBandPillProps } from '../lib/groupColors';

interface CoachViewAsBarProps {
  athletes: Athlete[];
  selectedAthlete: Athlete;
  activeVdot: number;
  badgeText?: string;
  trainingBands: TrainingBand[];
  coachingMode?: CoachingMode;
  onSelectAthlete: (athleteId: string) => void;
  onBackToCoach?: () => void;
}

export function sortAthletesForViewAs(athletes: Athlete[]): Athlete[] {
  const active = athletes.filter((a) => a.isActive);
  const pool = active.length > 0 ? active : athletes;
  return [...pool].sort((a, b) => {
    const lastCmp = a.lastName.localeCompare(b.lastName);
    if (lastCmp !== 0) return lastCmp;
    return a.firstName.localeCompare(b.firstName);
  });
}

export function CoachViewAsBar({
  athletes,
  selectedAthlete,
  activeVdot,
  badgeText,
  trainingBands,
  coachingMode = 'high_school',
  onSelectAthlete,
  onBackToCoach,
}: CoachViewAsBarProps) {
  if (athletes.length === 0) return null;

  const isAdult = coachingMode === 'adult';
  const curIdx = athletes.findIndex((a) => a.id === selectedAthlete.id);
  const resolvedIdx = curIdx >= 0 ? curIdx : 0;

  const handleStep = (delta: -1 | 1) => {
    if (athletes.length <= 1) return;
    const nextIdx = (resolvedIdx + delta + athletes.length) % athletes.length;
    onSelectAthlete(athletes[nextIdx].id);
  };

  const pill = getBandPillProps(selectedAthlete.trainingGroup, trainingBands);
  const groupLabel = getBandDisplayName(selectedAthlete.trainingGroup, trainingBands);

  return (
    <div className="print-hide rounded-2xl border border-[var(--brand-accent)]/40 bg-[var(--bg-card)] px-3 py-2 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-2.5 shadow-xs">
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
        <span
          title={isAdult ? 'View As Runner' : 'View As Athlete'}
          className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[var(--text-secondary)] shrink-0"
        >
          <Eye className="w-4 h-4 text-[var(--brand-accent)]" />
          <span className="hidden sm:inline">
            {isAdult ? 'View As Runner' : 'View As Athlete'}
          </span>
        </span>

        <div className="flex items-center gap-1 min-w-0 flex-1 max-w-sm">
          {athletes.length > 1 && (
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label="Previous athlete"
              className="p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}

          <select
            value={selectedAthlete.id}
            aria-label="View app as athlete"
            onChange={(e) => onSelectAthlete(e.target.value)}
            className="w-full min-w-[120px] sm:min-w-[160px] px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)] truncate"
          >
            {athletes.map((a) => {
              const bandName = getBandDisplayName(a.trainingGroup, trainingBands);
              const gradShort =
                !isAdult && a.gradYear ? ` • '${String(a.gradYear).slice(-2)}` : '';
              return (
                <option key={a.id} value={a.id}>
                  {a.displayName} ({bandName}
                  {gradShort})
                </option>
              );
            })}
          </select>

          {athletes.length > 1 && (
            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label="Next athlete"
              className="p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] shrink-0"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <span
          style={pill.style}
          className={`hidden sm:inline-flex text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${pill.className}`}
        >
          {groupLabel}
          {isAdult ? '' : ' Group'}
        </span>
        <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[var(--text-primary)] tabular-nums">
          {badgeText ?? `VDOT ${activeVdot}`}
        </span>
        {onBackToCoach && (
          <button
            type="button"
            onClick={onBackToCoach}
            className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold"
          >
            <ShieldCheck className="w-3 h-3 text-[var(--brand-accent)]" />
            Coach Hub
          </button>
        )}
      </div>
    </div>
  );
}

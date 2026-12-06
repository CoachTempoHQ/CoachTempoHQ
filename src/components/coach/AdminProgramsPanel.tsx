import { useEffect, useState } from 'react';
import { Building2, RefreshCw } from 'lucide-react';
import type { AdminProgramSummary } from '../../types/domain';
import { fetchAdminProgramSummaries } from '../../lib/sync';

export function AdminProgramsPanel() {
  const [programs, setPrograms] = useState<AdminProgramSummary[]>([]);
  const [loading, setLoading] = useState(false);

  const loadPrograms = async () => {
    setLoading(true);
    try {
      const list = await fetchAdminProgramSummaries();
      setPrograms(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPrograms();
  }, []);

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-[var(--brand-accent)]" />
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide">
              Platform Programs Overview (Admin)
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Isolated coaching workspaces across high schools and private coaches (counts only).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadPrograms()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[var(--brand-accent)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {programs.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">
          No cloud program summaries returned yet (requires the latest database migration).
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {programs.map((p) => (
            <div
              key={p.programId}
              className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] space-y-1 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm truncate">{p.teamName}</span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[10px] font-bold uppercase shrink-0">
                  {p.coachingMode === 'adult' ? 'Adult 1-on-1' : 'High School'}
                </span>
              </div>
              <p className="text-[var(--text-secondary)] tabular-nums">
                {p.coachCount} coach{p.coachCount === 1 ? '' : 'es'} • {p.athleteCount}{' '}
                {p.coachingMode === 'adult' ? 'runners' : 'athletes'} • {p.workoutCount} workouts
              </p>
              <p className="text-[10px] text-[var(--text-muted)] font-mono truncate">
                ID: {p.programId}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

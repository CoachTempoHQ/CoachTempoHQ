import { useMemo, useState } from 'react';
import { KeyRound, Plus, Search, Users } from 'lucide-react';
import type {
  Athlete,
  PostseasonGroup,
  RaceResult,
  TeamInviteCode,
  TrainingGroup,
} from '../../types/domain';
import { POSTSEASON_GROUPS, TRAINING_GROUPS } from '../../engine/schedule';
import { resolveAthleteVdot } from '../../engine/vdot';
import { getGroupPillClasses } from '../../lib/groupColors';

interface RosterManagerPanelProps {
  athletes: Athlete[];
  results: RaceResult[];
  inviteCodes: TeamInviteCode[];
  activeSeasonId: string | null;
  onUpdateAthlete: (athlete: Athlete) => void;
  onSaveInviteCode: (invite: TeamInviteCode) => void;
}

export function RosterManagerPanel({
  athletes,
  results,
  inviteCodes,
  activeSeasonId,
  onUpdateAthlete,
  onSaveInviteCode,
}: RosterManagerPanelProps) {
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newRole, setNewRole] = useState<'athlete' | 'coach'>('athlete');

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return athletes
      .filter((a) => (showInactive ? true : a.isActive))
      .filter((a) => !q || a.displayName.toLowerCase().includes(q))
      .map((athlete) => ({
        athlete,
        vdot: resolveAthleteVdot(athlete, results, activeSeasonId),
      }))
      .sort((a, b) => a.athlete.lastName.localeCompare(b.athlete.lastName));
  }, [athletes, results, activeSeasonId, search, showInactive]);

  const handleCreateCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCode.trim().toUpperCase();
    if (!cleaned) return;
    onSaveInviteCode({
      code: cleaned,
      targetRole: newRole,
      seasonId: activeSeasonId,
      maxUses: null,
      usesCount: 0,
      expiresAt: null,
      isActive: true,
    });
    setNewCode('');
  };

  return (
    <div className="space-y-4">
      {/* Team Invite Codes */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#C8A951]" />
          <h3 className="text-sm font-bold uppercase tracking-wide">
            Team Invite Codes ({inviteCodes.length})
          </h3>
        </div>

        <form onSubmit={handleCreateCode} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            placeholder="New code (e.g. IRISH-XC-27)"
            className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-mono uppercase"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as 'athlete' | 'coach')}
            className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
          >
            <option value="athlete">Athlete Code</option>
            <option value="coach">Coach Code</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#0B1D3A] text-white text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5 text-[#C8A951]" /> Create Code
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {inviteCodes.map((ic) => (
            <button
              key={ic.code}
              type="button"
              onClick={() => onSaveInviteCode({ ...ic, isActive: !ic.isActive })}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                ic.isActive
                  ? 'bg-[var(--emerald-soft)] border-[var(--emerald)]/40 text-[var(--emerald)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)] line-through'
              }`}
            >
              <span className="font-mono font-bold">{ic.code}</span>
              <span>({ic.targetRole})</span>
              <span className="tabular-nums opacity-80">uses: {ic.usesCount}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Roster Group & Override Editor */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#C8A951]" />
            <h3 className="text-sm font-bold uppercase tracking-wide">
              Roster Manager ({rows.length})
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search athlete..."
                className="pl-8 pr-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
              />
            </div>

            <label className="text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
              />
              Show Inactive
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                <th className="py-2 pr-2">Athlete</th>
                <th className="py-2 pr-2">Group</th>
                <th className="py-2 pr-2">Postseason</th>
                <th className="py-2 pr-2">Manual VDOT</th>
                <th className="py-2 pr-2">Active VDOT</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rows.map(({ athlete, vdot }) => (
                <tr key={athlete.id}>
                  <td className="py-2 pr-2 font-semibold whitespace-nowrap">
                    {athlete.displayName}
                  </td>
                  <td className="py-2 pr-2">
                    <select
                      value={athlete.trainingGroup}
                      onChange={(e) =>
                        onUpdateAthlete({
                          ...athlete,
                          trainingGroup: e.target.value as TrainingGroup,
                        })
                      }
                      className={`px-2 py-1 rounded-lg border font-bold ${getGroupPillClasses(
                        athlete.trainingGroup
                      )}`}
                    >
                      {TRAINING_GROUPS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pr-2">
                    <select
                      value={athlete.postseasonGroup ?? ''}
                      onChange={(e) =>
                        onUpdateAthlete({
                          ...athlete,
                          postseasonGroup: (e.target.value || null) as PostseasonGroup | null,
                        })
                      }
                      className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                    >
                      <option value="">—</option>
                      {POSTSEASON_GROUPS.map((pg) => (
                        <option key={pg} value={pg}>
                          {pg}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      type="number"
                      min={30}
                      max={85}
                      value={athlete.manualVdot ?? ''}
                      onChange={(e) =>
                        onUpdateAthlete({
                          ...athlete,
                          manualVdot: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      placeholder="Auto"
                      className="w-16 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] tabular-nums"
                    />
                  </td>
                  <td className="py-2 pr-2 font-bold tabular-nums">{vdot.activeVdot}</td>
                  <td className="py-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAthlete({ ...athlete, isActive: !athlete.isActive })
                      }
                      className={`px-2.5 py-1 rounded-full font-semibold ${
                        athlete.isActive
                          ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                      }`}
                    >
                      {athlete.isActive ? 'Active' : 'Inactive'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

import { Fragment, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  KeyRound,
  Layers,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import type {
  Athlete,
  PostseasonGroup,
  RaceResult,
  TeamInviteCode,
  TrainingGroup,
} from '../../types/domain';
import { POSTSEASON_GROUPS, TRAINING_GROUPS } from '../../engine/schedule';
import { resolveAthleteVdot } from '../../engine/vdot';
import {
  computeGroupCounts,
  defaultSortDirForKey,
  filterAndSortRosterRows,
  groupRosterRowsByColor,
  type RosterRow,
  type RosterSortKey,
  type SortDir,
} from '../../engine/roster';
import {
  getGroupAccentBorder,
  getGroupPillClasses,
  getGroupToggleClasses,
} from '../../lib/groupColors';

interface RosterManagerPanelProps {
  athletes: Athlete[];
  results: RaceResult[];
  inviteCodes: TeamInviteCode[];
  activeSeasonId: string | null;
  onUpdateAthlete: (athlete: Athlete) => void;
  onSaveInviteCode: (invite: TeamInviteCode) => void;
}

const SORTABLE_COLUMNS: { key: RosterSortKey; label: string }[] = [
  { key: 'name', label: 'Athlete' },
  { key: 'group', label: 'Group' },
  { key: 'postseason', label: 'Postseason' },
  { key: 'manualVdot', label: 'Manual VDOT' },
  { key: 'activeVdot', label: 'Active VDOT' },
  { key: 'status', label: 'Status' },
];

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
  const [groupFilter, setGroupFilter] = useState<'ALL' | TrainingGroup>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [postseasonFilter, setPostseasonFilter] = useState<'ALL' | PostseasonGroup | 'NONE'>('ALL');
  const [sliceByGroup, setSliceByGroup] = useState(false);
  const [sortKey, setSortKey] = useState<RosterSortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const [newCode, setNewCode] = useState('');
  const [newRole, setNewRole] = useState<'athlete' | 'coach'>('athlete');

  const baseRows: RosterRow[] = useMemo(
    () =>
      athletes.map((athlete) => ({
        athlete,
        vdot: resolveAthleteVdot(athlete, results, activeSeasonId),
      })),
    [athletes, results, activeSeasonId]
  );

  const groupCounts = useMemo(
    () =>
      computeGroupCounts(baseRows, {
        search,
        genderFilter,
        postseasonFilter,
        showInactive,
      }),
    [baseRows, search, genderFilter, postseasonFilter, showInactive]
  );

  const rows = useMemo(
    () =>
      filterAndSortRosterRows(
        baseRows,
        {
          search,
          groupFilter,
          genderFilter,
          postseasonFilter,
          showInactive,
        },
        sortKey,
        sortDir
      ),
    [baseRows, search, groupFilter, genderFilter, postseasonFilter, showInactive, sortKey, sortDir]
  );

  const groupSlices = useMemo(
    () => (sliceByGroup && groupFilter === 'ALL' ? groupRosterRowsByColor(rows) : null),
    [sliceByGroup, groupFilter, rows]
  );

  const handleSortClick = (key: RosterSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(defaultSortDirForKey(key));
    }
  };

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

  const renderRow = ({ athlete, vdot }: RosterRow) => {
    const gradShort = athlete.gradYear ? `'${String(athlete.gradYear).slice(-2)}` : null;
    const metaParts = [athlete.gender !== 'X' ? athlete.gender : null, gradShort].filter(Boolean);

    return (
      <tr key={athlete.id} className="hover:bg-[var(--bg-surface)]/40 transition-colors">
        <td className="py-2 pr-2 whitespace-nowrap">
          <span className="font-semibold text-[var(--text-primary)]">{athlete.displayName}</span>
          {metaParts.length > 0 && (
            <span className="ml-1.5 text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
              {metaParts.join(' • ')}
            </span>
          )}
        </td>

        <td className="py-2 pr-2">
          <select
            value={athlete.trainingGroup}
            aria-label={`${athlete.displayName} training group`}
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
            aria-label={`${athlete.displayName} postseason group`}
            onChange={(e) =>
              onUpdateAthlete({
                ...athlete,
                postseasonGroup: (e.target.value || null) as PostseasonGroup | null,
              })
            }
            className={`px-2 py-1 rounded-lg border font-semibold ${
              athlete.postseasonGroup
                ? getGroupPillClasses(athlete.postseasonGroup)
                : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
            }`}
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
            aria-label={`${athlete.displayName} manual VDOT`}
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
            onClick={() => onUpdateAthlete({ ...athlete, isActive: !athlete.isActive })}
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
    );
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

          <div className="flex flex-wrap items-center gap-2">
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

            <select
              value={genderFilter}
              aria-label="Filter roster by gender"
              onChange={(e) => setGenderFilter(e.target.value as 'ALL' | 'F' | 'M')}
              className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">All Genders</option>
              <option value="F">Girls</option>
              <option value="M">Boys</option>
            </select>

            <select
              value={postseasonFilter}
              aria-label="Filter roster by postseason tier"
              onChange={(e) =>
                setPostseasonFilter(e.target.value as 'ALL' | PostseasonGroup | 'NONE')
              }
              className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="ALL">All Tiers</option>
              {POSTSEASON_GROUPS.map((pg) => (
                <option key={pg} value={pg}>
                  {pg}
                </option>
              ))}
              <option value="NONE">Unassigned</option>
            </select>

            <label className="text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
              />
              Inactive
            </label>
          </div>
        </div>

        {/* Group Filter Pills + Split-by-Group Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => setGroupFilter('ALL')}
              className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                groupFilter === 'ALL'
                  ? 'bg-[#0B1D3A] text-white border-[#0B1D3A]'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              All ({groupCounts.ALL})
            </button>

            {TRAINING_GROUPS.map((grp) => (
              <button
                key={grp}
                type="button"
                onClick={() => setGroupFilter(grp)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold border transition tabular-nums ${getGroupToggleClasses(
                  grp,
                  groupFilter === grp
                )}`}
              >
                {grp} ({groupCounts[grp]})
              </button>
            ))}
          </div>

          {groupFilter === 'ALL' && (
            <button
              type="button"
              onClick={() => setSliceByGroup((v) => !v)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold border transition ${
                sliceByGroup
                  ? 'bg-[#0B1D3A] text-[#C8A951] border-[#0B1D3A]'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[#C8A951]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Split by Group
            </button>
          )}
        </div>

        {/* Sortable Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                {SORTABLE_COLUMNS.map((col, idx) => {
                  const isActive = sortKey === col.key;
                  const ariaSort = isActive
                    ? sortDir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none';
                  return (
                    <th
                      key={col.key}
                      aria-sort={ariaSort}
                      className={`py-2 ${idx < SORTABLE_COLUMNS.length - 1 ? 'pr-2' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSortClick(col.key)}
                        className={`inline-flex items-center gap-1 font-bold uppercase tracking-wide hover:text-[var(--text-primary)] transition ${
                          isActive ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        <span>{col.label}</span>
                        {isActive ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-[#C8A951]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#C8A951]" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-45" />
                        )}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-xs text-[var(--text-muted)]">
                    No athletes match the selected filters.
                  </td>
                </tr>
              ) : groupSlices ? (
                groupSlices.map((slice) => (
                  <Fragment key={slice.group}>
                    <tr className={`${getGroupAccentBorder(slice.group)} bg-[var(--bg-surface)]/75`}>
                      <td colSpan={6} className="py-2 px-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-extrabold ${getGroupPillClasses(
                                slice.group
                              )}`}
                            >
                              {slice.group} Group
                            </span>
                            <span className="text-[11px] font-bold text-[var(--text-secondary)] tabular-nums">
                              {slice.rows.length} {slice.rows.length === 1 ? 'athlete' : 'athletes'}
                            </span>
                          </div>
                          <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
                            Avg VDOT {slice.avgVdot}
                          </span>
                        </div>
                      </td>
                    </tr>
                    {slice.rows.map(renderRow)}
                  </Fragment>
                ))
              ) : (
                rows.map(renderRow)
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

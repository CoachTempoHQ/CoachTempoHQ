import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Layers,
  Mail,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import type {
  Athlete,
  CoachingMode,
  PostseasonGroup,
  RaceResult,
  TeamInviteCode,
  TrainingBand,
  TrainingGroup,
} from '../../types/domain';
import { POSTSEASON_GROUPS } from '../../engine/schedule';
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
  getBandAccentBorderProps,
  getBandDisplayName,
  getBandPillProps,
  getBandToggleProps,
} from '../../lib/groupColors';
import {
  buildInviteEmailDraft,
  buildInviteUrl,
  generatePersonalInviteCode,
} from '../../lib/invites';
import { DEFAULT_TRAINING_BANDS } from '../../lib/teamSettings';

interface RosterManagerPanelProps {
  athletes: Athlete[];
  results: RaceResult[];
  inviteCodes: TeamInviteCode[];
  activeSeasonId: string | null;
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  teamName?: string;
  isAdmin?: boolean;
  onUpdateAthlete: (athlete: Athlete) => void;
  onAddAthlete?: (athlete: Athlete) => void;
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

function ManualVdotInput({
  value,
  label,
  onCommit,
}: {
  value: number | null;
  label: string;
  onCommit: (next: number | null) => void;
}) {
  const [draft, setDraft] = useState<string>(() => (value != null ? String(value) : ''));

  useEffect(() => {
    setDraft(value != null ? String(value) : '');
  }, [value]);

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (trimmed === '') {
      if (value !== null) onCommit(null);
      return;
    }
    const parsed = Math.round(Number(trimmed));
    if (Number.isFinite(parsed) && parsed >= 30 && parsed <= 85) {
      setDraft(String(parsed));
      if (parsed !== value) onCommit(parsed);
    } else {
      setDraft(value != null ? String(value) : '');
    }
  };

  return (
    <input
      type="number"
      min={30}
      max={85}
      value={draft}
      aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commitDraft}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value != null ? String(value) : '');
          e.currentTarget.blur();
        }
      }}
      placeholder="Auto"
      className="w-16 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] tabular-nums"
    />
  );
}

export function RosterManagerPanel({
  athletes,
  results,
  inviteCodes,
  activeSeasonId,
  trainingBands = DEFAULT_TRAINING_BANDS,
  coachingMode = 'high_school',
  teamName = 'Distance Hub',
  isAdmin = false,
  onUpdateAthlete,
  onAddAthlete,
  onSaveInviteCode,
}: RosterManagerPanelProps) {
  const isAdult = coachingMode === 'adult';
  const bandIds = useMemo(() => trainingBands.map((b) => b.id), [trainingBands]);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [groupFilter, setGroupFilter] = useState<'ALL' | TrainingGroup>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'F' | 'M'>('ALL');
  const [postseasonFilter, setPostseasonFilter] = useState<'ALL' | PostseasonGroup | 'NONE'>('ALL');
  const [sliceByGroup, setSliceByGroup] = useState(false);
  const [sortKey, setSortKey] = useState<RosterSortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const [newCode, setNewCode] = useState('');
  const [newRole, setNewRole] = useState<'athlete' | 'coach' | 'program_owner'>('athlete');
  const [newTargetAthleteId, setNewTargetAthleteId] = useState<string>('');
  const [showAddAthlete, setShowAddAthlete] = useState(false);
  const [newFirst, setNewFirst] = useState('');
  const [newLast, setNewLast] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newGender, setNewGender] = useState<'F' | 'M' | 'X'>('F');
  const [newGradYear, setNewGradYear] = useState('');
  const [newBandId, setNewBandId] = useState<string>(() => trainingBands[0]?.id ?? 'Blue');
  const [newManualVdot, setNewManualVdot] = useState('');
  const [inviteModal, setInviteModal] = useState<{
    code: string;
    targetRole: 'athlete' | 'coach' | 'program_owner';
    recipientName: string;
    recipientEmail: string;
    isPersonal: boolean;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const visibleColumns = useMemo(
    () =>
      SORTABLE_COLUMNS.filter((c) => !(isAdult && c.key === 'postseason')).map((c) =>
        isAdult && c.key === 'group' ? { ...c, label: 'Cohort' } : c
      ),
    [isAdult]
  );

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
      computeGroupCounts(
        baseRows,
        {
          search,
          genderFilter,
          postseasonFilter,
          showInactive,
        },
        bandIds
      ),
    [baseRows, search, genderFilter, postseasonFilter, showInactive, bandIds]
  );

  const resolvedGroupFilter = useMemo(() => {
    if (groupFilter === 'ALL') return 'ALL';
    return bandIds.includes(groupFilter) ? groupFilter : 'ALL';
  }, [bandIds, groupFilter]);

  const rows = useMemo(
    () =>
      filterAndSortRosterRows(
        baseRows,
        {
          search,
          groupFilter: resolvedGroupFilter,
          genderFilter,
          postseasonFilter,
          showInactive,
        },
        sortKey,
        sortDir,
        bandIds
      ),
    [
      baseRows,
      search,
      resolvedGroupFilter,
      genderFilter,
      postseasonFilter,
      showInactive,
      sortKey,
      sortDir,
      bandIds,
    ]
  );

  const groupSlices = useMemo(
    () =>
      sliceByGroup && resolvedGroupFilter === 'ALL'
        ? groupRosterRowsByColor(rows, bandIds)
        : null,
    [sliceByGroup, resolvedGroupFilter, rows, bandIds]
  );

  const handleSortClick = (key: RosterSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(defaultSortDirForKey(key));
    }
  };

  const athleteNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of athletes) map.set(a.id, a.displayName);
    return map;
  }, [athletes]);

  const handleCopyInviteLink = async (code: string, key = code) => {
    const url = buildInviteUrl(code);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      window.prompt('Copy Invite Link:', url);
    }
  };

  const openAthleteEmailInvite = (athlete: Athlete) => {
    const existingPersonal = inviteCodes.find(
      (c) =>
        c.isActive &&
        c.targetRole === 'athlete' &&
        c.targetAthleteId === athlete.id &&
        (c.maxUses == null || c.usesCount < c.maxUses)
    );
    let code = existingPersonal?.code ?? '';
    if (!code) {
      code = generatePersonalInviteCode(
        athlete,
        inviteCodes.map((c) => c.code)
      );
      onSaveInviteCode({
        code,
        targetRole: 'athlete',
        targetAthleteId: athlete.id,
        seasonId: activeSeasonId,
        maxUses: 1,
        usesCount: 0,
        expiresAt: null,
        isActive: true,
      });
    }
    setInviteModal({
      code,
      targetRole: 'athlete',
      recipientName: athlete.displayName,
      recipientEmail: athlete.email ?? '',
      isPersonal: true,
    });
  };

  const openCodeEmailInvite = (ic: TeamInviteCode) => {
    const linkedAthlete = ic.targetAthleteId
      ? athletes.find((a) => a.id === ic.targetAthleteId)
      : undefined;
    setInviteModal({
      code: ic.code,
      targetRole: ic.targetRole,
      recipientName: linkedAthlete?.displayName ?? '',
      recipientEmail: linkedAthlete?.email ?? '',
      isPersonal: Boolean(ic.targetAthleteId),
    });
  };

  const handleQuickTeamEmailInvite = () => {
    const activeAthleteCode =
      inviteCodes.find((c) => c.isActive && c.targetRole === 'athlete' && !c.targetAthleteId) ??
      inviteCodes.find((c) => c.isActive && c.targetRole === 'athlete');
    if (activeAthleteCode) {
      openCodeEmailInvite(activeAthleteCode);
      return;
    }

    const prefixRaw = teamName.replace(/[^a-zA-Z]/g, '').toUpperCase();
    const prefix = prefixRaw.length >= 2 ? prefixRaw.slice(0, 5) : 'TEAM';
    const existingSet = new Set(inviteCodes.map((c) => c.code.toUpperCase()));
    let generated = `${prefix}-JOIN-26`;
    let n = 2;
    while (existingSet.has(generated)) {
      generated = `${prefix}-JOIN-${n}`;
      n++;
    }
    const created: TeamInviteCode = {
      code: generated,
      targetRole: 'athlete',
      targetAthleteId: null,
      seasonId: activeSeasonId,
      maxUses: null,
      usesCount: 0,
      expiresAt: null,
      isActive: true,
    };
    onSaveInviteCode(created);
    openCodeEmailInvite(created);
  };

  const handleCreateCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCode.trim().toUpperCase();
    if (!cleaned) return;
    const assignedAthleteId = newRole === 'athlete' && newTargetAthleteId ? newTargetAthleteId : null;
    onSaveInviteCode({
      code: cleaned,
      targetRole: newRole,
      targetAthleteId: assignedAthleteId,
      seasonId: newRole === 'program_owner' ? null : activeSeasonId,
      maxUses: assignedAthleteId ? 1 : null,
      usesCount: 0,
      expiresAt: null,
      isActive: true,
    });
    setNewCode('');
    setNewTargetAthleteId('');
  };

  const handleCreateAthlete = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddAthlete) return;
    const firstName = newFirst.trim();
    const lastName = newLast.trim();
    if (!firstName || !lastName) return;
    const resolvedBand = bandIds.includes(newBandId) ? newBandId : bandIds[0] ?? 'Blue';
    const parsedVdot = newManualVdot.trim() ? Math.round(Number(newManualVdot)) : null;
    const validVdot =
      parsedVdot != null && Number.isFinite(parsedVdot) && parsedVdot >= 30 && parsedVdot <= 85
        ? parsedVdot
        : null;
    const parsedGrad = !isAdult && newGradYear.trim() ? Math.round(Number(newGradYear)) : null;
    const validGrad = parsedGrad != null && Number.isFinite(parsedGrad) ? parsedGrad : null;
    const cleanEmail = newEmail.trim().toLowerCase();

    onAddAthlete({
      id: `ATH-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      firstName,
      lastName,
      displayName: `${firstName} ${lastName}`,
      aliases: [],
      gradYear: validGrad,
      gender: newGender,
      trainingGroup: resolvedBand,
      postseasonGroup: null,
      manualVdot: validVdot,
      isActive: true,
      ...(cleanEmail ? { email: cleanEmail } : {}),
    });
    setNewFirst('');
    setNewLast('');
    setNewEmail('');
    setNewGradYear('');
    setNewManualVdot('');
    setShowAddAthlete(false);
  };

  const renderRow = ({ athlete, vdot }: RosterRow) => {
    const gradShort = !isAdult && athlete.gradYear ? `'${String(athlete.gradYear).slice(-2)}` : null;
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
          {(() => {
            const pill = getBandPillProps(athlete.trainingGroup, trainingBands);
            const hasKnownBand = bandIds.includes(athlete.trainingGroup);
            return (
              <select
                value={athlete.trainingGroup}
                aria-label={`${athlete.displayName} training group`}
                onChange={(e) =>
                  onUpdateAthlete({
                    ...athlete,
                    trainingGroup: e.target.value as TrainingGroup,
                  })
                }
                style={pill.style}
                className={`px-2 py-1 rounded-lg border font-bold ${pill.className}`}
              >
                {!hasKnownBand && (
                  <option value={athlete.trainingGroup}>{athlete.trainingGroup}</option>
                )}
                {trainingBands.map((band) => (
                  <option key={band.id} value={band.id}>
                    {band.name}
                  </option>
                ))}
              </select>
            );
          })()}
        </td>

        {!isAdult && (
        <td className="py-2 pr-2">
          {(() => {
            const postPill = athlete.postseasonGroup
              ? getBandPillProps(athlete.postseasonGroup, trainingBands)
              : null;
            return (
              <select
                value={athlete.postseasonGroup ?? ''}
                aria-label={`${athlete.displayName} postseason group`}
                onChange={(e) =>
                  onUpdateAthlete({
                    ...athlete,
                    postseasonGroup: (e.target.value || null) as PostseasonGroup | null,
                  })
                }
                style={postPill?.style}
                className={`px-2 py-1 rounded-lg border font-semibold ${
                  postPill
                    ? postPill.className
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
            );
          })()}
        </td>
        )}

        <td className="py-2 pr-2">
          <ManualVdotInput
            value={athlete.manualVdot}
            label={`${athlete.displayName} manual VDOT`}
            onCommit={(v) =>
              onUpdateAthlete({
                ...athlete,
                manualVdot: v,
              })
            }
          />
        </td>

        <td className="py-2 pr-2 font-bold tabular-nums">{vdot.activeVdot}</td>

        <td className="py-2">
          <div className="flex items-center gap-1.5">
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
            {athlete.isActive && (
              <button
                type="button"
                onClick={() => openAthleteEmailInvite(athlete)}
                title={`Invite ${athlete.displayName} via email with a pre-built link`}
                aria-label={`Invite ${athlete.displayName} via email`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold text-[var(--text-primary)] transition"
              >
                <Mail className="w-3 h-3 text-[var(--brand-accent)]" />
                Invite
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-4">
      {/* Team Invite Codes */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[var(--brand-accent)]" />
            <h3 className="text-sm font-bold uppercase tracking-wide">
              Team Invite Codes ({inviteCodes.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={handleQuickTeamEmailInvite}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold text-[var(--text-primary)] transition"
          >
            <Mail className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            Invite via Email
          </button>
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
            onChange={(e) =>
              setNewRole(e.target.value as 'athlete' | 'coach' | 'program_owner')
            }
            className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
          >
            <option value="athlete">{isAdult ? 'Runner Invite Code' : 'Athlete Code'}</option>
            <option value="coach">Assistant Coach Code (This Workspace)</option>
            {isAdmin && (
              <option value="program_owner">New External Coach Workspace (Admin)</option>
            )}
          </select>
          {newRole === 'athlete' && athletes.length > 0 && (
            <select
              value={newTargetAthleteId}
              aria-label="Assign invite code to specific runner"
              onChange={(e) => setNewTargetAthleteId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="">
                {isAdult ? 'Assign to specific runner (recommended)' : 'Any roster athlete'}
              </option>
              {athletes
                .filter((a) => a.isActive)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    1-to-1: {a.displayName}
                  </option>
                ))}
            </select>
          )}
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> Create Code
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {inviteCodes.map((ic) => (
            <div
              key={ic.code}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                ic.isActive
                  ? 'bg-[var(--emerald-soft)] border-[var(--emerald)]/40 text-[var(--emerald)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSaveInviteCode({ ...ic, isActive: !ic.isActive })}
                title={ic.isActive ? 'Click to deactivate code' : 'Click to reactivate code'}
                className={`inline-flex items-center gap-1.5 ${
                  ic.isActive ? '' : 'line-through'
                }`}
              >
                <span className="font-mono font-bold">{ic.code}</span>
                <span>({ic.targetRole})</span>
                {ic.targetAthleteId && (
                  <span className="px-1.5 py-0.5 rounded bg-white/40 dark:bg-black/20 text-[10px]">
                    {athleteNameById.get(ic.targetAthleteId) ?? ic.targetAthleteId}
                  </span>
                )}
                <span className="tabular-nums opacity-80">uses: {ic.usesCount}</span>
              </button>
              {ic.isActive && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopyInviteLink(ic.code)}
                    title={`Copy pre-built link for ${ic.code}`}
                    aria-label={`Copy invite link for ${ic.code}`}
                    className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 transition"
                  >
                    {copiedKey === ic.code ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openCodeEmailInvite(ic)}
                    title={`Send ${ic.code} via email`}
                    aria-label={`Invite via email with ${ic.code}`}
                    className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 transition"
                  >
                    <Mail className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Roster Group & Override Editor */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[var(--brand-accent)]" />
            <h3 className="text-sm font-bold uppercase tracking-wide">
              {isAdult ? 'Client Roster' : 'Roster Manager'} ({rows.length})
            </h3>
            {onAddAthlete && (
              <button
                type="button"
                onClick={() => setShowAddAthlete((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                {isAdult ? 'Add Runner' : 'Add Athlete'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isAdult ? 'Search runner...' : 'Search athlete...'}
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
              <option value="F">{isAdult ? 'Women' : 'Girls'}</option>
              <option value="M">{isAdult ? 'Men' : 'Boys'}</option>
            </select>

            {!isAdult && (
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
            )}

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

        {showAddAthlete && onAddAthlete && (
          <form
            onSubmit={handleCreateAthlete}
            className="rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--bg-input)] p-3 grid grid-cols-2 sm:grid-cols-7 gap-2 items-end"
          >
            <input
              type="text"
              required
              value={newFirst}
              onChange={(e) => setNewFirst(e.target.value)}
              placeholder="First name"
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            <input
              type="text"
              required
              value={newLast}
              onChange={(e) => setNewLast(e.target.value)}
              placeholder="Last name"
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email (auto-link, opt)"
              className="col-span-2 sm:col-span-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            <select
              value={newGender}
              onChange={(e) => setNewGender(e.target.value as 'F' | 'M' | 'X')}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
            >
              <option value="F">{isAdult ? 'Woman' : 'Girl'}</option>
              <option value="M">{isAdult ? 'Man' : 'Boy'}</option>
              <option value="X">Other</option>
            </select>
            <select
              value={bandIds.includes(newBandId) ? newBandId : bandIds[0] ?? 'Blue'}
              onChange={(e) => setNewBandId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
            >
              {trainingBands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {!isAdult ? (
              <input
                type="number"
                min={2025}
                max={2038}
                value={newGradYear}
                onChange={(e) => setNewGradYear(e.target.value)}
                placeholder="Grad Yr"
                className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs tabular-nums"
              />
            ) : (
              <input
                type="number"
                min={30}
                max={85}
                value={newManualVdot}
                onChange={(e) => setNewManualVdot(e.target.value)}
                placeholder="VDOT (opt)"
                className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs tabular-nums"
              />
            )}
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
            >
              Save
            </button>
          </form>
        )}

        {/* Group Filter Pills + Split-by-Group Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => setGroupFilter('ALL')}
              className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                resolvedGroupFilter === 'ALL'
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              All ({groupCounts.ALL})
            </button>

            {trainingBands.map((band) => {
              const toggle = getBandToggleProps(
                band.id,
                resolvedGroupFilter === band.id,
                trainingBands
              );
              return (
                <button
                  key={band.id}
                  type="button"
                  onClick={() => setGroupFilter(band.id)}
                  style={toggle.style}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold border transition tabular-nums ${toggle.className}`}
                >
                  {band.name} ({groupCounts[band.id] ?? 0})
                </button>
              );
            })}
          </div>

          {resolvedGroupFilter === 'ALL' && (
            <button
              type="button"
              onClick={() => setSliceByGroup((v) => !v)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold border transition ${
                sliceByGroup
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-accent)] border-[var(--brand-primary)]'
                  : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {isAdult ? 'Split by Cohort' : 'Split by Group'}
            </button>
          )}
        </div>

        {/* Sortable Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                {visibleColumns.map((col, idx) => {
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
                      className={`py-2 ${idx < visibleColumns.length - 1 ? 'pr-2' : ''}`}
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
                            <ArrowUp className="w-3 h-3 text-[var(--brand-accent)]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[var(--brand-accent)]" />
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
                  <td colSpan={visibleColumns.length} className="py-6 text-center text-xs text-[var(--text-muted)]">
                    No athletes match the selected filters.
                  </td>
                </tr>
              ) : groupSlices ? (
                groupSlices.map((slice) => {
                  const borderProps = getBandAccentBorderProps(slice.group, trainingBands);
                  const pillProps = getBandPillProps(slice.group, trainingBands);
                  return (
                  <Fragment key={slice.group}>
                    <tr
                      style={borderProps.style}
                      className={`${borderProps.className} bg-[var(--bg-surface)]/75`}
                    >
                      <td colSpan={visibleColumns.length} className="py-2 px-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              style={pillProps.style}
                              className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-extrabold ${pillProps.className}`}
                            >
                              {getBandDisplayName(slice.group, trainingBands)}{isAdult ? '' : ' Group'}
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
                  );
                })
              ) : (
                rows.map(renderRow)
              )}
            </tbody>
          </table>
        </div>
      </section>

      {inviteModal && (() => {
        const inviteUrl = buildInviteUrl(inviteModal.code);
        const draft = buildInviteEmailDraft({
          code: inviteModal.code,
          inviteUrl,
          teamName,
          recipientEmail: inviteModal.recipientEmail,
          recipientName: inviteModal.recipientName,
          targetRole: inviteModal.targetRole,
          coachingMode,
        });
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-email-modal-title"
          >
            <div className="w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3.5 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[var(--brand-accent)]" />
                  <h4 id="invite-email-modal-title" className="text-sm font-bold">
                    Invite via Email
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setInviteModal(null)}
                  aria-label="Close invite dialog"
                  className="p-1 rounded-lg hover:bg-white/15"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 font-mono font-bold text-[var(--text-primary)]">
                    {inviteModal.code}
                  </span>
                  <span className="text-[var(--text-secondary)] font-semibold">
                    {inviteModal.targetRole === 'coach'
                      ? 'Assistant Coach Invite'
                      : inviteModal.isPersonal
                        ? '1-to-1 Personal Invite Link'
                        : 'Team Invite Link'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
                      Recipient Email
                    </label>
                    <input
                      type="email"
                      value={inviteModal.recipientEmail}
                      onChange={(e) =>
                        setInviteModal((cur) =>
                          cur ? { ...cur, recipientEmail: e.target.value } : null
                        )
                      }
                      placeholder="runner@example.com"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
                      First / Display Name (optional)
                    </label>
                    <input
                      type="text"
                      value={inviteModal.recipientName}
                      onChange={(e) =>
                        setInviteModal((cur) =>
                          cur ? { ...cur, recipientName: e.target.value } : null
                        )
                      }
                      placeholder="Alex"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Pre-Built Invite Link
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={inviteUrl}
                      aria-label="Pre-built invite link"
                      className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-mono text-[var(--text-secondary)]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyInviteLink(inviteModal.code, 'modal')}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold shrink-0"
                    >
                      {copiedKey === 'modal' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[var(--emerald)]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-1 text-xs">
                  <p className="font-bold text-[var(--text-primary)]">{draft.subject}</p>
                  <p className="whitespace-pre-line text-[var(--text-secondary)] leading-relaxed">
                    {draft.body}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={draft.mailtoHref}
                    className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold hover:opacity-95 transition"
                  >
                    <Mail className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Open Email Draft
                  </a>
                  <a
                    href={draft.gmailHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold text-[var(--text-primary)] transition"
                  >
                    Compose in Gmail
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

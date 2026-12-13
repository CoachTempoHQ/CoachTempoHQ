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
  Minus,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AthletePaceOverridesModal } from './AthletePaceOverridesModal';
import { RosterImportModal } from './RosterImportModal';
import { TrainingBandOptions } from '../TrainingBandOptions';
import type {
  Athlete,
  AthletePaceOverrides,
  Coach,
  CoachingMode,
  DisciplineId,
  PostseasonGroup,
  ProgramMemberProfile,
  RaceResult,
  RosterJoinRequest,
  TeamInviteCode,
  TrainingBand,
  TrainingGroup,
  VdotEntry,
} from '../../types/domain';
import { pickDefaultBandForJoinRequest } from '../../lib/joinRequests';
import { POSTSEASON_GROUPS } from '../../engine/schedule';
import { VDOT_TABLE } from '../../data/vdotTable';
import {
  applyAthletePaceOverrides,
  countActivePaceOverrides,
  formatSeconds,
  getVdotEntry,
  resolveAthleteVdot,
} from '../../engine/vdot';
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
  buildBulkInviteEmailDraft,
  buildInviteEmailDraft,
  buildInviteUrl,
  generatePersonalInviteCode,
  getUnregisteredAthletes,
} from '../../lib/invites';
import { DEFAULT_TRAINING_BANDS } from '../../lib/teamSettings';
import { PLATFORM_NAME } from '../../lib/platform';
import {
  ALL_DISCIPLINES,
  getAthleteDisciplines,
  getBandDiscipline,
  groupBandsByDiscipline,
} from '../../lib/disciplines';

interface RosterManagerPanelProps {
  athletes: Athlete[];
  coaches?: Coach[];
  memberProfiles?: ProgramMemberProfile[];
  currentUserId?: string | null;
  results: RaceResult[];
  vdotTable?: VdotEntry[];
  inviteCodes: TeamInviteCode[];
  activeSeasonId: string | null;
  trainingBands?: TrainingBand[];
  enabledDisciplines?: DisciplineId[];
  coachingMode?: CoachingMode;
  teamLevel?: 'high_school' | 'collegiate' | 'club';
  teamName?: string;
  isAdmin?: boolean;
  athleteLimit?: number | null;
  isBillingReadOnly?: boolean;
  onUpdateAthlete: (athlete: Athlete) => void;
  onAddAthlete?: (athlete: Athlete) => void;
  onImportAthletes?: (payload: { created: Athlete[]; updated: Athlete[] }) => void;
  onDeleteAthlete?: (athlete: Athlete) => void;
  onSaveCoach?: (coach: Coach) => void;
  onPromoteAthleteToCoach?: (
    athlete: Athlete,
    roleTitle: string,
    email: string
  ) => Promise<void> | void;
  onDemoteCoachToAthlete?: (coach: Coach) => Promise<void> | void;
  onSaveInviteCode: (invite: TeamInviteCode) => void;
  joinRequests?: RosterJoinRequest[];
  onApproveJoinRequest?: (
    req: RosterJoinRequest,
    opts: {
      trainingGroup: string;
      disciplines?: DisciplineId[];
      manualVdot?: number | null;
      linkExistingAthleteId?: string | null;
    }
  ) => Promise<void> | void;
  onRejectJoinRequest?: (req: RosterJoinRequest) => Promise<void> | void;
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
  activeVdot,
  vdotTable,
  customPaceOverrides,
  label,
  onCommit,
}: {
  value: number | null;
  activeVdot: number;
  vdotTable: VdotEntry[];
  customPaceOverrides?: AthletePaceOverrides | null;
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

  const stepValue = (delta: number) => {
    const base =
      draft.trim() !== '' && Number.isFinite(Number(draft))
        ? Math.round(Number(draft))
        : Math.round(activeVdot);
    const next = Math.max(30, Math.min(85, base + delta));
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  const previewVdotNum =
    draft.trim() !== '' && Number.isFinite(Number(draft))
      ? Math.max(30, Math.min(85, Math.round(Number(draft))))
      : activeVdot;
  const previewEntry = applyAthletePaceOverrides(
    getVdotEntry(previewVdotNum, vdotTable),
    customPaceOverrides
  );
  const hasInlineCustom =
    previewEntry.overriddenZones?.includes('Easy') ||
    previewEntry.overriddenZones?.includes('Tempo_30');

  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => stepValue(-1)}
          title="Decrease VDOT by 1"
          aria-label={`Decrease ${label}`}
          className="p-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[var(--text-secondary)]"
        >
          <Minus className="w-3 h-3" />
        </button>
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
          className="w-14 px-1.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center tabular-nums"
        />
        <button
          type="button"
          onClick={() => stepValue(1)}
          title="Increase VDOT by 1"
          aria-label={`Increase ${label}`}
          className="p-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[var(--text-secondary)]"
        >
          <Plus className="w-3 h-3" />
        </button>
        {value != null && (
          <button
            type="button"
            onClick={() => {
              setDraft('');
              onCommit(null);
            }}
            title="Reset to race/baseline Auto VDOT"
            aria-label={`Reset ${label} to Auto`}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-accent)]"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            Auto
          </button>
        )}
      </div>
      <p className="text-[10px] text-[var(--text-muted)] tabular-nums whitespace-nowrap flex items-center gap-1">
        <span>
          E {formatSeconds(previewEntry.easyLowSec)} • T {formatSeconds(previewEntry.tempo30Sec)}
        </span>
        {hasInlineCustom && (
          <span className="px-1 py-0.2 rounded bg-[var(--gold-soft)] text-[9px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
            Custom
          </span>
        )}
      </p>
    </div>
  );
}

export function RosterManagerPanel({
  athletes,
  coaches = [],
  memberProfiles = [],
  currentUserId = null,
  results,
  vdotTable = VDOT_TABLE,
  inviteCodes,
  activeSeasonId,
  trainingBands = DEFAULT_TRAINING_BANDS,
  enabledDisciplines = ['distance'],
  coachingMode = 'high_school',
  teamLevel = 'high_school',
  teamName = PLATFORM_NAME,
  isAdmin = false,
  athleteLimit = null,
  isBillingReadOnly = false,
  onUpdateAthlete,
  onAddAthlete,
  onImportAthletes,
  onDeleteAthlete,
  onSaveCoach,
  onPromoteAthleteToCoach,
  onDemoteCoachToAthlete,
  onSaveInviteCode,
  joinRequests = [],
  onApproveJoinRequest,
  onRejectJoinRequest,
}: RosterManagerPanelProps) {
  const activeAthleteCount = useMemo(
    () => athletes.filter((a) => a.isActive).length,
    [athletes]
  );
  const rosterAtLimit = athleteLimit != null && activeAthleteCount >= athleteLimit;
  const [joinBandDrafts, setJoinBandDrafts] = useState<Record<string, string>>({});
  const [joinVdotDrafts, setJoinVdotDrafts] = useState<Record<string, string>>({});
  const [joinLinkAthleteDrafts, setJoinLinkAthleteDrafts] = useState<Record<string, string>>({});
  const [joinBusyId, setJoinBusyId] = useState<string | null>(null);
  const isAdult = coachingMode === 'adult';
  const showDisciplineTools =
    !isAdult &&
    (enabledDisciplines.length > 1 || enabledDisciplines.some((d) => d !== 'distance'));
  const visibleDisciplineChoices = useMemo(
    () => ALL_DISCIPLINES.filter((d) => enabledDisciplines.includes(d.id)),
    [enabledDisciplines]
  );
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
  const [showImportModal, setShowImportModal] = useState(false);
  const [newFirst, setNewFirst] = useState('');
  const [newLast, setNewLast] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newGender, setNewGender] = useState<'F' | 'M' | 'X'>('F');
  const [newGradYear, setNewGradYear] = useState('');
  const [newBandId, setNewBandId] = useState<string>(() => trainingBands[0]?.id ?? 'Blue');
  const [newManualVdot, setNewManualVdot] = useState('');

  // Coaching Staff management state
  const [showInactiveCoaches, setShowInactiveCoaches] = useState(false);
  const [showAddCoach, setShowAddCoach] = useState(false);
  const [coachFirst, setCoachFirst] = useState('');
  const [coachLast, setCoachLast] = useState('');
  const [coachEmail, setCoachEmail] = useState('');
  const [coachRoleTitle, setCoachRoleTitle] = useState('Assistant Coach');
  const [coachDisciplines, setCoachDisciplines] = useState<DisciplineId[]>([]);
  const [newAthleteDisciplines, setNewAthleteDisciplines] = useState<DisciplineId[]>([]);
  const [promoteModal, setPromoteModal] = useState<{
    athlete: Athlete;
    roleTitle: string;
    email: string;
  } | null>(null);
  const [demoteTarget, setDemoteTarget] = useState<Coach | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Athlete | null>(null);
  const [paceOverrideTarget, setPaceOverrideTarget] = useState<{
    athlete: Athlete;
    activeVdot: number;
    sourceLabel: string;
  } | null>(null);
  const [roleBusy, setRoleBusy] = useState(false);

  const [inviteModal, setInviteModal] = useState<{
    code: string;
    targetRole: TeamInviteCode['targetRole'];
    recipientName: string;
    recipientEmail: string;
    isPersonal: boolean;
  } | null>(null);
  const [bulkInviteCode, setBulkInviteCode] = useState<string | null>(null);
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

  const unregisteredSummary = useMemo(
    () => getUnregisteredAthletes(athletes, memberProfiles),
    [athletes, memberProfiles]
  );

  const registeredCoachIds = useMemo(() => {
    const ids = new Set<string>();
    const adminOrSelfCoachIds = new Set<string>();
    const emailSet = new Set<string>();
    for (const p of memberProfiles) {
      if (p.coachId) {
        ids.add(p.coachId);
        if (p.role === 'admin' || (currentUserId && p.userId === currentUserId)) {
          adminOrSelfCoachIds.add(p.coachId);
        }
      }
      if ((p.role === 'coach' || p.role === 'admin') && p.email) {
        emailSet.add(p.email.trim().toLowerCase());
      }
    }
    return { ids, adminOrSelfCoachIds, emailSet };
  }, [memberProfiles, currentUserId]);

  const visibleCoaches = useMemo(() => {
    return [...coaches]
      .filter((c) => showInactiveCoaches || c.isActive)
      .sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        return a.lastName.localeCompare(b.lastName);
      });
  }, [coaches, showInactiveCoaches]);

  const ensureTeamAthleteInviteCode = (): string => {
    const existing =
      inviteCodes.find((c) => c.isActive && c.targetRole === 'athlete' && !c.targetAthleteId) ??
      inviteCodes.find((c) => c.isActive && c.targetRole === 'athlete');
    if (existing) return existing.code;

    const prefixRaw = teamName.replace(/[^a-zA-Z]/g, '').toUpperCase();
    const prefix = prefixRaw.length >= 2 ? prefixRaw.slice(0, 5) : 'TEAM';
    const existingSet = new Set(inviteCodes.map((c) => c.code.toUpperCase()));
    let generated = `${prefix}-JOIN-26`;
    let n = 2;
    while (existingSet.has(generated)) {
      generated = `${prefix}-JOIN-${n}`;
      n++;
    }
    onSaveInviteCode({
      code: generated,
      targetRole: 'athlete',
      targetAthleteId: null,
      seasonId: activeSeasonId,
      maxUses: null,
      usesCount: 0,
      expiresAt: null,
      isActive: true,
    });
    return generated;
  };

  const ensureCoachInviteCode = (): string => {
    const existing = inviteCodes.find((c) => c.isActive && c.targetRole === 'coach');
    if (existing) return existing.code;

    const existingSet = new Set(inviteCodes.map((c) => c.code.toUpperCase()));
    let generated = 'STAFF-COACH-26';
    let n = 2;
    while (existingSet.has(generated)) {
      generated = `STAFF-COACH-${n}`;
      n++;
    }
    onSaveInviteCode({
      code: generated,
      targetRole: 'coach',
      targetAthleteId: null,
      seasonId: activeSeasonId,
      maxUses: null,
      usesCount: 0,
      expiresAt: null,
      isActive: true,
    });
    return generated;
  };

  const handleCopyText = async (text: string, key: string, promptLabel: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      window.prompt(promptLabel, text);
    }
  };

  const handleCopyInviteLink = async (code: string, key = code) => {
    await handleCopyText(buildInviteUrl(code), key, 'Copy Invite Link:');
  };

  const openCoachEmailInvite = (coach: Coach) => {
    const code = ensureCoachInviteCode();
    const cleanEmail =
      coach.email && !coach.email.endsWith('@local.coach') ? coach.email : '';
    setInviteModal({
      code,
      targetRole: 'coach',
      recipientName: coach.displayName,
      recipientEmail: cleanEmail,
      isPersonal: false,
    });
  };

  const handleCreateCoach = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveCoach) return;
    const firstName = coachFirst.trim();
    const lastName = coachLast.trim();
    if (!firstName || !lastName) return;
    const cleanEmail = coachEmail.trim().toLowerCase();
    const id = `COACH-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    onSaveCoach({
      id,
      firstName,
      lastName,
      displayName: `${firstName} ${lastName}`,
      email: cleanEmail || `coach-${id.toLowerCase()}@local.coach`,
      roleTitle: coachRoleTitle.trim() || 'Assistant Coach',
      isActive: true,
      ...(coachDisciplines.length > 0 ? { disciplines: coachDisciplines } : {}),
    });
    setCoachFirst('');
    setCoachLast('');
    setCoachEmail('');
    setCoachRoleTitle('Assistant Coach');
    setCoachDisciplines([]);
    setShowAddCoach(false);
  };

  const handleConfirmPromoteAthlete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoteModal || !onPromoteAthleteToCoach) return;
    setRoleBusy(true);
    try {
      await onPromoteAthleteToCoach(
        promoteModal.athlete,
        promoteModal.roleTitle,
        promoteModal.email
      );
      setPromoteModal(null);
    } finally {
      setRoleBusy(false);
    }
  };

  const handleConfirmDemoteCoach = async () => {
    if (!demoteTarget || !onDemoteCoachToAthlete) return;
    setRoleBusy(true);
    try {
      await onDemoteCoachToAthlete(demoteTarget);
      setDemoteTarget(null);
    } finally {
      setRoleBusy(false);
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
    const code = ensureTeamAthleteInviteCode();
    const match = inviteCodes.find((c) => c.code === code);
    if (match) {
      openCodeEmailInvite(match);
    } else {
      setInviteModal({
        code,
        targetRole: 'athlete',
        recipientName: '',
        recipientEmail: '',
        isPersonal: false,
      });
    }
  };

  const handleOpenBulkEmailUnregistered = () => {
    const code = ensureTeamAthleteInviteCode();
    setBulkInviteCode(code);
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

    const resolvedDiscs =
      newAthleteDisciplines.length > 0
        ? newAthleteDisciplines
        : showDisciplineTools
          ? [getBandDiscipline(trainingBands.find((b) => b.id === resolvedBand))]
          : undefined;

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
      ...(resolvedDiscs ? { disciplines: resolvedDiscs } : {}),
    });
    setNewFirst('');
    setNewLast('');
    setNewEmail('');
    setNewGradYear('');
    setNewManualVdot('');
    setNewAthleteDisciplines([]);
    setShowAddAthlete(false);
  };

  const renderRow = ({ athlete, vdot }: RosterRow) => {
    const gradShort = !isAdult && athlete.gradYear ? `'${String(athlete.gradYear).slice(-2)}` : null;
    const metaParts = [athlete.gender !== 'X' ? athlete.gender : null, gradShort].filter(Boolean);
    const hasAccount =
      memberProfiles.length > 0 && unregisteredSummary.registeredIds.has(athlete.id);

    return (
      <tr key={athlete.id} className="hover:bg-[var(--bg-surface)]/40 transition-colors">
        <td className="py-2 pr-2 whitespace-nowrap">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[var(--text-primary)]">{athlete.displayName}</span>
            {metaParts.length > 0 && (
              <span className="text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                {metaParts.join(' • ')}
              </span>
            )}
            {memberProfiles.length > 0 && athlete.isActive && (
              <span
                className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full ${
                  hasAccount
                    ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                }`}
              >
                {hasAccount ? 'Signed In' : 'Unregistered'}
              </span>
            )}
          </div>
        </td>

        <td className="py-2 pr-2">
          {(() => {
            const pill = getBandPillProps(athlete.trainingGroup, trainingBands);
            const hasKnownBand = bandIds.includes(athlete.trainingGroup);
            const athleteDiscs = getAthleteDisciplines(athlete, trainingBands);
            const toggleAthleteDisc = (discId: DisciplineId) => {
              const has = athleteDiscs.includes(discId);
              if (has && athleteDiscs.length <= 1) return;
              const next = has
                ? athleteDiscs.filter((d) => d !== discId)
                : [...athleteDiscs, discId];
              onUpdateAthlete({ ...athlete, disciplines: next });
            };
            return (
              <div className="space-y-1">
                <select
                  value={athlete.trainingGroup}
                  aria-label={`${athlete.displayName} training group`}
                  onChange={(e) => {
                    const nextGroup = e.target.value as TrainingGroup;
                    const nextBand = trainingBands.find((b) => b.id === nextGroup);
                    const nextDiscs =
                      athlete.disciplines && athlete.disciplines.length > 0
                        ? athlete.disciplines
                        : nextBand
                          ? [getBandDiscipline(nextBand)]
                          : undefined;
                    onUpdateAthlete({
                      ...athlete,
                      trainingGroup: nextGroup,
                      ...(nextDiscs ? { disciplines: nextDiscs } : {}),
                    });
                  }}
                  style={pill.style}
                  className={`px-2 py-1 rounded-lg border font-bold ${pill.className}`}
                >
                  {!hasKnownBand && (
                    <option value={athlete.trainingGroup}>{athlete.trainingGroup}</option>
                  )}
                  <TrainingBandOptions trainingBands={trainingBands} />
                </select>
                {showDisciplineTools && (
                  <div className="flex flex-wrap gap-1">
                    {visibleDisciplineChoices.map((d) => {
                      const active = athleteDiscs.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => toggleAthleteDisc(d.id)}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold border transition ${
                            active
                              ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                              : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                          }`}
                        >
                          {d.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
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
            activeVdot={vdot.activeVdot}
            vdotTable={vdotTable}
            customPaceOverrides={athlete.customPaceOverrides}
            label={`${athlete.displayName} manual VDOT`}
            onCommit={(v) =>
              onUpdateAthlete({
                ...athlete,
                manualVdot: v,
              })
            }
          />
        </td>

        <td className="py-2 pr-2">
          {(() => {
            const overrideCount = countActivePaceOverrides(athlete.customPaceOverrides);
            return (
              <div className="flex items-center gap-1.5">
                <span className="font-bold tabular-nums">{vdot.activeVdot}</span>
                <button
                  type="button"
                  onClick={() =>
                    setPaceOverrideTarget({
                      athlete,
                      activeVdot: vdot.activeVdot,
                      sourceLabel: vdot.sourceLabel,
                    })
                  }
                  title={`Customize pace zones for ${athlete.displayName}`}
                  aria-label={`Customize pace zones for ${athlete.displayName}`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-semibold transition ${
                    overrideCount > 0
                      ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[var(--text-secondary)]'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3 text-[var(--brand-accent)]" />
                  <span>Paces{overrideCount > 0 ? ` (${overrideCount})` : ''}</span>
                </button>
              </div>
            );
          })()}
        </td>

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
            {athlete.isActive && onPromoteAthleteToCoach && (
              <button
                type="button"
                onClick={() =>
                  setPromoteModal({
                    athlete,
                    roleTitle: 'Assistant Coach',
                    email: athlete.email ?? '',
                  })
                }
                title={`Move ${athlete.displayName} to Coaching Staff`}
                aria-label={`Make ${athlete.displayName} a coach`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold text-[var(--text-secondary)] transition"
              >
                <ShieldCheck className="w-3 h-3 text-[var(--brand-accent)]" />
                Make Coach
              </button>
            )}
            {onDeleteAthlete && (
              <button
                type="button"
                onClick={() => setDeleteTarget(athlete)}
                title={`Delete ${athlete.displayName} permanently from roster`}
                aria-label={`Delete ${athlete.displayName}`}
                className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--rose)] hover:bg-[var(--rose-soft)] text-[var(--text-muted)] hover:text-[var(--rose)] transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-4">
      {/* Pending Join Requests */}
      {joinRequests.length > 0 && (
        <section className="rounded-2xl border border-[var(--brand-primary)]/40 bg-[var(--gold-soft)]/50 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[var(--brand-primary)] dark:text-[var(--brand-accent)]" />
              <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                Pending Join Requests ({joinRequests.length})
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-[var(--text-muted)]">
              Verified school email requests awaiting roster approval
            </span>
          </div>
          <div className="space-y-2.5">
            {joinRequests.map((req) => {
              const selectedLinkId = joinLinkAthleteDrafts[req.id] ?? '';
              const linkedAthlete = selectedLinkId
                ? athletes.find((a) => a.id === selectedLinkId) ?? null
                : null;
              const selectedBand =
                joinBandDrafts[req.id] ??
                (linkedAthlete?.trainingGroup ||
                  pickDefaultBandForJoinRequest(req.disciplines, trainingBands));
              const vdotDraft = joinVdotDrafts[req.id] ?? '';
              const parsedVdot = vdotDraft.trim() ? Number(vdotDraft) : null;
              const validVdot =
                parsedVdot != null && Number.isFinite(parsedVdot) && parsedVdot >= 30 && parsedVdot <= 85
                  ? Math.round(parsedVdot)
                  : null;
              const disciplineLabels = req.disciplines
                .map((id) => ALL_DISCIPLINES.find((d) => d.id === id)?.label ?? id)
                .join(', ');
              const isBusy = joinBusyId === req.id;

              return (
                <div
                  key={req.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)]">
                          {req.firstName} {req.lastName}
                        </span>
                        {req.gradYear && (
                          <span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[11px] font-bold text-[var(--text-secondary)]">
                            Class of {req.gradYear}
                          </span>
                        )}
                        {req.gender && (
                          <span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[11px] font-bold text-[var(--text-secondary)]">
                            Gender: {req.gender}
                          </span>
                        )}
                        {disciplineLabels && (
                          <span className="px-2 py-0.5 rounded bg-[var(--gold-soft)] text-[11px] font-bold text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                            {disciplineLabels}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        {req.email} · Requested{' '}
                        {new Date(req.createdAt).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </p>
                      {req.notes && (
                        <p className="text-xs text-[var(--text-secondary)] italic pt-0.5">
                          Note: “{req.notes}”
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase">
                        Link Existing Athlete (Opt.)
                      </span>
                      <select
                        value={selectedLinkId}
                        disabled={isBusy}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setJoinLinkAthleteDrafts((prev) => ({ ...prev, [req.id]: nextId }));
                          const target = athletes.find((a) => a.id === nextId);
                          if (target?.trainingGroup) {
                            setJoinBandDrafts((prev) => ({
                              ...prev,
                              [req.id]: target.trainingGroup,
                            }));
                          }
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-primary)]"
                      >
                        <option value="">Create new roster athlete</option>
                        {[...athletes]
                          .sort((a, b) => a.displayName.localeCompare(b.displayName))
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.displayName} ({a.trainingGroup})
                            </option>
                          ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase">
                        Training Group
                      </span>
                      <select
                        value={selectedBand}
                        disabled={isBusy}
                        onChange={(e) =>
                          setJoinBandDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-primary)]"
                      >
                        <TrainingBandOptions trainingBands={trainingBands} />
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase">
                        Manual VDOT (Opt.)
                      </span>
                      <input
                        type="number"
                        step="1"
                        min={30}
                        max={85}
                        disabled={isBusy}
                        placeholder="Leave blank for auto"
                        value={vdotDraft}
                        onChange={(e) =>
                          setJoinVdotDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-primary)]"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {onRejectJoinRequest && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setJoinBusyId(req.id);
                          Promise.resolve(onRejectJoinRequest(req))
                            .catch(() => undefined)
                            .finally(() =>
                              setJoinBusyId((curr) => (curr === req.id ? null : curr))
                            );
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] disabled:opacity-60 text-xs font-semibold text-[var(--text-secondary)] transition"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Decline</span>
                      </button>
                    )}
                    {onApproveJoinRequest && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setJoinBusyId(req.id);
                          Promise.resolve(
                            onApproveJoinRequest(req, {
                              trainingGroup: selectedBand,
                              disciplines: req.disciplines,
                              manualVdot: validVdot,
                              linkExistingAthleteId: selectedLinkId || null,
                            })
                          )
                            .catch(() => undefined)
                            .finally(() =>
                              setJoinBusyId((curr) => (curr === req.id ? null : curr))
                            );
                        }}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold transition"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {isBusy
                            ? 'Saving...'
                            : selectedLinkId
                              ? 'Approve & Link Athlete'
                              : 'Approve & Add to Roster'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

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

      {/* Coaching Staff Roster */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--brand-accent)]" />
            <h3 className="text-sm font-bold uppercase tracking-wide">
              Coaching Staff ({visibleCoaches.length})
            </h3>
            {onSaveCoach && (
              <button
                type="button"
                onClick={() => setShowAddCoach((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
              >
                <UserPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Add Coach
              </button>
            )}
          </div>

          <label className="text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showInactiveCoaches}
              onChange={(e) => setShowInactiveCoaches(e.target.checked)}
            />
            Show Inactive
          </label>
        </div>

        {showAddCoach && onSaveCoach && (
          <form
            onSubmit={handleCreateCoach}
            className="rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--bg-input)] p-3 grid grid-cols-2 sm:grid-cols-5 gap-2 items-end"
          >
            <input
              type="text"
              required
              value={coachFirst}
              onChange={(e) => setCoachFirst(e.target.value)}
              placeholder="First name"
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            <input
              type="text"
              required
              value={coachLast}
              onChange={(e) => setCoachLast(e.target.value)}
              placeholder="Last name"
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            <input
              type="email"
              value={coachEmail}
              onChange={(e) => setCoachEmail(e.target.value)}
              placeholder="Coach email (auto-link)"
              className="col-span-2 sm:col-span-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            <input
              type="text"
              value={coachRoleTitle}
              onChange={(e) => setCoachRoleTitle(e.target.value)}
              placeholder="Title (e.g. Assistant Coach)"
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
            >
              Save Coach
            </button>
            {showDisciplineTools && (
              <div className="col-span-2 sm:col-span-5 flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)]">
                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                  Assigned Disciplines (blank = All):
                </span>
                {visibleDisciplineChoices.map((d) => {
                  const active = coachDisciplines.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setCoachDisciplines((prev) =>
                          prev.includes(d.id) ? prev.filter((x) => x !== d.id) : [...prev, d.id]
                        )
                      }
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition ${
                        active
                          ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                          : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {d.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </form>
        )}

        {visibleCoaches.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No coaching staff entries yet. Use &ldquo;Add Coach&rdquo; above or promote someone from the athlete roster below.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                  <th className="py-2 pr-2">Coach</th>
                  <th className="py-2 pr-2">Role Title</th>
                  {showDisciplineTools && <th className="py-2 pr-2">Disciplines</th>}
                  <th className="py-2 pr-2">Email</th>
                  <th className="py-2 pr-2">Account</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {visibleCoaches.map((c) => {
                  const cleanEmail =
                    c.email && !c.email.endsWith('@local.coach') ? c.email.trim() : '';
                  const isSignedIn =
                    registeredCoachIds.ids.has(c.id) ||
                    (cleanEmail !== '' && registeredCoachIds.emailSet.has(cleanEmail.toLowerCase()));
                  const isProtectedCoach = registeredCoachIds.adminOrSelfCoachIds.has(c.id);
                  return (
                    <tr key={c.id} className="hover:bg-[var(--bg-surface)]/40">
                      <td className="py-2 pr-2 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        {c.displayName}
                      </td>
                      <td className="py-2 pr-2 text-[var(--text-secondary)]">
                        {onSaveCoach ? (
                          <input
                            type="text"
                            defaultValue={c.roleTitle}
                            aria-label={`${c.displayName} role title`}
                            onBlur={(e) => {
                              const next = e.target.value.trim();
                              if (next && next !== c.roleTitle) {
                                onSaveCoach({ ...c, roleTitle: next });
                              }
                            }}
                            className="w-36 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                          />
                        ) : (
                          c.roleTitle
                        )}
                      </td>
                      {showDisciplineTools && (
                        <td className="py-2 pr-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap gap-1">
                              {visibleDisciplineChoices.map((d) => {
                                const assigned = c.disciplines ?? [];
                                const active = assigned.includes(d.id);
                                return (
                                  <button
                                    key={d.id}
                                    type="button"
                                    disabled={!onSaveCoach}
                                    onClick={() => {
                                      if (!onSaveCoach) return;
                                      const next = active
                                        ? assigned.filter((x) => x !== d.id)
                                        : [...assigned, d.id];
                                      onSaveCoach({
                                        ...c,
                                        disciplines: next,
                                      });
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                                      active
                                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                        : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                                    }`}
                                  >
                                    {d.shortLabel}
                                  </button>
                                );
                              })}
                              {(!c.disciplines || c.disciplines.length === 0) && (
                                <span className="text-[10px] text-[var(--text-muted)]">All</span>
                              )}
                            </div>
                            {onSaveCoach && !isProtectedCoach && (c.disciplines?.length ?? 0) > 0 && (
                              <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--text-secondary)] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(c.disciplineLocked)}
                                  onChange={(e) =>
                                    onSaveCoach({ ...c, disciplineLocked: e.target.checked })
                                  }
                                />
                                <span>Lock to scope</span>
                              </label>
                            )}
                          </div>
                        </td>
                      )}
                      <td className="py-2 pr-2 text-[var(--text-muted)]">
                        {cleanEmail || 'Not set'}
                      </td>
                      <td className="py-2 pr-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            isSignedIn
                              ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                          }`}
                        >
                          {isSignedIn ? 'Signed In' : 'Not Signed In'}
                        </span>
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {onSaveCoach && !isProtectedCoach && (
                            <button
                              type="button"
                              onClick={() => onSaveCoach({ ...c, isActive: !c.isActive })}
                              className={`px-2.5 py-1 rounded-full font-semibold ${
                                c.isActive
                                  ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                                  : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                              }`}
                            >
                              {c.isActive ? 'Active' : 'Inactive'}
                            </button>
                          )}
                          {isProtectedCoach && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--gold-soft)] text-[10px] font-bold">
                              Active (You)
                            </span>
                          )}
                          {c.isActive && !isSignedIn && (
                            <button
                              type="button"
                              onClick={() => openCoachEmailInvite(c)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold"
                            >
                              <Mail className="w-3 h-3 text-[var(--brand-accent)]" />
                              Invite
                            </button>
                          )}
                          {c.isActive && !isProtectedCoach && onDemoteCoachToAthlete && (
                            <button
                              type="button"
                              onClick={() => setDemoteTarget(c)}
                              className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold text-[var(--text-secondary)]"
                            >
                              Move to {isAdult ? 'Runner' : 'Athlete'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Roster Group & Override Editor */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Users className="w-4 h-4 text-[var(--brand-accent)]" />
            <h3 className="text-sm font-bold uppercase tracking-wide">
              {isAdult ? 'Client Roster' : 'Roster Manager'} ({rows.length})
            </h3>
            {onAddAthlete && (
              <button
                type="button"
                disabled={rosterAtLimit || isBillingReadOnly}
                onClick={() => setShowAddAthlete((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-45"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                {isAdult ? 'Add Runner' : 'Add Athlete'}
              </button>
            )}
            {onImportAthletes && (
              <button
                type="button"
                disabled={isBillingReadOnly}
                onClick={() => setShowImportModal(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-bold disabled:opacity-45"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Import Roster
              </button>
            )}
            {athleteLimit != null && (
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                  rosterAtLimit
                    ? 'border-[var(--rose)]/40 bg-[var(--rose-soft)] text-[var(--rose)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)]'
                }`}
              >
                {activeAthleteCount}/{athleteLimit} active{rosterAtLimit ? ' (Limit Reached — Upgrade in Settings → Billing & Plan)' : ''}
              </span>
            )}
            <button
              type="button"
              onClick={handleOpenBulkEmailUnregistered}
              disabled={unregisteredSummary.unregistered.length === 0}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-xs font-bold transition ${
                unregisteredSummary.unregistered.length === 0
                  ? 'border-[var(--emerald)]/30 bg-[var(--emerald-soft)] text-[var(--emerald)] opacity-85'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[var(--text-primary)]'
              }`}
            >
              <Mail className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              {unregisteredSummary.unregistered.length === 0
                ? 'All Accounts Signed In'
                : `Email All Unregistered (${unregisteredSummary.unregistered.length})`}
            </button>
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
              <TrainingBandOptions trainingBands={trainingBands} />
            </select>
            {!isAdult ? (
              <input
                type="number"
                min={2025}
                max={2038}
                value={newGradYear}
                onChange={(e) => setNewGradYear(e.target.value)}
                placeholder={
                  teamLevel === 'collegiate' || teamLevel === 'club'
                    ? 'Eligibility / Yr (opt)'
                    : 'Grad Yr'
                }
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
            {showDisciplineTools && (
              <div className="col-span-2 sm:col-span-7 flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)]">
                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                  Disciplines (crossover athletes can select multiple):
                </span>
                {visibleDisciplineChoices.map((d) => {
                  const active = newAthleteDisciplines.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setNewAthleteDisciplines((prev) =>
                          prev.includes(d.id) ? prev.filter((x) => x !== d.id) : [...prev, d.id]
                        )
                      }
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition ${
                        active
                          ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                          : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {d.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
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

            {(() => {
              const discSections = groupBandsByDiscipline(trainingBands).filter(
                (s) => s.bands.length > 0
              );
              const showDiscDivider = discSections.length > 1;
              return discSections.map((section, sIdx) => (
                <Fragment key={section.discipline.id}>
                  {showDiscDivider && sIdx > 0 && (
                    <span
                      aria-hidden="true"
                      className="h-4 w-px bg-[var(--border-subtle)] shrink-0 mx-0.5"
                    />
                  )}
                  {showDiscDivider && (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] shrink-0">
                      {section.discipline.shortLabel}:
                    </span>
                  )}
                  {section.bands.map((band) => {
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
                </Fragment>
              ));
            })()}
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
                      : inviteModal.targetRole === 'parent'
                        ? 'Parent View-Only Invite'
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

      {/* Bulk Email All Unregistered Modal */}
      {bulkInviteCode && (() => {
        const inviteUrl = buildInviteUrl(bulkInviteCode);
        const draft = buildBulkInviteEmailDraft({
          code: bulkInviteCode,
          inviteUrl,
          teamName,
          bccEmails: unregisteredSummary.withEmail.map((a) => a.email ?? ''),
          coachingMode,
        });
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-invite-modal-title"
          >
            <div className="w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="flex items-center justify-between px-5 py-3.5 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)]">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[var(--brand-accent)]" />
                  <h4 id="bulk-invite-modal-title" className="text-sm font-bold">
                    Email All Unregistered ({unregisteredSummary.unregistered.length})
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setBulkInviteCode(null)}
                  aria-label="Close bulk invite dialog"
                  className="p-1 rounded-lg hover:bg-white/15"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                    <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Not Signed In</p>
                    <p className="text-base font-extrabold tabular-nums">
                      {unregisteredSummary.unregistered.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                    <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">With Email</p>
                    <p className="text-base font-extrabold tabular-nums text-[var(--emerald)]">
                      {draft.bccEmails.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                    <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Missing Email</p>
                    <p className="text-base font-extrabold tabular-nums text-[var(--text-secondary)]">
                      {unregisteredSummary.missingEmail.length}
                    </p>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Pre-Built Team Invite Link (Code: {bulkInviteCode})
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={inviteUrl}
                      className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyInviteLink(bulkInviteCode, 'bulk-link')}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] font-bold shrink-0"
                    >
                      {copiedKey === 'bulk-link' ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                </div>

                {draft.bccEmails.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        BCC Recipients ({draft.bccEmails.length} addresses hidden from each other)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            draft.bccEmails.join(', '),
                            'bulk-emails',
                            'Copy BCC Emails:'
                          )
                        }
                        className="font-bold text-[var(--brand-accent)] hover:underline"
                      >
                        {copiedKey === 'bulk-emails' ? 'Copied Emails!' : 'Copy All Emails'}
                      </button>
                    </div>
                    <div className="max-h-24 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5 text-[11px] font-mono text-[var(--text-secondary)] break-words">
                      {draft.bccEmails.join(', ')}
                    </div>
                    {draft.isLongRecipientList && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-300 font-semibold">
                        Tip: For large lists, use &ldquo;Copy All Emails&rdquo; and paste into your email&apos;s BCC field if your mail app truncates long links.
                      </p>
                    )}
                  </div>
                )}

                {unregisteredSummary.missingEmail.length > 0 && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-1">
                    <p className="font-bold text-[var(--text-primary)]">
                      No email on file ({unregisteredSummary.missingEmail.length}):
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {unregisteredSummary.missingEmail.map((a) => a.displayName).join(', ')}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={draft.mailtoHref}
                    className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-bold hover:opacity-95 transition"
                  >
                    <Mail className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Open Email Draft (BCC)
                  </a>
                  <a
                    href={draft.gmailHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] font-bold text-[var(--text-primary)] transition"
                  >
                    Compose in Gmail (BCC)
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Promote Athlete -> Coach Modal */}
      {promoteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="promote-coach-title"
        >
          <form
            onSubmit={(e) => void handleConfirmPromoteAthlete(e)}
            className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[var(--brand-accent)]" />
              <h4 id="promote-coach-title" className="text-sm font-extrabold">
                Move {promoteModal.athlete.displayName} to Coaching Staff?
              </h4>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              This moves them off the active athlete roster onto Coaching Staff and upgrades any
              linked login account to coach access.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
                  Coach Role Title
                </label>
                <input
                  type="text"
                  required
                  value={promoteModal.roleTitle}
                  onChange={(e) =>
                    setPromoteModal((cur) => (cur ? { ...cur, roleTitle: e.target.value } : null))
                  }
                  placeholder="e.g. Assistant Coach, Distance Coach"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
                  Coach Email (auto-links their account)
                </label>
                <input
                  type="email"
                  value={promoteModal.email}
                  onChange={(e) =>
                    setPromoteModal((cur) => (cur ? { ...cur, email: e.target.value } : null))
                  }
                  placeholder="coach@example.com"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromoteModal(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={roleBusy}
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
              >
                {roleBusy ? 'Moving...' : 'Confirm Make Coach'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Athlete Confirmation Modal */}
      {deleteTarget && onDeleteAthlete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-athlete-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 shadow-2xl space-y-4">
            <h4 id="delete-athlete-title" className="text-sm font-extrabold text-[var(--rose)]">
              Delete {deleteTarget.displayName} Permanently?
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              This permanently removes {deleteTarget.displayName} from the roster along with their
              individual workouts, workout logs, and race results. If you want to keep historical
              training logs, mark them <strong>Inactive</strong> instead.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
              >
                Cancel
              </button>
              {deleteTarget.isActive && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateAthlete({ ...deleteTarget, isActive: false });
                    setDeleteTarget(null);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
                >
                  Mark Inactive
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onDeleteAthlete(deleteTarget);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-[var(--rose)] text-white text-xs font-bold"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Demote Coach -> Athlete Modal */}
      {demoteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="demote-coach-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 shadow-2xl space-y-4">
            <h4 id="demote-coach-title" className="text-sm font-extrabold">
              Move {demoteTarget.displayName} to {isAdult ? 'Runner' : 'Athlete'} Roster?
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              This deactivates their coaching staff entry, activates them on the{' '}
              {isAdult ? 'runner' : 'athlete'} roster, and switches any linked non-admin login to
              athlete access.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDemoteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={roleBusy}
                onClick={() => void handleConfirmDemoteCoach()}
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
              >
                {roleBusy ? 'Moving...' : 'Confirm Move'}
              </button>
            </div>
          </div>
        </div>
      )}
      {showImportModal && onImportAthletes && (
        <RosterImportModal
          open={showImportModal}
          existingAthletes={athletes}
          trainingBands={trainingBands}
          enabledDisciplines={enabledDisciplines}
          coachingMode={coachingMode}
          athleteLimit={athleteLimit}
          onImport={onImportAthletes}
          onClose={() => setShowImportModal(false)}
        />
      )}
      {paceOverrideTarget && (
        <AthletePaceOverridesModal
          athlete={paceOverrideTarget.athlete}
          activeVdot={paceOverrideTarget.activeVdot}
          vdotSourceLabel={paceOverrideTarget.sourceLabel}
          vdotTable={vdotTable}
          coachingMode={coachingMode}
          onSave={(nextOverrides) =>
            onUpdateAthlete({
              ...paceOverrideTarget.athlete,
              customPaceOverrides: nextOverrides,
            })
          }
          onClose={() => setPaceOverrideTarget(null)}
        />
      )}
    </div>
  );
}

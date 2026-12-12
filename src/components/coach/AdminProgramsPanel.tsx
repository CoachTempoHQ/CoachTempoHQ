import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  Eye,
  KeyRound,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import type { AdminProgramSummary, AdminTenantAccount, AdminTenantDetail } from '../../types/domain';
import {
  computePlatformAdminStats,
  deleteAdminProgram,
  deleteAdminUserAccount,
  fetchAdminProgramDetails,
  fetchAdminProgramSummaries,
  filterAdminPrograms,
  formatRelativeTimestamp,
  isProtectedProgram,
  setAdminProgramSuspension,
  setAdminUserSuspension,
  type AdminModeFilter,
  type AdminStatusFilter,
} from '../../lib/admin';
import { getSupabaseClient } from '../../lib/supabase';
import { PLATFORM_NAME } from '../../lib/platform';

interface AdminProgramsPanelProps {
  currentProgramId?: string | null;
  currentUserId?: string | null;
  onPreviewTenant?: (programId: string) => Promise<void> | void;
  previewLoadingProgramId?: string | null;
}

type AdminPanelMode = 'overview' | 'monitor';

function getFriendlyAdminError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : fallback;
  if (msg.includes('admin_get_program_dataset')) {
    return `${msg} — Run SQL migration 20261212000003_team_level_and_admin_preview.sql in Supabase to enable live tenant workspace preview.`;
  }
  if (
    msg.includes('admin_get_program_details') ||
    msg.includes('admin_set_program_suspension') ||
    msg.includes('admin_delete_program') ||
    msg.includes('admin_set_user_suspension') ||
    msg.includes('admin_delete_user_account')
  ) {
    return `${msg} — Run the latest admin SQL migration (20261207000002) in Supabase to enable Tenant Monitor & moderation controls.`;
  }
  return msg;
}

export function AdminProgramsPanel({
  currentProgramId = null,
  currentUserId = null,
  onPreviewTenant,
  previewLoadingProgramId = null,
}: AdminProgramsPanelProps) {
  const [mode, setMode] = useState<AdminPanelMode>('overview');
  const [programs, setPrograms] = useState<AdminProgramSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<AdminStatusFilter>('ALL');
  const [modeFilter, setModeFilter] = useState<AdminModeFilter>('ALL');

  const [selectedProgramId, setSelectedProgramId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminTenantDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Moderation dialogs / inline confirmation state
  const [showProgramSuspendBox, setShowProgramSuspendBox] = useState(false);
  const [programSuspendReason, setProgramSuspendReason] = useState('');
  const [deleteProgramModal, setDeleteProgramModal] = useState<{
    programId: string;
    teamName: string;
    confirmText: string;
    deleteUsers: boolean;
  } | null>(null);

  const [userSuspendTarget, setUserSuspendTarget] = useState<{
    account: AdminTenantAccount;
    reason: string;
  } | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<AdminTenantAccount | null>(null);

  const loadPrograms = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await fetchAdminProgramSummaries();
      setPrograms(list);
    } catch (err) {
      setErrorMsg(getFriendlyAdminError(err, 'Unable to load platform programs'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetails = useCallback(async (programId: string) => {
    setDetailLoading(true);
    setErrorMsg(null);
    try {
      const next = await fetchAdminProgramDetails(programId);
      setDetail(next);
    } catch (err) {
      setErrorMsg(getFriendlyAdminError(err, 'Unable to inspect tenant workspace'));
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getSupabaseClient()) return;
    void loadPrograms();
  }, [loadPrograms]);

  const handleInspectTenant = (programId: string) => {
    setMode('monitor');
    setSelectedProgramId(programId);
    setShowProgramSuspendBox(false);
    setProgramSuspendReason('');
    setUserSuspendTarget(null);
    setNoticeMsg(null);
    void loadDetails(programId);
  };

  const handleToggleProgramSuspension = async (
    programId: string,
    suspended: boolean,
    reason: string
  ) => {
    setActionBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await setAdminProgramSuspension(programId, suspended, reason);
      setShowProgramSuspendBox(false);
      setProgramSuspendReason('');
      setNoticeMsg(
        suspended ? 'Workspace suspended and member access paused.' : 'Workspace reactivated.'
      );
      await Promise.all([loadPrograms(), loadDetails(programId)]);
    } catch (err) {
      setErrorMsg(getFriendlyAdminError(err, 'Unable to update workspace suspension'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDeleteProgram = async () => {
    if (!deleteProgramModal) return;
    setActionBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await deleteAdminProgram(
        deleteProgramModal.programId,
        deleteProgramModal.deleteUsers
      );
      const removedName = deleteProgramModal.teamName;
      setDeleteProgramModal(null);
      setSelectedProgramId(null);
      setDetail(null);
      setNoticeMsg(
        `Deleted workspace "${removedName}" (${res.affectedUsers} member account${
          res.affectedUsers === 1 ? '' : 's'
        } ${deleteProgramModal.deleteUsers ? 'deleted' : 'unlinked'}).`
      );
      await loadPrograms();
    } catch (err) {
      setErrorMsg(getFriendlyAdminError(err, 'Unable to delete workspace'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleUserSuspension = async (
    userId: string,
    suspended: boolean,
    reason: string
  ) => {
    if (!selectedProgramId) return;
    setActionBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await setAdminUserSuspension(userId, suspended, reason);
      setUserSuspendTarget(null);
      setNoticeMsg(suspended ? 'Account suspended.' : 'Account access restored.');
      await Promise.all([loadPrograms(), loadDetails(selectedProgramId)]);
    } catch (err) {
      setErrorMsg(getFriendlyAdminError(err, 'Unable to update account status'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteUserTarget || !selectedProgramId) return;
    setActionBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await deleteAdminUserAccount(deleteUserTarget.userId);
      const deletedEmail = deleteUserTarget.email;
      setDeleteUserTarget(null);
      setNoticeMsg(`Deleted account ${deletedEmail}.`);
      await Promise.all([loadPrograms(), loadDetails(selectedProgramId)]);
    } catch (err) {
      setErrorMsg(getFriendlyAdminError(err, 'Unable to delete account'));
    } finally {
      setActionBusy(false);
    }
  };

  const stats = useMemo(() => computePlatformAdminStats(programs), [programs]);
  const filteredPrograms = useMemo(
    () =>
      filterAdminPrograms(programs, {
        search,
        statusFilter,
        modeFilter,
      }),
    [programs, search, statusFilter, modeFilter]
  );

  const canConfirmProgramDelete =
    deleteProgramModal != null &&
    (deleteProgramModal.confirmText.trim().toUpperCase() === 'DELETE' ||
      deleteProgramModal.confirmText.trim().toLowerCase() ===
        deleteProgramModal.teamName.trim().toLowerCase());

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4 shadow-xs">
      {/* Header & Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-[var(--brand-accent)]" />
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide">
              {PLATFORM_NAME} Programs &amp; Tenant Monitor (Admin)
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Monitor coaching workspaces across {PLATFORM_NAME}, inspect member accounts, or suspend/delete tenants.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setMode('overview');
                setSelectedProgramId(null);
              }}
              className={`px-3 py-1 rounded-lg transition ${
                mode === 'overview'
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setMode('monitor')}
              className={`px-3 py-1 rounded-lg transition inline-flex items-center gap-1 ${
                mode === 'monitor'
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Tenant Monitor
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              void loadPrograms();
              if (selectedProgramId) void loadDetails(selectedProgramId);
            }}
            disabled={loading || detailLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[var(--brand-accent)]"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading || detailLoading ? 'animate-spin' : ''}`}
            />
            Refresh
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {errorMsg && (
        <div className="rounded-xl border border-[var(--rose)]/40 bg-[var(--rose-soft)] text-[var(--rose)] px-3.5 py-2.5 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {noticeMsg && (
        <div className="rounded-xl border border-[var(--emerald)]/40 bg-[var(--emerald-soft)] text-[var(--emerald)] px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {noticeMsg}
          </span>
          <button
            type="button"
            onClick={() => setNoticeMsg(null)}
            className="text-[11px] font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Platform Summary KPI Strip */}
      {programs.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
            <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Workspaces</p>
            <p className="text-base font-extrabold tabular-nums">{stats.totalPrograms}</p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {stats.activePrograms} active
              {stats.suspendedPrograms > 0 ? ` • ${stats.suspendedPrograms} suspended` : ''}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
            <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Coaches</p>
            <p className="text-base font-extrabold tabular-nums">{stats.totalCoaches}</p>
            <p className="text-[11px] text-[var(--text-secondary)]">Across all tenants</p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
            <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
              Athletes / Runners
            </p>
            <p className="text-base font-extrabold tabular-nums">{stats.totalAthletes}</p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {stats.totalUsers} login accounts
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
            <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Workouts</p>
            <p className="text-base font-extrabold tabular-nums">{stats.totalWorkouts}</p>
            <p className="text-[11px] text-[var(--text-secondary)]">Published sessions</p>
          </div>
        </div>
      )}

      {/* Detailed Tenant Monitor Inspector */}
      {mode === 'monitor' && selectedProgramId ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => {
                setSelectedProgramId(null);
                setDetail(null);
                setShowProgramSuspendBox(false);
                setUserSuspendTarget(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold hover:border-[var(--brand-accent)]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to All Tenants
            </button>

            {detail && (
              <div className="flex flex-wrap items-center gap-2">
                {onPreviewTenant && (
                  <button
                    type="button"
                    disabled={previewLoadingProgramId === detail.program.programId}
                    onClick={() => void onPreviewTenant(detail.program.programId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50 hover:opacity-95 transition"
                  >
                    <Eye className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    {previewLoadingProgramId === detail.program.programId
                      ? 'Loading Preview...'
                      : 'Preview Live Workspace'}
                  </button>
                )}
                {isProtectedProgram(detail.program.programId, currentProgramId) ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-xs font-bold">
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Protected {PLATFORM_NAME} Workspace
                  </span>
                ) : (
                  <>
                    {detail.program.isSuspended ? (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          void handleToggleProgramSuspension(
                            detail.program.programId,
                            false,
                            ''
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--emerald-soft)] border border-[var(--emerald)]/40 text-[var(--emerald)] text-xs font-bold disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Reactivate Workspace
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => setShowProgramSuspendBox((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-bold disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Suspend Workspace
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        setDeleteProgramModal({
                          programId: detail.program.programId,
                          teamName: detail.program.teamName,
                          confirmText: '',
                          deleteUsers: false,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--rose)]/40 bg-[var(--rose-soft)] text-[var(--rose)] text-xs font-bold disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Workspace
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {showProgramSuspendBox && detail && !detail.program.isSuspended && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Suspend {detail.program.teamName}? Coaches and athletes in this workspace will be
                locked out of cloud data until reactivated.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={programSuspendReason}
                  onChange={(e) => setProgramSuspendReason(e.target.value)}
                  placeholder="Optional reason (e.g., Trial expired, Account review)..."
                  className="flex-1 min-w-[220px] px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                />
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() =>
                    void handleToggleProgramSuspension(
                      detail.program.programId,
                      true,
                      programSuspendReason
                    )
                  }
                  className="px-3.5 py-1.5 rounded-xl bg-[var(--rose)] text-white text-xs font-bold disabled:opacity-50"
                >
                  Confirm Suspend
                </button>
                <button
                  type="button"
                  onClick={() => setShowProgramSuspendBox(false)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {detailLoading || !detail ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              {detailLoading ? 'Loading tenant telemetry...' : 'Select a workspace to inspect.'}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Tenant Identity Card */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-4 h-4 rounded-full shrink-0 border border-black/15"
                    style={{ backgroundColor: detail.program.primaryColor }}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-extrabold truncate">
                        {detail.program.teamName}
                      </h3>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[10px] font-bold uppercase">
                        {detail.program.coachingMode === 'adult' ? 'Adult 1-on-1' : 'Team Mode'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          detail.program.isSuspended
                            ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                            : 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                        }`}
                      >
                        {detail.program.isSuspended ? 'Suspended' : 'Active'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] truncate">
                      {detail.program.teamSubtitle || 'No subtitle'} •{' '}
                      {detail.program.weatherLabel || 'Weather not set'} • Updated{' '}
                      {formatRelativeTimestamp(detail.program.updatedAt)}
                    </p>
                    {detail.program.isSuspended && detail.program.suspendedReason && (
                      <p className="text-[11px] font-semibold text-[var(--rose)] mt-0.5">
                        Reason: {detail.program.suspendedReason}
                      </p>
                    )}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-[var(--text-muted)]">
                  {detail.program.programId}
                </span>
              </div>

              {/* 6 Health Tiles */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Coaches</p>
                  <p className="text-sm font-extrabold tabular-nums">{detail.stats.coachCount}</p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Roster</p>
                  <p className="text-sm font-extrabold tabular-nums">
                    {detail.stats.activeAthleteCount}
                    {detail.stats.inactiveAthleteCount > 0 && (
                      <span className="text-[10px] font-normal text-[var(--text-muted)]">
                        {' '}
                        (+{detail.stats.inactiveAthleteCount} off)
                      </span>
                    )}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Accounts</p>
                  <p className="text-sm font-extrabold tabular-nums">{detail.stats.userCount}</p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Workouts</p>
                  <p className="text-sm font-extrabold tabular-nums">{detail.stats.workoutCount}</p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Logs</p>
                  <p className="text-sm font-extrabold tabular-nums">{detail.stats.logCount}</p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Invites</p>
                  <p className="text-sm font-extrabold tabular-nums">
                    {detail.stats.activeInviteCount} active
                  </p>
                </div>
              </div>

              {/* Accounts & Access Control Table */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Member Accounts ({detail.accounts.length})
                  </h4>
                </div>

                {detail.accounts.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No linked user accounts in this workspace yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                          <th className="py-1.5 pr-2">Account</th>
                          <th className="py-1.5 pr-2">Role</th>
                          <th className="py-1.5 pr-2">Last Sign-In</th>
                          <th className="py-1.5 pr-2">Status</th>
                          <th className="py-1.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {detail.accounts.map((acc) => {
                          const isProtectedUser =
                            acc.role === 'admin' ||
                            (currentUserId != null && acc.userId === currentUserId);
                          return (
                            <tr key={acc.userId}>
                              <td className="py-2 pr-2">
                                <p className="font-bold text-[var(--text-primary)]">
                                  {acc.displayName || 'Unnamed user'}
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)]">{acc.email}</p>
                              </td>
                              <td className="py-2 pr-2">
                                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[10px] font-bold uppercase">
                                  {acc.role}
                                </span>
                              </td>
                              <td className="py-2 pr-2 text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                                {formatRelativeTimestamp(acc.lastSignInAt)}
                              </td>
                              <td className="py-2 pr-2">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    acc.isSuspended
                                      ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                                      : 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                                  }`}
                                >
                                  {acc.isSuspended ? 'Suspended' : 'Active'}
                                </span>
                                {acc.isSuspended && acc.suspendedReason && (
                                  <p className="text-[10px] text-[var(--rose)] mt-0.5 max-w-[180px] truncate">
                                    {acc.suspendedReason}
                                  </p>
                                )}
                              </td>
                              <td className="py-2 text-right whitespace-nowrap">
                                {isProtectedUser ? (
                                  <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                                    Protected
                                  </span>
                                ) : (
                                  <div className="inline-flex items-center gap-1.5">
                                    {acc.isSuspended ? (
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() =>
                                          void handleToggleUserSuspension(acc.userId, false, '')
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-[var(--emerald-soft)] text-[var(--emerald)] text-[11px] font-bold"
                                      >
                                        Unsuspend
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() =>
                                          setUserSuspendTarget({ account: acc, reason: '' })
                                        }
                                        className="px-2.5 py-1 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-bold"
                                      >
                                        Suspend
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      onClick={() => setDeleteUserTarget(acc)}
                                      className="px-2.5 py-1 rounded-lg border border-[var(--rose)]/40 bg-[var(--rose-soft)] text-[var(--rose)] text-[11px] font-bold"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {userSuspendTarget && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                    <p className="text-xs font-bold">
                      Suspend account {userSuspendTarget.account.email}?
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={userSuspendTarget.reason}
                        onChange={(e) =>
                          setUserSuspendTarget((cur) =>
                            cur ? { ...cur, reason: e.target.value } : null
                          )
                        }
                        placeholder="Optional reason..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                      />
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          void handleToggleUserSuspension(
                            userSuspendTarget.account.userId,
                            true,
                            userSuspendTarget.reason
                          )
                        }
                        className="px-3 py-1.5 rounded-xl bg-[var(--rose)] text-white text-xs font-bold"
                      >
                        Confirm Suspend
                      </button>
                      <button
                        type="button"
                        onClick={() => setUserSuspendTarget(null)}
                        className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Seasons, Invites & Recent Activity */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2">
                  <h4 className="font-bold uppercase tracking-wide flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Invite Codes ({detail.inviteCodes.length})
                  </h4>
                  {detail.inviteCodes.length === 0 ? (
                    <p className="text-[var(--text-muted)]">No invite codes created.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {detail.inviteCodes.map((ic) => (
                        <div
                          key={ic.code}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                        >
                          <div>
                            <span className="font-mono font-bold">{ic.code}</span>
                            <span className="ml-1.5 text-[10px] text-[var(--text-muted)]">
                              ({ic.targetRole})
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold tabular-nums">
                            {ic.usesCount}
                            {ic.maxUses != null ? `/${ic.maxUses}` : ''} •{' '}
                            {ic.isActive ? 'active' : 'off'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2">
                  <h4 className="font-bold uppercase tracking-wide flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Recent Workouts ({detail.recentWorkouts.length})
                  </h4>
                  {detail.recentWorkouts.length === 0 ? (
                    <p className="text-[var(--text-muted)]">No workouts published yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {detail.recentWorkouts.map((w) => (
                        <div
                          key={w.id}
                          className="px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold">{w.workoutCategory}</span>
                            <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                              {w.workoutDate}
                            </span>
                          </div>
                          <p className="text-[10px] text-[var(--text-secondary)] truncate">
                            {w.phase}
                            {w.location ? ` • ${w.location}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 space-y-2">
                  <h4 className="font-bold uppercase tracking-wide flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    Recent Logs ({detail.recentLogs.length})
                  </h4>
                  {detail.recentLogs.length === 0 ? (
                    <p className="text-[var(--text-muted)]">No athlete logs submitted yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {detail.recentLogs.map((l) => (
                        <div
                          key={l.id}
                          className="px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold">{l.completionStatus}</span>
                            <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                              {l.logDate}
                            </span>
                          </div>
                          <p className="text-[10px] text-[var(--text-secondary)]">
                            {l.actualMiles != null ? `${l.actualMiles} mi` : 'No miles'}
                            {l.injuryFlag !== 'None' ? ` • ${l.injuryFlag}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Filter Controls */}
          {(mode === 'monitor' || programs.length > 2) && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search workspace name, ID, or city..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                />
              </div>

              <select
                value={statusFilter}
                aria-label="Filter workspaces by status"
                onChange={(e) => setStatusFilter(e.target.value as AdminStatusFilter)}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
              >
                <option value="ALL">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="suspended">Suspended Only</option>
              </select>

              <select
                value={modeFilter}
                aria-label="Filter workspaces by coaching mode"
                onChange={(e) => setModeFilter(e.target.value as AdminModeFilter)}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
              >
                <option value="ALL">All Modes</option>
                <option value="high_school">Team Mode (HS/College/Club)</option>
                <option value="adult">Adult 1-on-1</option>
              </select>
            </div>
          )}

          {filteredPrograms.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {programs.length === 0
                ? 'No cloud program summaries returned yet (requires the latest admin migration).'
                : 'No workspaces match the current filters.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredPrograms.map((p) => {
                const isProtected = isProtectedProgram(p.programId, currentProgramId);
                return (
                  <div
                    key={p.programId}
                    className={`p-3 rounded-xl border bg-[var(--bg-input)] space-y-2 text-xs ${
                      p.isSuspended
                        ? 'border-[var(--rose)]/40'
                        : 'border-[var(--border-subtle)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border border-black/15"
                          style={{ backgroundColor: p.primaryColor ?? '#0B1D3A' }}
                        />
                        <span className="font-bold text-sm truncate">{p.teamName}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[10px] font-bold uppercase">
                          {p.coachingMode === 'adult' ? 'Adult 1-on-1' : 'Team Mode'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            p.isSuspended
                              ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                              : 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                          }`}
                        >
                          {p.isSuspended ? 'Suspended' : 'Active'}
                        </span>
                      </div>
                    </div>

                    <p className="text-[var(--text-secondary)] tabular-nums">
                      {p.coachCount} coach{p.coachCount === 1 ? '' : 'es'} • {p.athleteCount}{' '}
                      {p.coachingMode === 'adult' ? 'runners' : 'athletes'} •{' '}
                      {p.userCount ?? 0} account{(p.userCount ?? 0) === 1 ? '' : 's'} •{' '}
                      {p.workoutCount} workouts
                    </p>

                    {p.isSuspended && p.suspendedReason && (
                      <p className="text-[11px] font-semibold text-[var(--rose)]">
                        Reason: {p.suspendedReason}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] text-[var(--text-muted)] font-mono truncate">
                        {p.programId}
                        {isProtected ? ' (primary)' : ''}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onPreviewTenant && (
                          <button
                            type="button"
                            disabled={previewLoadingProgramId === p.programId}
                            onClick={() => void onPreviewTenant(p.programId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] text-[var(--text-primary)] text-[11px] font-bold disabled:opacity-50 hover:border-[var(--brand-accent)] transition"
                            title="Open this workspace in a read-only Admin Preview sandbox"
                          >
                            <Eye className="w-3 h-3 text-[var(--brand-accent)]" />
                            {previewLoadingProgramId === p.programId ? 'Loading...' : 'Preview Live'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleInspectTenant(p.programId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold shrink-0"
                        >
                          <Eye className="w-3 h-3 text-[var(--brand-accent)]" />
                          {mode === 'monitor' ? 'Inspect & Manage' : 'Monitor'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Confirm Delete Workspace Modal */}
      {deleteProgramModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-program-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--rose)]/40 bg-[var(--bg-card)] p-5 shadow-2xl space-y-3.5">
            <h4 id="delete-program-title" className="text-sm font-extrabold text-[var(--rose)]">
              Permanently Delete Workspace?
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              This will permanently delete <strong>{deleteProgramModal.teamName}</strong> and all of
              its seasons, roster entries, workouts, race results, logs, events, and invite codes.
              This action cannot be undone.
            </p>
            <label className="flex items-start gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={deleteProgramModal.deleteUsers}
                onChange={(e) =>
                  setDeleteProgramModal((cur) =>
                    cur ? { ...cur, deleteUsers: e.target.checked } : null
                  )
                }
                className="mt-0.5"
              />
              <span>
                Also permanently delete non-admin login accounts in this workspace (leave unchecked
                to just unlink them)
              </span>
            </label>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
                Type <strong>DELETE</strong> or{' '}
                <strong>{deleteProgramModal.teamName}</strong> to confirm:
              </label>
              <input
                type="text"
                value={deleteProgramModal.confirmText}
                onChange={(e) =>
                  setDeleteProgramModal((cur) =>
                    cur ? { ...cur, confirmText: e.target.value } : null
                  )
                }
                placeholder="Type DELETE"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteProgramModal(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canConfirmProgramDelete || actionBusy}
                onClick={() => void handleConfirmDeleteProgram()}
                className="px-4 py-2 rounded-xl bg-[var(--rose)] text-white text-xs font-bold disabled:opacity-40"
              >
                {actionBusy ? 'Deleting...' : 'Delete Workspace'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Single User Account Modal */}
      {deleteUserTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-user-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--rose)]/40 bg-[var(--bg-card)] p-5 shadow-2xl space-y-3.5">
            <h4 id="delete-user-title" className="text-sm font-extrabold text-[var(--rose)]">
              Delete User Account?
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Permanently delete account <strong>{deleteUserTarget.email}</strong> (
              {deleteUserTarget.displayName || deleteUserTarget.role})? They will be signed out and
              will no longer be able to access {PLATFORM_NAME} unless they re-register.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteUserTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleConfirmDeleteUser()}
                className="px-4 py-2 rounded-xl bg-[var(--rose)] text-white text-xs font-bold disabled:opacity-40"
              >
                {actionBusy ? 'Deleting...' : 'Delete Account'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

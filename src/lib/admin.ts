import type {
  AdminProgramSummary,
  AdminTenantDetail,
  AppDataset,
  CoachingMode,
  Routine,
  TeamSettings,
  VdotEntry,
} from '../types/domain';
import { getSupabaseClient } from './supabase';
import { formatSyncError, hydrateAdminPreviewDataset } from './sync';

export type AdminStatusFilter = 'ALL' | 'active' | 'suspended';
export type AdminModeFilter = 'ALL' | CoachingMode;

export interface PlatformAdminStats {
  totalPrograms: number;
  activePrograms: number;
  suspendedPrograms: number;
  totalCoaches: number;
  totalAthletes: number;
  totalUsers: number;
  totalWorkouts: number;
}

export function isProtectedProgram(
  programId: string,
  currentProgramId?: string | null
): boolean {
  if (programId === 'cathedral') return true;
  if (currentProgramId && programId === currentProgramId) return true;
  return false;
}

export function filterAdminPrograms(
  programs: AdminProgramSummary[],
  filters: {
    search?: string;
    statusFilter?: AdminStatusFilter;
    modeFilter?: AdminModeFilter;
  }
): AdminProgramSummary[] {
  const q = (filters.search ?? '').trim().toLowerCase();
  const statusFilter = filters.statusFilter ?? 'ALL';
  const modeFilter = filters.modeFilter ?? 'ALL';

  return programs.filter((p) => {
    const suspended = Boolean(p.isSuspended);
    if (statusFilter === 'active' && suspended) return false;
    if (statusFilter === 'suspended' && !suspended) return false;
    if (modeFilter !== 'ALL' && p.coachingMode !== modeFilter) return false;
    if (q) {
      const haystack = `${p.teamName} ${p.teamSubtitle ?? ''} ${p.programId} ${p.weatherLabel ?? ''}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function computePlatformAdminStats(
  programs: AdminProgramSummary[]
): PlatformAdminStats {
  let activePrograms = 0;
  let suspendedPrograms = 0;
  let totalCoaches = 0;
  let totalAthletes = 0;
  let totalUsers = 0;
  let totalWorkouts = 0;

  for (const p of programs) {
    if (p.isSuspended) suspendedPrograms++;
    else activePrograms++;
    totalCoaches += Number(p.coachCount ?? 0);
    totalAthletes += Number(p.athleteCount ?? 0);
    totalUsers += Number(p.userCount ?? 0);
    totalWorkouts += Number(p.workoutCount ?? 0);
  }

  return {
    totalPrograms: programs.length,
    activePrograms,
    suspendedPrograms,
    totalCoaches,
    totalAthletes,
    totalUsers,
    totalWorkouts,
  };
}

export function formatRelativeTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Never';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Indiana/Indianapolis',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export async function fetchAdminProgramSummaries(): Promise<AdminProgramSummary[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data, error } = await sb.rpc('admin_list_programs');
  if (error) {
    throw new Error(formatSyncError(error, 'Unable to load platform programs'));
  }
  return Array.isArray(data) ? (data as AdminProgramSummary[]) : [];
}

export async function fetchAdminProgramDetails(
  programId: string
): Promise<AdminTenantDetail> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');
  const { data, error } = await sb.rpc('admin_get_program_details', {
    p_program_id: programId,
  });
  if (error) {
    throw new Error(
      formatSyncError(error, 'Unable to load tenant workspace details')
    );
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Empty tenant workspace response');
  }
  return data as AdminTenantDetail;
}

export async function fetchAdminProgramDataset(
  programId: string,
  fallbackVdotTable?: VdotEntry[],
  fallbackRoutines?: Routine[]
): Promise<{ dataset: AppDataset; teamSettings: TeamSettings }> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');
  const { data, error } = await sb.rpc('admin_get_program_dataset', {
    p_program_id: programId,
  });
  if (error) {
    throw new Error(
      formatSyncError(error, 'Unable to load tenant workspace preview')
    );
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Empty tenant workspace preview payload');
  }
  return hydrateAdminPreviewDataset(
    data as Record<string, unknown>,
    programId,
    fallbackVdotTable,
    fallbackRoutines
  );
}

export async function setAdminProgramSuspension(
  programId: string,
  suspended: boolean,
  reason = ''
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');
  const { error } = await sb.rpc('admin_set_program_suspension', {
    p_program_id: programId,
    p_suspended: suspended,
    p_reason: reason.trim(),
  });
  if (error) {
    throw new Error(
      formatSyncError(
        error,
        suspended ? 'Unable to suspend workspace' : 'Unable to reactivate workspace'
      )
    );
  }
}

export async function deleteAdminProgram(
  programId: string,
  deleteUsers: boolean
): Promise<{ affectedUsers: number }> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');
  const { data, error } = await sb.rpc('admin_delete_program', {
    p_program_id: programId,
    p_delete_users: deleteUsers,
  });
  if (error) {
    throw new Error(formatSyncError(error, 'Unable to delete workspace'));
  }
  const affectedUsers =
    data && typeof data === 'object' && 'affectedUsers' in data
      ? Number((data as { affectedUsers?: unknown }).affectedUsers ?? 0)
      : 0;
  return { affectedUsers };
}

export async function setAdminUserSuspension(
  userId: string,
  suspended: boolean,
  reason = ''
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');
  const { error } = await sb.rpc('admin_set_user_suspension', {
    p_user_id: userId,
    p_suspended: suspended,
    p_reason: reason.trim(),
  });
  if (error) {
    throw new Error(
      formatSyncError(
        error,
        suspended ? 'Unable to suspend account' : 'Unable to unsuspend account'
      )
    );
  }
}

export async function deleteAdminUserAccount(userId: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase not configured');
  const { error } = await sb.rpc('admin_delete_user_account', {
    p_user_id: userId,
  });
  if (error) {
    throw new Error(formatSyncError(error, 'Unable to delete account'));
  }
}

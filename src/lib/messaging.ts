import type {
  Athlete,
  Coach,
  MessageRead,
  MessageThread,
  MessageThreadType,
  ProgramSubscription,
  TeamMessage,
  UserRole,
} from '../types/domain';
import { getSupabaseClient } from './supabase';

export function isHeadCoachOrOwner(params: {
  isAdmin: boolean;
  currentUserId: string | null;
  currentCoach: Coach | null;
  coaches: Coach[];
  subscription?: ProgramSubscription | null;
}): boolean {
  const { isAdmin, currentUserId, currentCoach, coaches, subscription } = params;
  if (isAdmin) return true;
  if (subscription?.ownerUserId && currentUserId && subscription.ownerUserId === currentUserId) {
    return true;
  }
  const roleTitle = currentCoach?.roleTitle ?? '';
  if (/\b(head|private|director|owner)\b/i.test(roleTitle)) {
    return true;
  }
  const activeCoaches = coaches.filter((c) => c.isActive);
  if (currentCoach && activeCoaches.length <= 1) {
    return true;
  }
  return false;
}

export function canUserReplyToThread(params: {
  role: UserRole;
  thread: MessageThread;
  athlete: Pick<Athlete, 'id' | 'trainingGroup'> | null;
  messagingEnabled: boolean;
}): boolean {
  const { role, thread, athlete, messagingEnabled } = params;
  if (!messagingEnabled) return false;
  if (role === 'parent') return false;
  if (role === 'coach' || role === 'admin') return true;
  if (!athlete) return false;

  if (thread.threadType === 'direct') {
    return thread.athleteId === athlete.id;
  }
  if (!thread.allowAthleteReplies) return false;
  if (thread.threadType === 'group') {
    return thread.targetGroup === athlete.trainingGroup;
  }
  return true;
}

export function isThreadUnread(
  thread: MessageThread,
  latestMessage: TeamMessage | undefined,
  reads: MessageRead[],
  currentUserId: string | null
): boolean {
  if (!currentUserId || !latestMessage) return false;
  if (latestMessage.senderUserId === currentUserId) return false;
  const read = reads.find((r) => r.threadId === thread.id && r.userId === currentUserId);
  if (!read) return true;
  return latestMessage.createdAt > read.lastReadAt;
}

export function countUnreadThreads(
  threads: MessageThread[],
  messages: TeamMessage[],
  reads: MessageRead[],
  currentUserId: string | null
): number {
  if (!currentUserId) return 0;
  const latestByThread = new Map<string, TeamMessage>();
  for (const m of messages) {
    const existing = latestByThread.get(m.threadId);
    if (!existing || m.createdAt > existing.createdAt) {
      latestByThread.set(m.threadId, m);
    }
  }
  let count = 0;
  for (const t of threads) {
    if (isThreadUnread(t, latestByThread.get(t.id), reads, currentUserId)) {
      count += 1;
    }
  }
  return count;
}

function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function generateMessagesComplianceCsv(
  threads: MessageThread[],
  messages: TeamMessage[],
  athletes: Athlete[]
): string {
  const threadById = new Map(threads.map((t) => [t.id, t]));
  const athleteById = new Map(athletes.map((a) => [a.id, a]));
  const header = [
    'Timestamp',
    'Thread Type',
    'Channel / Thread',
    'Student',
    'Sender Name',
    'Sender Role',
    'Message Body',
    'Retracted At',
    'Flagged At',
    'Flag Reason',
    'Flag Resolved At',
  ];

  const sorted = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const lines = [header.map(escapeCsv).join(',')];

  for (const m of sorted) {
    const thread = threadById.get(m.threadId);
    const ath = thread?.athleteId ? athleteById.get(thread.athleteId) : null;
    lines.push(
      [
        m.createdAt,
        thread?.threadType ?? '',
        thread?.title ?? m.threadId,
        ath?.displayName ?? (thread?.targetGroup ? `Group: ${thread.targetGroup}` : ''),
        m.senderName,
        m.senderRole,
        m.body,
        m.retractedAt ?? '',
        m.flaggedAt ?? '',
        m.flagReason ?? '',
        m.flagResolvedAt ?? '',
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  return lines.join('\n');
}

function mapThreadRow(r: Record<string, unknown>): MessageThread {
  return {
    id: String(r.id ?? ''),
    programId: String(r.program_id ?? ''),
    threadType: (r.thread_type as MessageThreadType) ?? 'team',
    title: String(r.title ?? ''),
    targetGroup: r.target_group ? String(r.target_group) : null,
    athleteId: r.athlete_id ? String(r.athlete_id) : null,
    allowAthleteReplies: r.allow_athlete_replies !== false,
    createdBy: r.created_by ? String(r.created_by) : null,
    createdAt: String(r.created_at ?? ''),
    updatedAt: String(r.updated_at ?? ''),
  };
}

export function mapMessageRow(r: Record<string, unknown>): TeamMessage {
  return {
    id: String(r.id ?? ''),
    programId: String(r.program_id ?? ''),
    threadId: String(r.thread_id ?? ''),
    senderUserId: String(r.sender_user_id ?? ''),
    senderRole:
      r.sender_role === 'coach' || r.sender_role === 'admin' ? r.sender_role : 'athlete',
    senderName: String(r.sender_name ?? 'User'),
    body: String(r.body ?? ''),
    retractedAt: r.retracted_at ? String(r.retracted_at) : null,
    retractedBy: r.retracted_by ? String(r.retracted_by) : null,
    flaggedAt: r.flagged_at ? String(r.flagged_at) : null,
    flaggedBy: r.flagged_by ? String(r.flagged_by) : null,
    flagReason: String(r.flag_reason ?? ''),
    flagResolvedAt: r.flag_resolved_at ? String(r.flag_resolved_at) : null,
    flagResolvedBy: r.flag_resolved_by ? String(r.flag_resolved_by) : null,
    createdAt: String(r.created_at ?? ''),
  };
}

export async function fetchMessagingBundle(programId: string): Promise<{
  threads: MessageThread[];
  messages: TeamMessage[];
  reads: MessageRead[];
}> {
  const sb = getSupabaseClient();
  if (!sb) return { threads: [], messages: [], reads: [] };

  const [threadsRes, messagesRes, readsRes] = await Promise.all([
    sb
      .from('message_threads')
      .select('*')
      .eq('program_id', programId)
      .order('updated_at', { ascending: false }),
    sb
      .from('messages')
      .select('*')
      .eq('program_id', programId)
      .order('created_at', { ascending: true }),
    sb.from('message_reads').select('*').eq('program_id', programId),
  ]);

  if (threadsRes.error) throw threadsRes.error;
  if (messagesRes.error) throw messagesRes.error;
  if (readsRes.error) throw readsRes.error;

  return {
    threads: (threadsRes.data ?? []).map((r) => mapThreadRow(r as Record<string, unknown>)),
    messages: (messagesRes.data ?? []).map((r) => mapMessageRow(r as Record<string, unknown>)),
    reads: (readsRes.data ?? []).map((r) => {
      const rec = r as Record<string, unknown>;
      return {
        threadId: String(rec.thread_id ?? ''),
        userId: String(rec.user_id ?? ''),
        lastReadAt: String(rec.last_read_at ?? ''),
      };
    }),
  };
}

export async function createOrGetMessageThreadInCloud(params: {
  threadType: MessageThreadType;
  title?: string;
  targetGroup?: string | null;
  athleteId?: string | null;
  allowAthleteReplies?: boolean;
}): Promise<MessageThread> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('create_or_get_message_thread', {
    p_thread_type: params.threadType,
    p_title: params.title ?? '',
    p_target_group: params.targetGroup ?? null,
    p_athlete_id: params.athleteId ?? null,
    p_allow_athlete_replies: params.allowAthleteReplies ?? true,
  });
  if (error) throw error;
  return mapThreadRow(data as Record<string, unknown>);
}

export async function sendTeamMessageInCloud(
  threadId: string,
  body: string
): Promise<TeamMessage> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('send_team_message', {
    p_thread_id: threadId,
    p_body: body,
  });
  if (error) throw error;
  return mapMessageRow(data as Record<string, unknown>);
}

export async function retractTeamMessageInCloud(messageId: string): Promise<TeamMessage> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('retract_team_message', {
    p_message_id: messageId,
  });
  if (error) throw error;
  return mapMessageRow(data as Record<string, unknown>);
}

export async function flagTeamMessageInCloud(
  messageId: string,
  reason = ''
): Promise<TeamMessage> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('flag_team_message', {
    p_message_id: messageId,
    p_reason: reason,
  });
  if (error) throw error;
  return mapMessageRow(data as Record<string, unknown>);
}

export async function resolveFlaggedMessageInCloud(messageId: string): Promise<TeamMessage> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('resolve_flagged_message', {
    p_message_id: messageId,
  });
  if (error) throw error;
  return mapMessageRow(data as Record<string, unknown>);
}

export async function toggleThreadRepliesInCloud(
  threadId: string,
  allow: boolean
): Promise<MessageThread> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('toggle_thread_athlete_replies', {
    p_thread_id: threadId,
    p_allow: allow,
  });
  if (error) throw error;
  return mapThreadRow(data as Record<string, unknown>);
}

export async function markThreadReadInCloud(
  threadId: string,
  programId: string,
  userId: string
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  const nowIso = new Date().toISOString();
  const { error } = await sb
    .from('message_reads')
    .upsert(
      { thread_id: threadId, user_id: userId, program_id: programId, last_read_at: nowIso },
      { onConflict: 'thread_id,user_id' }
    );
  if (error) {
    // Non-fatal unread marker update
    console.warn('Unable to mark thread read:', error.message);
  }
}

const BLOCKED_SENDERS_KEY_PREFIX = 'cdh_blocked_msg_senders_v1:';

function getBlockedSendersKey(userId?: string | null): string {
  return `${BLOCKED_SENDERS_KEY_PREFIX}${userId?.trim() || 'anon'}`;
}

/**
 * Loads locally blocked sender user IDs for UGC moderation (App Store Guideline 1.2).
 */
export function loadBlockedMessageSenders(userId?: string | null): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(getBlockedSendersKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))
    );
  } catch {
    return [];
  }
}

/**
 * Persists blocked sender user IDs scoped to the signed-in user.
 */
export function saveBlockedMessageSenders(
  userId: string | null | undefined,
  senderIds: string[]
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const cleaned = Array.from(
      new Set(senderIds.filter((item) => typeof item === 'string' && item.trim().length > 0))
    );
    window.localStorage.setItem(getBlockedSendersKey(userId), JSON.stringify(cleaned));
  } catch {
    // Non-fatal localStorage persistence error
  }
}

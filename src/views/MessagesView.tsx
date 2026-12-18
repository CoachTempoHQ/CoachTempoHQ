import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Download,
  Eye,
  Flag,
  Hash,
  Lock,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  Athlete,
  MessageRead,
  MessageThread,
  MessageThreadType,
  TeamMessage,
  TrainingBand,
  UserRole,
} from '../types/domain';
import {
  canUserReplyToThread,
  createOrGetMessageThreadInCloud,
  flagTeamMessageInCloud,
  generateMessagesComplianceCsv,
  isThreadUnread,
  loadBlockedMessageSenders,
  retractTeamMessageInCloud,
  resolveFlaggedMessageInCloud,
  saveBlockedMessageSenders,
  sendTeamMessageInCloud,
  toggleThreadRepliesInCloud,
} from '../lib/messaging';
import { getBandDisplayName } from '../lib/groupColors';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import { TrainingBandOptions } from '../components/TrainingBandOptions';

interface MessagesViewProps {
  programId: string;
  currentUserId: string | null;
  userRole: UserRole;
  isCoach: boolean;
  isParent: boolean;
  isHeadCoachOrOwner: boolean;
  messagingEnabled: boolean;
  currentAthlete: Athlete | null;
  athletes: Athlete[];
  trainingBands?: TrainingBand[];
  threads: MessageThread[];
  messages: TeamMessage[];
  reads: MessageRead[];
  isCloudSession: boolean;
  onRefreshMessages: () => Promise<void> | void;
  onToggleMessagingEnabled: (enabled: boolean) => void;
  onMarkThreadRead: (threadId: string) => void;
  onNotify: (msg: string) => void;
  onDemoUpdate?: (patch: { threads?: MessageThread[]; messages?: TeamMessage[] }) => void;
}

function formatMessageTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Indiana/Indianapolis',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

export function MessagesView({
  programId,
  currentUserId,
  userRole,
  isCoach,
  isParent,
  isHeadCoachOrOwner,
  messagingEnabled,
  currentAthlete,
  athletes,
  trainingBands = DEFAULT_TRAINING_BANDS,
  threads,
  messages,
  reads,
  isCloudSession,
  onRefreshMessages,
  onToggleMessagingEnabled,
  onMarkThreadRead,
  onNotify,
  onDemoUpdate,
}: MessagesViewProps) {
  const [viewMode, setViewMode] = useState<'inbox' | 'oversight'>('inbox');
  const [oversightFilter, setOversightFilter] = useState<'all' | 'flagged' | 'retracted'>('all');
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [blockedSenderIds, setBlockedSenderIds] = useState<string[]>(() =>
    loadBlockedMessageSenders(currentUserId)
  );

  useEffect(() => {
    setBlockedSenderIds(loadBlockedMessageSenders(currentUserId));
  }, [currentUserId]);

  // Coach new channel / message creator state
  const [showNewModal, setShowNewModal] = useState(false);
  const [newType, setNewType] = useState<MessageThreadType>('team');
  const [newTitle, setNewTitle] = useState('');
  const [newGroupId, setNewGroupId] = useState(trainingBands[0]?.id ?? 'Blue');
  const [newAthleteId, setNewAthleteId] = useState(athletes.find((a) => a.isActive)?.id ?? '');
  const [newAllowReplies, setNewAllowReplies] = useState(true);

  const athleteMap = useMemo(() => new Map(athletes.map((a) => [a.id, a])), [athletes]);
  const activeAthletes = useMemo(
    () => athletes.filter((a) => a.isActive).sort((a, b) => a.lastName.localeCompare(b.lastName)),
    [athletes]
  );

  // Filter threads visible to the current role (defensive UI mirror of Postgres RLS)
  const visibleThreads = useMemo(() => {
    const filtered = threads.filter((t) => {
      if (isCoach) return true;
      if (!currentAthlete) return t.threadType === 'team';
      if (t.threadType === 'team') return true;
      if (t.threadType === 'group') return t.targetGroup === currentAthlete.trainingGroup;
      if (t.threadType === 'direct') return t.athleteId === currentAthlete.id;
      return false;
    });
    return [...filtered].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [threads, isCoach, currentAthlete]);

  const effectiveThreadId = useMemo(() => {
    if (selectedThreadId && visibleThreads.some((t) => t.id === selectedThreadId)) {
      return selectedThreadId;
    }
    return visibleThreads[0]?.id ?? null;
  }, [selectedThreadId, visibleThreads]);

  const selectedThread = useMemo(
    () => visibleThreads.find((t) => t.id === effectiveThreadId) ?? null,
    [visibleThreads, effectiveThreadId]
  );

  const latestMessageByThread = useMemo(() => {
    const map = new Map<string, TeamMessage>();
    for (const m of messages) {
      const prev = map.get(m.threadId);
      if (!prev || m.createdAt > prev.createdAt) {
        map.set(m.threadId, m);
      }
    }
    return map;
  }, [messages]);

  const blockedSet = useMemo(() => new Set(blockedSenderIds), [blockedSenderIds]);

  const threadMessages = useMemo(
    () =>
      messages
        .filter((m) => m.threadId === effectiveThreadId && !blockedSet.has(m.senderUserId))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [messages, effectiveThreadId, blockedSet]
  );

  const hiddenInThreadCount = useMemo(
    () =>
      messages.filter((m) => m.threadId === effectiveThreadId && blockedSet.has(m.senderUserId))
        .length,
    [messages, effectiveThreadId, blockedSet]
  );

  const unresolvedFlagsCount = useMemo(
    () => messages.filter((m) => Boolean(m.flaggedAt) && !m.flagResolvedAt).length,
    [messages]
  );

  const oversightMessages = useMemo(() => {
    const sorted = [...messages].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (oversightFilter === 'flagged') return sorted.filter((m) => Boolean(m.flaggedAt));
    if (oversightFilter === 'retracted') return sorted.filter((m) => Boolean(m.retractedAt));
    return sorted;
  }, [messages, oversightFilter]);

  const threadMap = useMemo(() => new Map(threads.map((t) => [t.id, t])), [threads]);

  useEffect(() => {
    if (viewMode === 'inbox' && effectiveThreadId) {
      onMarkThreadRead(effectiveThreadId);
    }
  }, [viewMode, effectiveThreadId, messages.length, onMarkThreadRead]);

  const channelThreads = visibleThreads.filter((t) => t.threadType !== 'direct');
  const directThreads = visibleThreads.filter((t) => t.threadType === 'direct');

  const canReply = Boolean(
    selectedThread &&
      canUserReplyToThread({
        role: userRole,
        thread: selectedThread,
        athlete: currentAthlete,
        messagingEnabled,
      })
  );

  const handleOpenOrCreateCoachThreadForAthlete = async () => {
    if (!messagingEnabled) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (isCloudSession) {
        const created = await createOrGetMessageThreadInCloud({
          threadType: 'direct',
          athleteId: currentAthlete?.id ?? null,
        });
        await onRefreshMessages();
        setSelectedThreadId(created.id);
      } else if (currentAthlete) {
        const existing = threads.find(
          (t) => t.threadType === 'direct' && t.athleteId === currentAthlete.id
        );
        if (existing) {
          setSelectedThreadId(existing.id);
        } else {
          const fresh: MessageThread = {
            id: `demo-thr-${Date.now()}`,
            programId,
            threadType: 'direct',
            title: `Coaching Staff ↔ ${currentAthlete.displayName}`,
            targetGroup: null,
            athleteId: currentAthlete.id,
            allowAthleteReplies: true,
            createdBy: currentUserId,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          onDemoUpdate?.({ threads: [fresh, ...threads] });
          setSelectedThreadId(fresh.id);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start conversation.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCoach) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (isCloudSession) {
        const created = await createOrGetMessageThreadInCloud({
          threadType: newType,
          title: newTitle.trim(),
          targetGroup: newType === 'group' ? newGroupId : null,
          athleteId: newType === 'direct' ? newAthleteId : null,
          allowAthleteReplies: newAllowReplies,
        });
        await onRefreshMessages();
        setSelectedThreadId(created.id);
      } else {
        const ath = newType === 'direct' ? athleteMap.get(newAthleteId) : null;
        const fresh: MessageThread = {
          id: `demo-thr-${Date.now()}`,
          programId,
          threadType: newType,
          title:
            newTitle.trim() ||
            (newType === 'team'
              ? 'Team Channel'
              : newType === 'group'
                ? `${getBandDisplayName(newGroupId, trainingBands)} Group`
                : `Coaching Staff ↔ ${ath?.displayName ?? 'Athlete'}`),
          targetGroup: newType === 'group' ? newGroupId : null,
          athleteId: newType === 'direct' ? newAthleteId : null,
          allowAthleteReplies: newAllowReplies,
          createdBy: currentUserId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        onDemoUpdate?.({ threads: [fresh, ...threads] });
        setSelectedThreadId(fresh.id);
      }
      setShowNewModal(false);
      setNewTitle('');
      onNotify('Channel ready.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create channel.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftBody.trim();
    if (!cleaned || !selectedThread || !canReply) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (isCloudSession) {
        await sendTeamMessageInCloud(selectedThread.id, cleaned);
        await onRefreshMessages();
      } else {
        const nowIso = new Date().toISOString();
        const freshMsg: TeamMessage = {
          id: `demo-msg-${Date.now()}`,
          programId,
          threadId: selectedThread.id,
          senderUserId: currentUserId ?? 'demo-user',
          senderRole: isCoach ? 'coach' : 'athlete',
          senderName: isCoach ? 'Coach' : currentAthlete?.displayName ?? 'Athlete',
          body: cleaned,
          retractedAt: null,
          retractedBy: null,
          flaggedAt: null,
          flaggedBy: null,
          flagReason: '',
          flagResolvedAt: null,
          flagResolvedBy: null,
          createdAt: nowIso,
        };
        onDemoUpdate?.({
          messages: [...messages, freshMsg],
          threads: threads.map((t) =>
            t.id === selectedThread.id ? { ...t, updatedAt: nowIso } : t
          ),
        });
      }
      setDraftBody('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setBusy(false);
    }
  };

  const handleRetract = async (msg: TeamMessage) => {
    setBusy(true);
    try {
      if (isCloudSession) {
        await retractTeamMessageInCloud(msg.id);
        await onRefreshMessages();
      } else {
        onDemoUpdate?.({
          messages: messages.map((m) =>
            m.id === msg.id ? { ...m, retractedAt: new Date().toISOString() } : m
          ),
        });
      }
      onNotify('Message retracted (preserved in Head Coach audit log).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to retract message.');
    } finally {
      setBusy(false);
    }
  };

  const handleFlag = async (msg: TeamMessage) => {
    const reason = window.prompt('Optional reason for flagging this message for Head Coach review:', '') ?? '';
    setBusy(true);
    try {
      if (isCloudSession) {
        await flagTeamMessageInCloud(msg.id, reason);
        await onRefreshMessages();
      } else {
        onDemoUpdate?.({
          messages: messages.map((m) =>
            m.id === msg.id
              ? { ...m, flaggedAt: new Date().toISOString(), flagReason: reason }
              : m
          ),
        });
      }
      onNotify('Message flagged for Head Coach review.');
      setStatusMsg('Message reported to your Head Coach for moderation review.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to flag message.');
    } finally {
      setBusy(false);
    }
  };

  const handleBlockSender = (senderUserId: string, senderName: string) => {
    if (!senderUserId) return;
    if (
      !window.confirm(
        `Hide messages from ${senderName} on your device? You can unblock them at any time.`
      )
    ) {
      return;
    }
    const next = Array.from(new Set([...blockedSenderIds, senderUserId]));
    setBlockedSenderIds(next);
    saveBlockedMessageSenders(currentUserId, next);
    setStatusMsg(`Messages from ${senderName} are now hidden.`);
    onNotify(`Blocked messages from ${senderName}.`);
  };

  const handleUnblockAllSenders = () => {
    setBlockedSenderIds([]);
    saveBlockedMessageSenders(currentUserId, []);
    setStatusMsg('All previously blocked senders are now unblocked.');
    onNotify('Unblocked all senders.');
  };

  const handleResolveFlag = async (msg: TeamMessage) => {
    setBusy(true);
    try {
      if (isCloudSession) {
        await resolveFlaggedMessageInCloud(msg.id);
        await onRefreshMessages();
      } else {
        onDemoUpdate?.({
          messages: messages.map((m) =>
            m.id === msg.id ? { ...m, flagResolvedAt: new Date().toISOString() } : m
          ),
        });
      }
      onNotify('Flag marked as reviewed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to resolve flag.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleReplies = async (thread: MessageThread) => {
    setBusy(true);
    try {
      if (isCloudSession) {
        await toggleThreadRepliesInCloud(thread.id, !thread.allowAthleteReplies);
        await onRefreshMessages();
      } else {
        onDemoUpdate?.({
          threads: threads.map((t) =>
            t.id === thread.id
              ? { ...t, allowAthleteReplies: !thread.allowAthleteReplies }
              : t
          ),
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update channel replies.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportAuditCsv = () => {
    const csv = generateMessagesComplianceCsv(threads, messages, athletes);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tempohq-messaging-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div className="min-w-0">
          <h2 className="text-xl lg:text-2xl font-extrabold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[var(--brand-accent)]" />
            Team &amp; Group Messaging
          </h2>
          <p className="text-xs lg:text-sm text-[var(--text-secondary)] mt-0.5">
            FERPA &amp; SafeSport-protected team communication with Head Coach oversight and parent visibility.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCoach && (
            <button
              type="button"
              onClick={() => onToggleMessagingEnabled(!messagingEnabled)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                messagingEnabled
                  ? 'border-[var(--emerald)]/40 bg-[var(--emerald-soft)] text-[var(--emerald)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
              }`}
            >
              {messagingEnabled ? 'Messaging: ON' : 'Messaging: OFF'}
            </button>
          )}

          {isHeadCoachOrOwner && (
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 gap-1">
              <button
                type="button"
                onClick={() => setViewMode('inbox')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  viewMode === 'inbox'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Channels &amp; DMs
              </button>
              <button
                type="button"
                onClick={() => setViewMode('oversight')}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold transition ${
                  viewMode === 'oversight'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Head Coach Audit
                {unresolvedFlagsCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[var(--rose)] text-white text-[10px]">
                    {unresolvedFlagsCount}
                  </span>
                )}
              </button>
            </div>
          )}

          {isCoach && messagingEnabled && (
            <button
              type="button"
              onClick={() => setShowNewModal((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              New Thread
            </button>
          )}

          {!isCoach && !isParent && messagingEnabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleOpenOrCreateCoachThreadForAthlete()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Message Coaching Staff
            </button>
          )}
        </div>
      </div>

      {/* FERPA & SafeSport Safety Notice */}
      <div className="rounded-xl border border-[var(--brand-accent)]/35 bg-[var(--gold-soft)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-primary)]">
        <div className="flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
          <span>
            <strong>FERPA &amp; Minor-Safety Guardrails Active:</strong> Head Coach sees all program messages &bull; Linked parents always have read-only visibility into their student&apos;s threads &bull; Athlete-to-athlete DMs are disabled &bull; Messages are logged immutably.
          </span>
        </div>
        {isHeadCoachOrOwner && (
          <button
            type="button"
            onClick={handleExportAuditCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px] font-bold hover:border-[var(--brand-accent)] shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> Export Audit CSV
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] px-3 py-2 rounded-xl font-medium">
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--emerald)] bg-[var(--emerald-soft)] px-3 py-2 rounded-xl font-medium">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-[11px] font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Coach New Channel / Thread Modal Card */}
      {isCoach && showNewModal && (
        <form
          onSubmit={handleCreateChannel}
          className="rounded-2xl border border-[var(--brand-accent)]/45 bg-[var(--bg-card)] p-4 space-y-3 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Create Team Channel, Group Channel, or Coach ↔ Athlete Thread
            </h3>
            <button
              type="button"
              onClick={() => setShowNewModal(false)}
              className="text-xs text-[var(--text-muted)] hover:underline"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as MessageThreadType)}
              className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
            >
              <option value="team">Team-Wide Channel</option>
              <option value="group">Training Group Channel</option>
              <option value="direct">Coach ↔ Student Direct</option>
            </select>

            {newType === 'group' && (
              <select
                value={newGroupId}
                onChange={(e) => setNewGroupId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
              >
                <TrainingBandOptions trainingBands={trainingBands} labelSuffix=" Group" />
              </select>
            )}

            {newType === 'direct' && (
              <select
                value={newAthleteId}
                onChange={(e) => setNewAthleteId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
              >
                {activeAthletes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.displayName} ({getBandDisplayName(a.trainingGroup, trainingBands)})
                  </option>
                ))}
              </select>
            )}

            {newType !== 'direct' && (
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={
                  newType === 'team' ? 'e.g. Meet Logistics & Updates' : 'Optional channel name'
                }
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
              />
            )}
          </div>

          {newType !== 'direct' && (
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={newAllowReplies}
                onChange={(e) => setNewAllowReplies(e.target.checked)}
                className="rounded"
              />
              Allow athletes to reply in this channel (uncheck for Coach-only announcements)
            </label>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
            >
              {busy ? 'Opening...' : 'Open Thread'}
            </button>
          </div>
        </form>
      )}

      {/* HEAD COACH OVERSIGHT / FULL AUDIT LOG */}
      {isHeadCoachOrOwner && viewMode === 'oversight' ? (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Head Coach Audit Log ({oversightMessages.length} Messages)
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Complete chronological log of all program threads, including retracted and flagged messages.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 gap-1 text-xs">
              {(
                [
                  { id: 'all', label: 'All Messages' },
                  { id: 'flagged', label: `Flagged (${messages.filter((m) => m.flaggedAt).length})` },
                  { id: 'retracted', label: `Retracted (${messages.filter((m) => m.retractedAt).length})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setOversightFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-lg font-bold ${
                    oversightFilter === opt.id
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {oversightMessages.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6 text-center">
              No messages match this audit filter.
            </p>
          ) : (
            <div className="space-y-2.5">
              {oversightMessages.map((msg) => {
                const thr = threadMap.get(msg.threadId);
                return (
                  <div
                    key={msg.id}
                    className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                      msg.flaggedAt && !msg.flagResolvedAt
                        ? 'border-[var(--rose)]/50 bg-[var(--rose-soft)]/50'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-input)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-[var(--text-primary)]">{msg.senderName}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-card)] text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                          {msg.senderRole}
                        </span>
                        <span className="text-[var(--text-muted)]">in</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedThreadId(msg.threadId);
                            setViewMode('inbox');
                          }}
                          className="font-bold text-[var(--brand-accent)] hover:underline"
                        >
                          {thr?.title ?? 'Thread'}
                        </button>
                        {msg.retractedAt && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--amber-soft)] text-[var(--amber)] text-[10px] font-bold">
                            Retracted (Audit Preserved)
                          </span>
                        )}
                        {msg.flaggedAt && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--rose-soft)] text-[var(--rose)] text-[10px] font-bold">
                            <ShieldAlert className="w-3 h-3" />
                            {msg.flagResolvedAt ? 'Flag Reviewed' : 'Flagged for Review'}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatMessageTime(msg.createdAt)}
                      </span>
                    </div>

                    <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap">{msg.body}</p>

                    {msg.flagReason && (
                      <p className="text-[11px] text-[var(--rose)]">
                        <strong>Flag note:</strong> {msg.flagReason}
                      </p>
                    )}

                    {msg.flaggedAt && !msg.flagResolvedAt && (
                      <div className="pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResolveFlag(msg)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--emerald-soft)] text-[var(--emerald)] text-[11px] font-bold"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Mark Flag Reviewed
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        /* INBOX: Left Thread Rail + Right Conversation Pane */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Threads List */}
          <aside className="lg:col-span-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 space-y-3">
            <div className="space-y-1">
              <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Team &amp; Group Channels ({channelThreads.length})
              </p>
              {channelThreads.length === 0 ? (
                <p className="px-2 py-2 text-xs text-[var(--text-muted)]">No channels yet.</p>
              ) : (
                channelThreads.map((thr) => {
                  const active = thr.id === effectiveThreadId;
                  const unread = isThreadUnread(
                    thr,
                    latestMessageByThread.get(thr.id),
                    reads,
                    currentUserId
                  );
                  return (
                    <button
                      key={thr.id}
                      type="button"
                      onClick={() => setSelectedThreadId(thr.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-xs transition ${
                        active
                          ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-bold'
                          : 'hover:bg-[var(--bg-input)] text-[var(--text-primary)] font-semibold'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {thr.threadType === 'team' ? (
                          <Users className="w-3.5 h-3.5 shrink-0 text-[var(--brand-accent)]" />
                        ) : (
                          <Hash className="w-3.5 h-3.5 shrink-0 text-[var(--brand-accent)]" />
                        )}
                        <span className="truncate">{thr.title}</span>
                      </span>
                      {unread && (
                        <span className="w-2 h-2 rounded-full bg-[var(--brand-accent)] shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            <div className="space-y-1 pt-2 border-t border-[var(--border-subtle)]">
              <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Coaching Staff Direct ({directThreads.length})
              </p>
              {directThreads.length === 0 ? (
                <p className="px-2 py-2 text-xs text-[var(--text-muted)]">
                  No direct coach threads yet.
                </p>
              ) : (
                directThreads.map((thr) => {
                  const active = thr.id === effectiveThreadId;
                  const unread = isThreadUnread(
                    thr,
                    latestMessageByThread.get(thr.id),
                    reads,
                    currentUserId
                  );
                  return (
                    <button
                      key={thr.id}
                      type="button"
                      onClick={() => setSelectedThreadId(thr.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-xs transition ${
                        active
                          ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-bold'
                          : 'hover:bg-[var(--bg-input)] text-[var(--text-primary)] font-semibold'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <UserCheck className="w-3.5 h-3.5 shrink-0 text-[var(--brand-accent)]" />
                        <span className="truncate">{thr.title}</span>
                      </span>
                      {unread && (
                        <span className="w-2 h-2 rounded-full bg-[var(--brand-accent)] shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Conversation Window */}
          <section className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] flex flex-col min-h-[420px]">
            {!selectedThread ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
                <MessageSquare className="w-8 h-8 text-[var(--brand-accent)] opacity-70" />
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  Select a channel or start a monitored Coaching Staff conversation
                </p>
                <p className="text-xs text-[var(--text-muted)] max-w-md">
                  {messagingEnabled
                    ? 'All team, group, and coach messages include Head Coach oversight and automatic Parent read-only visibility.'
                    : 'Team messaging is currently turned off by your coach.'}
                </p>
              </div>
            ) : (
              <>
                <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {selectedThread.title}
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {selectedThread.threadType === 'direct'
                        ? 'Monitored Coach ↔ Athlete thread (visible to Head Coach & linked parents)'
                        : selectedThread.allowAthleteReplies
                          ? 'Open channel (athletes may reply; parents view-only)'
                          : 'Announcement channel (coaches post; athletes & parents read-only)'}
                    </p>
                  </div>
                  {isCoach && selectedThread.threadType !== 'direct' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleReplies(selectedThread)}
                      className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px] font-semibold hover:border-[var(--brand-accent)]"
                    >
                      {selectedThread.allowAthleteReplies
                        ? 'Athlete Replies: Allowed'
                        : 'Athlete Replies: Off'}
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[55vh]">
                  {blockedSenderIds.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                      <span>
                        Hiding messages from {blockedSenderIds.length} blocked{' '}
                        {blockedSenderIds.length === 1 ? 'user' : 'users'}
                        {hiddenInThreadCount > 0 ? ` (${hiddenInThreadCount} hidden in this channel)` : ''}.
                      </span>
                      <button
                        type="button"
                        onClick={handleUnblockAllSenders}
                        className="font-bold text-[var(--brand-accent)] hover:underline"
                      >
                        Unblock all
                      </button>
                    </div>
                  )}
                  {threadMessages.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] text-center py-8">
                      No messages in this thread yet.
                    </p>
                  ) : (
                    threadMessages.map((msg) => {
                      const isRetracted = Boolean(msg.retractedAt);
                      const isOwn = Boolean(currentUserId && msg.senderUserId === currentUserId);
                      return (
                        <div
                          key={msg.id}
                          className={`rounded-xl border p-3 text-xs space-y-1 ${
                            msg.flaggedAt && !msg.flagResolvedAt
                              ? 'border-[var(--rose)]/45 bg-[var(--rose-soft)]/40'
                              : isOwn
                                ? 'border-[var(--brand-accent)]/40 bg-[var(--gold-soft)]/50'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-input)]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[var(--text-primary)]">
                                {msg.senderName}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  msg.senderRole === 'athlete'
                                    ? 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                                    : 'bg-[var(--brand-primary)] text-[var(--brand-accent)]'
                                }`}
                              >
                                {msg.senderRole === 'athlete' ? 'Athlete' : 'Coach'}
                              </span>
                              {msg.flaggedAt && (
                                <span className="px-1.5 py-0.5 rounded bg-[var(--rose-soft)] text-[var(--rose)] text-[10px] font-bold">
                                  Flagged
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                {formatMessageTime(msg.createdAt)}
                              </span>
                              {!isRetracted && (
                                <button
                                  type="button"
                                  onClick={() => void handleFlag(msg)}
                                  title="Report / Flag for Head Coach review"
                                  aria-label="Flag message"
                                  className="p-1 rounded hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--rose)]"
                                >
                                  <Flag className="w-3 h-3" />
                                </button>
                              )}
                              {!isRetracted && !isOwn && (
                                <button
                                  type="button"
                                  onClick={() => handleBlockSender(msg.senderUserId, msg.senderName)}
                                  title={`Hide messages from ${msg.senderName}`}
                                  aria-label={`Hide messages from ${msg.senderName}`}
                                  className="p-1 rounded hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--rose)]"
                                >
                                  <Ban className="w-3 h-3" />
                                </button>
                              )}
                              {!isRetracted && (isOwn || isHeadCoachOrOwner) && (
                                <button
                                  type="button"
                                  onClick={() => void handleRetract(msg)}
                                  title="Retract message (retains audit record)"
                                  aria-label="Retract message"
                                  className="p-1 rounded hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--rose)]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {isRetracted ? (
                            <p className="italic text-[var(--text-muted)]">
                              Message retracted
                              {isHeadCoachOrOwner ? ` (Audit record: "${msg.body}")` : ''}
                            </p>
                          ) : (
                            <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap">
                              {msg.body}
                            </p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Composer or Read-Only Notice */}
                <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/40">
                  {isParent ? (
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] px-1 py-1">
                      <Lock className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                      <span>
                        Parent View-Only: You automatically receive read-only visibility on all team, group, and coach messages involving your student. Use the flag icon on any message to alert the Head Coach.
                      </span>
                    </div>
                  ) : !messagingEnabled ? (
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] px-1 py-1">
                      <Lock className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                      <span>
                        Team messaging is currently turned off by your coach. Past messages remain archived for review.
                      </span>
                    </div>
                  ) : !canReply ? (
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] px-1 py-1">
                      <Lock className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                      <span>
                        Replies are disabled on this announcement channel. Use Message Coaching Staff to reply directly to coaches.
                      </span>
                    </div>
                  ) : (
                    <form onSubmit={handleSendMessage} className="flex items-end gap-2">
                      <textarea
                        rows={2}
                        value={draftBody}
                        onChange={(e) => setDraftBody(e.target.value)}
                        placeholder={`Message ${selectedThread.title}...`}
                        className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm resize-none"
                      />
                      <button
                        type="submit"
                        disabled={busy || !draftBody.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50 shrink-0"
                      >
                        <Send className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                        Send
                      </button>
                    </form>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

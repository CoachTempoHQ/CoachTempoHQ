import { useMemo, useState } from 'react';
import {
  Bell,
  Edit3,
  Megaphone,
  Pin,
  PinOff,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  AnnouncementPriority,
  AnnouncementRead,
  CoachingMode,
  TeamAnnouncement,
  TrainingBand,
} from '../../types/domain';
import { formatRelativeTimestamp } from '../../lib/admin';
import { computeAnnouncementReceiptStats } from '../../lib/announcements';
import { getBandDisplayName, getBandToggleProps } from '../../lib/groupColors';

interface AnnouncementsManagerPanelProps {
  announcements: TeamAnnouncement[];
  announcementReads: AnnouncementRead[];
  trainingBands: TrainingBand[];
  coachingMode?: CoachingMode;
  defaultAuthorName: string;
  onSaveAnnouncement: (announcement: TeamAnnouncement) => void;
  onDeleteAnnouncement: (announcementId: string) => void;
}

export function AnnouncementsManagerPanel({
  announcements,
  announcementReads,
  trainingBands,
  coachingMode = 'high_school',
  defaultAuthorName,
  onSaveAnnouncement,
  onDeleteAnnouncement,
}: AnnouncementsManagerPanelProps) {
  const isAdult = coachingMode === 'adult';
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<AnnouncementPriority>('normal');
  const [targetGroups, setTargetGroups] = useState<string[]>([]);
  const [expiresDate, setExpiresDate] = useState('');
  const [isPinned, setIsPinned] = useState(true);
  const [notifyAthletes, setNotifyAthletes] = useState(true);

  const sortedAnnouncements = useMemo(
    () =>
      [...announcements].sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      }),
    [announcements]
  );

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setPriority('normal');
    setTargetGroups([]);
    setExpiresDate('');
    setIsPinned(true);
    setNotifyAthletes(true);
  };

  const handleStartEdit = (a: TeamAnnouncement) => {
    setEditingId(a.id);
    setTitle(a.title);
    setBody(a.body);
    setPriority(a.priority);
    setTargetGroups(a.targetGroups ?? []);
    setExpiresDate(a.expiresAt ? a.expiresAt.slice(0, 10) : '');
    setIsPinned(a.isPinned);
    setNotifyAthletes(a.notifyAthletes);
  };

  const toggleTargetGroup = (groupId: string) => {
    setTargetGroups((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) return;

    const nowIso = new Date().toISOString();
    const existing = editingId ? announcements.find((a) => a.id === editingId) : null;
    const expiresAt = expiresDate ? `${expiresDate}T23:59:59Z` : null;

    onSaveAnnouncement({
      id: existing?.id ?? `ANN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      title: cleanTitle,
      body: cleanBody,
      priority,
      isPinned,
      notifyAthletes,
      targetGroups,
      authorName: existing?.authorName ?? defaultAuthorName,
      expiresAt,
      createdBy: existing?.createdBy ?? null,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    });

    resetForm();
  };

  return (
    <div className="space-y-4">
      {/* Announcement Composer */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-[var(--brand-accent)]" />
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wide">
                {editingId ? 'Edit Team Announcement' : 'Post Team Announcement'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Pin important reminders at the top of the app for {isAdult ? 'runners' : 'athletes'} and send alerts. They clear it after opening.
              </p>
            </div>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Announcement Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Practice moved to Indoor Track today"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Priority
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPriority('normal')}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition ${
                    priority === 'normal'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                      : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  Notice
                </button>
                <button
                  type="button"
                  onClick={() => setPriority('urgent')}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition inline-flex items-center justify-center gap-1 ${
                    priority === 'urgent'
                      ? 'bg-[var(--rose)] text-white border-[var(--rose)]'
                      : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Urgent
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Message Details
            </label>
            <textarea
              rows={3}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write details athletes see when they open the pinned announcement..."
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Audience ({targetGroups.length === 0 ? (isAdult ? 'All Runners' : 'Entire Team') : `${targetGroups.length} selected`})
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setTargetGroups([])}
                  className={`px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                    targetGroups.length === 0
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                      : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  {isAdult ? 'All Runners' : 'All Groups'}
                </button>
                {trainingBands.map((band) => {
                  const toggle = getBandToggleProps(
                    band.id,
                    targetGroups.includes(band.id),
                    trainingBands
                  );
                  return (
                    <button
                      key={band.id}
                      type="button"
                      onClick={() => toggleTargetGroup(band.id)}
                      style={toggle.style}
                      className={`px-2.5 py-1 rounded-full text-xs font-bold border transition ${toggle.className}`}
                    >
                      {band.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Options &amp; Expiry (optional)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPinned}
                    onChange={(e) => setIsPinned(e.target.checked)}
                  />
                  <Pin className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Pin at top
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyAthletes}
                    onChange={(e) => setNotifyAthletes(e.target.checked)}
                  />
                  <Bell className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Send alert notification
                </label>

                <input
                  type="date"
                  value={expiresDate}
                  aria-label="Announcement expiration date"
                  onChange={(e) => setExpiresDate(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
            >
              {editingId ? <Send className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> : <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />}
              {editingId ? 'Save Changes' : 'Post & Pin Announcement'}
            </button>
          </div>
        </form>
      </section>

      {/* Posted Announcements History */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
          Posted Announcements ({sortedAnnouncements.length})
        </h3>

        {sortedAnnouncements.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No announcements posted yet. Use the form above to pin a message for your {isAdult ? 'runners' : 'team'}.
          </p>
        ) : (
          <div className="space-y-2.5">
            {sortedAnnouncements.map((a) => {
              const receipts = computeAnnouncementReceiptStats(a.id, announcementReads);
              const audienceText =
                a.targetGroups.length > 0
                  ? a.targetGroups.map((g) => getBandDisplayName(g, trainingBands)).join(', ')
                  : isAdult
                    ? 'All Runners'
                    : 'Entire Team';

              return (
                <div
                  key={a.id}
                  className={`p-3.5 rounded-xl border bg-[var(--bg-input)] space-y-2 ${
                    a.isPinned ? 'border-[var(--brand-accent)]/50' : 'border-[var(--border-subtle)] opacity-80'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            a.isPinned
                              ? 'bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[var(--text-primary)]'
                              : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {a.isPinned ? 'Pinned' : 'Unpinned'}
                        </span>
                        {a.priority === 'urgent' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[var(--rose-soft)] text-[var(--rose)]">
                            Urgent
                          </span>
                        )}
                        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          • {audienceText}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-[var(--text-primary)]">{a.title}</h4>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onSaveAnnouncement({
                            ...a,
                            isPinned: !a.isPinned,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        title={a.isPinned ? 'Unpin announcement' : 'Pin announcement'}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold hover:border-[var(--brand-accent)]"
                      >
                        {a.isPinned ? (
                          <>
                            <PinOff className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            Unpin
                          </>
                        ) : (
                          <>
                            <Pin className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                            Pin
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleStartEdit(a)}
                        aria-label={`Edit ${a.title}`}
                        className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Delete announcement "${a.title}"?`)) {
                            onDeleteAnnouncement(a.id);
                          }
                        }}
                        aria-label={`Delete ${a.title}`}
                        className="p-1.5 rounded-lg border border-[var(--rose)]/30 bg-[var(--rose-soft)] text-[var(--rose)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] whitespace-pre-line">
                    {a.body}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] pt-1">
                    <span>
                      Posted {formatRelativeTimestamp(a.createdAt)} by {a.authorName}
                      {a.expiresAt ? ` • Expires ${formatRelativeTimestamp(a.expiresAt)}` : ''}
                    </span>
                    <span className="font-semibold text-[var(--text-secondary)] tabular-nums">
                      {receipts.openedCount} opened • {receipts.dismissedCount} cleared
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

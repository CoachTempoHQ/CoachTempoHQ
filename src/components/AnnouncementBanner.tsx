import { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Megaphone,
  Pin,
  ShieldAlert,
} from 'lucide-react';
import type { TeamAnnouncement, TrainingBand } from '../types/domain';
import { formatRelativeTimestamp } from '../lib/admin';
import type { NotificationPermissionState } from '../lib/announcements';
import { getBandDisplayName } from '../lib/groupColors';

interface AnnouncementBannerProps {
  items: Array<{ announcement: TeamAnnouncement; opened: boolean }>;
  trainingBands?: TrainingBand[];
  isCoach: boolean;
  notificationStatus: NotificationPermissionState;
  onOpen: (announcementId: string) => void;
  onDismiss: (announcementId: string) => void;
  onEnableNotifications: () => void;
  onManageAnnouncements?: () => void;
}

export function AnnouncementBanner({
  items,
  trainingBands = [],
  isCoach,
  notificationStatus,
  onOpen,
  onDismiss,
  onEnableNotifications,
  onManageAnnouncements,
}: AnnouncementBannerProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  if (items.length === 0) return null;

  const toggleExpand = (announcement: TeamAnnouncement, alreadyOpened: boolean) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(announcement.id)) {
        next.delete(announcement.id);
      } else {
        next.add(announcement.id);
      }
      return next;
    });
    if (!alreadyOpened) {
      onOpen(announcement.id);
    }
  };

  return (
    <section aria-label="Pinned coach announcements" className="space-y-2 print-hide">
      {items.map(({ announcement, opened }) => {
        const isExpanded = expandedIds.has(announcement.id);
        const isUrgent = announcement.priority === 'urgent';
        const audienceLabel =
          announcement.targetGroups.length > 0
            ? announcement.targetGroups
                .map((g) => getBandDisplayName(g, trainingBands))
                .join(', ')
            : 'All';

        return (
          <div
            key={announcement.id}
            className={`rounded-2xl border shadow-xs transition overflow-hidden ${
              isUrgent
                ? 'border-[var(--rose)]/50 bg-[var(--rose-soft)]'
                : 'border-[var(--brand-accent)]/50 bg-[var(--gold-soft)]'
            }`}
          >
            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => toggleExpand(announcement, opened)}
                className="flex-1 min-w-[200px] flex items-center gap-2.5 text-left"
              >
                <span
                  className={`p-1.5 rounded-xl shrink-0 ${
                    isUrgent
                      ? 'bg-[var(--rose)] text-white'
                      : 'bg-[var(--brand-primary)] text-[var(--brand-accent)]'
                  }`}
                >
                  {isUrgent ? (
                    <ShieldAlert className="w-4 h-4" />
                  ) : (
                    <Megaphone className="w-4 h-4" />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      <Pin className="w-2.5 h-2.5 text-[var(--brand-accent)]" />
                      {isUrgent ? 'Urgent' : 'Pinned'}
                    </span>
                    {!opened && (
                      <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-on-primary)]">
                        New
                      </span>
                    )}
                    {announcement.targetGroups.length > 0 && (
                      <span className="text-[10px] font-semibold text-[var(--text-secondary)]">
                        • {audienceLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-bold text-[var(--text-primary)] truncate mt-0.5">
                    {announcement.title}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {notificationStatus === 'supported_default' && (
                  <button
                    type="button"
                    onClick={onEnableNotifications}
                    title="Receive alerts when coaches post announcements"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--brand-accent)]"
                  >
                    <Bell className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    <span className="hidden sm:inline">Enable Alerts</span>
                  </button>
                )}

                {isCoach && onManageAnnouncements && (
                  <button
                    type="button"
                    onClick={onManageAnnouncements}
                    className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-accent)]"
                  >
                    Manage
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => toggleExpand(announcement, opened)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
                >
                  <span>{isExpanded ? 'Hide' : opened ? 'Read Again' : 'Open to Read'}</span>
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {opened && (
                  <button
                    type="button"
                    onClick={() => onDismiss(announcement.id)}
                    title="Clear this announcement after reading"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--emerald)]/40 bg-[var(--bg-card)] text-[var(--emerald)] text-xs font-bold hover:bg-[var(--emerald-soft)] transition"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>

            {isExpanded && (
              <div className="px-4 pb-3.5 pt-2 border-t border-[var(--border-subtle)] bg-[var(--bg-card)]/90 space-y-2.5">
                <p className="text-xs sm:text-sm text-[var(--text-primary)] whitespace-pre-line leading-relaxed">
                  {announcement.body}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>
                    Posted by <strong className="text-[var(--text-secondary)]">{announcement.authorName}</strong>{' '}
                    • {formatRelativeTimestamp(announcement.createdAt)}
                    {announcement.expiresAt
                      ? ` • Expires ${formatRelativeTimestamp(announcement.expiresAt)}`
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDismiss(announcement.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--emerald-soft)] border border-[var(--emerald)]/40 text-[var(--emerald)] text-xs font-bold hover:opacity-90"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Clear Announcement
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

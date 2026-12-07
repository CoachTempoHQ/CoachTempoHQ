import type { AnnouncementRead, TeamAnnouncement } from '../types/domain';

const NOTIFIED_ANNOUNCEMENTS_KEY = 'cdh_notified_announcements_v1';

export type NotificationPermissionState =
  | 'supported_default'
  | 'granted'
  | 'denied'
  | 'unsupported';

function getStorage(): Storage | null {
  return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
    ? globalThis.localStorage
    : null;
}

export function isAnnouncementExpired(
  announcement: TeamAnnouncement,
  nowIso = new Date().toISOString()
): boolean {
  if (!announcement.expiresAt) return false;
  const expTime = new Date(announcement.expiresAt).getTime();
  const nowTime = new Date(nowIso).getTime();
  if (!Number.isFinite(expTime) || !Number.isFinite(nowTime)) return false;
  return expTime < nowTime;
}

export function matchesAnnouncementAudience(
  announcement: TeamAnnouncement,
  athleteGroup: string | null | undefined,
  isCoach: boolean
): boolean {
  if (isCoach) return true;
  if (!announcement.targetGroups || announcement.targetGroups.length === 0) return true;
  if (!athleteGroup) return false;
  return announcement.targetGroups.includes(athleteGroup);
}

export function getVisiblePinnedAnnouncements(
  announcements: TeamAnnouncement[],
  reads: AnnouncementRead[],
  opts: {
    userId: string;
    athleteGroup: string | null;
    isCoach: boolean;
    nowIso?: string;
  }
): Array<{ announcement: TeamAnnouncement; opened: boolean }> {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const readMap = new Map<string, AnnouncementRead>();
  for (const r of reads) {
    if (r.userId === opts.userId) {
      readMap.set(r.announcementId, r);
    }
  }

  return announcements
    .filter((a) => {
      if (!a.isPinned) return false;
      if (isAnnouncementExpired(a, nowIso)) return false;
      if (!matchesAnnouncementAudience(a, opts.athleteGroup, opts.isCoach)) return false;
      const read = readMap.get(a.id);
      if (read?.dismissedAt) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.priority !== b.priority) {
        return a.priority === 'urgent' ? -1 : 1;
      }
      return b.createdAt.localeCompare(a.createdAt);
    })
    .map((announcement) => {
      const read = readMap.get(announcement.id);
      return {
        announcement,
        opened: Boolean(read?.openedAt),
      };
    });
}

export function computeAnnouncementReceiptStats(
  announcementId: string,
  reads: AnnouncementRead[]
): { openedCount: number; dismissedCount: number } {
  let openedCount = 0;
  let dismissedCount = 0;
  for (const r of reads) {
    if (r.announcementId !== announcementId) continue;
    if (r.openedAt) openedCount++;
    if (r.dismissedAt) dismissedCount++;
  }
  return { openedCount, dismissedCount };
}

export function getNotificationPermissionStatus(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = Notification.permission;
  if (perm === 'granted') return 'granted';
  if (perm === 'denied') return 'denied';
  return 'supported_default';
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') return 'granted';
    if (result === 'denied') return 'denied';
    return 'supported_default';
  } catch {
    return getNotificationPermissionStatus();
  }
}

export function loadNotifiedAnnouncementIds(): Set<string> {
  const storage = getStorage();
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(NOTIFIED_ANNOUNCEMENTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

export function markAnnouncementNotified(id: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const current = loadNotifiedAnnouncementIds();
    current.add(id);
    const trimmed = Array.from(current).slice(-100);
    storage.setItem(NOTIFIED_ANNOUNCEMENTS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

export async function notifyForAnnouncement(
  announcement: TeamAnnouncement,
  teamName: string
): Promise<boolean> {
  if (!announcement.notifyAthletes) return false;
  if (getNotificationPermissionStatus() !== 'granted') return false;
  const seen = loadNotifiedAnnouncementIds();
  if (seen.has(announcement.id)) return false;

  markAnnouncementNotified(announcement.id);

  const prefix = announcement.priority === 'urgent' ? 'URGENT: ' : '';
  const title = `${teamName} — ${prefix}${announcement.title}`;
  const body =
    announcement.body.length > 140
      ? `${announcement.body.slice(0, 137).trimEnd()}...`
      : announcement.body;

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          tag: `announcement-${announcement.id}`,
        });
        return true;
      }
    }
    if (typeof Notification !== 'undefined') {
      new Notification(title, {
        body,
        tag: `announcement-${announcement.id}`,
      });
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

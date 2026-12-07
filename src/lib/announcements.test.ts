import { describe, expect, it } from 'vitest';
import type { AnnouncementRead, TeamAnnouncement } from '../types/domain';
import {
  computeAnnouncementReceiptStats,
  getVisiblePinnedAnnouncements,
  isAnnouncementExpired,
  matchesAnnouncementAudience,
} from './announcements';

const BASE_ANN: TeamAnnouncement = {
  id: 'ANN-1',
  programId: 'cathedral',
  title: 'Bus Departure Time',
  body: 'Bus leaves Gate 2 at 7:30a sharp.',
  priority: 'normal',
  isPinned: true,
  notifyAthletes: true,
  targetGroups: [],
  authorName: 'Coach',
  expiresAt: null,
  createdAt: '2026-12-07T12:00:00Z',
  updatedAt: '2026-12-07T12:00:00Z',
};

describe('Team announcements engine', () => {
  it('checks expiry accurately against nowIso', () => {
    expect(isAnnouncementExpired(BASE_ANN, '2026-12-07T13:00:00Z')).toBe(false);
    expect(
      isAnnouncementExpired(
        { ...BASE_ANN, expiresAt: '2026-12-07T12:30:00Z' },
        '2026-12-07T13:00:00Z'
      )
    ).toBe(true);
    expect(
      isAnnouncementExpired(
        { ...BASE_ANN, expiresAt: '2026-12-08T12:30:00Z' },
        '2026-12-07T13:00:00Z'
      )
    ).toBe(false);
  });

  it('filters announcements by target training band while keeping all visible for coaches', () => {
    const blueOnly: TeamAnnouncement = { ...BASE_ANN, id: 'ANN-BLUE', targetGroups: ['Blue'] };
    expect(matchesAnnouncementAudience(BASE_ANN, 'Red', false)).toBe(true);
    expect(matchesAnnouncementAudience(blueOnly, 'Blue', false)).toBe(true);
    expect(matchesAnnouncementAudience(blueOnly, 'Red', false)).toBe(false);
    expect(matchesAnnouncementAudience(blueOnly, 'Red', true)).toBe(true);
  });

  it('supports clear-after-open visibility and urgent-first sorting', () => {
    const urgentAnn: TeamAnnouncement = {
      ...BASE_ANN,
      id: 'ANN-URGENT',
      priority: 'urgent',
      createdAt: '2026-12-07T11:00:00Z',
    };
    const newerNormal: TeamAnnouncement = {
      ...BASE_ANN,
      id: 'ANN-NORMAL',
      createdAt: '2026-12-07T14:00:00Z',
    };
    const dismissedAnn: TeamAnnouncement = {
      ...BASE_ANN,
      id: 'ANN-CLEARED',
      createdAt: '2026-12-07T15:00:00Z',
    };
    const unpinnedAnn: TeamAnnouncement = {
      ...BASE_ANN,
      id: 'ANN-UNPINNED',
      isPinned: false,
    };

    const reads: AnnouncementRead[] = [
      {
        announcementId: 'ANN-NORMAL',
        userId: 'user-1',
        openedAt: '2026-12-07T14:10:00Z',
        dismissedAt: null,
      },
      {
        announcementId: 'ANN-CLEARED',
        userId: 'user-1',
        openedAt: '2026-12-07T15:05:00Z',
        dismissedAt: '2026-12-07T15:06:00Z',
      },
    ];

    const visible = getVisiblePinnedAnnouncements(
      [newerNormal, urgentAnn, dismissedAnn, unpinnedAnn],
      reads,
      {
        userId: 'user-1',
        athleteGroup: 'Blue',
        isCoach: false,
        nowIso: '2026-12-07T16:00:00Z',
      }
    );

    expect(visible.map((v) => v.announcement.id)).toEqual(['ANN-URGENT', 'ANN-NORMAL']);
    expect(visible[0].opened).toBe(false);
    expect(visible[1].opened).toBe(true);
  });

  it('computes opened and cleared receipt counts per announcement', () => {
    const reads: AnnouncementRead[] = [
      {
        announcementId: 'ANN-1',
        userId: 'u1',
        openedAt: '2026-12-07T12:05:00Z',
        dismissedAt: '2026-12-07T12:06:00Z',
      },
      {
        announcementId: 'ANN-1',
        userId: 'u2',
        openedAt: '2026-12-07T12:10:00Z',
        dismissedAt: null,
      },
      {
        announcementId: 'ANN-OTHER',
        userId: 'u1',
        openedAt: '2026-12-07T12:10:00Z',
        dismissedAt: '2026-12-07T12:12:00Z',
      },
    ];

    expect(computeAnnouncementReceiptStats('ANN-1', reads)).toEqual({
      openedCount: 2,
      dismissedCount: 1,
    });
  });
});

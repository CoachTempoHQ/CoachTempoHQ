import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canUserReplyToThread,
  countUnreadThreads,
  generateMessagesComplianceCsv,
  isHeadCoachOrOwner,
  loadBlockedMessageSenders,
  saveBlockedMessageSenders,
} from './messaging';
import type { Athlete, Coach, MessageRead, MessageThread, TeamMessage } from '../types/domain';

function makeThread(overrides: Partial<MessageThread> = {}): MessageThread {
  return {
    id: 'thr-1',
    programId: 'prog-1',
    threadType: 'team',
    title: 'Team Channel',
    targetGroup: null,
    athleteId: null,
    allowAthleteReplies: true,
    createdBy: 'coach-1',
    createdAt: '2026-12-13T10:00:00.000Z',
    updatedAt: '2026-12-13T12:00:00.000Z',
    ...overrides,
  };
}

function makeMessage(overrides: Partial<TeamMessage> = {}): TeamMessage {
  return {
    id: 'msg-1',
    programId: 'prog-1',
    threadId: 'thr-1',
    senderUserId: 'coach-1',
    senderRole: 'coach',
    senderName: 'Coach Demo',
    body: 'Practice at 3:45 PM today.',
    retractedAt: null,
    retractedBy: null,
    flaggedAt: null,
    flaggedBy: null,
    flagReason: '',
    flagResolvedAt: null,
    flagResolvedBy: null,
    createdAt: '2026-12-13T12:00:00.000Z',
    ...overrides,
  };
}

describe('isHeadCoachOrOwner', () => {
  const assistantCoach: Coach = {
    id: 'c-2',
    programId: 'prog-1',
    firstName: 'Assistant',
    lastName: 'Coach',
    displayName: 'Assistant Coach',
    roleTitle: 'Assistant Coach',
    isActive: true,
  };
  const headCoach: Coach = {
    id: 'c-1',
    programId: 'prog-1',
    firstName: 'Head',
    lastName: 'Coach',
    displayName: 'Head Coach',
    roleTitle: 'Head Coach',
    isActive: true,
  };

  it('recognizes admin, subscription owner, or head/private/director/owner roleTitle', () => {
    expect(
      isHeadCoachOrOwner({
        isAdmin: true,
        currentUserId: 'u-x',
        currentCoach: assistantCoach,
        coaches: [headCoach, assistantCoach],
      })
    ).toBe(true);

    expect(
      isHeadCoachOrOwner({
        isAdmin: false,
        currentUserId: 'u-2',
        currentCoach: assistantCoach,
        coaches: [headCoach, assistantCoach],
        subscription: {
          programId: 'prog-1',
          planTier: 'hs_program',
          billingInterval: 'annual',
          status: 'active',
          ownerUserId: 'u-2',
          athleteLimit: 100,
          trialEndsAt: null,
          currentPeriodEnd: null,
          pausedAt: null,
          promoCodeUsed: null,
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          stripePriceId: null,
          cancelAtPeriodEnd: false,
          updatedAt: '2026-12-13T00:00:00.000Z',
        },
      })
    ).toBe(true);

    expect(
      isHeadCoachOrOwner({
        isAdmin: false,
        currentUserId: 'u-1',
        currentCoach: headCoach,
        coaches: [headCoach, assistantCoach],
      })
    ).toBe(true);
  });

  it('denies non-owner assistant coach when multiple active coaches exist', () => {
    expect(
      isHeadCoachOrOwner({
        isAdmin: false,
        currentUserId: 'u-2',
        currentCoach: assistantCoach,
        coaches: [headCoach, assistantCoach],
      })
    ).toBe(false);
  });
});

describe('canUserReplyToThread', () => {
  const athlete = { id: 'ath-1', trainingGroup: 'Blue' };

  it('blocks everyone when messaging is disabled', () => {
    expect(
      canUserReplyToThread({
        role: 'coach',
        thread: makeThread(),
        athlete: null,
        messagingEnabled: false,
      })
    ).toBe(false);
  });

  it('always keeps parents view-only', () => {
    expect(
      canUserReplyToThread({
        role: 'parent',
        thread: makeThread({ threadType: 'direct', athleteId: 'ath-1' }),
        athlete,
        messagingEnabled: true,
      })
    ).toBe(false);
  });

  it('allows athletes only in team/group with replies enabled (matching group) or their own direct thread', () => {
    expect(
      canUserReplyToThread({
        role: 'athlete',
        thread: makeThread({ threadType: 'team', allowAthleteReplies: true }),
        athlete,
        messagingEnabled: true,
      })
    ).toBe(true);

    expect(
      canUserReplyToThread({
        role: 'athlete',
        thread: makeThread({ threadType: 'team', allowAthleteReplies: false }),
        athlete,
        messagingEnabled: true,
      })
    ).toBe(false);

    expect(
      canUserReplyToThread({
        role: 'athlete',
        thread: makeThread({ threadType: 'group', targetGroup: 'Blue', allowAthleteReplies: true }),
        athlete,
        messagingEnabled: true,
      })
    ).toBe(true);

    expect(
      canUserReplyToThread({
        role: 'athlete',
        thread: makeThread({ threadType: 'group', targetGroup: 'Gold', allowAthleteReplies: true }),
        athlete,
        messagingEnabled: true,
      })
    ).toBe(false);

    expect(
      canUserReplyToThread({
        role: 'athlete',
        thread: makeThread({ threadType: 'direct', athleteId: 'ath-1' }),
        athlete,
        messagingEnabled: true,
      })
    ).toBe(true);

    expect(
      canUserReplyToThread({
        role: 'athlete',
        thread: makeThread({ threadType: 'direct', athleteId: 'ath-2' }),
        athlete,
        messagingEnabled: true,
      })
    ).toBe(false);
  });
});

describe('countUnreadThreads', () => {
  it('ignores own messages and compares latest message timestamp to lastReadAt', () => {
    const threads = [makeThread({ id: 'thr-1' }), makeThread({ id: 'thr-2' })];
    const messages = [
      makeMessage({
        id: 'm1',
        threadId: 'thr-1',
        senderUserId: 'u-other',
        createdAt: '2026-12-13T12:00:00.000Z',
      }),
      makeMessage({
        id: 'm2',
        threadId: 'thr-2',
        senderUserId: 'u-me',
        createdAt: '2026-12-13T12:05:00.000Z',
      }),
    ];
    const reads: MessageRead[] = [
      { threadId: 'thr-1', userId: 'u-me', lastReadAt: '2026-12-13T11:00:00.000Z' },
    ];
    expect(countUnreadThreads(threads, messages, reads, 'u-me')).toBe(1);

    const updatedReads: MessageRead[] = [
      { threadId: 'thr-1', userId: 'u-me', lastReadAt: '2026-12-13T12:00:00.000Z' },
    ];
    expect(countUnreadThreads(threads, messages, updatedReads, 'u-me')).toBe(0);
  });
});

describe('generateMessagesComplianceCsv', () => {
  it('preserves retracted original text, flag reasons, and Escapes quotes/commas cleanly', () => {
    const athletes: Athlete[] = [
      {
        id: 'ath-demo',
        programId: 'prog-1',
        firstName: 'Jordan',
        lastName: 'Runner',
        displayName: 'Jordan Runner',
        aliases: [],
        gradYear: 2027,
        gender: 'X',
        trainingGroup: 'Blue',
        postseasonGroup: null,
        manualVdot: 50,
        isActive: true,
      },
    ];
    const threads = [
      makeThread({
        id: 'thr-direct',
        threadType: 'direct',
        title: 'Coach & Jordan Runner',
        athleteId: 'ath-demo',
      }),
    ];
    const messages = [
      makeMessage({
        id: 'm-ret',
        threadId: 'thr-direct',
        body: 'Original message, "retracted"',
        retractedAt: '2026-12-13T13:00:00.000Z',
        flaggedAt: '2026-12-13T13:05:00.000Z',
        flagReason: 'Tone review',
      }),
    ];
    const csv = generateMessagesComplianceCsv(threads, messages, athletes);
    expect(csv).toContain('Timestamp,Thread Type,Channel / Thread,Student,Sender Name');
    expect(csv).toContain('"Original message, ""retracted"""');
    expect(csv).toContain('2026-12-13T13:00:00.000Z');
    expect(csv).toContain('Tone review');
    expect(csv).toContain('Jordan Runner');
  });
});

describe('blocked message senders persistence', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        clear: () => {
          store.clear();
        },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists unique blocked sender IDs isolated per user ID', () => {
    expect(loadBlockedMessageSenders('user-a')).toEqual([]);
    saveBlockedMessageSenders('user-a', ['sender-1', 'sender-1', 'sender-2', '']);
    saveBlockedMessageSenders('user-b', ['sender-9']);

    expect(loadBlockedMessageSenders('user-a')).toEqual(['sender-1', 'sender-2']);
    expect(loadBlockedMessageSenders('user-b')).toEqual(['sender-9']);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildBulkInviteEmailDraft,
  buildInviteEmailDraft,
  buildInviteUrl,
  clearPendingInviteCode,
  extractInviteCodeFromSearch,
  generatePersonalInviteCode,
  getUnregisteredAthletes,
  loadPendingInviteCode,
  savePendingInviteCode,
} from './invites';
import type { Athlete, ProgramMemberProfile } from '../types/domain';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('Invite link and email draft helpers', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
    });
  });

  it('extracts and normalizes invite codes from query strings', () => {
    expect(extractInviteCodeFromSearch('?invite=irish-27')).toBe('IRISH-27');
    expect(extractInviteCodeFromSearch('?foo=1&code=alex-4k9p')).toBe('ALEX-4K9P');
    expect(extractInviteCodeFromSearch('')).toBeNull();
    expect(extractInviteCodeFromSearch('?invite=   ')).toBeNull();
  });

  it('builds clean pre-filled invite URLs and strips hashes', () => {
    expect(
      buildInviteUrl('alex-4k9p', 'https://bgross19.github.io/cathedral-distance-hub/#tab')
    ).toBe('https://bgross19.github.io/cathedral-distance-hub/?invite=ALEX-4K9P');
    expect(buildInviteUrl('TM JOIN', 'https://example.com/app')).toBe(
      'https://example.com/app?invite=TM+JOIN'
    );
  });

  it('generates collision-free personal invite codes from athlete first names', () => {
    const code = generatePersonalInviteCode(
      { firstName: 'Alex!', lastName: 'Rivera' },
      ['ALEX-AAAA']
    );
    expect(code).toMatch(/^ALEX-[A-Z0-9]{4}$/);
    expect(code).not.toBe('ALEX-AAAA');

    const fallback = generatePersonalInviteCode({ firstName: 'A', lastName: 'Lee' }, []);
    expect(fallback).toMatch(/^RUN-[A-Z0-9]{4}$/);
  });

  it('builds mailto and Gmail compose drafts containing recipient, URL, and fallback code', () => {
    const inviteUrl = 'https://bgross19.github.io/cathedral-distance-hub/?invite=ALEX-7K4M';
    const draft = buildInviteEmailDraft({
      code: 'alex-7k4m',
      inviteUrl,
      teamName: 'TM Distance',
      recipientEmail: 'alex@example.com',
      recipientName: 'Alex',
      targetRole: 'athlete',
      coachingMode: 'adult',
    });

    expect(draft.to).toBe('alex@example.com');
    expect(draft.subject).toContain('TM Distance');
    expect(draft.body).toContain('Hi Alex,');
    expect(draft.body).toContain(inviteUrl);
    expect(draft.body).toContain('ALEX-7K4M');
    expect(draft.mailtoHref.startsWith('mailto:alex%40example.com?')).toBe(true);
    expect(draft.mailtoHref).toContain(encodeURIComponent(inviteUrl));
    expect(draft.gmailHref).toContain('https://mail.google.com/mail/?view=cm&fs=1');
    expect(draft.gmailHref).toContain(encodeURIComponent('alex@example.com'));
  });

  it('persists and clears pending invite codes in localStorage', () => {
    expect(loadPendingInviteCode()).toBeNull();
    savePendingInviteCode('irish-xc-27');
    expect(loadPendingInviteCode()).toBe('IRISH-XC-27');
    clearPendingInviteCode();
    expect(loadPendingInviteCode()).toBeNull();
  });

  it('identifies unregistered active athletes by linked ID or email and builds BCC drafts', () => {
    const makeAth = (id: string, email?: string, isActive = true): Athlete => ({
      id,
      firstName: 'First',
      lastName: id,
      displayName: `Runner ${id}`,
      aliases: [],
      gradYear: 2027,
      gender: 'F',
      trainingGroup: 'Blue',
      postseasonGroup: null,
      manualVdot: null,
      isActive,
      ...(email ? { email } : {}),
    });

    const athletes: Athlete[] = [
      makeAth('A1', 'a1@example.com'),
      makeAth('A2', 'a2@example.com'),
      makeAth('A3', 'a3@example.com'),
      makeAth('A4'),
      makeAth('A5', 'inactive@example.com', false),
    ];
    const profiles: ProgramMemberProfile[] = [
      {
        userId: 'u1',
        email: 'different@example.com',
        role: 'athlete',
        athleteId: 'A1',
        coachId: null,
        displayName: 'Runner A1',
      },
      {
        userId: 'u2',
        email: 'A2@example.com',
        role: 'athlete',
        athleteId: null,
        coachId: null,
        displayName: 'Runner A2',
      },
    ];

    const summary = getUnregisteredAthletes(athletes, profiles);
    expect(Array.from(summary.registeredIds)).toEqual(['A1', 'A2']);
    expect(summary.unregistered.map((a) => a.id)).toEqual(['A3', 'A4']);
    expect(summary.withEmail.map((a) => a.id)).toEqual(['A3']);
    expect(summary.missingEmail.map((a) => a.id)).toEqual(['A4']);

    const bulk = buildBulkInviteEmailDraft({
      code: 'IRISH-27',
      inviteUrl: 'https://bgross19.github.io/cathedral-distance-hub/?invite=IRISH-27',
      teamName: 'Cathedral Distance',
      bccEmails: ['a3@example.com', 'A3@example.com', '  ', 'coach-note@example.com'],
    });
    expect(bulk.bccEmails).toEqual(['a3@example.com', 'coach-note@example.com']);
    expect(bulk.mailtoHref).toContain('bcc=a3%40example.com%2Ccoach-note%40example.com');
    expect(bulk.gmailHref).toContain('bcc=a3%40example.com%2Ccoach-note%40example.com');
    expect(bulk.isLongRecipientList).toBe(false);
  });

  it('uses TempoHQ platform branding for owner setup drafts, empty fallbacks, and email footers', () => {
    const ownerDraft = buildInviteEmailDraft({
      code: 'NEW-COACH-26',
      inviteUrl: 'https://bgross19.github.io/cathedral-distance-hub/?invite=NEW-COACH-26',
      teamName: 'Cathedral Distance Hub',
      recipientEmail: 'coach@example.com',
      targetRole: 'program_owner',
    });

    expect(ownerDraft.subject).toBe('Set up your coaching workspace on TempoHQ');
    expect(ownerDraft.body).toContain('set up your own coaching workspace on TempoHQ.');
    expect(ownerDraft.body).toContain('Powered by TempoHQ');

    const fallbackDraft = buildInviteEmailDraft({
      code: 'JOIN-26',
      inviteUrl: 'https://bgross19.github.io/cathedral-distance-hub/?invite=JOIN-26',
      teamName: '   ',
      targetRole: 'athlete',
    });
    expect(fallbackDraft.subject).toBe("You're invited to join TempoHQ");
    expect(fallbackDraft.body).toContain('Powered by TempoHQ');

    const tenantDraft = buildInviteEmailDraft({
      code: 'IRISH-27',
      inviteUrl: 'https://bgross19.github.io/cathedral-distance-hub/?invite=IRISH-27',
      teamName: 'Cathedral Distance Hub',
      targetRole: 'athlete',
    });
    expect(tenantDraft.subject).toBe("You're invited to join Cathedral Distance Hub");
    expect(tenantDraft.body).toContain('Cathedral Distance Hub roster');
    expect(tenantDraft.body).toContain('Powered by TempoHQ');
  });
});

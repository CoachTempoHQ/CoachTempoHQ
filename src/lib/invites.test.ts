import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildInviteEmailDraft,
  buildInviteUrl,
  clearPendingInviteCode,
  extractInviteCodeFromSearch,
  generatePersonalInviteCode,
  loadPendingInviteCode,
  savePendingInviteCode,
} from './invites';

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
});

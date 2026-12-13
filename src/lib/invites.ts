import type { Athlete, CoachingMode, ProgramMemberProfile } from '../types/domain';
import { PLATFORM_NAME } from './platform';

const PENDING_INVITE_KEY = 'cdh_pending_invite_code_v1';
const DEFAULT_APP_URL = 'https://coachtempohq.github.io/CoachTempoHQ/';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function getStorage(): Storage | null {
  return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
    ? globalThis.localStorage
    : null;
}

export function normalizeInviteCode(raw: string | null | undefined): string {
  return (raw ?? '').trim().toUpperCase();
}

export function extractInviteCodeFromSearch(search: string): string | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const raw = params.get('invite') ?? params.get('code');
    const normalized = normalizeInviteCode(raw);
    return normalized || null;
  } catch {
    return null;
  }
}

export function buildInviteUrl(code: string, baseUrl?: string): string {
  const cleanCode = normalizeInviteCode(code);
  const resolvedBase =
    baseUrl ??
    (typeof window !== 'undefined' && window.location
      ? `${window.location.origin}${window.location.pathname}`
      : DEFAULT_APP_URL);
  const url = new URL(resolvedBase, DEFAULT_APP_URL);
  url.searchParams.set('invite', cleanCode);
  url.hash = '';
  return url.toString();
}

export function generatePersonalInviteCode(
  athlete: Pick<Athlete, 'firstName' | 'lastName'>,
  existingCodes: string[]
): string {
  const existing = new Set(existingCodes.map((c) => normalizeInviteCode(c)));
  const rawLetters = `${athlete.firstName ?? ''}`.replace(/[^a-zA-Z]/g, '').toUpperCase();
  const prefix = rawLetters.length >= 2 ? rawLetters.slice(0, 6) : 'RUN';

  for (let attempt = 0; attempt < 20; attempt++) {
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    const candidate = `${prefix}-${suffix}`;
    if (!existing.has(candidate)) return candidate;
  }

  return `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export interface InviteEmailDraft {
  to: string;
  subject: string;
  body: string;
  mailtoHref: string;
  gmailHref: string;
}

export function buildInviteEmailDraft(opts: {
  code: string;
  inviteUrl: string;
  teamName: string;
  recipientEmail?: string;
  recipientName?: string;
  targetRole: 'athlete' | 'coach' | 'parent' | 'program_owner';
  coachingMode?: CoachingMode;
}): InviteEmailDraft {
  const cleanCode = normalizeInviteCode(opts.code);
  const to = (opts.recipientEmail ?? '').trim();
  const recipientName = (opts.recipientName ?? '').trim();
  const teamName = opts.teamName.trim() || PLATFORM_NAME;
  const greeting = recipientName ? `Hi ${recipientName},` : 'Hi there,';

  const roleLine =
    opts.targetRole === 'coach'
      ? `You're invited to join the coaching staff for ${teamName}.`
      : opts.targetRole === 'parent'
        ? `You're invited to link a Parent / Guardian view-only account for your student-athlete on ${teamName}.`
        : opts.targetRole === 'program_owner'
          ? `You're invited to set up your own coaching workspace on ${PLATFORM_NAME}.`
          : opts.coachingMode === 'adult'
            ? `You're invited to join ${teamName} so you can view your workouts, training paces, and log runs.`
            : `You're invited to join the ${teamName} roster to view your training schedule, paces, and log runs.`;

  const subject =
    opts.targetRole === 'program_owner'
      ? `Set up your coaching workspace on ${PLATFORM_NAME}`
      : opts.targetRole === 'coach'
        ? `Coach invite for ${teamName}`
        : opts.targetRole === 'parent'
          ? `Parent View-Only Invite for ${teamName}`
          : `You're invited to join ${teamName}`;

  const body = [
    greeting,
    '',
    roleLine,
    '',
    '1. Open your pre-built invite link:',
    opts.inviteUrl,
    '',
    '2. Sign in with Google or email, then tap Finish Setup.',
    '',
    `If asked for a code directly, enter: ${cleanCode}`,
    '',
    '--',
    `Powered by ${PLATFORM_NAME}`,
  ].join('\n');

  const queryParams = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const mailtoHref = to ? `mailto:${encodeURIComponent(to)}?${queryParams}` : `mailto:?${queryParams}`;
  const gmailHref = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return { to, subject, body, mailtoHref, gmailHref };
}

export interface UnregisteredAthletesSummary {
  registeredIds: Set<string>;
  unregistered: Athlete[];
  withEmail: Athlete[];
  missingEmail: Athlete[];
}

export function getUnregisteredAthletes(
  athletes: Athlete[],
  memberProfiles: ProgramMemberProfile[]
): UnregisteredAthletesSummary {
  const registeredAthleteIds = new Set<string>();
  const registeredEmails = new Set<string>();

  for (const profile of memberProfiles) {
    if (profile.athleteId) registeredAthleteIds.add(profile.athleteId);
    const cleanEmail = (profile.email ?? '').trim().toLowerCase();
    if (cleanEmail) registeredEmails.add(cleanEmail);
  }

  const registeredIds = new Set<string>();
  const unregistered: Athlete[] = [];
  const withEmail: Athlete[] = [];
  const missingEmail: Athlete[] = [];

  for (const a of athletes) {
    if (!a.isActive) continue;
    const cleanAthEmail = (a.email ?? '').trim().toLowerCase();
    const isRegistered =
      registeredAthleteIds.has(a.id) || (cleanAthEmail !== '' && registeredEmails.has(cleanAthEmail));
    if (isRegistered) {
      registeredIds.add(a.id);
    } else {
      unregistered.push(a);
      if (cleanAthEmail) withEmail.push(a);
      else missingEmail.push(a);
    }
  }

  return { registeredIds, unregistered, withEmail, missingEmail };
}

export interface BulkInviteEmailDraft {
  bccEmails: string[];
  subject: string;
  body: string;
  mailtoHref: string;
  gmailHref: string;
  isLongRecipientList: boolean;
}

export function buildBulkInviteEmailDraft(opts: {
  code: string;
  inviteUrl: string;
  teamName: string;
  bccEmails: string[];
  coachingMode?: CoachingMode;
}): BulkInviteEmailDraft {
  const cleanCode = normalizeInviteCode(opts.code);
  const bccSet = new Set<string>();
  for (const raw of opts.bccEmails) {
    const clean = raw.trim().toLowerCase();
    if (clean) bccSet.add(clean);
  }
  const bccEmails = Array.from(bccSet);
  const bccJoined = bccEmails.join(',');

  const teamName = opts.teamName.trim() || PLATFORM_NAME;
  const draft = buildInviteEmailDraft({
    code: cleanCode,
    inviteUrl: opts.inviteUrl,
    teamName,
    targetRole: 'athlete',
    coachingMode: opts.coachingMode,
  });

  const bccParam = bccJoined ? `bcc=${encodeURIComponent(bccJoined)}&` : '';
  const mailtoHref = `mailto:?${bccParam}subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
  const gmailHref = `https://mail.google.com/mail/?view=cm&fs=1&${bccJoined ? `bcc=${encodeURIComponent(bccJoined)}&` : ''}su=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;

  return {
    bccEmails,
    subject: draft.subject,
    body: draft.body,
    mailtoHref,
    gmailHref,
    isLongRecipientList: mailtoHref.length > 1800,
  };
}

export function loadPendingInviteCode(): string | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const clean = normalizeInviteCode(storage.getItem(PENDING_INVITE_KEY));
    return clean || null;
  } catch {
    return null;
  }
}

export function savePendingInviteCode(code: string | null): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const clean = normalizeInviteCode(code);
    if (clean) {
      storage.setItem(PENDING_INVITE_KEY, clean);
    } else {
      storage.removeItem(PENDING_INVITE_KEY);
    }
  } catch {
    // ignore storage quota failures
  }
}

export function clearPendingInviteCode(): void {
  savePendingInviteCode(null);
}

export function captureInviteCodeFromWindow(): string | null {
  if (typeof window === 'undefined' || !window.location) {
    return loadPendingInviteCode();
  }
  const fromUrl = extractInviteCodeFromSearch(window.location.search);
  if (fromUrl) {
    savePendingInviteCode(fromUrl);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      url.searchParams.delete('code');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, '', nextUrl);
    } catch {
      // ignore history errors
    }
    return fromUrl;
  }
  return loadPendingInviteCode();
}

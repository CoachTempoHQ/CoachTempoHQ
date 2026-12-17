import type { DisciplineId, TrainingBand } from '../types/domain';
import { VALID_DISCIPLINE_IDS, getBandDiscipline } from './disciplines';

export const CATHEDRAL_EMAIL_DOMAIN = 'gocathedral.com';

export const COMMON_CONSUMER_EMAIL_DOMAINS = new Set<string>([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
]);

const EMAIL_DOMAIN_FQDN_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

export function extractEmailDomain(email: string | null | undefined): string {
  const clean = (email ?? '').trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx < 0) return '';
  return clean.slice(atIdx + 1);
}

export function normalizeEmailDomainInput(raw: string): string {
  let clean = (raw ?? '').trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) {
    clean = clean.slice(clean.lastIndexOf('@') + 1).trim();
  }
  return clean.replace(/^@+/, '');
}

export function isValidEmailDomain(domain: string): boolean {
  const clean = normalizeEmailDomainInput(domain);
  return Boolean(clean && EMAIL_DOMAIN_FQDN_RE.test(clean));
}

export function parseAllowedDomainsInput(raw: string): {
  domains: string[];
  invalidTokens: string[];
  consumerWarnings: string[];
} {
  const tokens = (raw ?? '')
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const domains: string[] = [];
  const invalidTokens: string[] = [];
  const consumerWarnings: string[] = [];

  for (const token of tokens) {
    const normalized = normalizeEmailDomainInput(token);
    if (!normalized || !EMAIL_DOMAIN_FQDN_RE.test(normalized)) {
      if (!invalidTokens.includes(token)) invalidTokens.push(token);
      continue;
    }
    if (!domains.includes(normalized)) {
      domains.push(normalized);
      if (COMMON_CONSUMER_EMAIL_DOMAINS.has(normalized)) {
        consumerWarnings.push(normalized);
      }
    }
  }

  return { domains, invalidTokens, consumerWarnings };
}

export function doesEmailMatchDomains(
  email: string | null | undefined,
  domains: string[] | null | undefined
): boolean {
  if (!domains || domains.length === 0) return false;
  const emailDomain = extractEmailDomain(email);
  if (!emailDomain) return false;
  return domains.some((d) => normalizeEmailDomainInput(d) === emailDomain);
}

export function formatDomainListDisplay(domains: string[]): string {
  const cleaned = domains.map((d) => normalizeEmailDomainInput(d)).filter(Boolean);
  if (cleaned.length === 0) return '';
  return cleaned.map((d) => `@${d}`).join(' or ');
}

export function isCathedralEmail(email: string | null | undefined): boolean {
  return extractEmailDomain(email) === CATHEDRAL_EMAIL_DOMAIN;
}

function capitalizeWord(word: string): string {
  const clean = word.trim();
  if (!clean) return '';
  return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
}

export function guessNameFromEmailOrDisplay(
  displayName?: string | null,
  email?: string | null
): { firstName: string; lastName: string } {
  const cleanDisplay = (displayName ?? '').trim();
  const emailLocal = (email ?? '').trim().split('@')[0] ?? '';

  // Only treat displayName as full name if it wasn't just the raw email local-part
  if (
    cleanDisplay &&
    cleanDisplay.toLowerCase() !== emailLocal.toLowerCase() &&
    cleanDisplay.includes(' ')
  ) {
    const parts = cleanDisplay.split(/\s+/).filter(Boolean);
    return {
      firstName: parts[0] ?? '',
      lastName: parts.slice(1).join(' '),
    };
  }

  // Handle dotted / underscored email local parts like jane.doe@gocathedral.com
  const dotParts = emailLocal
    .replace(/\d+$/g, '')
    .split(/[._-]+/)
    .filter(Boolean);
  if (dotParts.length >= 2) {
    return {
      firstName: capitalizeWord(dotParts[0]),
      lastName: dotParts.slice(1).map(capitalizeWord).join(' '),
    };
  }

  return {
    firstName: cleanDisplay && !cleanDisplay.includes('@') && cleanDisplay.toLowerCase() !== emailLocal.toLowerCase()
      ? cleanDisplay
      : '',
    lastName: '',
  };
}

export function getGradYearOptions(referenceDate: Date = new Date()): number[] {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth() + 1; // 1..12
  // After June, current HS class starts at next calendar year
  const firstClass = month >= 7 ? year + 1 : year;
  return Array.from({ length: 6 }, (_, idx) => firstClass + idx);
}

export function pickDefaultBandForJoinRequest(
  disciplines: DisciplineId[],
  bands: TrainingBand[]
): string {
  if (bands.length === 0) return 'Orange';
  const reqSet = new Set(disciplines.filter((d) => VALID_DISCIPLINE_IDS.has(d)));

  // Prefer matching specific non-distance discipline band first if athlete requested sprints/hurdles/mid_distance
  for (const disc of ['hurdles', 'sprints', 'mid_distance'] as DisciplineId[]) {
    if (reqSet.has(disc)) {
      const match = bands.find((b) => getBandDiscipline(b) === disc);
      if (match) return match.id;
    }
  }

  // Otherwise pick entry-level distance band (Orange if present, else last distance band)
  const distanceBands = bands.filter((b) => getBandDiscipline(b) === 'distance');
  const orange = distanceBands.find((b) => b.id === 'Orange' || b.name.toLowerCase().includes('orange'));
  if (orange) return orange.id;
  if (distanceBands.length > 0) return distanceBands[distanceBands.length - 1].id;

  return bands[0].id;
}

export function validateJoinRequestInput(input: {
  firstName: string;
  lastName: string;
  gradYear: number | null;
  gender: 'F' | 'M' | 'X';
  disciplines: DisciplineId[];
}): { valid: boolean; error?: string } {
  if (!input.firstName.trim() || !input.lastName.trim()) {
    return { valid: false, error: 'Please enter both your first and last name.' };
  }
  if (input.gradYear == null || !Number.isFinite(input.gradYear) || input.gradYear < 2020 || input.gradYear > 2040) {
    return { valid: false, error: 'Please choose your graduation year.' };
  }
  if (input.gender !== 'F' && input.gender !== 'M' && input.gender !== 'X') {
    return { valid: false, error: 'Please select a gender category.' };
  }
  if (input.disciplines.length === 0) {
    return { valid: false, error: 'Select at least one event group (e.g., Distance).' };
  }
  return { valid: true };
}

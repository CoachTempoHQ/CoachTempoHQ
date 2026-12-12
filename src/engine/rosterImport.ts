import type {
  Athlete,
  DisciplineId,
  TrainingBand,
} from '../types/domain';

export type RosterImportField =
  | 'firstName'
  | 'lastName'
  | 'fullName'
  | 'gender'
  | 'gradYear'
  | 'grade'
  | 'email'
  | 'trainingGroup'
  | 'disciplines'
  | 'manualVdot'
  | 'enrollmentStatus'
  | 'aliases';

export interface ColumnMapping {
  firstName: number | null;
  lastName: number | null;
  fullName: number | null;
  gender: number | null;
  genderFallbacks: number[];
  gradYear: number | null;
  grade: number | null;
  email: number | null;
  trainingGroup: number | null;
  disciplines: number | null;
  manualVdot: number | null;
  enrollmentStatus: number | null;
  aliases: number | null;
}

export interface ParsedRosterTable {
  headers: string[];
  rows: string[][];
  sourceFormat: 'csv' | 'tsv' | 'txt' | 'xlsx' | 'xls' | 'paste';
}

export interface NormalizedImportRow {
  rowIndex: number; // 1-based data row index
  firstName: string;
  lastName: string;
  displayName: string;
  gender: 'F' | 'M' | 'X';
  gradYear: number | null;
  email: string;
  trainingGroup: string;
  disciplines?: DisciplineId[];
  manualVdot: number | null;
  aliases: string[];
  enrollmentStatus: string;
  isInactiveStatus: boolean;
}

export interface BackfillPatch {
  email?: string;
  gradYear?: number;
  manualVdot?: number;
  gender?: 'F' | 'M' | 'X';
  disciplines?: DisciplineId[];
}

export interface ExactDuplicateMatch {
  row: NormalizedImportRow;
  existingAthlete: Athlete;
  matchReason: string;
  backfill: BackfillPatch;
}

export interface CloseMatchCandidate {
  row: NormalizedImportRow;
  existingAthlete: Athlete;
  matchReason: string;
  confidence: 'high' | 'medium';
  backfill: BackfillPatch;
}

export interface InvalidImportRow {
  rowIndex: number;
  rawSummary: string;
  reason: string;
}

export interface RosterImportAnalysis {
  newRows: NormalizedImportRow[];
  closeMatches: CloseMatchCandidate[];
  exactDuplicates: ExactDuplicateMatch[];
  filteredInactiveRows: NormalizedImportRow[];
  invalidRows: InvalidImportRow[];
}

export const ROSTER_TEMPLATE_HEADERS = [
  'First Name',
  'Last Name',
  'Gender',
  'Grad Year',
  'Email',
  'Training Group',
  'Discipline',
  'VDOT',
] as const;

export const ROSTER_TEMPLATE_SAMPLE_ROWS = [
  ['Jordan', 'Runner', 'F', '2029', 'jrunner29@example.com', 'Blue', 'distance', '48'],
  ['Taylor', 'Strider', 'Male', '2028', 'tstrider28@example.com', 'Red', 'distance', ''],
] as const;

export const ROSTER_TEMPLATE_CSV = [
  ROSTER_TEMPLATE_HEADERS.join(','),
  ...ROSTER_TEMPLATE_SAMPLE_ROWS.map((r) => r.join(',')),
].join('\n');

export const ROSTER_TEMPLATE_TSV = [
  ROSTER_TEMPLATE_HEADERS.join('\t'),
  ...ROSTER_TEMPLATE_SAMPLE_ROWS.map((r) => r.join('\t')),
].join('\n');

const NICKNAME_EQUIVALENCE_GROUPS: string[][] = [
  ['abigail', 'abby', 'abbey', 'gail'],
  ['alexander', 'alex', 'alec', 'xander'],
  ['alexandra', 'alex', 'lexi', 'alexa', 'allie', 'sasha'],
  ['allison', 'alison', 'ally', 'allie', 'ali'],
  ['alyssa', 'ally', 'allie'],
  ['andrew', 'andy', 'drew'],
  ['anthony', 'tony'],
  ['benjamin', 'ben', 'benny'],
  ['caleb', 'cal'],
  ['cameron', 'cam'],
  ['catherine', 'katherine', 'kathryn', 'caitlin', 'kaitlyn', 'kate', 'katie', 'kathy', 'cat'],
  ['charles', 'charlie', 'chuck', 'chas'],
  ['charlotte', 'charlie', 'lottie'],
  ['christian', 'chris'],
  ['christopher', 'chris', 'topher'],
  ['daniel', 'dan', 'danny'],
  ['david', 'dave', 'davy'],
  ['eleanor', 'ellie', 'ella', 'nora', 'lenora'],
  ['elizabeth', 'liz', 'lizzy', 'beth', 'eliza', 'libby', 'betty'],
  ['emily', 'em', 'emmy'],
  ['gabriel', 'gabe'],
  ['gabrielle', 'gabriella', 'gabby', 'gabi'],
  ['hannah', 'hanna'],
  ['isabella', 'izzy', 'bella', 'isabelle'],
  ['jacob', 'jake'],
  ['james', 'jim', 'jimmy', 'jamie'],
  ['jennifer', 'jen', 'jenny'],
  ['john', 'jack', 'johnny', 'jon', 'jonathan'],
  ['joseph', 'joe', 'joey'],
  ['joshua', 'josh'],
  ['julia', 'julie', 'jules'],
  ['kenneth', 'ken', 'kenny'],
  ['lauren', 'lauryn'],
  ['lillian', 'lily', 'lilly', 'lil'],
  ['lorelai', 'lorelei', 'lori'],
  ['lucas', 'luke'],
  ['madeline', 'madelyn', 'maddie', 'maddy'],
  ['margaret', 'maggie', 'meg', 'peggy'],
  ['matthew', 'matt'],
  ['maxwell', 'max'],
  ['megan', 'meg'],
  ['michael', 'mike', 'mikey'],
  ['nathan', 'nathaniel', 'nate'],
  ['nicholas', 'nick', 'nicky'],
  ['olivia', 'liv', 'livvy'],
  ['patrick', 'pat'],
  ['rebecca', 'becca', 'becky'],
  ['richard', 'rich', 'rick', 'ricky'],
  ['robert', 'rob', 'robbie', 'bob', 'bobby'],
  ['ryan', 'ry'],
  ['samantha', 'sam', 'sammy'],
  ['samuel', 'sam', 'sammy'],
  ['sophia', 'sofia', 'sophie'],
  ['stephen', 'steven', 'steve'],
  ['thomas', 'tom', 'tommy'],
  ['timothy', 'tim', 'timmy'],
  ['victoria', 'vicky', 'tori'],
  ['william', 'will', 'willy', 'bill', 'billy', 'liam'],
  ['zachary', 'zach', 'zack'],
];

const NICKNAME_TO_GROUP_IDS = new Map<string, number[]>();
NICKNAME_EQUIVALENCE_GROUPS.forEach((group, groupIdx) => {
  for (const name of group) {
    const existing = NICKNAME_TO_GROUP_IDS.get(name) ?? [];
    existing.push(groupIdx);
    NICKNAME_TO_GROUP_IDS.set(name, existing);
  }
});

function areNicknamesEquivalent(a: string, b: string): boolean {
  const na = a.toLowerCase().trim();
  const nb = b.toLowerCase().trim();
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ga = NICKNAME_TO_GROUP_IDS.get(na);
  const gb = NICKNAME_TO_GROUP_IDS.get(nb);
  if (!ga || !gb) return false;
  return ga.some((id) => gb.includes(id));
}

function detectDelimiter(text: string): string {
  const sampleLines = text
    .split(/\r\n|\n|\r/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);
  if (sampleLines.length === 0) return ',';

  const candidates = ['\t', ',', ';', '|'] as const;
  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((line) => {
      let count = 0;
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (!inQuotes && ch === delim) count++;
      }
      return count;
    });
    const first = counts[0] ?? 0;
    if (first === 0) continue;
    const consistent = counts.filter((c) => c === first).length;
    const score = consistent * 100 + first;
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  return bestDelim;
}

export function parseDelimitedText(
  rawText: string,
  sourceFormat: ParsedRosterTable['sourceFormat'] = 'csv'
): ParsedRosterTable {
  const clean = rawText.replace(/^\uFEFF/, '');
  const trimmed = clean.trim();
  if (!trimmed) {
    return { headers: [], rows: [], sourceFormat };
  }

  const delimiter = detectDelimiter(trimmed);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && next === '\n') i++;
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((cell) => cell !== '')) {
    rows.push(currentRow);
  }

  if (rows.length === 0) {
    return { headers: [], rows: [], sourceFormat };
  }

  const headers = rows[0].map((h) => h.trim());
  const dataRows = rows.slice(1).map((r) => {
    const padded = [...r];
    while (padded.length < headers.length) padded.push('');
    return padded;
  });

  return {
    headers,
    rows: dataRows,
    sourceFormat,
  };
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseHtmlTableToRows(
  html: string,
  sourceFormat: ParsedRosterTable['sourceFormat'] = 'xls'
): ParsedRosterTable {
  let tableRows: string[][] = [];

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const trList = Array.from(doc.querySelectorAll('tr'));
    tableRows = trList
      .map((tr) =>
        Array.from(tr.querySelectorAll('th,td')).map((cell) =>
          (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
        )
      )
      .filter((r) => r.some(Boolean));
  } else {
    const trMatches = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
    tableRows = trMatches
      .map((tr) => {
        const cellMatches = tr.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) ?? [];
        return cellMatches.map((c) => decodeHtmlEntities(c));
      })
      .filter((r) => r.some(Boolean));
  }

  if (tableRows.length === 0) {
    return { headers: [], rows: [], sourceFormat };
  }

  const headers = tableRows[0];
  const rows = tableRows.slice(1).map((r) => {
    const padded = [...r];
    while (padded.length < headers.length) padded.push('');
    return padded;
  });

  return { headers, rows, sourceFormat };
}

function formatExcelCell(val: unknown): string {
  if (val == null) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).trim();
}

export async function parseRosterFile(file: File): Promise<ParsedRosterTable> {
  const nameLower = file.name.toLowerCase();
  const ext = nameLower.split('.').pop() ?? '';

  if (ext === 'xlsx') {
    const { readSheet } = await import('read-excel-file/browser');
    const rawRows = await readSheet(file);
    const strRows = rawRows
      .map((r) => r.map(formatExcelCell))
      .filter((r) => r.some(Boolean));
    if (strRows.length === 0) {
      return { headers: [], rows: [], sourceFormat: 'xlsx' };
    }
    const headers = strRows[0];
    const rows = strRows.slice(1).map((r) => {
      const padded = [...r];
      while (padded.length < headers.length) padded.push('');
      return padded;
    });
    return { headers, rows, sourceFormat: 'xlsx' };
  }

  if (ext === 'xls') {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    // Check for legacy binary BIFF8 OLE header (D0 CF 11 E0)
    const isBinaryOle =
      bytes.length >= 4 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0;
    if (isBinaryOle) {
      throw new Error(
        'Legacy binary .xls workbooks cannot be read directly in the browser. Save as .xlsx or .csv, or copy-paste the rows into the Paste tab.'
      );
    }

    const text = new TextDecoder('utf-8').decode(bytes);
    if (/<table\b/i.test(text) || /<tr\b/i.test(text)) {
      return parseHtmlTableToRows(text, 'xls');
    }
    return parseDelimitedText(text, 'xls');
  }

  const text = await file.text();
  const format: ParsedRosterTable['sourceFormat'] =
    ext === 'tsv' ? 'tsv' : ext === 'txt' ? 'txt' : 'csv';
  return parseDelimitedText(text, format);
}

export function parsePastedRoster(rawText: string): ParsedRosterTable {
  if (/<table\b/i.test(rawText) && /<tr\b/i.test(rawText)) {
    return parseHtmlTableToRows(rawText, 'paste');
  }
  return parseDelimitedText(rawText, 'paste');
}

function normalizeHeaderToken(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function autoDetectColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {
    firstName: null,
    lastName: null,
    fullName: null,
    gender: null,
    genderFallbacks: [],
    gradYear: null,
    grade: null,
    email: null,
    trainingGroup: null,
    disciplines: null,
    manualVdot: null,
    enrollmentStatus: null,
    aliases: null,
  };

  headers.forEach((rawHeader, idx) => {
    const h = normalizeHeaderToken(rawHeader);
    if (!h) return;

    // Explicit PII / non-roster Final Forms columns to ignore unconditionally
    if (
      h.includes('phone') ||
      h.includes('address') ||
      h.includes('street') ||
      h.includes('city') ||
      h.includes('state') ||
      h.includes('zip') ||
      h.includes('birth') ||
      h === 'dob' ||
      h.includes('physical') ||
      h.includes('impact') ||
      h.includes('parent') ||
      h === 'race' ||
      h.includes('ethnicity')
    ) {
      return;
    }

    if (mapping.firstName === null && (h === 'first name' || h === 'first' || h === 'fname' || h === 'given name')) {
      mapping.firstName = idx;
      return;
    }
    if (mapping.lastName === null && (h === 'last name' || h === 'last' || h === 'lname' || h === 'surname' || h === 'family name')) {
      mapping.lastName = idx;
      return;
    }
    if (
      mapping.fullName === null &&
      (h === 'name' || h === 'athlete' || h === 'athlete name' || h === 'student' || h === 'student name' || h === 'full name' || h === 'runner')
    ) {
      mapping.fullName = idx;
      return;
    }
    if (h === 'gender' || h === 'sex' || h === 'division' || h === 'm f') {
      if (mapping.gender === null) {
        mapping.gender = idx;
      } else {
        mapping.genderFallbacks.push(idx);
      }
      return;
    }
    if (
      mapping.gradYear === null &&
      (h === 'graduation year' || h === 'grad year' || h === 'gradyear' || h === 'grad yr' || h === 'class' || h === 'class of' || h === 'yog')
    ) {
      mapping.gradYear = idx;
      return;
    }
    if (mapping.grade === null && (h === 'grade' || h === 'grade level' || h === 'yr')) {
      mapping.grade = idx;
      return;
    }
    if (
      mapping.email === null &&
      (h === 'email' || h === 'email address' || h === 'student email' || h === 'athlete email' || h === 'school email')
    ) {
      mapping.email = idx;
      return;
    }
    if (
      mapping.trainingGroup === null &&
      (h === 'training group' || h === 'group' || h === 'band' || h === 'cohort' || h === 'training band' || h === 'squad')
    ) {
      mapping.trainingGroup = idx;
      return;
    }
    if (
      mapping.disciplines === null &&
      (h === 'discipline' || h === 'disciplines' || h === 'event group' || h === 'events')
    ) {
      mapping.disciplines = idx;
      return;
    }
    if (mapping.manualVdot === null && (h === 'vdot' || h === 'manual vdot' || h === 'fitness')) {
      mapping.manualVdot = idx;
      return;
    }
    if (
      mapping.enrollmentStatus === null &&
      (h === 'enrollment status' || h === 'status' || h === 'roster status' || h === 'active')
    ) {
      mapping.enrollmentStatus = idx;
      return;
    }
    if (mapping.aliases === null && (h === 'alias' || h === 'aliases' || h === 'nickname')) {
      mapping.aliases = idx;
    }
  });

  return mapping;
}

export function normalizeGender(raw: string | undefined | null): 'F' | 'M' | 'X' | null {
  const clean = (raw ?? '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return null;
  if (
    clean === 'm' ||
    clean === 'male' ||
    clean === 'man' ||
    clean === 'men' ||
    clean === 'boy' ||
    clean === 'boys' ||
    clean === 'b'
  ) {
    return 'M';
  }
  if (
    clean === 'f' ||
    clean === 'female' ||
    clean === 'woman' ||
    clean === 'women' ||
    clean === 'girl' ||
    clean === 'girls' ||
    clean === 'g'
  ) {
    return 'F';
  }
  if (
    clean === 'x' ||
    clean === 'nb' ||
    clean === 'nonbinary' ||
    clean === 'other' ||
    clean === 'unspecified'
  ) {
    return 'X';
  }
  return null;
}

export function normalizeGradYear(
  gradYearRaw: string | undefined | null,
  gradeRaw: string | undefined | null,
  referenceDate: Date = new Date()
): number | null {
  const gy = (gradYearRaw ?? '').trim();
  if (gy) {
    const fourDigit = gy.match(/\b(20\d{2})\b/);
    if (fourDigit) {
      const y = Number(fourDigit[1]);
      if (y >= 2020 && y <= 2045) return y;
    }
    const twoDigit = gy.match(/^'?(\d{2})$/);
    if (twoDigit) {
      const y = 2000 + Number(twoDigit[1]);
      if (y >= 2020 && y <= 2045) return y;
    }
  }

  const gr = (gradeRaw ?? '').trim().toLowerCase();
  if (!gr) return null;

  let gradeNum: number | null = null;
  const numMatch = gr.match(/\b(6|7|8|9|10|11|12)(?:th|st|nd|rd)?\b/);
  if (numMatch) {
    gradeNum = Number(numMatch[1]);
  } else if (/\b(fr|fresh|freshman)\b/.test(gr)) {
    gradeNum = 9;
  } else if (/\b(so|soph|sophomore)\b/.test(gr)) {
    gradeNum = 10;
  } else if (/\b(jr|junior)\b/.test(gr)) {
    gradeNum = 11;
  } else if (/\b(sr|senior)\b/.test(gr)) {
    gradeNum = 12;
  }

  if (gradeNum == null) return null;

  const calYear = referenceDate.getFullYear();
  const month = referenceDate.getMonth(); // 0-indexed (July = 6)
  const seniorGradYear = month >= 6 ? calYear + 1 : calYear;
  return seniorGradYear + (12 - gradeNum);
}

function smartTitleWord(word: string): string {
  if (!word) return '';
  if (/[a-z]/.test(word) && /[A-Z]/.test(word)) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function cleanNameToken(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  const hasLower = /[a-z]/.test(collapsed);
  const hasUpper = /[A-Z]/.test(collapsed);
  // Preserve already mixed-case names like "McDaniel" or "De Los Santos"
  if (hasLower && hasUpper) return collapsed;

  return collapsed
    .split(' ')
    .map((part) =>
      part
        .split('-')
        .map((sub) =>
          sub
            .split("'")
            .map(smartTitleWord)
            .join("'")
        )
        .join('-')
    )
    .join(' ');
}

export function parseNameFields(
  firstRaw: string | undefined,
  lastRaw: string | undefined,
  fullRaw: string | undefined
): { firstName: string; lastName: string } | null {
  let first = cleanNameToken(firstRaw ?? '');
  let last = cleanNameToken(lastRaw ?? '');

  if (!first && !last && fullRaw) {
    const cleanedFull = fullRaw.trim().replace(/\s+/g, ' ');
    if (cleanedFull.includes(',')) {
      const [lPart, ...rest] = cleanedFull.split(',');
      last = cleanNameToken(lPart ?? '');
      first = cleanNameToken(rest.join(' '));
    } else {
      const parts = cleanedFull.split(' ').filter(Boolean);
      if (parts.length >= 2) {
        first = cleanNameToken(parts[0]);
        last = cleanNameToken(parts.slice(1).join(' '));
      } else if (parts.length === 1) {
        first = cleanNameToken(parts[0]);
      }
    }
  } else if (!first && last && last.includes(',')) {
    const [lPart, ...rest] = last.split(',');
    last = cleanNameToken(lPart ?? '');
    first = cleanNameToken(rest.join(' '));
  } else if (first && !last && first.includes(' ')) {
    const parts = first.split(' ').filter(Boolean);
    first = parts[0];
    last = parts.slice(1).join(' ');
  }

  if (!first || !last) return null;
  return { firstName: first, lastName: last };
}

export function isInactiveEnrollmentStatus(raw: string | undefined | null): boolean {
  const s = (raw ?? '').trim().toLowerCase();
  if (!s) return false;
  return /\b(inactive|withdrawn|dropped|archived|removed|ineligible|graduated|former)\b/.test(s);
}

export function normalizeTrainingGroup(
  raw: string | undefined | null,
  bands: TrainingBand[],
  defaultGroup: string
): string {
  const clean = (raw ?? '').trim();
  if (!clean) return defaultGroup;
  const lower = clean.toLowerCase();
  const matched = bands.find(
    (b) => b.id.toLowerCase() === lower || b.name.toLowerCase() === lower
  );
  return matched ? matched.id : defaultGroup;
}

export function normalizeDisciplines(
  raw: string | undefined | null,
  defaultDisciplines: DisciplineId[]
): DisciplineId[] | undefined {
  const clean = (raw ?? '').trim().toLowerCase();
  if (!clean) {
    return defaultDisciplines.length > 0 ? [...defaultDisciplines] : undefined;
  }
  const found = new Set<DisciplineId>();
  if (clean.includes('sprint')) found.add('sprints');
  if (clean.includes('hurdle')) found.add('hurdles');
  if (clean.includes('mid')) found.add('mid_distance');
  if (clean.includes('dist') || clean.includes('xc')) found.add('distance');
  return found.size > 0
    ? Array.from(found)
    : defaultDisciplines.length > 0
      ? [...defaultDisciplines]
      : undefined;
}

export function normalizeVdot(raw: string | undefined | null): number | null {
  const clean = (raw ?? '').trim();
  if (!clean) return null;
  const n = Math.round(Number(clean));
  if (!Number.isFinite(n) || n < 30 || n > 85) return null;
  return n;
}

function normKey(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function computeBackfill(row: NormalizedImportRow, existing: Athlete): BackfillPatch {
  const patch: BackfillPatch = {};
  if ((!existing.email || !existing.email.trim()) && row.email) {
    patch.email = row.email;
  }
  if (existing.gradYear == null && row.gradYear != null) {
    patch.gradYear = row.gradYear;
  }
  if (existing.manualVdot == null && row.manualVdot != null) {
    patch.manualVdot = row.manualVdot;
  }
  if (existing.gender === 'X' && row.gender !== 'X') {
    patch.gender = row.gender;
  }
  if ((!existing.disciplines || existing.disciplines.length === 0) && row.disciplines?.length) {
    patch.disciplines = row.disciplines;
  }
  return patch;
}

function gendersCompatible(a: 'F' | 'M' | 'X', b: 'F' | 'M' | 'X'): boolean {
  return a === b || a === 'X' || b === 'X';
}

function gradYearsCompatible(a: number | null, b: number | null): boolean {
  return a == null || b == null || a === b;
}

function matchAgainstCandidate(
  row: NormalizedImportRow,
  existing: Athlete
):
  | { kind: 'exact'; reason: string }
  | { kind: 'close'; reason: string; confidence: 'high' | 'medium' }
  | null {
  const rowEmail = row.email.trim().toLowerCase();
  const exEmail = (existing.email ?? '').trim().toLowerCase();
  if (rowEmail && exEmail && rowEmail === exEmail) {
    return { kind: 'exact', reason: 'Matching email address' };
  }

  const rFirst = normKey(row.firstName);
  const rLast = normKey(row.lastName);
  const eFirst = normKey(existing.firstName);
  const eLast = normKey(existing.lastName);
  const rFull = `${rFirst}${rLast}`;
  const eFull = `${eFirst}${eLast}`;

  const genderOk = gendersCompatible(row.gender, existing.gender);
  const gradOk = gradYearsCompatible(row.gradYear, existing.gradYear);

  if (rFull && rFull === eFull && genderOk && gradOk) {
    return { kind: 'exact', reason: 'Exact name, gender & class match' };
  }

  const rowDisplayKey = normKey(row.displayName);
  if (
    existing.aliases.some((al) => {
      const ak = normKey(al);
      return ak !== '' && (ak === rowDisplayKey || ak === rFull);
    }) &&
    genderOk &&
    gradOk
  ) {
    return { kind: 'exact', reason: 'Matches existing alias' };
  }

  // Close match evaluation: require compatible gender and compatible gradYear (and if either gradYear is missing, require close/identical last name)
  if (!genderOk || !gradOk) {
    return null;
  }

  const bothHaveSameGradYear =
    row.gradYear != null && existing.gradYear != null && row.gradYear === existing.gradYear;
  const bothSameGender = row.gender !== 'X' && row.gender === existing.gender;
  const contextLabel =
    bothHaveSameGradYear && bothSameGender
      ? `Same gender (${row.gender}) & Class of ${row.gradYear}`
      : bothSameGender
        ? `Same gender (${row.gender})`
        : 'Compatible profile';

  // Swapped first/last name (e.g. Final Forms "Tlapaltotoli Sanchez" / "Aiden")
  if (
    rFirst &&
    rLast &&
    ((rFirst === eLast && rLast === eFirst) ||
      (levenshtein(rFirst, eLast) <= 1 && levenshtein(rLast, eFirst) <= 1))
  ) {
    return {
      kind: 'close',
      confidence: 'high',
      reason: `${contextLabel} · swapped first/last name`,
    };
  }

  const lastDist = levenshtein(rLast, eLast);
  const lastSimilar =
    rLast === eLast ||
    lastDist <= 1 ||
    (rLast.length >= 4 && eLast.length >= 4 && (rLast.includes(eLast) || eLast.includes(rLast)));

  if (!lastSimilar) {
    // Only consider full-name typo if both gender AND grad year match
    if (bothHaveSameGradYear && bothSameGender && levenshtein(rFull, eFull) <= 2) {
      return {
        kind: 'close',
        confidence: 'medium',
        reason: `${contextLabel} · similar name spelling`,
      };
    }
    return null;
  }

  // Nickname equivalence on first name
  if (areNicknamesEquivalent(row.firstName, existing.firstName)) {
    return {
      kind: 'close',
      confidence: 'high',
      reason: `${contextLabel} · nickname match (${row.firstName} ↔ ${existing.firstName})`,
    };
  }

  // First name spelling typo or prefix match
  const firstDist = levenshtein(rFirst, eFirst);
  if (firstDist <= 2 && (bothHaveSameGradYear || firstDist <= 1)) {
    return {
      kind: 'close',
      confidence: firstDist === 1 ? 'high' : 'medium',
      reason: `${contextLabel} · similar first name`,
    };
  }

  if (
    rFirst.length >= 3 &&
    eFirst.length >= 3 &&
    (rFirst.startsWith(eFirst) || eFirst.startsWith(rFirst))
  ) {
    return {
      kind: 'close',
      confidence: 'high',
      reason: `${contextLabel} · name prefix match (${row.firstName} ↔ ${existing.firstName})`,
    };
  }

  // Same last name + same first initial + exact same gender & gradYear
  if (
    bothHaveSameGradYear &&
    bothSameGender &&
    rLast === eLast &&
    rFirst.length > 0 &&
    eFirst.length > 0 &&
    rFirst[0] === eFirst[0]
  ) {
    return {
      kind: 'close',
      confidence: 'medium',
      reason: `${contextLabel} · same last name & first initial`,
    };
  }

  return null;
}

export interface AnalyzeRosterImportOptions {
  table: ParsedRosterTable;
  mapping: ColumnMapping;
  existingAthletes: Athlete[];
  trainingBands: TrainingBand[];
  defaultTrainingGroup: string;
  defaultDisciplines: DisciplineId[];
  skipInactive?: boolean;
  referenceDate?: Date;
}

export function analyzeRosterImport({
  table,
  mapping,
  existingAthletes,
  trainingBands,
  defaultTrainingGroup,
  defaultDisciplines,
  skipInactive = true,
  referenceDate = new Date(),
}: AnalyzeRosterImportOptions): RosterImportAnalysis {
  const newRows: NormalizedImportRow[] = [];
  const closeMatches: CloseMatchCandidate[] = [];
  const exactDuplicates: ExactDuplicateMatch[] = [];
  const filteredInactiveRows: NormalizedImportRow[] = [];
  const invalidRows: InvalidImportRow[] = [];

  const cell = (row: string[], idx: number | null): string =>
    idx != null && idx >= 0 && idx < row.length ? (row[idx] ?? '').trim() : '';

  // Also deduplicate intra-file duplicates against accepted newRows in this upload
  const syntheticSeenAthletes: Athlete[] = [...existingAthletes];

  table.rows.forEach((rawRow, i) => {
    const rowIndex = i + 1;
    const firstRaw = cell(rawRow, mapping.firstName);
    const lastRaw = cell(rawRow, mapping.lastName);
    const fullRaw = cell(rawRow, mapping.fullName);
    const parsedName = parseNameFields(firstRaw, lastRaw, fullRaw);

    if (!parsedName) {
      const summary = rawRow.filter(Boolean).slice(0, 3).join(' · ') || '(blank row)';
      invalidRows.push({
        rowIndex,
        rawSummary: summary,
        reason: 'Missing first or last name',
      });
      return;
    }

    let gender = normalizeGender(cell(rawRow, mapping.gender));
    if (!gender && mapping.genderFallbacks.length > 0) {
      for (const fbIdx of mapping.genderFallbacks) {
        gender = normalizeGender(cell(rawRow, fbIdx));
        if (gender) break;
      }
    }

    const gradYear = normalizeGradYear(
      cell(rawRow, mapping.gradYear),
      cell(rawRow, mapping.grade),
      referenceDate
    );
    const email = cell(rawRow, mapping.email).toLowerCase();
    const trainingGroup = normalizeTrainingGroup(
      cell(rawRow, mapping.trainingGroup),
      trainingBands,
      defaultTrainingGroup
    );
    const disciplines = normalizeDisciplines(
      cell(rawRow, mapping.disciplines),
      defaultDisciplines
    );
    const manualVdot = normalizeVdot(cell(rawRow, mapping.manualVdot));
    const enrollmentStatus = cell(rawRow, mapping.enrollmentStatus);
    const isInactive = isInactiveEnrollmentStatus(enrollmentStatus);
    const aliasesRaw = cell(rawRow, mapping.aliases);
    const aliases = aliasesRaw
      ? aliasesRaw
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const normalized: NormalizedImportRow = {
      rowIndex,
      firstName: parsedName.firstName,
      lastName: parsedName.lastName,
      displayName: `${parsedName.firstName} ${parsedName.lastName}`,
      gender: gender ?? 'X',
      gradYear,
      email,
      trainingGroup,
      disciplines,
      manualVdot,
      aliases,
      enrollmentStatus,
      isInactiveStatus: isInactive,
    };

    if (skipInactive && isInactive) {
      filteredInactiveRows.push(normalized);
      return;
    }

    let exactHit: { athlete: Athlete; reason: string } | null = null;
    let closeHit: {
      athlete: Athlete;
      reason: string;
      confidence: 'high' | 'medium';
    } | null = null;

    for (const candidate of syntheticSeenAthletes) {
      const res = matchAgainstCandidate(normalized, candidate);
      if (!res) continue;
      if (res.kind === 'exact') {
        exactHit = { athlete: candidate, reason: res.reason };
        break;
      }
      if (!closeHit || (closeHit.confidence === 'medium' && res.confidence === 'high')) {
        closeHit = {
          athlete: candidate,
          reason: res.reason,
          confidence: res.confidence,
        };
      }
    }

    if (exactHit) {
      exactDuplicates.push({
        row: normalized,
        existingAthlete: exactHit.athlete,
        matchReason: exactHit.reason,
        backfill: computeBackfill(normalized, exactHit.athlete),
      });
      return;
    }

    if (closeHit) {
      closeMatches.push({
        row: normalized,
        existingAthlete: closeHit.athlete,
        matchReason: closeHit.reason,
        confidence: closeHit.confidence,
        backfill: computeBackfill(normalized, closeHit.athlete),
      });
      return;
    }

    newRows.push(normalized);
    syntheticSeenAthletes.push({
      id: `PENDING-${rowIndex}`,
      firstName: normalized.firstName,
      lastName: normalized.lastName,
      displayName: normalized.displayName,
      aliases: normalized.aliases,
      gradYear: normalized.gradYear,
      gender: normalized.gender,
      trainingGroup: normalized.trainingGroup,
      postseasonGroup: null,
      manualVdot: normalized.manualVdot,
      isActive: true,
      email: normalized.email || undefined,
      disciplines: normalized.disciplines,
    });
  });

  return {
    newRows,
    closeMatches,
    exactDuplicates,
    filteredInactiveRows,
    invalidRows,
  };
}

export function buildAthleteFromImportRow(
  row: NormalizedImportRow,
  overrideGroup?: string,
  overrideDisciplines?: DisciplineId[]
): Athlete {
  return {
    id: `ATH-${Date.now()}-${row.rowIndex}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    firstName: row.firstName,
    lastName: row.lastName,
    displayName: row.displayName,
    aliases: row.aliases,
    gradYear: row.gradYear,
    gender: row.gender,
    trainingGroup: overrideGroup || row.trainingGroup,
    postseasonGroup: null,
    manualVdot: row.manualVdot,
    isActive: true,
    ...(row.email ? { email: row.email } : {}),
    ...(overrideDisciplines?.length
      ? { disciplines: overrideDisciplines }
      : row.disciplines?.length
        ? { disciplines: row.disciplines }
        : {}),
  };
}

export function applyMergeToExistingAthlete(
  existing: Athlete,
  incoming: NormalizedImportRow,
  backfillBlanks = true
): Athlete {
  const nextAliases = [...existing.aliases];
  if (
    incoming.displayName.toLowerCase() !== existing.displayName.toLowerCase() &&
    !nextAliases.some((a) => a.toLowerCase() === incoming.displayName.toLowerCase())
  ) {
    nextAliases.push(incoming.displayName);
  }
  for (const al of incoming.aliases) {
    if (!nextAliases.some((a) => a.toLowerCase() === al.toLowerCase())) {
      nextAliases.push(al);
    }
  }

  const patch = backfillBlanks ? computeBackfill(incoming, existing) : {};
  return {
    ...existing,
    aliases: nextAliases,
    ...(patch.email ? { email: patch.email } : {}),
    ...(patch.gradYear != null ? { gradYear: patch.gradYear } : {}),
    ...(patch.manualVdot != null ? { manualVdot: patch.manualVdot } : {}),
    ...(patch.gender ? { gender: patch.gender } : {}),
    ...(patch.disciplines ? { disciplines: patch.disciplines } : {}),
  };
}

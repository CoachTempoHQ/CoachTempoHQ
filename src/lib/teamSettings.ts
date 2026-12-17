import type {
  CoachingMode,
  DisciplineId,
  TeamLevel,
  TeamLogoIconId,
  TeamSettings,
  TenantWorkoutType,
  TrainingBand,
  VolumeUnit,
  WorkoutInputTemplate,
} from '../types/domain';
import { VALID_DISCIPLINE_IDS } from './disciplines';
import { sanitizeMeetEventDefaults } from '../engine/meets';
import {
  PLATFORM_BRAND_ACCENT,
  PLATFORM_BRAND_PRIMARY,
  formatPlatformDocumentTitle,
} from './platform';
import { sanitizeCustomRoutines } from './practiceFlow';
import { isValidEmailDomain, normalizeEmailDomainInput } from './joinRequests';

export const TEAM_LEVEL_OPTIONS: Array<{
  id: TeamLevel;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'high_school',
    label: 'High School',
    shortLabel: 'High School',
    description: '1600m / 3200m / 5K XC, class grad years & state meet milestones',
  },
  {
    id: 'collegiate',
    label: 'Collegiate (NCAA / NAIA)',
    shortLabel: 'Collegiate',
    description: '1500m / 3K / Steeple / 5K / 10K Track, 6K & 8K XC & championship dates',
  },
  {
    id: 'club',
    label: 'Club / Post-Collegiate',
    shortLabel: 'Club Team',
    description: 'Team group training for 5K–10K road/track, 6K/8K XC & club meets',
  },
];

export function getEffectiveTeamLevel(settings?: Pick<TeamSettings, 'teamLevel'> | null): TeamLevel {
  if (settings?.teamLevel === 'collegiate' || settings?.teamLevel === 'club') {
    return settings.teamLevel;
  }
  return 'high_school';
}

export function getTeamModeLabel(
  coachingMode: CoachingMode,
  teamLevel?: TeamLevel | null
): string {
  if (coachingMode === 'adult') return 'Adult 1-on-1';
  if (teamLevel === 'collegiate') return 'Collegiate Team';
  if (teamLevel === 'club') return 'Club Team';
  return 'Team Mode';
}

export const ALLOWED_LOGO_ICONS: TeamLogoIconId[] = [
  'Award',
  'Flame',
  'Shield',
  'Trophy',
  'Zap',
  'Compass',
  'Star',
];

export const DEFAULT_TRAINING_BANDS: TrainingBand[] = [
  { id: 'Blue', name: 'Blue', color: '#2563EB' },
  { id: 'Red', name: 'Red', color: '#DC2626' },
  { id: 'Gold', name: 'Gold', color: '#C8A951' },
  { id: 'Green', name: 'Green', color: '#059669' },
  { id: 'Orange', name: 'Orange', color: '#F97316' },
];

export const ADULT_COHORT_PRESETS: TrainingBand[] = [
  { id: 'Marathon', name: 'Marathon', color: '#2563EB' },
  { id: 'HalfMarathon', name: 'Half Marathon', color: '#7C3AED' },
  { id: 'TenKFiveK', name: '10K / 5K', color: '#059669' },
  { id: 'BaseFitness', name: 'Base / Fitness', color: '#F97316' },
];

export const DEFAULT_PRACTICE_LOCATIONS: string[] = [
  'Track',
  'Campus / School',
  'Local Park',
  'Trail Loop',
  'OYO',
  'Meet Venue',
];

export const CATHEDRAL_PRACTICE_LOCATIONS: string[] = [
  'Cathedral Track',
  'Cathedral / Campus',
  'Fort Harrison',
  'Holliday Park',
  'Broad Ripple / Monon',
  'Fall Creek Trail',
  'Northview',
  'OYO',
  'Meet Venue',
];

export const DEFAULT_PRACTICE_TIMES: string[] = [
  '3:30 – 5:00p',
  '3:45 – 5:15p',
  '6:30 – 8:00a',
  '7:00 – 8:30a',
  '8:00 – 9:30a',
  '8:30 – 10:00a',
  'On Your Own',
  'Meet Schedule',
];

export const DEFAULT_TEAM_SETTINGS: TeamSettings = {
  programId: 'cathedral',
  coachingMode: 'high_school',
  teamName: 'Cathedral Distance Hub',
  teamShortName: '',
  teamSubtitle: 'Irish Cross Country & Distance Track',
  primaryColor: '#0B1D3A',
  accentColor: '#C8A951',
  logoType: 'icon',
  logoIcon: 'Award',
  logoDataUrl: null,
  trainingBands: DEFAULT_TRAINING_BANDS.map((b) => ({ ...b })),
  weatherLabel: 'Indianapolis, IN',
  weatherLat: 39.8528,
  weatherLon: -86.0853,
  allowedJoinDomains: ['gocathedral.com'],
  requireStudentEmailDomain: true,
  showFoundryLink: true,
  practiceLocations: [...CATHEDRAL_PRACTICE_LOCATIONS],
  practiceTimes: [...DEFAULT_PRACTICE_TIMES],
};

export interface BrandColorPreset {
  name: string;
  primaryColor: string;
  accentColor: string;
}

export const BRAND_COLOR_PRESETS: BrandColorPreset[] = [
  { name: 'Cathedral Navy & Gold', primaryColor: '#0B1D3A', accentColor: '#C8A951' },
  { name: 'Irish Emerald & Gold', primaryColor: '#064E3B', accentColor: '#D4AF37' },
  { name: 'Crimson & Silver', primaryColor: '#7F1D1D', accentColor: '#CBD5E1' },
  { name: 'Royal & Gold', primaryColor: '#1E3A8A', accentColor: '#F59E0B' },
  { name: 'Midnight & Sky', primaryColor: '#0F172A', accentColor: '#38BDF8' },
  { name: 'Purple & Gold', primaryColor: '#4C1D95', accentColor: '#FBBF24' },
];

export const BAND_COLOR_SWATCHES: { name: string; hex: string }[] = [
  { name: 'Blue', hex: '#2563EB' },
  { name: 'Red', hex: '#DC2626' },
  { name: 'Gold', hex: '#C8A951' },
  { name: 'Green', hex: '#059669' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Purple', hex: '#7C3AED' },
  { name: 'Teal', hex: '#0891B2' },
  { name: 'Pink', hex: '#DB2777' },
  { name: 'Indigo', hex: '#4F46E5' },
  { name: 'Lime', hex: '#65A30D' },
  { name: 'Navy', hex: '#0F172A' },
  { name: 'Slate', hex: '#64748B' },
];

const RESERVED_GROUP_KEYS = new Set(['Varsity', 'JV', 'Alt', 'ALL', 'NONE']);

export function deriveTeamShortName(
  teamName: string,
  teamShortName?: string | null
): string {
  const explicit = (teamShortName ?? '').trim();
  if (explicit) return explicit.slice(0, 20);
  const clean = (teamName ?? '').trim();
  if (!clean) return 'TempoHQ';
  if (clean.length <= 12) return clean;
  const hsMatch = clean.match(/^([A-Za-z][A-Za-z0-9'-]*)\s+High\s+School\b/i);
  if (hsMatch) {
    return `${hsMatch[1][0].toUpperCase()}HS`;
  }
  const fillers = new Set(['&', 'of', 'the', 'and', 'for', 'at']);
  const words = clean.split(/\s+/).filter((w) => w && !fillers.has(w.toLowerCase()));
  if (words.length === 0) return clean.slice(0, 14);
  return words[0].slice(0, 14);
}

export function normalizeHexColor(input: string | undefined | null, fallback: string): string {
  const cleaned = (input ?? '').trim();
  const shortMatch = cleaned.match(/^#?([0-9a-fA-F]{3})$/);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const fullMatch = cleaned.match(/^#?([0-9a-fA-F]{6})$/);
  if (fullMatch) {
    return `#${fullMatch[1].toUpperCase()}`;
  }
  return fallback.toUpperCase();
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const normalized = normalizeHexColor(hex, '#0B1D3A');
  const raw = normalized.slice(1);
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped})`;
}

export function getContrastTextColor(hex: string): '#0B1D3A' | '#FFFFFF' {
  const { r, g, b } = hexToRgb(hex);
  const linearize = (channel: number) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
  return lum > 0.36 ? '#0B1D3A' : '#FFFFFF';
}

export function generateBandId(name: string, existingBands: TrainingBand[]): string {
  const existingIds = new Set(existingBands.map((b) => b.id.toLowerCase()));
  const cleanTitle = name.trim().replace(/\s+/g, ' ');
  const slug = cleanTitle.replace(/[^a-zA-Z0-9]+/g, '');
  if (
    slug &&
    !existingIds.has(slug.toLowerCase()) &&
    !RESERVED_GROUP_KEYS.has(slug)
  ) {
    return slug;
  }

  const base = slug
    ? `band-${slug.toLowerCase()}`
    : `band-${existingBands.length + 1}`;
  let candidate = base;
  let counter = 2;
  while (existingIds.has(candidate.toLowerCase()) || RESERVED_GROUP_KEYS.has(candidate)) {
    candidate = `${base}-${counter}`;
    counter++;
  }
  return candidate;
}

export function sanitizeTeamSettings(
  raw: Partial<TeamSettings> | null | undefined
): TeamSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_TEAM_SETTINGS,
      trainingBands: DEFAULT_TRAINING_BANDS.map((b) => ({ ...b })),
    };
  }

  const teamName =
    typeof raw.teamName === 'string' && raw.teamName.trim()
      ? raw.teamName.trim()
      : DEFAULT_TEAM_SETTINGS.teamName;
  const teamShortName =
    typeof raw.teamShortName === 'string' ? raw.teamShortName.trim().slice(0, 20) : '';
  const teamSubtitle =
    typeof raw.teamSubtitle === 'string' && raw.teamSubtitle.trim()
      ? raw.teamSubtitle.trim()
      : DEFAULT_TEAM_SETTINGS.teamSubtitle;

  const primaryColor = normalizeHexColor(
    raw.primaryColor,
    DEFAULT_TEAM_SETTINGS.primaryColor
  );
  const accentColor = normalizeHexColor(
    raw.accentColor,
    DEFAULT_TEAM_SETTINGS.accentColor
  );

  const logoIcon: TeamLogoIconId =
    typeof raw.logoIcon === 'string' &&
    ALLOWED_LOGO_ICONS.includes(raw.logoIcon as TeamLogoIconId)
      ? (raw.logoIcon as TeamLogoIconId)
      : DEFAULT_TEAM_SETTINGS.logoIcon;

  const rawDataUrl =
    typeof raw.logoDataUrl === 'string' && raw.logoDataUrl.startsWith('data:image/')
      ? raw.logoDataUrl
      : null;

  const logoType: 'icon' | 'image' =
    raw.logoType === 'image' && rawDataUrl ? 'image' : 'icon';

  const coachingMode: CoachingMode =
    raw.coachingMode === 'adult' ? 'adult' : 'high_school';

  const teamLevel: TeamLevel | undefined =
    coachingMode === 'high_school' &&
    (raw.teamLevel === 'high_school' || raw.teamLevel === 'collegiate' || raw.teamLevel === 'club')
      ? raw.teamLevel
      : undefined;

  const defaultVolumeUnit: VolumeUnit | undefined =
    raw.defaultVolumeUnit === 'mi'
      ? 'mi'
      : raw.defaultVolumeUnit === 'min'
        ? 'min'
        : undefined;

  const parseCutdown = (val: unknown): number | undefined => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
    return Math.max(0, Math.min(120, Math.round(val)));
  };

  const seenIds = new Set<string>();
  const seenCountByDiscipline = new Map<DisciplineId, number>();
  const trainingBands: TrainingBand[] = [];
  if (Array.isArray(raw.trainingBands)) {
    for (const item of raw.trainingBands) {
      if (!item || typeof item !== 'object') continue;
      const rawName = typeof item.name === 'string' ? item.name.trim() : '';
      const rawId = typeof item.id === 'string' ? item.id.trim() : '';
      if (rawId && seenIds.has(rawId.toLowerCase())) continue;
      const name = rawName || rawId;
      if (!name) continue;
      const id =
        rawId && !RESERVED_GROUP_KEYS.has(rawId)
          ? rawId
          : generateBandId(name, trainingBands);
      if (seenIds.has(id.toLowerCase())) continue;
      seenIds.add(id.toLowerCase());
      const color = normalizeHexColor(item.color, '#2563EB');
      const discipline =
        typeof item.discipline === 'string' &&
        VALID_DISCIPLINE_IDS.has(item.discipline as DisciplineId)
          ? (item.discipline as DisciplineId)
          : undefined;
      const effectiveDisc: DisciplineId = discipline ?? 'distance';
      const discIndex = seenCountByDiscipline.get(effectiveDisc) ?? 0;
      seenCountByDiscipline.set(effectiveDisc, discIndex + 1);
      const easyCutdownMin = discIndex > 0 ? parseCutdown(item.easyCutdownMin) : undefined;
      const longCutdownMin = discIndex > 0 ? parseCutdown(item.longCutdownMin) : undefined;
      const autoCascade = typeof item.autoCascade === 'boolean' ? item.autoCascade : undefined;
      trainingBands.push({
        id,
        name,
        color,
        ...(easyCutdownMin !== undefined ? { easyCutdownMin } : {}),
        ...(longCutdownMin !== undefined ? { longCutdownMin } : {}),
        ...(discipline !== undefined ? { discipline } : {}),
        ...(autoCascade !== undefined ? { autoCascade } : {}),
      });
    }
  }

  const programId =
    typeof raw.programId === 'string' && raw.programId.trim()
      ? raw.programId.trim()
      : 'cathedral';

  const cleanList = (arr: unknown, fallback: string[]): string[] => {
    if (!Array.isArray(arr)) return [...fallback];
    const items = arr
      .map((v) => (typeof v === 'string' ? v.trim() : ''))
      .filter(Boolean);
    return items.length > 0 ? Array.from(new Set(items)) : [...fallback];
  };

  const defaultLocs =
    programId === 'cathedral' ? CATHEDRAL_PRACTICE_LOCATIONS : DEFAULT_PRACTICE_LOCATIONS;

  const weatherLabel =
    typeof raw.weatherLabel === 'string' && raw.weatherLabel.trim()
      ? raw.weatherLabel.trim()
      : programId === 'cathedral'
        ? DEFAULT_TEAM_SETTINGS.weatherLabel
        : '';

  const validCoord = (val: unknown, min: number, max: number): number | null => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    return val >= min && val <= max ? Math.round(val * 10000) / 10000 : null;
  };

  const weatherLat =
    raw.weatherLat !== undefined
      ? validCoord(raw.weatherLat, -90, 90)
      : programId === 'cathedral'
        ? DEFAULT_TEAM_SETTINGS.weatherLat ?? null
        : null;

  const weatherLon =
    raw.weatherLon !== undefined
      ? validCoord(raw.weatherLon, -180, 180)
      : programId === 'cathedral'
        ? DEFAULT_TEAM_SETTINGS.weatherLon ?? null
        : null;

  const validTemplates = new Set<WorkoutInputTemplate>([
    'duration',
    'wu_main_cd',
    'reps_sets',
    'freeform',
    'recovery',
    'race',
    'off',
  ]);

  const enabledDisciplines = Array.isArray(raw.enabledDisciplines)
    ? Array.from(
        new Set(
          raw.enabledDisciplines.filter((d): d is DisciplineId =>
            typeof d === 'string' && VALID_DISCIPLINE_IDS.has(d as DisciplineId)
          )
        )
      )
    : undefined;

  const enabledEvents = Array.isArray(raw.enabledEvents)
    ? Array.from(
        new Set(
          raw.enabledEvents
            .map((e) => (typeof e === 'string' ? e.trim() : ''))
            .filter(Boolean)
        )
      )
    : undefined;

  const meetEventDefaults = sanitizeMeetEventDefaults(raw.meetEventDefaults);

  const workoutTypes: TenantWorkoutType[] | undefined = Array.isArray(raw.workoutTypes)
    ? raw.workoutTypes
        .filter((item): item is TenantWorkoutType => Boolean(item && typeof item === 'object'))
        .map((item) => {
          const label = typeof item.label === 'string' ? item.label.trim() : '';
          const id =
            typeof item.id === 'string' && item.id.trim()
              ? item.id.trim()
              : label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const template: WorkoutInputTemplate = validTemplates.has(item.template)
            ? item.template
            : 'freeform';
          const discs = Array.isArray(item.disciplines)
            ? item.disciplines.filter((d): d is DisciplineId =>
                typeof d === 'string' && VALID_DISCIPLINE_IDS.has(d as DisciplineId)
              )
            : (['distance'] as DisciplineId[]);
          return {
            id: id || `wt-${Math.random().toString(36).slice(2, 6)}`,
            label: label || id || 'Workout',
            template,
            enabled: item.enabled !== false,
            disciplines: discs.length > 0 ? discs : (['distance'] as DisciplineId[]),
            ...(item.defaultPaceZone ? { defaultPaceZone: item.defaultPaceZone } : {}),
            ...(typeof item.defaultIntensityPct === 'number' &&
            Number.isFinite(item.defaultIntensityPct)
              ? { defaultIntensityPct: Math.max(50, Math.min(100, Math.round(item.defaultIntensityPct))) }
              : {}),
            ...(item.supportsAutoCutdown ? { supportsAutoCutdown: true } : {}),
            ...(item.isCustom ? { isCustom: true } : {}),
          };
        })
        .filter((wt) => Boolean(wt.label))
    : undefined;

  const customRoutines = sanitizeCustomRoutines(raw.customRoutines);
  const hiddenRoutineIds = Array.isArray(raw.hiddenRoutineIds)
    ? Array.from(
        new Set(
          raw.hiddenRoutineIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter(Boolean)
        )
      )
    : undefined;

  const allowedJoinDomains: string[] =
    coachingMode === 'adult'
      ? []
      : Array.isArray(raw.allowedJoinDomains)
        ? Array.from(
            new Set(
              raw.allowedJoinDomains
                .map((d) => (typeof d === 'string' ? normalizeEmailDomainInput(d) : ''))
                .filter((d) => d && isValidEmailDomain(d))
            )
          )
        : programId === 'cathedral'
          ? ['gocathedral.com']
          : [];

  const requireStudentEmailDomain =
    coachingMode !== 'adult' &&
    allowedJoinDomains.length > 0 &&
    Boolean(
      raw.requireStudentEmailDomain ??
        (programId === 'cathedral' && raw.allowedJoinDomains === undefined)
    );

  return {
    programId,
    coachingMode,
    ...(teamLevel ? { teamLevel } : {}),
    ...(defaultVolumeUnit ? { defaultVolumeUnit } : {}),
    teamName,
    teamShortName,
    teamSubtitle,
    primaryColor,
    accentColor,
    logoType,
    logoIcon,
    logoDataUrl: rawDataUrl,
    trainingBands:
      trainingBands.length > 0
        ? trainingBands
        : DEFAULT_TRAINING_BANDS.map((b) => ({ ...b })),
    ...(enabledDisciplines && enabledDisciplines.length > 0 ? { enabledDisciplines } : {}),
    ...(enabledEvents ? { enabledEvents } : {}),
    ...(meetEventDefaults ? { meetEventDefaults } : {}),
    ...(workoutTypes && workoutTypes.length > 0 ? { workoutTypes } : {}),
    ...(customRoutines && customRoutines.length > 0 ? { customRoutines } : {}),
    ...(hiddenRoutineIds && hiddenRoutineIds.length > 0 ? { hiddenRoutineIds } : {}),
    weatherLabel,
    weatherLat,
    weatherLon,
    allowedJoinDomains,
    requireStudentEmailDomain,
    showFoundryLink: raw.showFoundryLink !== false,
    messagingEnabled: Boolean(raw.messagingEnabled),
    practiceLocations: cleanList(raw.practiceLocations, defaultLocs),
    practiceTimes: cleanList(raw.practiceTimes, DEFAULT_PRACTICE_TIMES),
    ...(raw.isSuspended ? { isSuspended: true } : {}),
    ...(typeof raw.suspendedReason === 'string' && raw.suspendedReason
      ? { suspendedReason: raw.suspendedReason }
      : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function applyPlatformBrandingToDom(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--brand-primary', PLATFORM_BRAND_PRIMARY);
  root.style.setProperty('--brand-accent', PLATFORM_BRAND_ACCENT);
  root.style.setProperty('--brand-accent-soft', hexToRgba(PLATFORM_BRAND_ACCENT, 0.16));
  root.style.setProperty('--brand-on-primary', getContrastTextColor(PLATFORM_BRAND_PRIMARY));
  root.style.setProperty('--brand-on-accent', getContrastTextColor(PLATFORM_BRAND_ACCENT));
  document.title = formatPlatformDocumentTitle();

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', PLATFORM_BRAND_PRIMARY);
  }
}

export function applyTeamBrandingToDom(settings: TeamSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--brand-primary', settings.primaryColor);
  root.style.setProperty('--brand-accent', settings.accentColor);
  root.style.setProperty('--brand-accent-soft', hexToRgba(settings.accentColor, 0.16));
  root.style.setProperty('--brand-on-primary', getContrastTextColor(settings.primaryColor));
  root.style.setProperty('--brand-on-accent', getContrastTextColor(settings.accentColor));

  if (settings.teamName) {
    document.title = formatPlatformDocumentTitle(settings.teamName, settings.teamSubtitle);
  }
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', settings.primaryColor);
  }
}

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);

export async function resizeLogoFileToDataUrl(
  file: File,
  maxSize = 160
): Promise<string> {
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    throw new Error('Please choose a PNG, JPG, WebP, or SVG image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image file must be 5 MB or smaller.');
  }

  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    if (text.length > 100_000) {
      throw new Error('SVG file is too large (max 100 KB).');
    }
    if (/<script\b|\bon[a-z]+\s*=|javascript:/i.test(text)) {
      throw new Error('SVG contains unsupported script content.');
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    el.src = rawDataUrl;
  });

  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) {
    throw new Error('Unable to read image dimensions.');
  }

  const scale = Math.min(1, maxSize / Math.max(width, height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return rawDataUrl;
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/png');
}

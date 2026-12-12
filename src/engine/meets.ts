import type {
  Athlete,
  Coach,
  DisciplineId,
  EventRsvp,
  MeetEventDefaults,
  MeetType,
  TeamEvent,
  TeamLevel,
  TeamSettings,
  TrainingBand,
} from '../types/domain';
import { ALL_DISCIPLINES, getAthleteDisciplines } from '../lib/disciplines';

export const INDIANA_XC_DEFAULTS = ['Varsity', 'JV'] as const;
export const INDIANA_INDOOR_TRACK_DEFAULTS = [
  '60m',
  '60mH',
  '3200m',
  '4x200m',
  '4x400m',
  '4x800m',
  'DMR',
  'High Jump',
  'Long Jump',
  'Pole Vault',
  'Shot Put',
] as const;
export const INDIANA_OUTDOOR_TRACK_DEFAULTS = [
  '100m',
  '200m',
  '400m',
  '800m',
  '1600m',
  '3200m',
  '100mH',
  '110mH',
  '300mH',
  '4x100m',
  '4x400m',
  '4x800m',
  'High Jump',
  'Long Jump',
  'Pole Vault',
  'Shot Put',
  'Discus',
] as const;

export const INDOOR_TRACK_EVENTS = INDIANA_INDOOR_TRACK_DEFAULTS;
export const OUTDOOR_TRACK_EVENTS = INDIANA_OUTDOOR_TRACK_DEFAULTS;
export const XC_MEET_EVENTS = INDIANA_XC_DEFAULTS;

export const COLLEGIATE_XC_DEFAULTS = [
  '6K (Women)',
  '8K (Men)',
  '10K (Regionals/Nationals)',
  '5K',
] as const;

export const COLLEGIATE_INDOOR_TRACK_DEFAULTS = [
  '60m',
  '60mH',
  '200m',
  '400m',
  '800m',
  '1 Mile',
  '3000m',
  '5000m',
  '4x400m',
  'DMR',
  'High Jump',
  'Long Jump',
  'Triple Jump',
  'Pole Vault',
  'Shot Put',
  'Weight Throw',
] as const;

export const COLLEGIATE_OUTDOOR_TRACK_DEFAULTS = [
  '100m',
  '200m',
  '400m',
  '800m',
  '1500m',
  '3000m Steeplechase',
  '5000m',
  '10000m',
  '100mH',
  '110mH',
  '400mH',
  '4x100m',
  '4x400m',
  'High Jump',
  'Long Jump',
  'Triple Jump',
  'Pole Vault',
  'Shot Put',
  'Discus',
  'Hammer',
  'Javelin',
] as const;

export const CLUB_XC_DEFAULTS = ['5K', '6K', '8K', '10K'] as const;
export const CLUB_INDOOR_TRACK_DEFAULTS = [
  '60m',
  '200m',
  '400m',
  '800m',
  '1 Mile',
  '3000m',
  '5000m',
  '4x400m',
  'DMR',
] as const;
export const CLUB_OUTDOOR_TRACK_DEFAULTS = [
  '100m',
  '200m',
  '400m',
  '800m',
  '1500m',
  '1 Mile',
  '3000m',
  '3000m Steeplechase',
  '5000m',
  '10000m',
  '4x400m',
  '4x800m',
] as const;

export const DEFAULT_MEET_EVENT_DEFAULTS: MeetEventDefaults = {
  xc: [...INDIANA_XC_DEFAULTS],
  indoor_track: [...INDIANA_INDOOR_TRACK_DEFAULTS],
  outdoor_track: [...INDIANA_OUTDOOR_TRACK_DEFAULTS],
};

export function getMeetEventDefaultsForTeamLevel(teamLevel: TeamLevel): MeetEventDefaults {
  if (teamLevel === 'collegiate') {
    return {
      xc: [...COLLEGIATE_XC_DEFAULTS],
      indoor_track: [...COLLEGIATE_INDOOR_TRACK_DEFAULTS],
      outdoor_track: [...COLLEGIATE_OUTDOOR_TRACK_DEFAULTS],
    };
  }
  if (teamLevel === 'club') {
    return {
      xc: [...CLUB_XC_DEFAULTS],
      indoor_track: [...CLUB_INDOOR_TRACK_DEFAULTS],
      outdoor_track: [...CLUB_OUTDOOR_TRACK_DEFAULTS],
    };
  }
  return {
    xc: [...INDIANA_XC_DEFAULTS],
    indoor_track: [...INDIANA_INDOOR_TRACK_DEFAULTS],
    outdoor_track: [...INDIANA_OUTDOOR_TRACK_DEFAULTS],
  };
}

export const MEET_TYPE_LABELS: Record<MeetType, string> = {
  outdoor_track: 'Outdoor Track',
  indoor_track: 'Indoor Track',
  xc: 'XC Meet',
};

export const MEET_EVENT_CATALOG: Record<MeetType, readonly string[]> = {
  xc: ['Varsity', 'JV', '5K', '6K', '6K (Women)', '8K', '8K (Men)', '10K', '10K (Regionals/Nationals)'],
  indoor_track: [
    ...INDIANA_INDOOR_TRACK_DEFAULTS,
    '200m',
    '400m',
    '800m',
    '1600m',
    '1 Mile',
    '3000m',
    '5000m',
    '4x100m',
    'SMR',
    'Weight Throw',
    'Triple Jump',
  ],
  outdoor_track: [
    ...INDIANA_OUTDOOR_TRACK_DEFAULTS,
    '1500m',
    '1 Mile',
    '3000m',
    '3000m Steeplechase',
    '5000m',
    '10000m',
    '400mH',
    '4x200m',
    'DMR',
    'SMR',
    'Triple Jump',
    'Hammer',
    'Javelin',
  ],
};

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function addOneDayCompact(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10).replace(/-/g, '');
}

export function generateEventIcs(
  event: TeamEvent,
  teamName = 'Distance Training Hub'
): string {
  const startCompact = event.eventDate.replace(/-/g, '');
  const endCompact = addOneDayCompact(event.eventDate);
  const safeProdTeam = teamName.replace(/[\r\n/]+/g, ' ').trim() || 'Distance Training Hub';
  const descParts = [
    event.busTime ? `Bus: ${event.busTime}` : '',
    event.raceSchedule ? `Schedule: ${event.raceSchedule}` : '',
    event.eventsOffered.length ? `Events: ${event.eventsOffered.join(', ')}` : '',
    event.notes || '',
  ].filter(Boolean);

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${safeProdTeam}//Training Schedule//EN`,
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${event.id}@cathedral-distance-hub`,
    `DTSTART;VALUE=DATE:${startCompact}`,
    `DTEND;VALUE=DATE:${endCompact}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `LOCATION:${escapeIcsText(event.location || 'TBD')}`,
    `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateMeetReportCsv(
  event: TeamEvent,
  athletes: Athlete[],
  rsvps: EventRsvp[]
): string {
  const rsvpByAthlete = new Map<string, EventRsvp>();
  for (const r of rsvps) {
    if (r.eventId === event.id) rsvpByAthlete.set(r.athleteId, r);
  }

  const lines: string[] = [
    'Athlete,Gender,Group,RSVP,Transport,Registered Events,Guests,Notes',
  ];

  const active = athletes
    .filter((a) => a.isActive)
    .sort((a, b) => a.lastName.localeCompare(b.lastName));

  for (const ath of active) {
    const r = rsvpByAthlete.get(ath.id);
    lines.push(
      [
        ath.displayName,
        ath.gender,
        ath.trainingGroup,
        r?.rsvpStatus ?? 'Pending',
        r?.transportMode ?? '',
        (r?.registeredEvents ?? []).join('; '),
        r?.guestCount ?? 0,
        r?.notes ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}

const EVENT_DISCIPLINE_OVERRIDES: Record<string, DisciplineId[]> = {
  '55m': ['sprints'],
  '60m': ['sprints'],
  '100m': ['sprints'],
  '200m': ['sprints'],
  '300m': ['sprints'],
  '400m': ['sprints', 'mid_distance'],
  '55mh': ['hurdles'],
  '60mh': ['hurdles'],
  '100mh': ['hurdles'],
  '110mh': ['hurdles'],
  '200mh': ['hurdles'],
  '300mh': ['hurdles'],
  '400mh': ['hurdles'],
  '800m': ['mid_distance', 'distance'],
  '1500m': ['distance'],
  '1600m': ['distance'],
  '1 mile': ['distance'],
  'mile': ['distance'],
  '2 mile': ['distance'],
  '3000m': ['distance'],
  '3000m steeplechase': ['distance'],
  '3200m': ['distance'],
  '5000m': ['distance'],
  '5k': ['distance'],
  '6k': ['distance'],
  '6k (women)': ['distance'],
  '8k': ['distance'],
  '8k (men)': ['distance'],
  '10k': ['distance'],
  '10000m': ['distance'],
  '10k (regionals/nationals)': ['distance'],
  varsity: ['distance'],
  jv: ['distance'],
  'freshman/soph': ['distance'],
  'open 5k': ['distance'],
  'varsity 5k': ['distance'],
  'jv 5k': ['distance'],
  'freshman/soph 5k': ['distance'],
  '4x100m': ['sprints'],
  '4x200m': ['sprints'],
  '4x400m': ['sprints', 'mid_distance'],
  '4x800m': ['mid_distance', 'distance'],
  dmr: ['distance'],
  smr: ['sprints', 'mid_distance'],
};

/** Resolve which track/XC disciplines own a given meet event name. */
export function getEventDisciplines(eventName: string): DisciplineId[] {
  const normalized = eventName.trim().toLowerCase();
  if (!normalized || normalized === 'invite / meet') return [];

  const direct = EVENT_DISCIPLINE_OVERRIDES[normalized];
  if (direct) return [...direct];

  const matched: DisciplineId[] = [];
  for (const meta of ALL_DISCIPLINES) {
    if (meta.defaultEvents.some((ev) => ev.trim().toLowerCase() === normalized)) {
      matched.push(meta.id);
    }
  }
  if (matched.length > 0) return matched;

  if (/hurdle|\b\d+mh\b/i.test(normalized)) return ['hurdles'];
  if (/4x100|4x200|\b55m\b|\b60m\b|\b100m\b|\b200m\b/i.test(normalized)) return ['sprints'];
  if (/4x400|\b400m\b/i.test(normalized)) return ['sprints', 'mid_distance'];
  if (/4x800|\b800m\b/i.test(normalized)) return ['mid_distance', 'distance'];
  if (/1500m|1600m|mile|3000m|steeple|3200m|5000m|10000m|5k|6k|8k|10k|dmr|\bxc\b/i.test(normalized)) {
    return ['distance'];
  }
  return [];
}

/** True when the coach acts as Head Coach or has full cross-discipline access. */
export function isHeadOrFullAccessCoach(
  coach: Coach | null | undefined,
  enabledDisciplines: DisciplineId[] = ['distance'],
  isAdmin = false
): boolean {
  if (isAdmin || !coach) return true;
  const role = coach.roleTitle ?? '';
  if (/\bhead\b/i.test(role) && /\bcoach\b/i.test(role)) return true;
  if (!coach.disciplines || coach.disciplines.length === 0) return true;
  if (enabledDisciplines.length === 0) return true;
  return enabledDisciplines.every((d) => coach.disciplines!.includes(d));
}

/** Return the list of disciplines this coach is permitted to assign entries for. */
export function getCoachEditableDisciplines(
  coach: Coach | null | undefined,
  enabledDisciplines: DisciplineId[] = ['distance'],
  isAdmin = false
): DisciplineId[] {
  const activeEnabled: DisciplineId[] =
    enabledDisciplines.length > 0
      ? enabledDisciplines
      : ['sprints', 'hurdles', 'mid_distance', 'distance'];
  if (isHeadOrFullAccessCoach(coach, enabledDisciplines, isAdmin)) {
    return [...activeEnabled];
  }
  return (coach?.disciplines ?? []).filter((d) => activeEnabled.includes(d));
}

/** True if the coach is allowed to toggle registration for the given event. */
export function canCoachEditEvent(
  eventName: string,
  coach: Coach | null | undefined,
  enabledDisciplines: DisciplineId[] = ['distance'],
  isAdmin = false
): boolean {
  if (isHeadOrFullAccessCoach(coach, enabledDisciplines, isAdmin)) return true;
  const eventDisciplines = getEventDisciplines(eventName);
  if (eventDisciplines.length === 0) return false;
  const editable = new Set(getCoachEditableDisciplines(coach, enabledDisciplines, isAdmin));
  return eventDisciplines.some((d) => editable.has(d));
}

const VALID_MEET_TYPES = new Set<MeetType>(['outdoor_track', 'indoor_track', 'xc']);
const XC_EVENT_MARKER_SET = new Set([
  'varsity',
  'jv',
  'varsity 5k',
  'jv 5k',
  '5k',
  'freshman/soph 5k',
]);
const TRACK_ONLY_EVENT_MARKER =
  /\b(60m|100m|200m|400m|800m|1600m|3200m|60mh|100mh|110mh|300mh|400mh|4x100|4x200|4x400|4x800|dmr|smr|hurdle|jump|vault|shot|discus|throw)\b/i;

/** Infer or return the explicit MeetType for any TeamEvent (legacy-safe). */
export function resolveEventMeetType(
  event: Partial<Pick<TeamEvent, 'meetType' | 'isIndoor' | 'eventsOffered' | 'title'>> | null | undefined
): MeetType {
  if (event?.meetType && VALID_MEET_TYPES.has(event.meetType)) {
    return event.meetType;
  }
  if (event?.isIndoor) return 'indoor_track';
  const offered = (event?.eventsOffered ?? []).map((e) => e.trim()).filter(Boolean);
  const hasTrackMarker = offered.some((e) => TRACK_ONLY_EVENT_MARKER.test(e));
  const hasXcMarker = offered.some((e) => XC_EVENT_MARKER_SET.has(e.toLowerCase()));
  if ((hasXcMarker && !hasTrackMarker) || /\bxc\b|cross country/i.test(event?.title ?? '')) {
    return 'xc';
  }
  return 'outdoor_track';
}

export function getMeetTypeLabel(meetType: MeetType): string {
  return MEET_TYPE_LABELS[meetType];
}

function sanitizeEventList(raw: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
  }
  return cleaned;
}

/** Sanitize tenant-customizable meet defaults; returns undefined when unset. */
export function sanitizeMeetEventDefaults(raw: unknown): MeetEventDefaults | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  return {
    xc: sanitizeEventList(record.xc, DEFAULT_MEET_EVENT_DEFAULTS.xc),
    indoor_track: sanitizeEventList(record.indoor_track, DEFAULT_MEET_EVENT_DEFAULTS.indoor_track),
    outdoor_track: sanitizeEventList(record.outdoor_track, DEFAULT_MEET_EVENT_DEFAULTS.outdoor_track),
  };
}

/** Resolve full MeetEventDefaults object with Indiana fallbacks per meet type. */
export function resolveMeetEventDefaults(
  settings?: Pick<TeamSettings, 'meetEventDefaults'> | null
): MeetEventDefaults {
  const custom = settings?.meetEventDefaults;
  return {
    xc:
      custom?.xc && Array.isArray(custom.xc)
        ? [...custom.xc]
        : [...DEFAULT_MEET_EVENT_DEFAULTS.xc],
    indoor_track:
      custom?.indoor_track && Array.isArray(custom.indoor_track)
        ? [...custom.indoor_track]
        : [...DEFAULT_MEET_EVENT_DEFAULTS.indoor_track],
    outdoor_track:
      custom?.outdoor_track && Array.isArray(custom.outdoor_track)
        ? [...custom.outdoor_track]
        : [...DEFAULT_MEET_EVENT_DEFAULTS.outdoor_track],
  };
}

/** Return the ordered default events list for a specific MeetType. */
export function getDefaultEventsForMeetType(
  meetType: MeetType,
  defaults?: Partial<MeetEventDefaults> | null
): string[] {
  const list = defaults?.[meetType];
  if (Array.isArray(list)) {
    return [...list];
  }
  return [...DEFAULT_MEET_EVENT_DEFAULTS[meetType]];
}

/** True when the athlete belongs to the event's primary discipline area. */
export function isAthletePrimaryEvent(
  athlete: Pick<Athlete, 'trainingGroup' | 'disciplines'>,
  eventName: string,
  bands: TrainingBand[]
): boolean {
  const eventDisciplines = getEventDisciplines(eventName);
  if (eventDisciplines.length === 0) return false;
  const athleteDisciplines = getAthleteDisciplines(athlete, bands);
  return eventDisciplines.some((d) => athleteDisciplines.includes(d));
}

/** Resolve ordered, deduplicated event columns for the Meet Registration matrix. */
export function resolveMeetRegistrationEvents(
  event: TeamEvent | null | undefined,
  enabledEvents: string[] = [],
  existingRsvps: EventRsvp[] = [],
  includeAllEnabled = false,
  meetEventDefaults?: Partial<MeetEventDefaults> | null
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const push = (name: string) => {
    const clean = name.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    ordered.push(clean);
  };

  const meetType = event ? resolveEventMeetType(event) : 'outdoor_track';

  if (event?.eventsOffered && event.eventsOffered.length > 0) {
    event.eventsOffered.forEach(push);
    if (includeAllEnabled && meetType !== 'xc') {
      enabledEvents.forEach(push);
    }
  } else if (event) {
    getDefaultEventsForMeetType(meetType, meetEventDefaults).forEach(push);
    if (includeAllEnabled && meetType !== 'xc') {
      enabledEvents.forEach(push);
    }
  } else if (enabledEvents.length > 0) {
    enabledEvents.forEach(push);
  }

  for (const rsvp of existingRsvps) {
    if (event && rsvp.eventId !== event.id) continue;
    for (const reg of rsvp.registeredEvents) {
      push(reg);
    }
  }

  return ordered;
}

/** Partition events into upcoming (>= todayIso) and archived (< todayIso) lists. */
export function partitionEventsByArchive(
  events: TeamEvent[],
  todayIso: string
): { upcoming: TeamEvent[]; archived: TeamEvent[] } {
  const upcoming: TeamEvent[] = [];
  const archived: TeamEvent[] = [];

  for (const evt of events) {
    if (evt.eventDate < todayIso) {
      archived.push(evt);
    } else {
      upcoming.push(evt);
    }
  }

  upcoming.sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.title.localeCompare(b.title));
  archived.sort((a, b) => b.eventDate.localeCompare(a.eventDate) || a.title.localeCompare(b.title));

  return { upcoming, archived };
}

export interface CopyMeetRegistrationsParams {
  sourceEventId: string;
  targetEventId: string;
  rsvps: EventRsvp[];
  athletes: Athlete[];
  coach: Coach | null | undefined;
  enabledDisciplines?: DisciplineId[];
  isAdmin?: boolean;
  targetEventNames?: string[];
  nowIso?: string;
}

export interface CopyMeetRegistrationsResult {
  updatedRsvps: EventRsvp[];
  copiedAthletesCount: number;
  copiedEntriesCount: number;
  skippedLockedEventsCount: number;
}

/**
 * Copy registrations from one meet into another while strictly respecting the
 * active coach's discipline permissions (untouched disciplines on the target stay intact).
 */
export function copyMeetRegistrations({
  sourceEventId,
  targetEventId,
  rsvps,
  athletes,
  coach,
  enabledDisciplines = ['distance'],
  isAdmin = false,
  targetEventNames,
  nowIso = new Date().toISOString(),
}: CopyMeetRegistrationsParams): CopyMeetRegistrationsResult {
  if (!sourceEventId || !targetEventId || sourceEventId === targetEventId) {
    return {
      updatedRsvps: [],
      copiedAthletesCount: 0,
      copiedEntriesCount: 0,
      skippedLockedEventsCount: 0,
    };
  }

  const targetAllowedSet = targetEventNames ? new Set(targetEventNames) : null;
  const sourceByAthlete = new Map<string, EventRsvp>();
  const targetByAthlete = new Map<string, EventRsvp>();

  for (const rsvp of rsvps) {
    if (rsvp.eventId === sourceEventId) sourceByAthlete.set(rsvp.athleteId, rsvp);
    if (rsvp.eventId === targetEventId) targetByAthlete.set(rsvp.athleteId, rsvp);
  }

  const athleteIds = new Set<string>(athletes.map((a) => a.id));
  sourceByAthlete.forEach((_, id) => athleteIds.add(id));
  targetByAthlete.forEach((_, id) => athleteIds.add(id));

  const updatedRsvps: EventRsvp[] = [];
  let copiedAthletesCount = 0;
  let copiedEntriesCount = 0;
  let skippedLockedEventsCount = 0;

  for (const athleteId of athleteIds) {
    const sourceRsvp = sourceByAthlete.get(athleteId);
    const targetRsvp = targetByAthlete.get(athleteId);
    if (!sourceRsvp && !targetRsvp) continue;

    const editableFromSource: string[] = [];
    for (const ev of sourceRsvp?.registeredEvents ?? []) {
      if (targetAllowedSet && !targetAllowedSet.has(ev)) continue;
      if (!canCoachEditEvent(ev, coach, enabledDisciplines, isAdmin)) {
        skippedLockedEventsCount += 1;
        continue;
      }
      if (!editableFromSource.includes(ev)) {
        editableFromSource.push(ev);
      }
    }

    const preservedFromTarget = (targetRsvp?.registeredEvents ?? []).filter(
      (ev) => !canCoachEditEvent(ev, coach, enabledDisciplines, isAdmin)
    );

    const mergedEvents = Array.from(new Set([...preservedFromTarget, ...editableFromSource]));
    const prevEvents = targetRsvp?.registeredEvents ?? [];
    const changed =
      mergedEvents.length !== prevEvents.length ||
      mergedEvents.some((ev, i) => ev !== prevEvents[i]);

    if (!changed) continue;
    if (!targetRsvp && mergedEvents.length === 0) continue;

    if (editableFromSource.length > 0) {
      copiedAthletesCount += 1;
      copiedEntriesCount += editableFromSource.length;
    }

    updatedRsvps.push({
      id: targetRsvp?.id ?? `rsvp-${targetEventId}-${athleteId}`,
      eventId: targetEventId,
      athleteId,
      rsvpStatus:
        mergedEvents.length > 0
          ? !targetRsvp?.rsvpStatus ||
            targetRsvp.rsvpStatus === 'Pending' ||
            targetRsvp.rsvpStatus === 'Not Attending' ||
            targetRsvp.rsvpStatus === 'not_going'
            ? 'Attending'
            : targetRsvp.rsvpStatus
          : targetRsvp?.rsvpStatus ?? 'Pending',
      transportMode: targetRsvp?.transportMode ?? 'Team Bus',
      registeredEvents: mergedEvents,
      guestCount: targetRsvp?.guestCount ?? 0,
      notes: targetRsvp?.notes ?? '',
      updatedAt: nowIso,
    });
  }

  return {
    updatedRsvps,
    copiedAthletesCount,
    copiedEntriesCount,
    skippedLockedEventsCount,
  };
}

function escapeDelimitedCell(value: string, delimiter: ',' | '\t'): string {
  if (delimiter === '\t') {
    return value.replace(/[\t\r\n]+/g, ' ');
  }
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export interface GenerateMatrixCsvParams {
  athletes: Athlete[];
  eventNames: string[];
  rsvps: EventRsvp[];
  bands?: TrainingBand[];
  delimiter?: ',' | '\t';
}

/**
 * Generate a spreadsheet-ready CSV or TSV matrix of meet registrations
 * (athletes as rows, events as columns, X in checked cells, and a TOTAL footer).
 */
export function generateMeetRegistrationMatrixCsv({
  athletes,
  eventNames,
  rsvps,
  bands = [],
  delimiter = ',',
}: GenerateMatrixCsvParams): string {
  const bandNameById = new Map(bands.map((b) => [b.id, b.name]));
  const rsvpByAthlete = new Map(rsvps.map((r) => [r.athleteId, r]));
  const columnCounts = eventNames.map(() => 0);

  const header = ['Athlete', 'Group', 'Gender', ...eventNames, 'Total Events', 'RSVP'];
  const rows: string[][] = [header];

  let grandTotal = 0;
  for (const athlete of athletes) {
    const rsvp = rsvpByAthlete.get(athlete.id);
    const registered = new Set(rsvp?.registeredEvents ?? []);
    const marks = eventNames.map((ev, idx) => {
      if (registered.has(ev)) {
        columnCounts[idx] += 1;
        return 'X';
      }
      return '';
    });
    const athleteTotal = marks.filter((m) => m === 'X').length;
    grandTotal += athleteTotal;
    const groupLabel = bandNameById.get(athlete.trainingGroup) ?? athlete.trainingGroup;
    rows.push([
      athlete.displayName,
      groupLabel,
      athlete.gender,
      ...marks,
      String(athleteTotal),
      rsvp?.rsvpStatus ?? 'Pending',
    ]);
  }

  rows.push(['TOTAL', '', '', ...columnCounts.map(String), String(grandTotal), '']);

  return rows.map((row) => row.map((cell) => escapeDelimitedCell(cell, delimiter)).join(delimiter)).join('\n');
}

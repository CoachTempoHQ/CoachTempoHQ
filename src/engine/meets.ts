import type { Athlete, EventRsvp, TeamEvent } from '../types/domain';

export const INDOOR_TRACK_EVENTS = ['3200m', '1600m', '800m', '4x800m', 'DMR'] as const;
export const OUTDOOR_TRACK_EVENTS = ['3200m', '1600m', '800m', '4x800m'] as const;
export const XC_MEET_EVENTS = ['Varsity 5K', 'JV 5K', 'Freshman/Soph 5K'] as const;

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

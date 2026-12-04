import { describe, expect, it } from 'vitest';
import { generateEventIcs, generateMeetReportCsv } from './meets';
import type { Athlete, EventRsvp, TeamEvent } from '../types/domain';

const sampleEvent: TeamEvent = {
  id: 'EVT-1',
  seasonId: 'season-2027-track',
  eventDate: '2027-04-17',
  title: 'Cathedral Twilight Invite',
  eventType: 'Meet',
  location: 'Cathedral HS Track',
  busTime: '4:00 PM',
  raceSchedule: '1600m 5:30 PM, 3200m 6:45 PM',
  eventsOffered: ['1600m', '3200m', '4x800m'],
  relayRosters: { '4x800m': ['ATH-1', 'ATH-2'] },
  isIndoor: false,
  notes: 'Wear gold singlets.',
};

const sampleAthletes: Athlete[] = [
  {
    id: 'ATH-1',
    firstName: 'Liam',
    lastName: 'Gallagher',
    displayName: 'Liam Gallagher',
    aliases: [],
    gradYear: 2027,
    gender: 'M',
    trainingGroup: 'Blue',
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
  },
  {
    id: 'ATH-2',
    firstName: 'Maya',
    lastName: 'Patel',
    displayName: 'Maya Patel',
    aliases: [],
    gradYear: 2028,
    gender: 'F',
    trainingGroup: 'Gold',
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
  },
];

describe('meets engine', () => {
  it('generates a valid RFC 5545 all-day .ics file for a meet', () => {
    const ics = generateEventIcs(sampleEvent);
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('UID:EVT-1@cathedral-distance-hub\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270417\r\n');
    expect(ics).toContain('DTEND;VALUE=DATE:20270418\r\n');
    expect(ics).toContain('SUMMARY:Cathedral Twilight Invite\r\n');
    expect(ics).toContain('LOCATION:Cathedral HS Track\r\n');
    expect(ics).toContain('END:VCALENDAR\r\n');
  });

  it('generates Meet CSV with escaped fields and pending defaults', () => {
    const rsvps: EventRsvp[] = [
      {
        id: 'RSVP-EVT-1-ATH-1',
        eventId: 'EVT-1',
        athleteId: 'ATH-1',
        rsvpStatus: 'Attending',
        transportMode: 'Team Bus',
        registeredEvents: ['1600m', '4x800m'],
        guestCount: 0,
        notes: 'Spike check needed, size 10',
        updatedAt: '2027-04-14T12:00:00Z',
      },
    ];

    const csv = generateMeetReportCsv(sampleEvent, sampleAthletes, rsvps);
    const rows = csv.split('\n');
    expect(rows[0]).toBe('Athlete,Gender,Group,RSVP,Transport,Registered Events,Guests,Notes');
    expect(rows[1]).toContain('Liam Gallagher,M,Blue,Attending,Team Bus,1600m; 4x800m,0,"Spike check needed, size 10"');
    expect(rows[2]).toContain('Maya Patel,F,Gold,Pending,,');
  });
});

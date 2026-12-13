import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MEET_EVENT_DEFAULTS,
  INDIANA_INDOOR_TRACK_DEFAULTS,
  INDIANA_OUTDOOR_TRACK_DEFAULTS,
  INDIANA_XC_DEFAULTS,
  canCoachEditEvent,
  copyMeetRegistrations,
  generateEventIcs,
  generateMeetRegistrationMatrixCsv,
  generateMeetReportCsv,
  getDefaultEventsForMeetType,
  getEventDisciplines,
  getMeetEventDefaultsForTeamLevel,
  isAthletePrimaryEvent,
  isHeadOrFullAccessCoach,
  partitionEventsByArchive,
  resolveEventMeetType,
  resolveMeetEventDefaults,
  resolveMeetRegistrationEvents,
  sanitizeMeetEventDefaults,
} from './meets';
import { SPRINT_HURDLE_BAND_PRESETS } from '../lib/disciplines';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import type { Athlete, Coach, DisciplineId, EventRsvp, TeamEvent } from '../types/domain';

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

  it('maps events to disciplines accurately including shared 400m/800m events', () => {
    expect(getEventDisciplines('100mH')).toEqual(['hurdles']);
    expect(getEventDisciplines('100m')).toEqual(['sprints']);
    expect(getEventDisciplines('400m')).toEqual(['sprints', 'mid_distance']);
    expect(getEventDisciplines('800m')).toEqual(['mid_distance', 'distance']);
    expect(getEventDisciplines('3200m')).toEqual(['distance']);
  });

  it('scopes coach editing permissions by assigned disciplines while granting Head Coach full access', () => {
    const enabled: DisciplineId[] = ['sprints', 'hurdles', 'mid_distance', 'distance'];
    const headCoach: Coach = {
      id: 'C-HEAD',
      firstName: 'Mark',
      lastName: 'Saunders',
      displayName: 'Mark Saunders',
      roleTitle: 'Head Coach',
      isActive: true,
      disciplines: ['distance'],
    };
    const hurdlesCoach: Coach = {
      id: 'C-HURDLES',
      firstName: 'Devon',
      lastName: 'Lane',
      displayName: 'Devon Lane',
      roleTitle: 'Hurdles Coach',
      isActive: true,
      disciplines: ['hurdles'],
      disciplineLocked: true,
    };
    const distanceCoach: Coach = {
      id: 'C-DIST',
      firstName: 'Alex',
      lastName: 'Reed',
      displayName: 'Alex Reed',
      roleTitle: 'Assistant Distance Coach',
      isActive: true,
      disciplines: ['distance'],
    };

    expect(isHeadOrFullAccessCoach(headCoach, enabled)).toBe(true);
    expect(isHeadOrFullAccessCoach(hurdlesCoach, enabled)).toBe(false);

    expect(canCoachEditEvent('100mH', headCoach, enabled)).toBe(true);
    expect(canCoachEditEvent('1600m', headCoach, enabled)).toBe(true);
    expect(canCoachEditEvent('100m', headCoach, enabled)).toBe(true);

    expect(canCoachEditEvent('100mH', hurdlesCoach, enabled)).toBe(true);
    expect(canCoachEditEvent('1600m', hurdlesCoach, enabled)).toBe(false);
    expect(canCoachEditEvent('1600m', hurdlesCoach, enabled, true)).toBe(true);

    expect(canCoachEditEvent('800m', distanceCoach, enabled)).toBe(true);
    expect(canCoachEditEvent('1600m', distanceCoach, enabled)).toBe(true);
    expect(canCoachEditEvent('100mH', distanceCoach, enabled)).toBe(false);
  });

  it('identifies primary event alignment from athlete discipline bands', () => {
    const bands = [...DEFAULT_TRAINING_BANDS, ...SPRINT_HURDLE_BAND_PRESETS];
    const hurdler: Athlete = {
      ...sampleAthletes[0],
      id: 'ATH-H',
      trainingGroup: 'Hurdles',
      disciplines: ['hurdles'],
    };
    const distanceRunner: Athlete = {
      ...sampleAthletes[1],
      id: 'ATH-D',
      trainingGroup: 'Gold',
    };

    expect(isAthletePrimaryEvent(hurdler, '110mH', bands)).toBe(true);
    expect(isAthletePrimaryEvent(hurdler, '3200m', bands)).toBe(false);
    expect(isAthletePrimaryEvent(distanceRunner, '1600m', bands)).toBe(true);
    expect(isAthletePrimaryEvent(distanceRunner, '100m', bands)).toBe(false);
  });

  it('partitions upcoming and archived meets and resolves ordered matrix columns', () => {
    const pastMeet: TeamEvent = { ...sampleEvent, id: 'EVT-PAST', eventDate: '2027-04-01', title: 'Early Bird' };
    const olderPast: TeamEvent = { ...sampleEvent, id: 'EVT-OLD', eventDate: '2027-03-15', title: 'Season Opener' };
    const nextMeet: TeamEvent = { ...sampleEvent, id: 'EVT-NEXT', eventDate: '2027-04-17', title: 'Twilight' };
    const laterMeet: TeamEvent = { ...sampleEvent, id: 'EVT-LATER', eventDate: '2027-05-02', title: 'Sectionals' };

    const { upcoming, archived } = partitionEventsByArchive(
      [laterMeet, olderPast, nextMeet, pastMeet],
      '2027-04-17'
    );
    expect(upcoming.map((e) => e.id)).toEqual(['EVT-NEXT', 'EVT-LATER']);
    expect(archived.map((e) => e.id)).toEqual(['EVT-PAST', 'EVT-OLD']);

    const cols = resolveMeetRegistrationEvents(
      sampleEvent,
      ['100m', '1600m', '3200m', '4x800m'],
      [
        {
          id: 'R1',
          eventId: 'EVT-1',
          athleteId: 'ATH-1',
          rsvpStatus: 'Attending',
          transportMode: 'Team Bus',
          registeredEvents: ['1600m', '110mH'],
          guestCount: 0,
          notes: '',
          updatedAt: '2027-04-15T12:00:00Z',
        },
      ]
    );
    expect(cols).toEqual(['1600m', '3200m', '4x800m', '110mH']);
  });

  it('copies meet registrations while preserving events owned by other discipline coaches', () => {
    const enabled: DisciplineId[] = ['sprints', 'hurdles', 'mid_distance', 'distance'];
    const distanceCoach: Coach = {
      id: 'C-DIST',
      firstName: 'Alex',
      lastName: 'Reed',
      displayName: 'Alex Reed',
      roleTitle: 'Distance Coach',
      isActive: true,
      disciplines: ['distance'],
    };

    const existingRsvps: EventRsvp[] = [
      {
        id: 'RSVP-SRC-1',
        eventId: 'EVT-SRC',
        athleteId: 'ATH-1',
        rsvpStatus: 'Attending',
        transportMode: 'Team Bus',
        registeredEvents: ['1600m', '4x800m', '110mH'],
        guestCount: 0,
        notes: '',
        updatedAt: '2027-04-10T12:00:00Z',
      },
      {
        id: 'RSVP-TGT-1',
        eventId: 'EVT-TGT',
        athleteId: 'ATH-1',
        rsvpStatus: 'Pending',
        transportMode: 'Team Bus',
        registeredEvents: ['300mH'],
        guestCount: 0,
        notes: '',
        updatedAt: '2027-04-12T12:00:00Z',
      },
    ];

    const result = copyMeetRegistrations({
      sourceEventId: 'EVT-SRC',
      targetEventId: 'EVT-TGT',
      rsvps: existingRsvps,
      athletes: sampleAthletes,
      coach: distanceCoach,
      enabledDisciplines: enabled,
      nowIso: '2027-04-16T12:00:00Z',
    });

    expect(result.copiedAthletesCount).toBe(1);
    expect(result.copiedEntriesCount).toBe(2);
    expect(result.skippedLockedEventsCount).toBe(1);
    expect(result.updatedRsvps[0].registeredEvents).toEqual(['300mH', '1600m', '4x800m']);
    expect(result.updatedRsvps[0].rsvpStatus).toBe('Attending');
  });

  it('exports registration spreadsheet matrix as CSV and TSV with TOTAL row', () => {
    const bands = [...DEFAULT_TRAINING_BANDS];
    const rsvps: EventRsvp[] = [
      {
        id: 'R-1',
        eventId: 'EVT-1',
        athleteId: 'ATH-1',
        rsvpStatus: 'Attending',
        transportMode: 'Team Bus',
        registeredEvents: ['1600m', '4x800m'],
        guestCount: 0,
        notes: '',
        updatedAt: '2027-04-14T12:00:00Z',
      },
    ];

    const csv = generateMeetRegistrationMatrixCsv({
      athletes: sampleAthletes,
      eventNames: ['1600m', '3200m', '4x800m'],
      rsvps,
      bands,
      delimiter: ',',
    });
    const csvLines = csv.split('\n');
    expect(csvLines[0]).toBe('Athlete,Group,Gender,1600m,3200m,4x800m,Total Events,RSVP');
    expect(csvLines[1]).toBe('Liam Gallagher,Blue,M,X,,X,2,Attending');
    expect(csvLines[2]).toBe('Maya Patel,Gold,F,,,,0,Pending');
    expect(csvLines[3]).toBe('TOTAL,,,1,0,1,2,');

    const tsv = generateMeetRegistrationMatrixCsv({
      athletes: sampleAthletes,
      eventNames: ['1600m', '3200m', '4x800m'],
      rsvps,
      bands,
      delimiter: '\t',
    });
    expect(tsv.split('\n')[1]).toBe('Liam Gallagher\tBlue\tM\tX\t\tX\t2\tAttending');
  });

  it('provides Indiana IHSAA / HSR standard defaults per meet type', () => {
    expect([...INDIANA_XC_DEFAULTS]).toEqual(['Varsity', 'JV']);
    expect(INDIANA_INDOOR_TRACK_DEFAULTS).toEqual([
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
    ]);
    expect(INDIANA_OUTDOOR_TRACK_DEFAULTS).toEqual([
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
    ]);
    expect(DEFAULT_MEET_EVENT_DEFAULTS.xc).toEqual(['Varsity', 'JV']);
  });

  it('infers MeetType cleanly from explicit type, legacy isIndoor flag, or XC markers', () => {
    expect(resolveEventMeetType({ meetType: 'xc', isIndoor: false, eventsOffered: ['100m'] })).toBe('xc');
    expect(resolveEventMeetType({ isIndoor: true, eventsOffered: [] })).toBe('indoor_track');
    expect(resolveEventMeetType({ isIndoor: false, eventsOffered: ['Varsity', 'JV'] })).toBe('xc');
    expect(
      resolveEventMeetType({ isIndoor: false, title: 'Cathedral XC Invitational', eventsOffered: [] })
    ).toBe('xc');
    expect(
      resolveEventMeetType({ isIndoor: false, eventsOffered: ['100m', '1600m'], title: 'Dual' })
    ).toBe('outdoor_track');
  });

  it('sanitizes and resolves tenant-customized meet event defaults', () => {
    expect(sanitizeMeetEventDefaults(null)).toBeUndefined();
    const sanitized = sanitizeMeetEventDefaults({
      xc: [' Varsity ', 'JV', 'Varsity', ''],
      indoor_track: ['60m', '3200m', '60m'],
    });
    expect(sanitized).toEqual({
      xc: ['Varsity', 'JV'],
      indoor_track: ['60m', '3200m'],
      outdoor_track: [...INDIANA_OUTDOOR_TRACK_DEFAULTS],
    });
    const resolved = resolveMeetEventDefaults({ meetEventDefaults: sanitized });
    expect(getDefaultEventsForMeetType('indoor_track', resolved)).toEqual(['60m', '3200m']);
    expect(getDefaultEventsForMeetType('xc', resolved)).toEqual(['Varsity', 'JV']);
  });

  it('allows Distance coach to edit XC Varsity/JV while restricting field events to Head Coach', () => {
    const enabled: DisciplineId[] = ['sprints', 'hurdles', 'mid_distance', 'distance'];
    const headCoach: Coach = {
      id: 'C-HEAD',
      firstName: 'Mark',
      lastName: 'Saunders',
      displayName: 'Mark Saunders',
      roleTitle: 'Head Coach',
      isActive: true,
      disciplines: ['distance'],
    };
    const distanceCoach: Coach = {
      id: 'C-DIST',
      firstName: 'Alex',
      lastName: 'Reed',
      displayName: 'Alex Reed',
      roleTitle: 'Distance Coach',
      isActive: true,
      disciplines: ['distance'],
    };

    expect(canCoachEditEvent('Varsity', distanceCoach, enabled)).toBe(true);
    expect(canCoachEditEvent('JV', distanceCoach, enabled)).toBe(true);
    expect(canCoachEditEvent('High Jump', distanceCoach, enabled)).toBe(false);
    expect(canCoachEditEvent('High Jump', headCoach, enabled)).toBe(true);
  });

  it('resolves empty eventsOffered from meetType and custom meetEventDefaults', () => {
    const emptyXcMeet: TeamEvent = {
      ...sampleEvent,
      id: 'EVT-XC',
      meetType: 'xc',
      isIndoor: false,
      eventsOffered: [],
    };
    const cols = resolveMeetRegistrationEvents(emptyXcMeet, ['100m', '200m', '1600m'], [], true, {
      xc: ['Varsity', 'JV'],
    });
    expect(cols).toEqual(['Varsity', 'JV']);
  });

  it('returns Collegiate, Club, and High School meet event defaults for Team Mode presets', () => {
    const college = getMeetEventDefaultsForTeamLevel('collegiate');
    expect(college.xc).toContain('6K (Women)');
    expect(college.xc).toContain('8K (Men)');
    expect(college.outdoor_track).toContain('1500m');
    expect(college.outdoor_track).toContain('3000m Steeplechase');
    expect(college.outdoor_track).toContain('10000m');

    const club = getMeetEventDefaultsForTeamLevel('club');
    expect(club.xc).toContain('8K');
    expect(club.outdoor_track).toContain('5000m');

    const hs = getMeetEventDefaultsForTeamLevel('high_school');
    expect(hs.xc).toEqual([...INDIANA_XC_DEFAULTS]);
    expect(hs.outdoor_track).toEqual([...INDIANA_OUTDOOR_TRACK_DEFAULTS]);
  });

  it('includes timeline, parent invite status, transportation policy, and logistics in ICS export', () => {
    const banquet: TeamEvent = {
      id: 'EVT-BANQUET',
      seasonId: 'SEA-1',
      eventDate: '2027-11-12',
      eventType: 'Team Event',
      eventCategory: 'Banquet',
      title: '2027 XC End-of-Year Banquet',
      startTime: '6:00 PM',
      endTime: '8:30 PM',
      includeParents: true,
      rsvpEnabled: true,
      rsvpDeadline: '2027-11-05',
      transportPolicy: 'self_transport',
      transportDetails: 'Park in West Lot',
      timeline: [
        { id: 't1', time: '6:00 PM', title: 'Welcome & Prayer' },
        { id: 't2', time: '6:15 PM', title: 'Dinner' },
      ],
      additionalInfo: {
        attire: 'Semi-formal',
        mealInfo: 'Pasta buffet',
        externalUrl: 'https://example.com/banquet-rsvp',
      },
      location: 'Cathedral Cafeteria',
      busTime: '',
      raceSchedule: '',
      isIndoor: false,
      eventsOffered: [],
      relayRosters: {},
      notes: 'Bring family photos!',
    };

    const ics = generateEventIcs(banquet, 'Cathedral Distance');
    expect(ics).toContain('Category: Banquet');
    expect(ics).toContain('Time: 6:00 PM – 8:30 PM');
    expect(ics).toContain('Audience: Athletes & Parents Invited');
    expect(ics).toContain('Transportation: Self-Transport — Park in West Lot');
    expect(ics).toContain('6:00 PM: Welcome & Prayer');
    expect(ics).toContain('Attire: Semi-formal');
    expect(ics).toContain('Link: https://example.com/banquet-rsvp');
  });
});

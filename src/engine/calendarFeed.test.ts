import { describe, expect, it } from 'vitest';
import {
  buildCalendarSubscribeUrls,
  buildLogicalCalendarTitle,
  generateScheduleIcs,
  parsePracticeTimeWindow,
} from './calendarFeed';
import type { Athlete, TeamEvent, TrainingBand, Workout } from '../types/domain';

const BANDS: TrainingBand[] = [
  { id: 'Blue', name: 'Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
  {
    id: 'Red',
    name: 'Red',
    color: '#DC2626',
    discipline: 'distance',
    autoCascade: true,
    easyCutdownMin: 3,
    longCutdownMin: 5,
  },
];

const ATHLETE: Athlete = {
  id: 'ATH-1',
  programId: 'prog-1',
  firstName: 'Jordan',
  lastName: 'Runner',
  displayName: 'Jordan Runner',
  aliases: [],
  gradYear: 2027,
  gender: 'M',
  trainingGroup: 'Red',
  postseasonGroup: null,
  manualVdot: 52,
  isActive: true,
};

const WORKOUTS: Workout[] = [
  {
    id: 'W-1',
    programId: 'prog-1',
    workoutDate: '2026-09-14',
    seasonId: 'SEA-1',
    weekNum: 4,
    phase: 'In-Season',
    practiceTime: '3:30 – 5:00p',
    location: 'Track',
    isOyo: false,
    workoutCategory: 'Easy / Base Run',
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    groupPrescriptions: {
      Blue: { title: '45 min Easy Run', details: '' },
    },
    structuredSteps: [],
    stridesRx: '4 x 20s',
    routines: ['Warmup A'],
    customAthletePaces: {},
    coachNotes: 'Stay relaxed',
  },
  {
    id: 'W-2',
    programId: 'prog-1',
    workoutDate: '2026-09-15',
    seasonId: 'SEA-1',
    weekNum: 4,
    phase: 'In-Season',
    practiceTime: 'On Your Own',
    location: 'OYO',
    isOyo: true,
    workoutCategory: 'Recovery / XT',
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    groupPrescriptions: {
      Blue: { title: '30 min Recovery', details: '' },
      Red: { title: '30 min Recovery', details: '' },
    },
    structuredSteps: [],
    stridesRx: '',
    routines: [],
    customAthletePaces: {},
    coachNotes: '',
  },
  {
    id: 'W-3',
    programId: 'prog-1',
    workoutDate: '2026-09-16',
    seasonId: 'SEA-1',
    weekNum: 4,
    phase: 'In-Season',
    practiceTime: '3:30 – 5:00p',
    location: 'Track',
    isOyo: false,
    workoutCategory: 'Off',
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    groupPrescriptions: {},
    structuredSteps: [],
    stridesRx: '',
    routines: [],
    customAthletePaces: {},
    coachNotes: '',
  },
];

const EVENTS: TeamEvent[] = [
  {
    id: 'EVT-1',
    programId: 'prog-1',
    seasonId: 'SEA-1',
    eventDate: '2026-09-19',
    eventType: 'Meet',
    title: 'Riverview Invitational',
    startTime: '9:00 AM',
    endTime: '1:00 PM',
    includeParents: true,
    transportPolicy: 'team_bus',
    transportDetails: 'Meet at Door 4',
    timeline: [{ id: 't1', time: '7:15 AM', title: 'Bus Departs' }],
    location: 'Northview Park',
    busTime: '7:15 AM',
    raceSchedule: 'Varsity Boys 9:00 AM',
    isIndoor: false,
    eventsOffered: ['5K'],
    relayRosters: {},
    notes: 'Wear Navy singlet',
  },
];

describe('parsePracticeTimeWindow', () => {
  it('parses afternoon and morning windows plus all-day OYO markers', () => {
    expect(parsePracticeTimeWindow('3:30 – 5:00p')).toEqual({
      allDay: false,
      startH: 15,
      startM: 30,
      endH: 17,
      endM: 0,
    });
    expect(parsePracticeTimeWindow('6:30 – 8:00a')).toEqual({
      allDay: false,
      startH: 6,
      startM: 30,
      endH: 8,
      endM: 0,
    });
    expect(parsePracticeTimeWindow('On Your Own', true).allDay).toBe(true);
  });
});

describe('buildCalendarSubscribeUrls', () => {
  it('builds https, webcal, and Google Calendar subscription URLs including slug paths', () => {
    const urls = buildCalendarSubscribeUrls(
      'https://example.supabase.co/functions/v1/calendar-feed/chs-distance.ics?token=abc123'
    );
    expect(urls.httpsUrl).toBe(
      'https://example.supabase.co/functions/v1/calendar-feed/chs-distance.ics?token=abc123'
    );
    expect(urls.webcalUrl).toBe(
      'webcal://example.supabase.co/functions/v1/calendar-feed/chs-distance.ics?token=abc123'
    );
    expect(urls.googleCalendarUrl).toBe(
      'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fexample.supabase.co%2Ffunctions%2Fv1%2Fcalendar-feed%2Fchs-distance.ics%3Ftoken%3Dabc123'
    );
  });
});

describe('buildLogicalCalendarTitle', () => {
  it('builds concise abbreviated calendar titles and file slugs for coach, group, and athlete feeds', () => {
    expect(
      buildLogicalCalendarTitle({
        teamName: 'Cathedral High School',
        teamShortName: 'CHS',
        scope: 'coach',
        disciplineFilter: 'distance',
        seasonSport: 'Track',
        seasonName: '2027 Track',
      })
    ).toMatchObject({
      calTitle: 'CHS Distance',
      fileSlug: 'chs-distance',
      shortPrefix: 'CHS',
    });

    expect(
      buildLogicalCalendarTitle({
        teamName: 'Cathedral High School',
        scope: 'coach',
        seasonSport: 'Track',
      })
    ).toMatchObject({
      calTitle: 'CHS Track',
      fileSlug: 'chs-track',
      shortPrefix: 'CHS',
    });

    expect(
      buildLogicalCalendarTitle({
        teamName: 'Cathedral High School',
        teamShortName: 'CHS',
        scope: 'group',
        groupName: 'Blue',
      })
    ).toMatchObject({
      calTitle: 'CHS Blue',
      fileSlug: 'chs-blue',
    });

    expect(
      buildLogicalCalendarTitle({
        teamName: 'Cathedral High School',
        teamShortName: 'CHS',
        scope: 'group',
        groupName: 'Blue',
        includeWorkouts: false,
      })
    ).toMatchObject({
      calTitle: 'CHS Meets & Events',
      fileSlug: 'chs-meets-events',
    });
  });
});

describe('generateScheduleIcs', () => {
  it('generates RFC 5545 calendar with cutdowns, OYO all-day, Off exclusion, and meet details', () => {
    const ics = generateScheduleIcs({
      teamName: 'Irish XC',
      seasonName: '2026 XC',
      scope: 'athlete',
      athlete: ATHLETE,
      workouts: WORKOUTS,
      events: EVENTS,
      trainingBands: BANDS,
      coachingMode: 'high_school',
    });

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('NAME:Irish XC - Jordan Runner');
    expect(ics).toContain('X-WR-CALNAME:Irish XC - Jordan Runner');
    expect(ics).toContain('X-WR-CALDESC:Irish XC - Jordan Runner (Red) (2026 XC)');
    expect(ics).toContain('DTSTART;TZID=America/Indiana/Indianapolis:20260914T153000');
    expect(ics).toContain('42 min Easy Run');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260915');
    expect(ics).not.toContain('tempohq-w-W-3');
    expect(ics).toContain('SUMMARY:Riverview Invitational');
    expect(ics).toContain('DTSTART;TZID=America/Indiana/Indianapolis:20260919T090000');
    expect(ics).toContain('Bus Departs');
  });

  it('supports events-only feeds and coach master schedule', () => {
    const eventsOnly = generateScheduleIcs({
      teamName: 'Irish XC',
      scope: 'group',
      groupId: 'Blue',
      workouts: WORKOUTS,
      events: EVENTS,
      trainingBands: BANDS,
      includeWorkouts: false,
      includeEvents: true,
    });
    expect(eventsOnly).not.toContain('tempohq-w-W-1');
    expect(eventsOnly).toContain('tempohq-e-EVT-1');

    const coachIcs = generateScheduleIcs({
      teamName: 'Irish XC',
      scope: 'coach',
      workouts: WORKOUTS,
      events: EVENTS,
      trainingBands: BANDS,
    });
    const unfoldedCoachIcs = coachIcs.replace(/\r\n /g, '');
    expect(unfoldedCoachIcs).toContain('Blue: 45 min Easy Run');
    expect(unfoldedCoachIcs).toContain('Red: 42 min Easy Run');
  });

  it('supports discipline-scoped coach summary feeds without mixing in sprints', () => {
    const multiBands: TrainingBand[] = [
      ...BANDS,
      { id: 'ShortSprints', name: 'Short Sprints', color: '#7C3AED', discipline: 'sprints', autoCascade: false },
    ];
    const multiWorkouts: Workout[] = [
      {
        ...WORKOUTS[0],
        groupPrescriptions: {
          Blue: { title: '45 min Easy Run', details: '' },
          ShortSprints: { title: '3 x 30m Blocks', details: '', workoutCategory: 'Block Starts / Accel' },
        },
        disciplineDetails: {
          distance: {
            practiceTime: '3:30 – 5:00p',
            location: 'North Trail',
            workoutCategory: 'Easy / Base Run',
          },
          sprints: {
            practiceTime: '4:00 – 5:30p',
            location: 'Infield Turf',
            workoutCategory: 'Block Starts / Accel',
          },
        },
      },
    ];

    const distIcs = generateScheduleIcs({
      teamName: 'Cathedral High School',
      teamShortName: 'CHS',
      seasonSport: 'Track',
      scope: 'coach',
      groupId: 'discipline:distance',
      workouts: multiWorkouts,
      events: EVENTS,
      trainingBands: multiBands,
    });
    const unfolded = distIcs.replace(/\r\n /g, '');
    expect(unfolded).toContain('NAME:CHS Distance');
    expect(unfolded).toContain('X-WR-CALNAME:CHS Distance');
    expect(unfolded).toContain('UID:tempohq-w-W-1-coach-distance@tempohq.app');
    expect(unfolded).toContain('SUMMARY:CHS Distance: Easy / Base Run');
    expect(unfolded).toContain('LOCATION:North Trail');
    expect(unfolded).toContain('Blue: 45 min Easy Run');
    expect(unfolded).toContain('Red: 42 min Easy Run');
    expect(unfolded).not.toContain('Short Sprints');
    expect(unfolded).not.toContain('3 x 30m Blocks');
  });

  it('does not duplicate Strides across Strides and Routines lines in ICS descriptions', () => {
    const dupStridesWorkouts: Workout[] = [
      {
        ...WORKOUTS[0],
        stridesRx: '4 x 20s',
        routines: ['Strides', 'Alpha Easy'],
      },
    ];

    const ics = generateScheduleIcs({
      teamName: 'Cathedral High School',
      teamShortName: 'CHS',
      scope: 'group',
      groupId: 'Blue',
      workouts: dupStridesWorkouts,
      events: [],
      trainingBands: BANDS,
    });
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('Strides: 4 x 20s');
    expect(unfolded).toContain('Routines: Alpha Easy');
    expect(unfolded).not.toContain('Routines: Strides');
  });
});

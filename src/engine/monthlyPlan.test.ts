import { describe, expect, it } from 'vitest';
import type { Athlete, RaceResult, Season, TeamEvent, TrainingBand, Workout } from '../types/domain';
import { VDOT_TABLE } from '../data/vdotTable';
import { buildMonthlyPlanModel, classifyCategoryTone } from './monthlyPlan';

const SEASON: Season = {
  id: 'S-TRACK-27',
  name: '2027 Track',
  sport: 'Track',
  startDate: '2027-03-01', // Monday = Week 1
  endDate: '2027-06-05',
  preseasonStart: '2027-03-01',
  inSeasonStart: '2027-03-15',
  compStartDate: '2027-04-05',
  postseasonStart: '2027-05-10',
  stateMeetDate: '2027-06-05',
  finishDate: '2027-06-05',
  isActive: true,
};

const BANDS: TrainingBand[] = [
  { id: 'Blue', name: 'Distance Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
  { id: 'ShortSprints', name: 'Short Sprints', color: '#DC2626', discipline: 'sprints', autoCascade: false },
];

const ATHLETES: Athlete[] = [
  {
    id: 'ATH-DIST',
    firstName: 'Liam',
    lastName: 'Grant',
    displayName: 'Liam Grant',
    aliases: [],
    gradYear: 2027,
    gender: 'M',
    trainingGroup: 'Blue',
    postseasonGroup: null,
    manualVdot: 54,
    isActive: true,
  },
  {
    id: 'ATH-SPR',
    firstName: 'Jalen',
    lastName: 'Brooks',
    displayName: 'Jalen Brooks',
    aliases: [],
    gradYear: 2028,
    gender: 'M',
    trainingGroup: 'ShortSprints',
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
    disciplines: ['sprints'],
  },
];

const RESULTS: RaceResult[] = [];

const SAMPLE_WORKOUTS: Workout[] = [
  {
    id: 'W-2027-04-05',
    workoutDate: '2027-04-05', // Monday of Wk 6
    seasonId: 'S-TRACK-27',
    weekNum: 6,
    phase: 'Competition',
    practiceTime: '3:30 – 5:00p',
    location: 'Track',
    isOyo: false,
    workoutCategory: 'Easy / Base Run',
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    groupPrescriptions: {
      Blue: { title: '40 min Easy Run', details: '', structured: { minutes: 40 } },
      ShortSprints: {
        title: '3 x 2 x 40m @ 98%',
        details: 'Full recovery 3m',
        workoutCategory: 'Block Starts / Accel',
        structured: { sets: 3, reps: 2, workAmount: 40, workUnit: 'm', intensityPct: 98 },
      },
    },
    structuredSteps: [],
    stridesRx: '4 x 20 seconds at 5k effort',
    routines: ['Alpha Easy'],
    customAthletePaces: {},
    coachNotes: '',
    disciplineDetails: {
      sprints: {
        practiceTime: '3:45 – 5:15p',
        location: 'Infield Turf',
        workoutCategory: 'Block Starts / Accel',
        stridesRx: '',
      },
    },
  },
  {
    id: 'W-2027-04-07',
    workoutDate: '2027-04-07', // Wednesday of Wk 6
    seasonId: 'S-TRACK-27',
    weekNum: 6,
    phase: 'Competition',
    practiceTime: '3:30 – 5:00p',
    location: 'Track',
    isOyo: false,
    workoutCategory: 'Intervals',
    primaryPaceZone: 'vVO2_1K',
    repDistanceM: 1000,
    groupPrescriptions: {
      Blue: {
        title: '5 x 1000m @ 5K',
        details: 'WU: 15 min • 2 min jog • CD: 10 min',
        structured: {
          warmupMin: 15,
          reps: 5,
          workAmount: 1000,
          workUnit: 'm',
          recoveryAmount: 2,
          recoveryUnit: 'min',
          cooldownMin: 10,
        },
      },
      ShortSprints: { title: 'Rest / Recovery', details: '', workoutCategory: 'Off' },
    },
    structuredSteps: [],
    stridesRx: '',
    routines: [],
    customAthletePaces: {},
    coachNotes: '',
  },
  {
    id: 'W-2027-04-11',
    workoutDate: '2027-04-11', // Sunday of Wk 6
    seasonId: 'S-TRACK-27',
    weekNum: 6,
    phase: 'Competition',
    practiceTime: 'On Your Own',
    location: 'OYO',
    isOyo: true,
    workoutCategory: 'Off',
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    groupPrescriptions: {
      Blue: { title: 'Off', details: '' },
      ShortSprints: { title: 'Off', details: '' },
    },
    structuredSteps: [],
    stridesRx: '',
    routines: [],
    customAthletePaces: {},
    coachNotes: '',
  },
];

const EVENTS: TeamEvent[] = [
  {
    id: 'EVT-APRIL',
    seasonId: 'S-TRACK-27',
    eventDate: '2027-04-10', // Saturday
    eventType: 'Meet',
    title: 'City Relays',
    location: 'Home Track',
    busTime: '',
    raceSchedule: '10:00 AM',
    isIndoor: false,
    eventsOffered: ['100m', '1600m'],
    relayRosters: {},
    notes: '',
  },
];

describe('Monthly plan calendar engine', () => {
  it('builds exact Mon-Sun rows for a month and rolls up distance mileage + events', () => {
    // April 2027 starts on Thursday (Apr 1) and ends on Friday (Apr 30) -> 5 Mon-Sun rows
    const model = buildMonthlyPlanModel({
      year: 2027,
      monthIndex0: 3, // April
      season: SEASON,
      workouts: SAMPLE_WORKOUTS,
      events: EVENTS,
      todayIso: '2027-04-07',
      vdotTable: VDOT_TABLE,
      athletes: ATHLETES,
      results: RESULTS,
      trainingBands: BANDS,
      selectedBandId: 'Blue',
    });

    expect(model.weeks).toHaveLength(5);
    expect(model.weeks[0].days[0].date).toBe('2027-03-29'); // Spillover Monday
    expect(model.weeks[0].days[0].inCurrentMonth).toBe(false);
    expect(model.weeks[0].weekNum).toBe(5);
    expect(model.weeks[1].weekNum).toBe(6);

    const wed = model.weeks[1].days[2];
    expect(wed.date).toBe('2027-04-07');
    expect(wed.isToday).toBe(true);
    expect(wed.tone).toBe('quality');
    expect(wed.effectiveCategory).toBe('Intervals');

    const sat = model.weeks[1].days[5];
    expect(sat.date).toBe('2027-04-10');
    expect(sat.tone).toBe('meet');
    expect(sat.events[0].title).toBe('City Relays');

    expect(model.plannedSessionsInMonth).toBe(2); // Easy + Intervals (Off excluded)
    expect(model.qualitySessionsInMonth).toBe(1);
    expect(model.meetsInMonth).toBe(1);
    expect(model.totalMonthMiles).toBeGreaterThan(8);
  });

  it('uses band-specific discipline details and sprint meter rollups for sprint bands', () => {
    const model = buildMonthlyPlanModel({
      year: 2027,
      monthIndex0: 3,
      season: SEASON,
      workouts: SAMPLE_WORKOUTS,
      events: EVENTS,
      todayIso: '2027-04-07',
      vdotTable: VDOT_TABLE,
      athletes: ATHLETES,
      results: RESULTS,
      trainingBands: BANDS,
      selectedBandId: 'ShortSprints',
    });

    expect(model.isSprintFocus).toBe(true);
    const mon = model.weeks[1].days[0];
    expect(mon.effectiveCategory).toBe('Block Starts / Accel');
    expect(mon.location).toBe('Infield Turf');
    expect(mon.practiceTime).toBe('3:45 – 5:15p');
    expect(mon.hasStrides).toBe(false);
    expect(mon.tone).toBe('quality');
    expect(mon.estMeters).toBe(240); // 3 x 2 x 40m
    expect(model.totalMonthMeters).toBe(240);
  });

  it('filters adult workouts by selectedAthleteId and classifies category tones', () => {
    const adultWorkout: Workout = {
      ...SAMPLE_WORKOUTS[0],
      id: 'W-ADULT-1',
      athleteId: 'ATH-DIST',
      workoutCategory: 'Long Run',
      groupPrescriptions: {
        Individual: { title: '90 min Long Run', details: '', structured: { minutes: 90 } },
      },
    };
    const otherAdultWorkout: Workout = {
      ...adultWorkout,
      id: 'W-ADULT-2',
      athleteId: 'ATH-OTHER',
      workoutDate: '2027-04-06',
    };

    const model = buildMonthlyPlanModel({
      year: 2027,
      monthIndex0: 3,
      season: null,
      workouts: [adultWorkout, otherAdultWorkout],
      events: [],
      todayIso: '2027-04-05',
      vdotTable: VDOT_TABLE,
      athletes: ATHLETES,
      results: RESULTS,
      coachingMode: 'adult',
      selectedAthleteId: 'ATH-DIST',
    });

    expect(model.plannedSessionsInMonth).toBe(1);
    expect(classifyCategoryTone('Premeet', false)).toBe('aerobic');
    expect(classifyCategoryTone('Max Velocity / Flys', false)).toBe('quality');
    expect(classifyCategoryTone(null, true)).toBe('meet');
    expect(classifyCategoryTone(null, false)).toBe('empty');
  });

  it('builds discipline summary across all distance color bands while excluding sprints', () => {
    const distanceAndSprintBands: TrainingBand[] = [
      { id: 'Blue', name: 'Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
      { id: 'Red', name: 'Red', color: '#DC2626', discipline: 'distance', autoCascade: true, easyCutdownMin: 3, longCutdownMin: 5 },
      { id: 'Orange', name: 'Orange', color: '#EA580C', discipline: 'distance', autoCascade: true, easyCutdownMin: 12, longCutdownMin: 20 },
      { id: 'ShortSprints', name: 'Short Sprints', color: '#7C3AED', discipline: 'sprints', autoCascade: false },
    ];
    const overrideWorkouts: Workout[] = [
      {
        ...SAMPLE_WORKOUTS[0],
        groupPrescriptions: {
          ...SAMPLE_WORKOUTS[0].groupPrescriptions,
          Orange: {
            title: '30 min Cross-Training',
            details: 'Pool or bike',
            workoutCategory: 'Recovery / XT',
          },
        },
      },
    ];

    const model = buildMonthlyPlanModel({
      year: 2027,
      monthIndex0: 3,
      season: SEASON,
      workouts: overrideWorkouts,
      events: EVENTS,
      todayIso: '2027-04-05',
      vdotTable: VDOT_TABLE,
      athletes: ATHLETES,
      results: RESULTS,
      trainingBands: distanceAndSprintBands,
      selectedDisciplineSummary: 'distance',
    });

    expect(model.summaryDiscipline).toBe('distance');
    expect(model.summaryBands?.map((b) => b.id)).toEqual(['Blue', 'Red', 'Orange']);
    const mon = model.weeks[1].days[0];
    expect(mon.bandSummaries).toHaveLength(3);
    expect(mon.bandSummaries?.[0]).toMatchObject({ bandId: 'Blue', title: '40 min Easy Run', isOverride: false });
    expect(mon.bandSummaries?.[1]).toMatchObject({ bandId: 'Red', title: '37 min Easy Run', isOverride: false });
    expect(mon.bandSummaries?.[2]).toMatchObject({
      bandId: 'Orange',
      category: 'Recovery / XT',
      title: '30 min Cross-Training',
      isOverride: true,
    });
  });
});

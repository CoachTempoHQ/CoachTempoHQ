import { describe, expect, it } from 'vitest';
import {
  buildAccountabilityMatrix,
  buildTracksideSplitRows,
  estimateVdotFromRaceTime,
  generateWeeklyTeamDigest,
  instantiateTemplateToWorkouts,
  parseBatchMeetResultsCsv,
} from './coachTools';
import { buildDemoDataset } from '../data/demoSeed';
import type { Athlete, PlanTemplate, WorkoutLog } from '../types/domain';

describe('coachTools engine', () => {
  const demo = buildDemoDataset();
  const sampleAthletes: Athlete[] = [
    {
      id: 'ATH-A',
      firstName: 'Alexander',
      lastName: 'Miller',
      displayName: 'Alexander Miller',
      aliases: ['Alex'],
      gradYear: 2027,
      gender: 'M',
      trainingGroup: 'Blue',
      postseasonGroup: null,
      manualVdot: 54,
      isActive: true,
    },
    {
      id: 'ATH-B',
      firstName: 'Claire',
      lastName: 'Murphy',
      displayName: 'Claire Murphy',
      aliases: [],
      gradYear: 2028,
      gender: 'F',
      trainingGroup: 'Gold',
      postseasonGroup: null,
      manualVdot: 48,
      isActive: true,
    },
  ];

  it('builds 7-day accountability matrix and flags >20% mileage jumps', () => {
    const todayIso = '2026-12-04';
    const logs: WorkoutLog[] = [
      // Previous 7 days (Nov 21-27): 20 mi
      {
        id: 'LOG-1',
        workoutId: null,
        athleteId: 'ATH-A',
        seasonId: 'S1',
        logDate: '2026-11-22',
        trainingGroup: 'Blue',
        completionStatus: 'Completed',
        actualMiles: 10,
        actualMinutes: 70,
        rpe: 5,
        feelRating: null,
        splitsHit: '',
        injuryFlag: 'None',
        injuryBodyParts: [],
        notes: '',
        routinesCompleted: [],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-11-22T18:00:00Z',
      },
      {
        id: 'LOG-2',
        workoutId: null,
        athleteId: 'ATH-A',
        seasonId: 'S1',
        logDate: '2026-11-25',
        trainingGroup: 'Blue',
        completionStatus: 'Completed',
        actualMiles: 10,
        actualMinutes: 70,
        rpe: 5,
        feelRating: null,
        splitsHit: '',
        injuryFlag: 'None',
        injuryBodyParts: [],
        notes: '',
        routinesCompleted: [],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-11-25T18:00:00Z',
      },
      // Current 7 days (Nov 28 - Dec 4): 28 mi (+40% jump)
      {
        id: 'LOG-3',
        workoutId: null,
        athleteId: 'ATH-A',
        seasonId: 'S1',
        logDate: '2026-12-01',
        trainingGroup: 'Blue',
        completionStatus: 'Completed',
        actualMiles: 14,
        actualMinutes: 98,
        rpe: 7,
        feelRating: null,
        splitsHit: '',
        injuryFlag: 'Tightness',
        injuryBodyParts: ['Right Shin'],
        notes: 'Tight',
        routinesCompleted: ['CORE'],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-12-01T18:00:00Z',
      },
      {
        id: 'LOG-4',
        workoutId: null,
        athleteId: 'ATH-A',
        seasonId: 'S1',
        logDate: '2026-12-04',
        trainingGroup: 'Blue',
        completionStatus: 'Completed',
        actualMiles: 14,
        actualMinutes: 96,
        rpe: 6,
        feelRating: null,
        splitsHit: '',
        injuryFlag: 'None',
        injuryBodyParts: [],
        notes: '',
        routinesCompleted: [],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-12-04T18:00:00Z',
      },
    ];

    const { dates, rows } = buildAccountabilityMatrix(sampleAthletes, logs, todayIso);
    expect(dates).toEqual([
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);

    const rowA = rows.find((r) => r.athlete.id === 'ATH-A')!;
    expect(rowA.prev7dMiles).toBe(20);
    expect(rowA.current7dMiles).toBe(28);
    expect(rowA.jumpPct).toBe(40);
    expect(rowA.hasJumpWarning).toBe(true);
    expect(rowA.loggedDaysCount).toBe(2);

    const rowB = rows.find((r) => r.athlete.id === 'ATH-B')!;
    expect(rowB.hasJumpWarning).toBe(false);
    expect(rowB.loggedDaysCount).toBe(0);
  });

  it('builds trackside split rows sorted by VDOT with 400m interval splits', () => {
    const rows = buildTracksideSplitRows(
      sampleAthletes,
      [],
      'S1',
      'vVO2_1K',
      400,
      demo.vdotTable
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].athlete.id).toBe('ATH-A');
    expect(rows[0].activeVdot).toBe(54);
    expect(rows[0].repSplitDisplay).toMatch(/:/);
  });

  it('estimates VDOT and parses batch CSV with alias + muddy course toggle', () => {
    const vdot = estimateVdotFromRaceTime('1600m', 300, demo.vdotTable);
    expect(vdot).toBeGreaterThanOrEqual(50);

    const csv = [
      'Athlete,Time,Place',
      'Alex Miller,4:58.2,3',
      'Claire Murphy,5:35,8',
      'Unknown Kid,6:00,12',
    ].join('\n');

    const res = parseBatchMeetResultsCsv(csv, sampleAthletes, demo.vdotTable, {
      seasonId: 'S1',
      raceDate: '2026-12-04',
      meetName: 'City Meet',
      distance: '1600m',
      countForVdot: false,
    });

    expect(res.matched).toHaveLength(2);
    expect(res.matched[0].athleteId).toBe('ATH-A');
    expect(res.matched[0].teamPlace).toBe(3);
    expect(res.matched[0].countForVdot).toBe(false);
    expect(res.unmatched).toHaveLength(1);
    expect(res.unmatched[0].line).toContain('Unknown Kid');
  });

  it('instantiates a plan template starting on a target date', () => {
    const tpl: PlanTemplate = {
      id: 'TPL-TEST',
      name: 'Sample Week',
      sport: 'Track',
      durationWeeks: 1,
      updatedAt: '2026-12-01T00:00:00Z',
      days: [
        {
          dayOffset: 0,
          workoutCategory: 'Easy / Base Run',
          primaryPaceZone: 'Easy',
          repDistanceM: null,
          isOyo: false,
          practiceTime: '3:30 PM',
          location: 'Cathedral',
          groupPrescriptions: demo.workouts[0].groupPrescriptions,
          structuredSteps: [],
          routines: ['CORE'],
          coachNotes: '',
          stridesRx: '4x20s',
        },
        {
          dayOffset: 3,
          workoutCategory: 'Intervals',
          primaryPaceZone: 'vVO2_1K',
          repDistanceM: 800,
          isOyo: false,
          practiceTime: '3:30 PM',
          location: 'Track',
          groupPrescriptions: demo.workouts[0].groupPrescriptions,
          structuredSteps: [],
          routines: [],
          coachNotes: 'Fast',
          stridesRx: '',
        },
      ],
    };

    const workouts = instantiateTemplateToWorkouts(
      tpl,
      '2027-03-08',
      demo.seasons[0],
      demo.seasons[0].id,
      5
    );
    expect(workouts).toHaveLength(2);
    expect(workouts[0].workoutDate).toBe('2027-03-08');
    expect(workouts[0].weekNum).toBe(5);
    expect(workouts[1].workoutDate).toBe('2027-03-11');
    expect(workouts[1].weekNum).toBe(5);
  });

  it('generates weekly team digest text with alerts and schedule summary', () => {
    const digest = generateWeeklyTeamDigest(
      sampleAthletes,
      demo.workouts,
      demo.workoutLogs,
      demo.events,
      '2026-12-04',
      demo.seasons[0]
    );
    expect(digest).toContain('Cathedral Irish Distance — Weekly Team Digest');
    expect(digest).toContain('UPCOMING SCHEDULE:');
  });
});

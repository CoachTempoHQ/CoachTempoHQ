import { describe, expect, it } from 'vitest';
import {
  buildAccountabilityMatrix,
  buildAdultCoachingSnapshot,
  buildCoachAlertsSummary,
  buildCoachWeekSnapshot,
  buildTracksideSplitRows,
  estimateVdotFromRaceTime,
  generateWeeklyTeamDigest,
  groupWorkoutLogsByDate,
  groupWorkoutLogsByRunner,
  parseBatchMeetResultsCsv,
  resolveLogWorkoutSummary,
} from './coachTools';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';
import { isVdotEligibleDistance } from './sprintPaces';
import { buildDemoDataset } from '../data/demoSeed';
import type { Athlete, TeamEvent, Workout, WorkoutLog } from '../types/domain';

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

  it('estimates VDOT for road distances (10K, Half Marathon, Marathon, 10 Mile)', () => {
    const vdot10k = estimateVdotFromRaceTime('10K', 2400, demo.vdotTable);
    const vdotHalf = estimateVdotFromRaceTime('Half Marathon', 5400, demo.vdotTable);
    const vdotFull = estimateVdotFromRaceTime('Marathon', 11400, demo.vdotTable);
    expect(vdot10k).toBeGreaterThanOrEqual(45);
    expect(vdotHalf).toBeGreaterThanOrEqual(45);
    expect(vdotFull).toBeGreaterThanOrEqual(45);
  });

  it('generates weekly team digest with custom program name & Adult 1-on-1 formatting', () => {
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

    const adultAthletes = demo.athletes.filter((a) => a.programId === 'demo-adult-coach');
    const adultWorkouts = demo.workouts.filter((w) => w.programId === 'demo-adult-coach');
    const adultLogs = demo.workoutLogs.filter((l) => l.programId === 'demo-adult-coach');
    const adultEvents = demo.events.filter((e) => e.programId === 'demo-adult-coach');
    const adultSeason =
      demo.seasons.find((s) => s.programId === 'demo-adult-coach') ?? demo.seasons[0];
    const adultDigest = generateWeeklyTeamDigest(
      adultAthletes,
      adultWorkouts,
      adultLogs,
      adultEvents,
      demo.workouts[0]?.workoutDate ?? '2026-12-04',
      adultSeason,
      { teamName: 'Summit Endurance Coaching', coachingMode: 'adult' }
    );
    expect(adultDigest).toContain('Summit Endurance Coaching — Weekly Coaching Digest');
    expect(adultDigest).not.toContain('Cathedral');
  });

  it('leaves calculatedVdot null and countForVdot false on Sprint & Hurdle events', () => {
    expect(estimateVdotFromRaceTime('100m', 11.4, demo.vdotTable)).toBeNull();
    expect(estimateVdotFromRaceTime('110H', 14.9, demo.vdotTable)).toBeNull();

    const csv = 'Athlete,Time,Place\nAlex Miller,11.42,1';
    const res = parseBatchMeetResultsCsv(csv, sampleAthletes, demo.vdotTable, {
      seasonId: 'S1',
      raceDate: '2026-12-04',
      meetName: 'Sprint Opener',
      distance: '100m',
      countForVdot: true,
    });
    expect(res.matched).toHaveLength(1);
    expect(res.matched[0].calculatedVdot).toBeNull();
    expect(res.matched[0].countForVdot).toBe(false);
  });

  it('builds 7-day week snapshot with participation KPIs and upcoming meet countdown', () => {
    const todayIso = '2026-12-09';
    const workouts: Workout[] = [
      {
        id: 'W-1',
        workoutDate: '2026-12-09',
        seasonId: 'S1',
        weekNum: 4,
        phase: 'In Season',
        practiceTime: '3:30 – 5:00p',
        location: 'Cathedral Track',
        isOyo: false,
        workoutCategory: 'Tempo',
        primaryPaceZone: 'Tempo_30',
        repDistanceM: null,
        groupPrescriptions: {
          Blue: { title: '20 min @ Tempo + 4x200', details: '' },
        },
        structuredSteps: [],
        stridesRx: '',
        routines: [],
        customAthletePaces: {},
        coachNotes: '',
      },
    ];
    const events: TeamEvent[] = [
      {
        id: 'EVT-PAST',
        seasonId: 'S1',
        eventDate: '2026-12-05',
        eventType: 'Meet',
        title: 'Past Opener',
        location: 'Home',
        busTime: '',
        raceSchedule: '',
        isIndoor: true,
        eventsOffered: ['3200m'],
        relayRosters: {},
        notes: '',
      },
      {
        id: 'EVT-NEXT',
        seasonId: 'S1',
        eventDate: '2026-12-12',
        eventType: 'Meet',
        meetType: 'indoor_track',
        title: 'HSR Qualifier',
        location: 'UIndy',
        busTime: '8:00 AM',
        raceSchedule: '',
        isIndoor: true,
        eventsOffered: ['60m', '3200m'],
        relayRosters: {},
        notes: '',
      },
    ];
    const logs: WorkoutLog[] = [
      {
        id: 'L-1',
        workoutId: 'W-1',
        athleteId: 'ATH-A',
        seasonId: 'S1',
        logDate: '2026-12-09',
        trainingGroup: 'Blue',
        completionStatus: 'Completed',
        actualMinutes: 45,
        actualMiles: 6.5,
        rpe: 7,
        feelRating: 4,
        splitsHit: '',
        routinesCompleted: [],
        injuryFlag: 'Tightness',
        injuryBodyParts: ['Left Calf'],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        notes: 'Felt strong overall',
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-12-09T16:30:00Z',
      },
    ];

    const snap = buildCoachWeekSnapshot({
      workouts,
      events,
      eventRsvps: [
        {
          id: 'R-1',
          eventId: 'EVT-NEXT',
          athleteId: 'ATH-A',
          rsvpStatus: 'Attending',
          transportMode: 'Bus Both Ways',
          registeredEvents: ['3200m'],
          guestCount: 0,
          notes: '',
          updatedAt: '2026-12-08T12:00:00Z',
        },
      ],
      workoutLogs: logs,
      athletes: sampleAthletes,
      todayIso,
      season: demo.seasons[0],
      trainingBands: DEFAULT_TRAINING_BANDS,
    });

    expect(snap.mondayIso).toBe('2026-12-07');
    expect(snap.sundayIso).toBe('2026-12-13');
    expect(snap.days).toHaveLength(7);
    expect(snap.activeAthletesCount).toBe(2);
    expect(snap.loggedThisWeekAthletesCount).toBe(1);
    expect(snap.loggedTodayCount).toBe(1);
    expect(snap.plannedDaysCount).toBe(1);
    expect(snap.nextMeet?.id).toBe('EVT-NEXT');
    expect(snap.daysUntilNextMeet).toBe(3);
    expect(snap.nextMeetEnteredCount).toBe(1);

    const wed = snap.days.find((d) => d.date === '2026-12-09')!;
    expect(wed.isToday).toBe(true);
    expect(wed.headline).toBe('20 min @ Tempo + 4x200');
    expect(wed.loggedCount).toBe(1);
    expect(wed.injuryAlertCount).toBe(1);
  });

  it('builds alerts summary and groups athlete logs by workout date with stats & sorting', () => {
    const todayIso = '2026-12-09';
    const logs: WorkoutLog[] = [
      {
        id: 'L-NOTE-REPLIED',
        workoutId: 'W-DEC9',
        athleteId: 'ATH-B',
        seasonId: 'S1',
        logDate: '2026-12-09',
        trainingGroup: 'Gold',
        completionStatus: 'Completed',
        actualMinutes: 40,
        actualMiles: 5,
        rpe: 6,
        feelRating: 4,
        splitsHit: '',
        routinesCompleted: [],
        injuryFlag: 'None',
        injuryBodyParts: [],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        notes: 'Good splits today',
        coachFeedback: 'Nice work!',
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-12-09T17:00:00Z',
      },
      {
        id: 'L-FLAG-NOTE',
        workoutId: 'W-DEC9',
        athleteId: 'ATH-A',
        seasonId: 'S1',
        logDate: '2026-12-09',
        trainingGroup: 'Blue',
        completionStatus: 'Modified',
        actualMinutes: 30,
        actualMiles: 4,
        rpe: 7,
        feelRating: 3,
        splitsHit: '',
        routinesCompleted: [],
        injuryFlag: 'Pain - Need Trainer',
        injuryBodyParts: ['Right Knee'],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        notes: 'Stopped early due to knee',
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-12-09T16:45:00Z',
      },
      {
        id: 'L-OLDER',
        workoutId: null,
        athleteId: 'ATH-A',
        seasonId: 'S1',
        logDate: '2026-12-07',
        trainingGroup: 'Blue',
        completionStatus: 'Completed',
        actualMinutes: 50,
        actualMiles: 7,
        rpe: 5,
        feelRating: 5,
        splitsHit: '',
        routinesCompleted: [],
        injuryFlag: 'None',
        injuryBodyParts: [],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        notes: '',
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-12-07T16:00:00Z',
      },
    ];

    const alerts = buildCoachAlertsSummary({
      workoutLogs: logs,
      athletes: sampleAthletes,
      todayIso,
    });
    expect(alerts.unackedInjuries.map((l) => l.id)).toEqual(['L-FLAG-NOTE']);
    expect(alerts.recentMessagesCount).toBe(2);
    expect(alerts.unrepliedMessages.map((l) => l.id)).toEqual(['L-FLAG-NOTE']);

    const groups = groupWorkoutLogsByDate(logs, [], sampleAthletes, DEFAULT_TRAINING_BANDS);
    expect(groups.map((g) => g.logDate)).toEqual(['2026-12-09', '2026-12-07']);

    const dec9 = groups[0];
    expect(dec9.athleteCount).toBe(2);
    expect(dec9.completedCount).toBe(1);
    expect(dec9.modifiedOrXtCount).toBe(1);
    expect(dec9.totalMiles).toBe(9);
    expect(dec9.avgMiles).toBe(4.5);
    expect(dec9.avgMinutes).toBe(35);
    expect(dec9.avgRpe).toBe(6.5);
    expect(dec9.injuryCount).toBe(1);
    expect(dec9.unackedInjuryCount).toBe(1);
    expect(dec9.notesCount).toBe(2);
    expect(dec9.unrepliedNotesCount).toBe(1);
    expect(dec9.logs.map((l) => l.id)).toEqual(['L-FLAG-NOTE', 'L-NOTE-REPLIED']);
  });

  it('builds Adult 1-on-1 snapshot with quiet clients, next-week gaps, goal races & by-runner logs', () => {
    const todayIso = '2026-12-09'; // Wed -> cur week Dec 7..13, next week Dec 14..20
    const runners: Athlete[] = [
      { ...sampleAthletes[0], id: 'R-ACTIVE', displayName: 'Alex Miller', lastName: 'Miller' },
      { ...sampleAthletes[1], id: 'R-QUIET', displayName: 'Claire Murphy', lastName: 'Murphy' },
    ];
    const workouts: Workout[] = [
      {
        id: 'W-M1',
        workoutDate: '2026-12-09',
        seasonId: 'S-ADULT',
        athleteId: 'R-ACTIVE',
        weekNum: 4,
        phase: 'In Season',
        practiceTime: '',
        location: '',
        isOyo: false,
        workoutCategory: 'Tempo',
        primaryPaceZone: 'Tempo_30',
        repDistanceM: null,
        groupPrescriptions: { Individual: { title: '6 mi @ HMP', details: '' } },
        structuredSteps: [],
        stridesRx: '',
        routines: [],
        customAthletePaces: {},
        coachNotes: '',
      },
      {
        id: 'W-M2',
        workoutDate: '2026-12-09',
        seasonId: 'S-ADULT',
        athleteId: 'R-QUIET',
        weekNum: 4,
        phase: 'In Season',
        practiceTime: '',
        location: '',
        isOyo: false,
        workoutCategory: 'Easy / Base Run',
        primaryPaceZone: 'Easy',
        repDistanceM: null,
        groupPrescriptions: { Individual: { title: '40 min Easy', details: '' } },
        structuredSteps: [],
        stridesRx: '',
        routines: [],
        customAthletePaces: {},
        coachNotes: '',
      },
      {
        id: 'W-M1-NEXT',
        workoutDate: '2026-12-14',
        seasonId: 'S-ADULT',
        athleteId: 'R-ACTIVE',
        weekNum: 5,
        phase: 'In Season',
        practiceTime: '',
        location: '',
        isOyo: false,
        workoutCategory: 'Easy / Base Run',
        primaryPaceZone: 'Easy',
        repDistanceM: null,
        groupPrescriptions: { Individual: { title: '45 min Easy', details: '' } },
        structuredSteps: [],
        stridesRx: '',
        routines: [],
        customAthletePaces: {},
        coachNotes: '',
      },
    ];
    const events: TeamEvent[] = [
      {
        id: 'GOAL-1',
        seasonId: 'S-ADULT',
        athleteId: 'R-ACTIVE',
        eventDate: '2027-01-17',
        eventType: 'Meet',
        title: 'Houston Half Marathon',
        raceDistance: 'Half Marathon',
        goalTime: '1:24:00',
        location: 'Houston, TX',
        busTime: '',
        raceSchedule: '',
        isIndoor: false,
        eventsOffered: [],
        relayRosters: {},
        notes: '',
      },
    ];
    const logs: WorkoutLog[] = [
      {
        id: 'LOG-A',
        workoutId: 'W-M1',
        athleteId: 'R-ACTIVE',
        seasonId: 'S-ADULT',
        logDate: '2026-12-09',
        trainingGroup: 'HalfMarathon',
        completionStatus: 'Completed',
        actualMinutes: 46,
        actualMiles: 7.2,
        rpe: 7,
        feelRating: 4,
        splitsHit: '',
        routinesCompleted: [],
        injuryFlag: 'None',
        injuryBodyParts: [],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        notes: 'Hit 6:25s cleanly',
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-12-09T14:00:00Z',
      },
      {
        id: 'LOG-Q-OLD',
        workoutId: null,
        athleteId: 'R-QUIET',
        seasonId: 'S-ADULT',
        logDate: '2026-12-05',
        trainingGroup: 'Marathon',
        completionStatus: 'Completed',
        actualMinutes: 50,
        actualMiles: 6,
        rpe: 5,
        feelRating: 4,
        splitsHit: '',
        routinesCompleted: [],
        injuryFlag: 'None',
        injuryBodyParts: [],
        injuryAcknowledgedAt: null,
        injuryAcknowledgedBy: null,
        notes: '',
        source: 'manual',
        externalActivityId: null,
        checkInPending: false,
        updatedAt: '2026-12-05T14:00:00Z',
      },
    ];

    const snap = buildAdultCoachingSnapshot({
      workouts,
      events,
      workoutLogs: logs,
      athletes: runners,
      todayIso,
      season: null,
    });

    expect(snap.weekNum).toBe(4);
    expect(snap.nextWeekNum).toBe(5);
    expect(snap.needsProgrammingClients.map((c) => c.athlete.id)).toEqual(['R-QUIET']);
    expect(snap.quietClients.map((c) => c.athlete.id)).toEqual(['R-QUIET']);
    expect(snap.upcomingGoalRaces).toHaveLength(1);
    expect(snap.upcomingGoalRaces[0].athlete?.id).toBe('R-ACTIVE');

    const wed = snap.days.find((d) => d.date === '2026-12-09')!;
    expect(wed.scheduledRunnersCount).toBe(2);
    expect(wed.keyWorkoutsCount).toBe(1);
    expect(wed.loggedCount).toBe(1);

    const byRunner = groupWorkoutLogsByRunner(logs, runners);
    expect(byRunner.map((g) => g.athleteId)).toEqual(['R-ACTIVE', 'R-QUIET']);
    expect(byRunner[0].unrepliedNotesCount).toBe(1);

    expect(resolveLogWorkoutSummary(logs[0], workouts, DEFAULT_TRAINING_BANDS)).toEqual({
      category: 'Tempo',
      title: '6 mi @ HMP',
    });
  });

  it('estimates VDOT for Collegiate and Club race distances (1500m, 3000m, Steeple, 6K, 8K, 10000m)', () => {
    for (const dist of [
      '1500m',
      '3000m',
      '3000m Steeplechase',
      '5000m',
      '6K',
      '8K',
      '10000m',
    ]) {
      expect(isVdotEligibleDistance(dist)).toBe(true);
    }

    const v1500 = estimateVdotFromRaceTime('1500m', 240, demo.vdotTable);
    const v3000 = estimateVdotFromRaceTime('3000m', 515, demo.vdotTable);
    const vSteeple = estimateVdotFromRaceTime('3000m Steeplechase', 560, demo.vdotTable);
    const v6k = estimateVdotFromRaceTime('6K', 1320, demo.vdotTable);
    const v8k = estimateVdotFromRaceTime('8K', 1530, demo.vdotTable);
    const v10000 = estimateVdotFromRaceTime('10000m', 1920, demo.vdotTable);

    for (const v of [v1500, v3000, vSteeple, v6k, v8k, v10000]) {
      expect(v).not.toBeNull();
      expect(v!).toBeGreaterThanOrEqual(45);
      expect(v!).toBeLessThanOrEqual(80);
    }
    expect(v3000!).toBeGreaterThan(vSteeple!);
  });
});

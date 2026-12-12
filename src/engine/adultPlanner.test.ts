import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import { DEMO_PROGRAM_SETTINGS, buildDemoDataset } from '../data/demoSeed';
import {
  buildAdultDraftWeek,
  buildAdultMultiRunnerOverview,
  changeAdultDayCategory,
  copyWorkoutsIntoAdultDraft,
  resolveAdultWorkoutPrescription,
  updateAdultDayStructuredCell,
  INDIVIDUAL_RX_KEY,
} from './adultPlanner';
import {
  formatStructuredToPrescription,
  parsePrescriptionToStructured,
} from './cellFormatter';
import {
  computeNextGoalRaceCountdown,
  estimatePrescribedMinutesAndMiles,
} from './schedule';
import {
  deriveRoadRaceTimesAndPaces,
  formatDurationHms,
  getVdotEntry,
} from './vdot';
import { buildWatchStepsForCathedralWorkout } from './watchExport';
import { stepDistanceToMeters } from '../types/running';
import type { Athlete, Season, TeamEvent, TenantWorkoutType, Workout } from '../types/domain';

const TEST_SEASON: Season = {
  id: 'season-adult-2026',
  programId: 'demo-adult-coach',
  name: 'Spring Marathon Block',
  sport: 'XC',
  startDate: '2026-03-02',
  endDate: '2026-05-31',
  stateMeetDate: null,
  preseasonStart: null,
  inSeasonStart: null,
  compStartDate: null,
  postseasonStart: null,
  finishDate: '2026-05-31',
  isActive: true,
};

const RUNNER_A: Athlete = {
  id: 'ATH-A',
  programId: 'demo-adult-coach',
  firstName: 'Jordan',
  lastName: 'Hayes',
  displayName: 'Jordan Hayes',
  aliases: [],
  gradYear: null,
  gender: 'F',
  trainingGroup: 'Marathon',
  postseasonGroup: null,
  manualVdot: 50,
  isActive: true,
};

const RUNNER_B: Athlete = {
  id: 'ATH-B',
  programId: 'demo-adult-coach',
  firstName: 'Elena',
  lastName: 'Vance',
  displayName: 'Elena Vance',
  aliases: [],
  gradYear: null,
  gender: 'F',
  trainingGroup: 'Half Marathon',
  postseasonGroup: null,
  manualVdot: 48,
  isActive: true,
};

describe('Adult 1-on-1 Coaching Engine & Multi-Tenant Demo Isolation', () => {
  it('formats long durations cleanly as h:mm:ss and derives road race equivalents', () => {
    expect(formatDurationHms(1196)).toBe('19:56');
    expect(formatDurationHms(3665)).toBe('1:01:05');

    const entry = getVdotEntry(50, VDOT_TABLE);
    const road = deriveRoadRaceTimesAndPaces(entry);
    expect(road.race10kSec).toBeGreaterThan(entry.race5kSec);
    expect(road.raceHalfSec).toBeGreaterThan(road.race10kSec * 2);
    expect(road.raceMarathonSec).toBeGreaterThan(road.raceHalfSec * 2);
    expect(road.paceMarathonMileSec).toBeGreaterThan(road.paceHalfMileSec);
    expect(road.paceHalfMileSec).toBeGreaterThan(road.pace10kMileSec);
  });

  it('supports distance-based miles on Easy/Long runs across formatting, parsing, estimation, and watch export', () => {
    const entry = getVdotEntry(50, VDOT_TABLE);
    const rx = formatStructuredToPrescription({ miles: 14 }, 'Long Run');
    expect(rx.title).toBe('14 mi Long Run');
    expect(rx.structured?.miles).toBe(14);

    const parsed = parsePrescriptionToStructured(rx, 'Long Run');
    expect(parsed.miles).toBe(14);

    const est = estimatePrescribedMinutesAndMiles(rx, entry);
    expect(est.miles).toBe(14);
    expect(est.minutes).toBeGreaterThan(80);

    const workout: Workout = {
      id: 'W-ADULT-LONG',
      workoutDate: '2026-03-14',
      seasonId: TEST_SEASON.id,
      athleteId: RUNNER_A.id,
      weekNum: 2,
      phase: 'In-Season',
      practiceTime: '',
      location: '',
      isOyo: false,
      workoutCategory: 'Long Run',
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: { [INDIVIDUAL_RX_KEY]: rx },
      structuredSteps: [],
      stridesRx: '',
      routines: [],
      customAthletePaces: {},
      coachNotes: '',
    };

    const steps = buildWatchStepsForCathedralWorkout(workout, INDIVIDUAL_RX_KEY, entry);
    expect(steps.length).toBeGreaterThan(0);
    const first = steps[0];
    expect(first.kind).toBe('step');
    if (first.kind === 'step') {
      expect(first.durationType).toBe('distance');
      expect(first.durationValue).toBe(14);
      expect(first.durationUnit).toBe('mi');
      expect(Math.round(stepDistanceToMeters(first.durationValue ?? 0, first.durationUnit))).toBe(
        Math.round(14 * 1609.344)
      );
    }
  });

  it('builds isolated 1-on-1 weekly drafts, edits structured cells, and copies from another runner', () => {
    let draft = buildAdultDraftWeek({
      athleteId: RUNNER_A.id,
      targetMondayIso: '2026-03-09',
      targetWeekNum: 2,
      season: TEST_SEASON,
      allWorkouts: [],
    });
    expect(draft).toHaveLength(7);
    expect(draft[0].workout.athleteId).toBe(RUNNER_A.id);
    expect(draft[6].workout.workoutCategory).toBe('Off');

    // Update Monday Easy Run to 8 miles
    draft[0] = updateAdultDayStructuredCell(draft[0], { miles: 8, minutes: null });
    expect(resolveAdultWorkoutPrescription(draft[0].workout).title).toBe('8 mi Easy Run');

    // Switch Tuesday to Tempo 35 min with WU 10 / CD 10
    draft[1] = changeAdultDayCategory(draft[1], 'Tempo');
    draft[1] = updateAdultDayStructuredCell(draft[1], {
      warmupMin: 10,
      cooldownMin: 10,
      mainValue: 35,
      mainUnit: 'min',
    });
    expect(draft[1].workout.primaryPaceZone).toBe('Tempo_30');
    expect(resolveAdultWorkoutPrescription(draft[1].workout).title).toBe('35 min Tempo');

    // Copy Runner A's Monday+Tuesday plan to Runner B for the following week
    const copied = copyWorkoutsIntoAdultDraft({
      sourceWorkouts: draft.map((d) => d.workout),
      targetAthleteId: RUNNER_B.id,
      targetMondayIso: '2026-03-16',
      targetWeekNum: 3,
      season: TEST_SEASON,
      existingTargetByDate: {},
    });
    expect(copied).toHaveLength(7);
    expect(copied[0].workout.athleteId).toBe(RUNNER_B.id);
    expect(copied[0].workout.workoutDate).toBe('2026-03-16');
    expect(resolveAdultWorkoutPrescription(copied[0].workout).title).toBe('8 mi Easy Run');

    // Multi-runner overview computes distinct weekly volume rows
    const overview = buildAdultMultiRunnerOverview({
      athletes: [RUNNER_A, RUNNER_B],
      allWorkouts: draft.map((d) => d.workout),
      targetMondayIso: '2026-03-09',
      targetWeekNum: 2,
      season: TEST_SEASON,
      results: [],
      activeSeasonId: TEST_SEASON.id,
      vdotTable: VDOT_TABLE,
    });
    expect(overview).toHaveLength(2);
    expect(overview[0].summary.estMiles).toBeGreaterThan(overview[1].summary.estMiles);
  });

  it('computes Goal Race countdowns preferring athlete-specific goal races', () => {
    const events: TeamEvent[] = [
      {
        id: 'EVT-TEAM',
        seasonId: TEST_SEASON.id,
        athleteId: null,
        eventDate: '2026-03-29',
        eventType: 'Meet',
        title: 'Group Tune-Up 10K',
        location: 'Indy',
        busTime: '',
        raceSchedule: '',
        isIndoor: false,
        eventsOffered: [],
        relayRosters: {},
        notes: '',
      },
      {
        id: 'EVT-GOAL',
        seasonId: TEST_SEASON.id,
        athleteId: RUNNER_A.id,
        eventDate: '2026-04-19',
        eventType: 'Meet',
        title: 'Boston Marathon',
        raceDistance: 'Marathon',
        goalTime: '3:09:59',
        location: 'Boston, MA',
        busTime: '',
        raceSchedule: '',
        isIndoor: false,
        eventsOffered: [],
        relayRosters: {},
        notes: '',
      },
    ];

    const countdown = computeNextGoalRaceCountdown(events, RUNNER_A.id, '2026-03-08');
    expect(countdown?.event.id).toBe('EVT-GOAL');
    expect(countdown?.weeksUntil).toBe(6);

    const fallbackCountdown = computeNextGoalRaceCountdown(events, RUNNER_B.id, '2026-03-08');
    expect(fallbackCountdown?.event.id).toBe('EVT-TEAM');
  });

  it('keeps Cathedral HS and Summit Endurance Adult demo workspaces strictly fenced', () => {
    const demo = buildDemoDataset(new Date('2026-04-06T12:00:00Z'));
    expect(DEMO_PROGRAM_SETTINGS.cathedral.coachingMode).toBe('high_school');
    expect(DEMO_PROGRAM_SETTINGS['demo-adult-coach'].coachingMode).toBe('adult');

    const hsAthletes = demo.athletes.filter((a) => a.programId === 'cathedral');
    const adultAthletes = demo.athletes.filter((a) => a.programId === 'demo-adult-coach');
    expect(hsAthletes.length).toBeGreaterThan(0);
    expect(adultAthletes.length).toBeGreaterThan(0);

    const hsWorkouts = demo.workouts.filter((w) => w.programId === 'cathedral');
    const adultWorkouts = demo.workouts.filter((w) => w.programId === 'demo-adult-coach');
    expect(hsWorkouts.every((w) => !w.athleteId)).toBe(true);
    expect(adultWorkouts.every((w) => Boolean(w.athleteId))).toBe(true);
  });

  it('supports custom adult workout types and coach defaultVolumeUnit = mi', () => {
    const customTypes: TenantWorkoutType[] = [
      {
        id: 'easy-base',
        label: 'Easy / Base Run',
        template: 'duration',
        enabled: true,
        disciplines: ['distance'],
      },
      {
        id: 'marathon-pace',
        label: 'Marathon Pace',
        template: 'wu_main_cd',
        enabled: true,
        disciplines: ['distance'],
        isCustom: true,
      },
      {
        id: 'hill-strides',
        label: 'Hill Sprints',
        template: 'reps_sets',
        enabled: true,
        disciplines: ['distance'],
        defaultIntensityPct: 95,
        isCustom: true,
      },
    ];

    const draft = buildAdultDraftWeek({
      athleteId: RUNNER_A.id,
      targetMondayIso: '2026-03-09',
      targetWeekNum: 2,
      season: TEST_SEASON,
      allWorkouts: [],
    });

    let tue = changeAdultDayCategory(draft[1], 'Marathon Pace', customTypes, 'mi');
    tue = updateAdultDayStructuredCell(
      tue,
      { warmupMin: 15, mainValue: 6, mainUnit: 'mi', cooldownMin: 10 },
      customTypes
    );
    expect(resolveAdultWorkoutPrescription(tue.workout).title).toBe('6 mi Marathon Pace');
    expect(resolveAdultWorkoutPrescription(tue.workout).details).toBe(
      'WU: 15 min • 6 mi Marathon Pace • CD: 10 min'
    );

    let wed = changeAdultDayCategory(draft[2], 'Hill Sprints', customTypes, 'mi');
    expect(parsePrescriptionToStructured(resolveAdultWorkoutPrescription(wed.workout), 'Hill Sprints', customTypes).intensityPct).toBe(95);
    wed = updateAdultDayStructuredCell(
      wed,
      { reps: 6, workAmount: 100, workUnit: 'm', recoveryAmount: 2, recoveryUnit: 'min' },
      customTypes
    );
    expect(resolveAdultWorkoutPrescription(wed.workout).title).toBe('6 x 100m @ 95%');
  });
});

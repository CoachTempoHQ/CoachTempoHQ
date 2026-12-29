import { describe, expect, it } from 'vitest';
import type { VdotEntry, Workout } from '../../types/domain';
import {
  computeGarminWorkoutSyncHash,
  getGarminWindowEndDate,
  planTempoGarminWindowSync,
  type GarminPushedWorkoutState,
} from '../garminAutoSync';
import { buildGarminWorkoutPayloadForTempoWorkout } from '../garminClient';

const VDOT_50: VdotEntry = {
  vdot: 50,
  race5kSec: 1197,
  race3200mSec: 734,
  race1600mSec: 342,
  race800mSec: 153,
  easyLowSec: 482,
  easyHighSec: 518,
  tempoLowSec: 416,
  tempo25Sec: 412,
  tempo30Sec: 408,
  tempo45Sec: 404,
  tempoHighSec: 400,
  pace5kMileSec: 386,
  pace5k1kSec: 382,
  vvo2MileSec: 368,
  vvo21kSec: 363,
  pace3200mSec: 366,
  pace1600mSec: 342,
  pace800mSec: 306,
};

const VDOT_54: VdotEntry = {
  ...VDOT_50,
  vdot: 54,
  easyLowSec: 452,
  easyHighSec: 486,
  tempo30Sec: 380,
};

function makeWorkout(overrides: Partial<Workout>): Workout {
  return {
    id: 'w-1',
    workoutDate: '2026-12-29',
    seasonId: 's-1',
    weekNum: 1,
    phase: 'In Season',
    practiceTime: '3:30 PM',
    location: 'Track',
    isOyo: false,
    workoutCategory: 'Easy / Base Run',
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    groupPrescriptions: {
      Blue: {
        title: 'Easy 40 min',
        details: 'Relaxed aerobic run',
        structured: { minutes: 40 },
      },
    },
    structuredSteps: [],
    stridesRx: '',
    routines: [],
    customAthletePaces: {},
    coachNotes: '',
    ...overrides,
  };
}

describe('garminAutoSync planner', () => {
  it('computes rolling 4-day inclusive window end dates across month/year boundaries', () => {
    expect(getGarminWindowEndDate('2026-12-29', 4)).toBe('2027-01-01');
    expect(getGarminWindowEndDate('2026-12-28', 4)).toBe('2026-12-31');
  });

  it('produces pushes only for runnable workouts in [today, today+3] and excludes Off/non-running XT', () => {
    const workouts: Workout[] = [
      makeWorkout({ id: 'w-past', workoutDate: '2026-12-28' }),
      makeWorkout({ id: 'w-d0', workoutDate: '2026-12-29' }),
      makeWorkout({
        id: 'w-d1-off',
        workoutDate: '2026-12-30',
        workoutCategory: 'Off',
        groupPrescriptions: { Blue: { title: 'OFF', details: 'Rest day' } },
      }),
      makeWorkout({
        id: 'w-d2-xt',
        workoutDate: '2026-12-31',
        workoutCategory: 'Recovery / XT',
        groupPrescriptions: {
          Blue: { title: 'Pool Running', details: '45 min aqua jog' },
        },
      }),
      makeWorkout({ id: 'w-d3', workoutDate: '2027-01-01' }),
      makeWorkout({ id: 'w-d4', workoutDate: '2027-01-02' }),
    ];

    const plan = planTempoGarminWindowSync({
      workouts,
      pushedWorkouts: [],
      todayStr: '2026-12-29',
      selectedGroup: 'Blue',
      vdotEntry: VDOT_50,
      teamName: 'Northridge',
    });

    expect(plan.endDateStr).toBe('2027-01-01');
    expect(plan.toPush.map((p) => p.workoutId)).toEqual(['w-d0', 'w-d3']);
    expect(plan.toUnschedule).toHaveLength(0);
    expect(plan.batchSignature).not.toBe('');
  });

  it('treats garminWorkoutId alone as synced when garminScheduleId is null (429 loop fix)', () => {
    const w0 = makeWorkout({ id: 'w-d0', workoutDate: '2026-12-29' });
    const payload = buildGarminWorkoutPayloadForTempoWorkout({
      workout: w0,
      selectedGroup: 'Blue',
      vdotEntry: VDOT_50,
      teamName: 'Northridge',
    });
    const hash = computeGarminWorkoutSyncHash('2026-12-29', 'Blue', payload);

    const pushed: GarminPushedWorkoutState[] = [
      {
        workoutId: 'w-d0',
        trainingGroup: 'Blue',
        scheduledDate: '2026-12-29',
        garminWorkoutId: '1808613710',
        garminScheduleId: null,
        garminSyncedHash: hash,
        updatedAt: '2026-12-29T09:00:00Z',
      },
    ];

    const idlePlan = planTempoGarminWindowSync({
      workouts: [w0],
      pushedWorkouts: pushed,
      todayStr: '2026-12-29',
      selectedGroup: 'Blue',
      vdotEntry: VDOT_50,
      teamName: 'Northridge',
    });
    expect(idlePlan.toPush).toHaveLength(0);
    expect(idlePlan.toUnschedule).toHaveLength(0);
    expect(idlePlan.batchSignature).toBe('');

    // VDOT change invalidates hash and queues update preserving existing garminWorkoutId
    const vdotChangedPlan = planTempoGarminWindowSync({
      workouts: [w0],
      pushedWorkouts: pushed,
      todayStr: '2026-12-29',
      selectedGroup: 'Blue',
      vdotEntry: VDOT_54,
      teamName: 'Northridge',
    });
    expect(vdotChangedPlan.toPush).toHaveLength(1);
    expect(vdotChangedPlan.toPush[0].existingGarminWorkoutId).toBe('1808613710');
  });

  it('unschedules workouts pushed beyond the window, switched groups, or turned into Off days', () => {
    const w0 = makeWorkout({
      id: 'w-d0',
      workoutDate: '2026-12-29',
      workoutCategory: 'Off',
      groupPrescriptions: { Blue: { title: 'OFF', details: 'Rest' } },
    });
    const wD1 = makeWorkout({ id: 'w-d1', workoutDate: '2026-12-30' });

    const pushed: GarminPushedWorkoutState[] = [
      {
        workoutId: 'w-past',
        trainingGroup: 'Blue',
        scheduledDate: '2026-12-28',
        garminWorkoutId: '100',
        garminScheduleId: '200',
        garminSyncedHash: 'g1_old',
        updatedAt: '2026-12-28T09:00:00Z',
      },
      {
        workoutId: 'w-d0',
        trainingGroup: 'Blue',
        scheduledDate: '2026-12-29',
        garminWorkoutId: '101',
        garminScheduleId: null,
        garminSyncedHash: 'g1_old',
        updatedAt: '2026-12-28T09:00:00Z',
      },
      {
        workoutId: 'w-d1',
        trainingGroup: 'Red', // Stale group
        scheduledDate: '2026-12-30',
        garminWorkoutId: '102',
        garminScheduleId: '202',
        garminSyncedHash: 'g1_old',
        updatedAt: '2026-12-28T09:00:00Z',
      },
      {
        workoutId: 'w-far',
        trainingGroup: 'Blue',
        scheduledDate: '2027-01-05', // Outside window
        garminWorkoutId: '103',
        garminScheduleId: '203',
        garminSyncedHash: 'g1_old',
        updatedAt: '2026-12-28T09:00:00Z',
      },
    ];

    const plan = planTempoGarminWindowSync({
      workouts: [w0, wD1],
      pushedWorkouts: pushed,
      todayStr: '2026-12-29',
      selectedGroup: 'Blue',
      vdotEntry: VDOT_50,
      teamName: 'Northridge',
    });

    expect(plan.toPush.map((p) => p.workoutId)).toEqual(['w-d1']);
    expect(plan.toUnschedule.map((u) => u.workoutId).sort()).toEqual([
      'w-d0',
      'w-d1',
      'w-far',
    ]);
  });

  it('prefers athlete-specific override workout over team workout on the same date', () => {
    const teamW = makeWorkout({
      id: 'w-team',
      workoutDate: '2026-12-29',
      athleteId: null,
    });
    const athleteW = makeWorkout({
      id: 'w-ath',
      workoutDate: '2026-12-29',
      athleteId: 'ath-1',
      groupPrescriptions: {
        Blue: { title: 'Tempo 20 min', details: 'Override' },
      },
    });

    const plan = planTempoGarminWindowSync({
      workouts: [teamW, athleteW],
      pushedWorkouts: [],
      todayStr: '2026-12-29',
      selectedGroup: 'Blue',
      athleteId: 'ath-1',
      vdotEntry: VDOT_50,
    });

    expect(plan.toPush.map((p) => p.workoutId)).toEqual(['w-ath']);
  });
});

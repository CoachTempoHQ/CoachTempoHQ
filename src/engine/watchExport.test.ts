import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import { getVdotEntry } from './vdot';
import {
  buildWatchStepsForCathedralWorkout,
  compileCathedralWorkoutToIntervalsDsl,
  encodeCathedralWorkoutToFitBytes,
} from './watchExport';
import type { Workout } from '../types/domain';

const INTERVAL_WORKOUT: Workout = {
  id: 'W-INT-1',
  workoutDate: '2026-12-03',
  seasonId: 'S1',
  weekNum: 4,
  phase: 'In Season',
  practiceTime: '3:30-5:15p',
  location: 'Cathedral Track',
  isOyo: false,
  workoutCategory: 'Intervals',
  primaryPaceZone: 'vVO2_1K',
  repDistanceM: 1000,
  groupPrescriptions: {
    Blue: {
      title: '4 x 1K Repeats',
      details: '12 min WU • 4 x 1000m w/ 2:00 jog recovery • 10 min CD',
    },
  },
  structuredSteps: [],
  stridesRx: '',
  routines: ['Alpha Hard'],
  customAthletePaces: {},
  coachNotes: '',
};

const EASY_STRIDES_WORKOUT: Workout = {
  ...INTERVAL_WORKOUT,
  id: 'W-EASY-1',
  workoutCategory: 'Easy / Base Run',
  primaryPaceZone: 'Easy',
  repDistanceM: null,
  groupPrescriptions: {
    Blue: { title: '40 min Easy Run', details: '' },
  },
  stridesRx: '4 x 20 seconds at 5k effort',
};

describe('Watch export engine (.fit & Intervals.icu)', () => {
  it('synthesizes Warmup + Main Set repeat + Cooldown for Intervals workouts and valid .FIT header', () => {
    const vdot55 = getVdotEntry(55, VDOT_TABLE);
    const nodes = buildWatchStepsForCathedralWorkout(INTERVAL_WORKOUT, 'Blue', vdot55);
    expect(nodes).toHaveLength(3);
    expect(nodes[0].kind).toBe('step');
    expect(nodes[1].kind).toBe('repeat');
    if (nodes[1].kind === 'repeat') {
      expect(nodes[1].repeatCount).toBe(4);
      expect(nodes[1].steps[0].durationValue).toBe(1000);
    }

    const fitBytes = encodeCathedralWorkoutToFitBytes(INTERVAL_WORKOUT, 'Blue', vdot55);
    expect(fitBytes).not.toBeNull();
    expect(fitBytes!.length).toBeGreaterThan(60);
    // Valid FIT binary header carries ".FIT" ASCII signature at bytes 8..11
    const sig = String.fromCharCode(fitBytes![8], fitBytes![9], fitBytes![10], fitBytes![11]);
    expect(sig).toBe('.FIT');
  });

  it('compiles Easy + Strides into Intervals.icu DSL with VDOT pace targets, and omits strides when empty', () => {
    const vdot52 = getVdotEntry(52, VDOT_TABLE);
    const dsl = compileCathedralWorkoutToIntervalsDsl(EASY_STRIDES_WORKOUT, 'Blue', vdot52);
    expect(dsl).toContain('40m');
    expect(dsl).toContain('7:42-8:41/mi Pace');
    expect(dsl).toContain('Strides 4x');
    expect(dsl).toContain('20s');

    const easyNoStrides: Workout = {
      ...EASY_STRIDES_WORKOUT,
      id: 'W-EASY-NO-STRIDES',
      stridesRx: '',
    };
    expect(buildWatchStepsForCathedralWorkout(easyNoStrides, 'Blue', vdot52)).toHaveLength(1);
    expect(compileCathedralWorkoutToIntervalsDsl(easyNoStrides, 'Blue', vdot52)).not.toContain(
      'Strides'
    );
  });

  it('compiles structured Tempo and Fartlek fields directly into Watch steps', () => {
    const vdot52 = getVdotEntry(52, VDOT_TABLE);
    const fartlekWorkout: Workout = {
      ...INTERVAL_WORKOUT,
      id: 'W-FART-1',
      workoutCategory: 'Fartlek',
      primaryPaceZone: '5K_1K',
      repDistanceM: null,
      groupPrescriptions: {
        Blue: {
          title: '8 x 2 min Fartlek',
          details: 'WU: 12 min • 8 x 2 min on / 1 min rec • CD: 8 min',
          structured: {
            warmupMin: 12,
            cooldownMin: 8,
            reps: 8,
            workAmount: 2,
            workUnit: 'min',
            recoveryAmount: 1,
            recoveryUnit: 'min',
          },
        },
      },
    };

    const nodes = buildWatchStepsForCathedralWorkout(fartlekWorkout, 'Blue', vdot52);
    expect(nodes).toHaveLength(3);
    expect(nodes[0].kind).toBe('step');
    if (nodes[0].kind === 'step') expect(nodes[0].durationValue).toBe(720);
    expect(nodes[1].kind).toBe('repeat');
    if (nodes[1].kind === 'repeat') {
      expect(nodes[1].repeatCount).toBe(8);
      expect(nodes[1].steps[0].durationValue).toBe(120);
      expect(nodes[1].steps[1].durationValue).toBe(60);
    }
    expect(nodes[2].kind).toBe('step');
    if (nodes[2].kind === 'step') expect(nodes[2].durationValue).toBe(480);
  });
});

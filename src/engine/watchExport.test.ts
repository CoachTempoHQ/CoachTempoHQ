import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import { normalizeStructuredSteps } from '../types/running';
import { applyAthletePaceOverrides, getVdotEntry } from './vdot';
import {
  buildWatchStepsForCathedralWorkout,
  compileCathedralWorkoutToIntervalsDsl,
  encodeCathedralWorkoutToFitBytes,
  estimateRunTotalsFromNodes,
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

describe('Watch export engine (canonical RunWorkoutNode, .FIT & Intervals.icu)', () => {
  it('synthesizes Warmup + Main Set repeat + Cooldown with baked VDOT pace ranges and valid .FIT header', () => {
    const vdot55 = getVdotEntry(55, VDOT_TABLE);
    const nodes = buildWatchStepsForCathedralWorkout(INTERVAL_WORKOUT, 'Blue', vdot55);
    expect(nodes).toHaveLength(3);
    expect(nodes[0].kind).toBe('step');
    if (nodes[0].kind === 'step') {
      expect(nodes[0].intensity).toBe('warmup');
      expect(nodes[0].target.type).toBe('pace_range');
      expect(nodes[0].target.fastSecPerKm).toBeGreaterThan(200);
      expect(nodes[0].target.slowSecPerKm).toBeGreaterThan(nodes[0].target.fastSecPerKm!);
    }
    expect(nodes[1].kind).toBe('repeat');
    if (nodes[1].kind === 'repeat') {
      expect(nodes[1].repeatCount).toBe(4);
      expect(nodes[1].steps[0].durationValue).toBe(1000);
      expect(nodes[1].steps[0].durationUnit).toBe('m');
      expect(nodes[1].steps[0].target.type).toBe('pace_range');
      expect(nodes[1].steps[0].label).toContain('vVO2');
      expect(nodes[1].steps[1].intensity).toBe('recovery');
      expect(nodes[1].steps[1].target.type).toBe('open');
    }

    const fitBytes = encodeCathedralWorkoutToFitBytes(INTERVAL_WORKOUT, 'Blue', vdot55);
    expect(fitBytes).not.toBeNull();
    expect(fitBytes!.length).toBeGreaterThan(60);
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

  it('compiles structured Tempo and Fartlek fields directly into canonical RunWorkoutNode steps', () => {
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

    const totals = estimateRunTotalsFromNodes(nodes);
    expect(totals.estimatedDurationSec).toBe(720 + 8 * 180 + 480);
    expect(totals.estimatedDistanceMeters).toBeGreaterThan(5000);
  });

  it('upgrades legacy StructuredStepNode blocks into canonical RunWorkoutNode and bakes VDOT paces', () => {
    const legacyRaw = [
      {
        id: 'legacy-1',
        kind: 'step',
        phase: 'Warmup',
        durationType: 'time',
        durationValue: 600,
        paceZone: 'Easy',
      },
      {
        id: 'legacy-rep',
        kind: 'repeat',
        repeatCount: 5,
        children: [
          {
            id: 'legacy-ch1',
            kind: 'step',
            phase: 'Active',
            durationType: 'distance',
            durationValue: 800,
            paceZone: 'vVO2_1K',
          },
          {
            id: 'legacy-ch2',
            kind: 'step',
            phase: 'Recovery',
            durationType: 'time',
            durationValue: 90,
            paceZone: 'Easy',
          },
        ],
      },
    ];

    const normalized = normalizeStructuredSteps(legacyRaw);
    expect(normalized).toHaveLength(2);
    expect(normalized[0].kind).toBe('step');
    if (normalized[0].kind === 'step') {
      expect(normalized[0].intensity).toBe('warmup');
      expect(normalized[0].target.type).toBe('pace_zone');
      expect(normalized[0].target.vdotZone).toBe('Easy');
    }
    expect(normalized[1].kind).toBe('repeat');
    if (normalized[1].kind === 'repeat') {
      expect(normalized[1].steps).toHaveLength(2);
      expect(normalized[1].steps[0].durationUnit).toBe('m');
    }

    const vdot55 = getVdotEntry(55, VDOT_TABLE);
    const baked = buildWatchStepsForCathedralWorkout(
      { ...INTERVAL_WORKOUT, structuredSteps: normalized },
      'Blue',
      vdot55
    );
    expect(baked[0].kind).toBe('step');
    if (baked[0].kind === 'step') {
      expect(baked[0].target.type).toBe('pace_range');
      expect(baked[0].label).toContain('/mi');
    }
  });

  it('bakes per-athlete coach pace overrides into watch export steps', () => {
    const vdot52 = getVdotEntry(52, VDOT_TABLE);
    const overridden = applyAthletePaceOverrides(vdot52, {
      easyLowSec: 540,
      easyHighSec: 600,
      vvo2MileSec: 340,
    });
    const nodes = buildWatchStepsForCathedralWorkout(INTERVAL_WORKOUT, 'Blue', overridden);
    expect(nodes[0].kind).toBe('step');
    if (nodes[0].kind === 'step') {
      expect(nodes[0].label).toContain('9:00-10:00/mi');
    }
    expect(nodes[1].kind).toBe('repeat');
    if (nodes[1].kind === 'repeat') {
      // 340s = 5:40/mi -> 5:35-5:45/mi
      expect(nodes[1].steps[0].label).toContain('5:35-5:45/mi');
    }
  });

  it('respects per-group category and pace zone overrides for watch export (Off/XT empty, Tempo pace targets)', () => {
    const vdot52 = getVdotEntry(52, VDOT_TABLE);
    const mixedFriday: Workout = {
      ...EASY_STRIDES_WORKOUT,
      id: 'W-MIXED-FRI',
      groupPrescriptions: {
        Blue: {
          title: 'WU: 10 min • 20 min Tempo • CD: 10 min',
          details: 'WU: 10 min • 20 min Tempo • CD: 10 min',
          workoutCategory: 'Tempo',
          primaryPaceZone: 'Tempo_30',
          structured: { warmupMin: 10, cooldownMin: 10, mainValue: 20, mainUnit: 'min' },
        },
        Orange: {
          title: '30 min Cross-Train',
          details: '',
          workoutCategory: 'Recovery / XT',
          structured: { minutes: 30, mainWorkout: 'Cross-Train' },
        },
      },
    };

    expect(buildWatchStepsForCathedralWorkout(mixedFriday, 'Orange', vdot52)).toEqual([]);
    const blueNodes = buildWatchStepsForCathedralWorkout(mixedFriday, 'Blue', vdot52);
    expect(blueNodes).toHaveLength(3);
    expect(blueNodes[1].kind).toBe('step');
    if (blueNodes[1].kind === 'step') {
      expect(blueNodes[1].target.type).toBe('pace_range');
      expect(blueNodes[1].target.vdotZone).toBe('Tempo_30');
    }
  });
});

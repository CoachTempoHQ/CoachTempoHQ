import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import { getVdotEntry } from './vdot';
import { buildWatchStepsForCathedralWorkout } from './watchExport';
import { compileRunWorkoutToGarminTrainingJson } from './garminTraining';
import type { Workout } from '../types/domain';

describe('Garmin Training API v2 compiler (TempoHQ <-> Foundry shared contract)', () => {
  it('compiles TempoHQ canonical RunWorkoutNode steps into Garmin Training JSON with PACE targets', () => {
    const vdot54 = getVdotEntry(54, VDOT_TABLE);
    const workout: Workout = {
      id: 'W-TEMPO-1',
      workoutDate: '2026-12-12',
      seasonId: 'S1',
      weekNum: 6,
      phase: 'In Season',
      practiceTime: '3:30p',
      location: 'Track',
      isOyo: false,
      workoutCategory: 'Tempo',
      primaryPaceZone: 'Tempo_30',
      repDistanceM: null,
      groupPrescriptions: {
        Blue: {
          title: '25 min Tempo',
          details: '',
          structured: {
            warmupMin: 10,
            mainValue: 25,
            mainUnit: 'min',
            cooldownMin: 10,
          },
        },
      },
      structuredSteps: [],
      stridesRx: '',
      routines: [],
      customAthletePaces: {},
      coachNotes: 'Steady threshold effort',
    };

    const steps = buildWatchStepsForCathedralWorkout(workout, 'Blue', vdot54);
    const payload = compileRunWorkoutToGarminTrainingJson(
      '25 min Tempo',
      workout.coachNotes,
      steps
    );

    expect(payload.sport).toBe('RUNNING');
    expect(payload.workoutProvider).toBe('TempoHQ');
    expect(payload.workoutSourceId).toBe('TempoHQ');
    expect(payload.workoutName).toBe('25 min Tempo');
    expect(payload.segments[0].steps).toHaveLength(3);

    const mainStep = payload.segments[0].steps[1];
    expect(mainStep.type).toBe('WorkoutStep');
    if (mainStep.type === 'WorkoutStep') {
      expect(mainStep.intensity).toBe('ACTIVE');
      expect(mainStep.durationType).toBe('TIME');
      expect(mainStep.durationValue).toBe(1500);
      expect(mainStep.targetType).toBe('PACE');
      expect(mainStep.targetValueLow).toBeGreaterThan(2);
      expect(mainStep.targetValueHigh).toBeGreaterThan(mainStep.targetValueLow!);
    }
  });
});

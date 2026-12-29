import { describe, expect, it } from 'vitest';
import type { VdotEntry, Workout } from '../../types/domain';
import {
  buildGarminRedirectUri,
  buildGarminWorkoutPayloadForTempoWorkout,
  DEFAULT_GARMIN_STATUS,
  GARMIN_OAUTH_STATE_PREFIX,
  isGarminOAuthState,
  normalizeGarminStatus,
  TEMPOHQ_GARMIN_WEB_REDIRECT_URL,
} from '../garminClient';

const SAMPLE_VDOT: VdotEntry = {
  vdot: 52,
  race5kSec: 1152,
  race3200mSec: 706,
  race1600mSec: 329,
  race800mSec: 147,
  easyLowSec: 465,
  easyHighSec: 500,
  tempoLowSec: 400,
  tempo25Sec: 396,
  tempo30Sec: 392,
  tempo45Sec: 388,
  tempoHighSec: 384,
  pace5kMileSec: 372,
  pace5k1kSec: 368,
  vvo2MileSec: 355,
  vvo21kSec: 350,
  pace3200mSec: 352,
  pace1600mSec: 329,
  pace800mSec: 294,
};

const SAMPLE_WORKOUT: Workout = {
  id: 'w_garmin_test_1',
  workoutDate: '2026-12-28',
  seasonId: 's_test',
  weekNum: 1,
  phase: 'Base',
  practiceTime: '3:30 PM',
  location: 'Track',
  isOyo: false,
  workoutCategory: 'Threshold',
  primaryPaceZone: 'Tempo_25',
  repDistanceM: 1600,
  groupPrescriptions: {
    Varsity: {
      title: 'A Very Long Threshold Workout Name That Should Safely Be Truncated For Garmin',
      details: '4 x 1600m at threshold effort with 1 min jog recovery',
    },
  },
  structuredSteps: [
    {
      kind: 'step',
      id: 'wu',
      intensity: 'warmup',
      label: 'Warmup',
      durationType: 'time',
      durationValue: 600,
      target: { type: 'pace_zone', vdotZone: 'Easy', paceZone: 'easy' },
    },
    {
      kind: 'repeat',
      id: 'rep1',
      repeatCount: 4,
      steps: [
        {
          kind: 'step',
          id: 'main',
          intensity: 'active',
          label: 'Threshold Mile',
          durationType: 'distance',
          durationValue: 1600,
          durationUnit: 'm',
          target: { type: 'pace_zone', vdotZone: 'Tempo_25', paceZone: 'threshold' },
        },
        {
          kind: 'step',
          id: 'rec',
          intensity: 'recovery',
          label: 'Easy Jog',
          durationType: 'time',
          durationValue: 60,
          target: { type: 'open' },
        },
      ],
    },
  ],
  stridesRx: '',
  routines: [],
  customAthletePaces: {},
  coachNotes: 'Stay relaxed through rep 3.',
};

describe('garminClient helpers', () => {
  it('recognizes TempoHQ Garmin OAuth state prefixes only', () => {
    expect(isGarminOAuthState(`${GARMIN_OAUTH_STATE_PREFIX}abc123`)).toBe(true);
    expect(isGarminOAuthState('foundry_garmin:abc123')).toBe(false);
    expect(isGarminOAuthState('supabase_oauth')).toBe(false);
    expect(isGarminOAuthState(null)).toBe(false);
    expect(isGarminOAuthState('')).toBe(false);
  });

  it('uses HTTPS web callback on web and falls back to hosted HTTPS PWA on native/non-HTTP origins', () => {
    expect(
      buildGarminRedirectUri(false, 'https://app.tempohq.run', '/')
    ).toBe('https://app.tempohq.run/');
    expect(
      buildGarminRedirectUri(false, 'https://coachtempohq.github.io', '/CoachTempoHQ/')
    ).toBe('https://coachtempohq.github.io/CoachTempoHQ/');
    expect(
      buildGarminRedirectUri(true, 'capacitor://localhost', '/')
    ).toBe(TEMPOHQ_GARMIN_WEB_REDIRECT_URL);
    expect(
      buildGarminRedirectUri(false, 'com.tempohq.app://auth', '/')
    ).toBe(TEMPOHQ_GARMIN_WEB_REDIRECT_URL);
  });

  it('normalizes arbitrary bridge status payloads safely', () => {
    expect(normalizeGarminStatus(null)).toEqual(DEFAULT_GARMIN_STATUS);
    expect(
      normalizeGarminStatus({
        configured: 1,
        connected: true,
        garminUserId: 'g-123',
        permissions: ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'],
        connectedAt: '2026-12-27T15:00:00Z',
        autoSync: false,
        timezone: 'America/Chicago',
        syncTrainingGroup: 'Varsity',
        pushedWorkouts: [
          {
            workoutId: 'w-1',
            trainingGroup: 'Varsity',
            scheduledDate: '2026-12-29',
            garminWorkoutId: '1808613710',
            garminScheduleId: null,
            garminSyncedHash: 'g1_abcd1234',
            updatedAt: '2026-12-29T09:00:00Z',
          },
        ],
      })
    ).toEqual({
      configured: true,
      connected: true,
      garminUserId: 'g-123',
      permissions: ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'],
      connectedAt: '2026-12-27T15:00:00Z',
      autoSync: false,
      timezone: 'America/Chicago',
      syncTrainingGroup: 'Varsity',
      pushedWorkouts: [
        {
          workoutId: 'w-1',
          trainingGroup: 'Varsity',
          scheduledDate: '2026-12-29',
          garminWorkoutId: '1808613710',
          garminScheduleId: null,
          garminSyncedHash: 'g1_abcd1234',
          updatedAt: '2026-12-29T09:00:00Z',
        },
      ],
    });
  });

  it('compiles a TempoHQ workout into Garmin Training API v2 JSON with TempoHQ provider and <=63-char title', () => {
    const payload = buildGarminWorkoutPayloadForTempoWorkout({
      workout: SAMPLE_WORKOUT,
      selectedGroup: 'Varsity',
      vdotEntry: SAMPLE_VDOT,
      teamName: 'TempoHQ TC',
    });

    expect(payload.sport).toBe('RUNNING');
    expect(payload.workoutProvider).toBe('TempoHQ');
    expect(payload.workoutSourceId).toBe('TempoHQ');
    expect(payload.workoutName.length).toBeLessThanOrEqual(63);
    expect(payload.description).toContain('4 x 1600m');
    expect(payload.description).toContain('Stay relaxed through rep 3.');
    expect(payload.segments).toHaveLength(1);
    expect(payload.segments[0].steps).toHaveLength(2);

    const repeat = payload.segments[0].steps[1];
    expect(repeat.type).toBe('WorkoutRepeatStep');
    if (repeat.type === 'WorkoutRepeatStep') {
      expect(repeat.repeatType).toBe('REPEAT_UNTIL_STEPS_CMPLT');
      expect(repeat.repeatValue).toBe(4);
      const activeStep = repeat.steps[0];
      expect(activeStep.durationType).toBe('DISTANCE');
      expect(activeStep.durationValue).toBe(1600);
      expect(activeStep.targetType).toBe('PACE');
      expect(activeStep.targetValueLow).toBeGreaterThan(3);
      expect(activeStep.targetValueHigh).toBeGreaterThan(activeStep.targetValueLow ?? 0);
    }
  });
});

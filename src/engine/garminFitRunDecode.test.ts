import { Encoder, Profile } from '@garmin/fitsdk';
import type { FileIdMesg, LapMesg, SessionMesg, WorkoutMesg } from '@garmin/fitsdk';
import { describe, expect, it } from 'vitest';
import { decodeGarminRunFit } from './garminFitRunDecode';

function buildSyntheticRunFit(params: {
  fileType?: 'activity' | 'workout';
  sport?: 'running' | 'cycling';
  startTime: Date;
  totalTimerTime: number;
  totalDistance: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  totalAscent?: number;
  totalCalories?: number;
  avgCadence?: number;
  laps?: Array<{
    intensity: 'warmup' | 'active' | 'recovery' | 'cooldown';
    totalTimerTime: number;
    totalDistance: number;
    avgHeartRate?: number;
  }>;
}): Uint8Array {
  const encoder = new Encoder();
  const fileId: FileIdMesg = {
    type: params.fileType ?? 'activity',
    manufacturer: 'garmin',
    product: 1,
    serialNumber: 12345,
    timeCreated: params.startTime,
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileId);

  if (params.fileType === 'workout') {
    const workout: WorkoutMesg = {
      sport: 'running',
      wktName: 'Workout Only',
      numValidSteps: 0,
    };
    encoder.onMesg(Profile.MesgNum.WORKOUT, workout);
    return encoder.close();
  }

  for (let i = 0; i < (params.laps ?? []).length; i++) {
    const lap = params.laps![i];
    const lapMesg: LapMesg = {
      messageIndex: i,
      timestamp: new Date(params.startTime.getTime() + (i + 1) * 60_000),
      startTime: new Date(params.startTime.getTime() + i * 60_000),
      intensity: lap.intensity,
      totalTimerTime: lap.totalTimerTime,
      totalElapsedTime: lap.totalTimerTime,
      totalDistance: lap.totalDistance,
      avgHeartRate: lap.avgHeartRate,
    };
    encoder.onMesg(Profile.MesgNum.LAP, lapMesg);
  }

  const session: SessionMesg = {
    timestamp: new Date(params.startTime.getTime() + params.totalTimerTime * 1000),
    startTime: params.startTime,
    sport: params.sport ?? 'running',
    subSport: 'generic',
    totalTimerTime: params.totalTimerTime,
    totalElapsedTime: params.totalTimerTime + 15,
    totalDistance: params.totalDistance,
    avgHeartRate: params.avgHeartRate,
    maxHeartRate: params.maxHeartRate,
    totalAscent: params.totalAscent,
    totalCalories: params.totalCalories,
    avgCadence: params.avgCadence,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, session);

  return encoder.close();
}

describe('decodeGarminRunFit', () => {
  it('decodes multi-lap interval running .FIT files with doubled cadence and active rep splits', () => {
    const fitBytes = buildSyntheticRunFit({
      startTime: new Date('2026-12-28T20:00:00Z'), // 3:00 PM EST
      totalTimerTime: 2100, // 35.0 min
      totalDistance: 8046.72, // 5.00 mi
      avgHeartRate: 162,
      maxHeartRate: 184,
      totalAscent: 42,
      totalCalories: 540,
      avgCadence: 89, // 178 spm doubled
      laps: [
        { intensity: 'warmup', totalTimerTime: 600, totalDistance: 1609.34, avgHeartRate: 142 },
        { intensity: 'active', totalTimerTime: 235, totalDistance: 1000, avgHeartRate: 176 },
        { intensity: 'recovery', totalTimerTime: 90, totalDistance: 200, avgHeartRate: 150 },
        { intensity: 'active', totalTimerTime: 232, totalDistance: 1000, avgHeartRate: 180 },
        { intensity: 'cooldown', totalTimerTime: 600, totalDistance: 1609.34, avgHeartRate: 148 },
      ],
    });

    const decoded = decodeGarminRunFit(fitBytes, {
      timeZone: 'America/Indiana/Indianapolis',
    });

    expect(decoded).not.toBeNull();
    expect(decoded!.isRunning).toBe(true);
    expect(decoded!.localDate).toBe('2026-12-28');
    expect(decoded!.durationSec).toBe(2100);
    expect(decoded!.actualMinutes).toBe(35);
    expect(decoded!.actualMiles).toBe(5);
    expect(decoded!.avgHr).toBe(162);
    expect(decoded!.maxHr).toBe(184);
    expect(decoded!.elevationGainMeters).toBe(42);
    expect(decoded!.calories).toBe(540);
    expect(decoded!.cadenceSpm).toBe(178);
    expect(decoded!.laps).toHaveLength(5);
    expect(decoded!.formattedSplitsHit).toBe('3:55, 3:52');
  });

  it('formats easy single-lap runs cleanly without bogus splits', () => {
    const fitBytes = buildSyntheticRunFit({
      startTime: new Date('2026-12-29T13:00:00Z'), // 8:00 AM EST
      totalTimerTime: 1800,
      totalDistance: 6437.38, // 4.00 mi
      avgHeartRate: 144,
      laps: [
        { intensity: 'active', totalTimerTime: 1800, totalDistance: 6437.38, avgHeartRate: 144 },
      ],
    });

    const decoded = decodeGarminRunFit(fitBytes, {
      timeZone: 'America/Indiana/Indianapolis',
    });

    expect(decoded).not.toBeNull();
    expect(decoded!.actualMiles).toBe(4);
    expect(decoded!.actualMinutes).toBe(30);
    expect(decoded!.formattedSplitsHit).toBe('');
  });

  it('formats multi-mile steady runs using mile pace splits', () => {
    const fitBytes = buildSyntheticRunFit({
      startTime: new Date('2026-12-29T14:00:00Z'),
      totalTimerTime: 1380,
      totalDistance: 4828.03,
      laps: [
        { intensity: 'active', totalTimerTime: 465, totalDistance: 1609.34 },
        { intensity: 'active', totalTimerTime: 460, totalDistance: 1609.34 },
        { intensity: 'active', totalTimerTime: 455, totalDistance: 1609.34 },
      ],
    });

    const decoded = decodeGarminRunFit(fitBytes);
    expect(decoded).not.toBeNull();
    expect(decoded!.formattedSplitsHit).toBe('7:45/mi, 7:40/mi, 7:35/mi');
  });

  it('returns null for workout-only .FIT files and invalid bytes', () => {
    const workoutFit = buildSyntheticRunFit({
      fileType: 'workout',
      startTime: new Date('2026-12-29T13:00:00Z'),
      totalTimerTime: 0,
      totalDistance: 0,
    });
    expect(decodeGarminRunFit(workoutFit)).toBeNull();
    expect(decodeGarminRunFit(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(decodeGarminRunFit(new Uint8Array(64))).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import type { RaceResult } from '../types/domain';
import {
  buildSprintPaceMatrix,
  computeFlyZoneMetrics,
  computeSprintTargetTime,
  computeWorkoutSprintSplitBanner,
  estimatePrSecondsForDistance,
  estimatePrescribedSprintMeters,
  extractAthleteSprintPrs,
  isVdotEligibleDistance,
} from './sprintPaces';

function makeResult(overrides: Partial<RaceResult>): RaceResult {
  return {
    id: `R-${Math.random().toString(36).slice(2)}`,
    raceDate: '2027-04-10',
    seasonId: 'S1',
    meetName: 'City Invite',
    distance: '100m',
    athleteId: 'ATH-1',
    formattedTime: '11.40',
    timeSeconds: 11.4,
    calculatedVdot: null,
    teamPlace: 1,
    isPr: true,
    isSb: true,
    countForVdot: false,
    notes: '',
    ...overrides,
  };
}

describe('sprintPaces & Sprint Volume engine', () => {
  it('distinguishes distance VDOT events from sprint/hurdle events', () => {
    expect(isVdotEligibleDistance('5K')).toBe(true);
    expect(isVdotEligibleDistance('3200m')).toBe(true);
    expect(isVdotEligibleDistance('1600m')).toBe(true);
    expect(isVdotEligibleDistance('1 Mile')).toBe(true);
    expect(isVdotEligibleDistance('800m')).toBe(true);
    expect(isVdotEligibleDistance('Half Marathon')).toBe(true);

    expect(isVdotEligibleDistance('60m')).toBe(false);
    expect(isVdotEligibleDistance('100m')).toBe(false);
    expect(isVdotEligibleDistance('200m')).toBe(false);
    expect(isVdotEligibleDistance('400m')).toBe(false);
    expect(isVdotEligibleDistance('100H')).toBe(false);
    expect(isVdotEligibleDistance('110H')).toBe(false);
    expect(isVdotEligibleDistance('300H')).toBe(false);
    expect(isVdotEligibleDistance('4x100m')).toBe(false);
    expect(isVdotEligibleDistance('4x400m')).toBe(false);
  });

  it('extracts fastest sprint/hurdle PRs and builds % PR target matrices', () => {
    const results: RaceResult[] = [
      makeResult({ distance: '100m', timeSeconds: 11.65, formattedTime: '11.65' }),
      makeResult({ distance: '100m', timeSeconds: 11.3, formattedTime: '11.30' }),
      makeResult({ distance: '200m', timeSeconds: 23.1, formattedTime: '23.10' }),
      makeResult({ distance: '110H', timeSeconds: 15.1, formattedTime: '15.10' }),
    ];

    const prs = extractAthleteSprintPrs(results, 'ATH-1');
    expect(prs.pr100?.timeSeconds).toBe(11.3);
    expect(prs.pr200?.timeSeconds).toBe(23.1);
    expect(prs.prShortHurdles?.timeSeconds).toBe(15.1);
    expect(prs.primaryPr?.distance).toBe('100m');

    const est150 = estimatePrSecondsForDistance(150, {
      pr100Sec: 11.3,
      pr200Sec: 23.1,
    });
    expect(est150?.prSeconds).toBeCloseTo(17.13, 1);

    // 95% effort of 10.00s = 10.53s
    expect(computeSprintTargetTime(10.0, 95)).toBeCloseTo(10.53, 2);

    const matrix = buildSprintPaceMatrix({ pr100Sec: 11.3, pr200Sec: 23.1 });
    expect(matrix).toHaveLength(6);
    const row100 = matrix.find((r) => r.distanceM === 100)!;
    expect(row100.prSec).toBe(11.3);
    expect(row100.targets[95]).toBeCloseTo(11.89, 2);
  });

  it('computes Fly-zone splits, top speed mph/m/s, and workout target banners', () => {
    const flyFromPr = computeFlyZoneMetrics({ pr100Sec: 11.3 });
    expect(flyFromPr).not.toBeNull();
    expect(flyFromPr!.fly10Sec).toBeCloseTo(1.0, 2);
    expect(flyFromPr!.topSpeedMps).toBeCloseTo(10.0, 1);
    expect(flyFromPr!.topSpeedMph).toBeCloseTo(22.4, 1);
    expect(flyFromPr!.isEstimated).toBe(true);

    const flyCustom = computeFlyZoneMetrics({ pr100Sec: 11.3, customFly10Sec: 0.98 });
    expect(flyCustom!.isEstimated).toBe(false);
    expect(flyCustom!.fly10Sec).toBe(0.98);

    const prs = extractAthleteSprintPrs(
      [makeResult({ distance: '200m', timeSeconds: 22.8, formattedTime: '22.80' })],
      'ATH-1'
    );
    const banner = computeWorkoutSprintSplitBanner(
      {
        title: '4 x 150m @ 95%',
        details: '',
        structured: { reps: 4, workAmount: 150, workUnit: 'm', intensityPct: 95 },
      },
      prs
    );
    expect(banner?.label).toBe('150m @ 95% PR Target');
    expect(banner?.targetDisplay).toMatch(/s$/);
  });

  it('calculates prescribed sprint total meters and >=90% high-intensity meters while ignoring Distance runs', () => {
    const accel = estimatePrescribedSprintMeters(
      {
        title: '2 x 3 x 30m @ 98%',
        details: '',
        workoutCategory: 'Block Starts / Accel',
        structured: { sets: 2, reps: 3, workAmount: 30, workUnit: 'm', intensityPct: 98 },
      },
      'Block Starts / Accel'
    );
    expect(accel).toEqual({ totalMeters: 180, highIntensityMeters: 180 });

    const extTempo = estimatePrescribedSprintMeters(
      {
        title: '6 x 200m @ 75%',
        details: '',
        workoutCategory: 'Extensive Tempo',
        structured: { sets: 1, reps: 6, workAmount: 200, workUnit: 'm', intensityPct: 75 },
      },
      'Extensive Tempo'
    );
    expect(extTempo).toEqual({ totalMeters: 1200, highIntensityMeters: 0 });

    const hurdles = estimatePrescribedSprintMeters(
      {
        title: '4 x 5H @ 33" (3-step)',
        details: '',
        workoutCategory: 'Hurdle Rhythm',
        structured: { reps: 4, hurdleCount: 5 },
      },
      'Hurdle Rhythm'
    );
    expect(hurdles).toEqual({ totalMeters: 200, highIntensityMeters: 200 });

    const distanceEasy = estimatePrescribedSprintMeters(
      {
        title: '40 min Easy Run',
        details: '',
        structured: { minutes: 40 },
      },
      'Easy / Base Run'
    );
    expect(distanceEasy).toEqual({ totalMeters: 0, highIntensityMeters: 0 });
  });
});

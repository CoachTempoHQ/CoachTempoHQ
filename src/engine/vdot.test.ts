import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import {
  applyAthletePaceOverrides,
  computeCustomSplit,
  computeWorkoutSplitText,
  countActivePaceOverrides,
  defaultPaceZoneForCategory,
  deriveRoadRaceTimesAndPaces,
  formatSeconds,
  getVdotEntry,
  hasActivePaceOverrides,
  isZoneOverridden,
  parseTimeToSeconds,
  resolveAthleteVdot,
  sanitizeAthletePaceOverrides,
} from './vdot';
import type { Athlete, RaceResult } from '../types/domain';

const TEST_ATHLETE: Athlete = {
  id: 'ATH-TEST-1',
  firstName: 'Jordan',
  lastName: 'Runner',
  displayName: 'Jordan Runner',
  aliases: ['Jord'],
  gradYear: 2028,
  gender: 'F',
  trainingGroup: 'Blue',
  postseasonGroup: 'Varsity',
  manualVdot: null,
  isActive: true,
};

describe('VDOT engine', () => {
  it('parses mixed race time strings including Sheets mm:ss:00 quirks', () => {
    expect(parseTimeToSeconds('19:56.4')).toBeCloseTo(1196.4, 2);
    expect(parseTimeToSeconds('0:20:13')).toBe(1213);
    expect(parseTimeToSeconds('24:08:00')).toBe(1448);
    expect(parseTimeToSeconds('4:45')).toBe(285);
    expect(formatSeconds(462)).toBe('7:42');
    expect(formatSeconds(63.8, true)).toBe('1:03.8');
  });

  it('clamps VDOT lookup cleanly between 30 and 70', () => {
    expect(getVdotEntry(12, VDOT_TABLE).vdot).toBe(30);
    expect(getVdotEntry(88, VDOT_TABLE).vdot).toBe(70);
    expect(getVdotEntry(52, VDOT_TABLE).pace5kMileSec).toBe(371);
  });

  it('uses Most Recent eligible race by default, skipping countForVdot=false muddy courses', () => {
    const results: RaceResult[] = [
      {
        id: 'R1',
        raceDate: '2026-09-10',
        seasonId: 'S1',
        meetName: 'Fast Dual',
        distance: '5K',
        athleteId: 'ATH-TEST-1',
        formattedTime: '19:17',
        timeSeconds: 1157,
        calculatedVdot: 52,
        teamPlace: 1,
        isPr: true,
        isSb: true,
        countForVdot: true,
        notes: '',
      },
      {
        id: 'R2',
        raceDate: '2026-09-20',
        seasonId: 'S1',
        meetName: 'Muddy Invite',
        distance: '5K',
        athleteId: 'ATH-TEST-1',
        formattedTime: '20:39',
        timeSeconds: 1239,
        calculatedVdot: 48,
        teamPlace: 2,
        isPr: false,
        isSb: false,
        countForVdot: false,
        notes: '',
      },
    ];

    const resolved = resolveAthleteVdot(TEST_ATHLETE, results, 'S1');
    expect(resolved.activeVdot).toBe(52);
    expect(resolved.sourceLabel).toContain('Fast Dual');

    const preview = resolveAthleteVdot(TEST_ATHLETE, results, 'S1', {
      mode: 'custom',
      customVdot: 55,
    });
    expect(preview.effectiveVdot).toBe(55);

    const coachOverrideAthlete: Athlete = { ...TEST_ATHLETE, manualVdot: 56 };
    const overridden = resolveAthleteVdot(coachOverrideAthlete, results, 'S1');
    expect(overridden.activeVdot).toBe(56);
    expect(overridden.sourceLabel).toBe('Coach Override');
  });

  it('never falls through to Easy/Long pace when primaryPaceZone is 5K_1K on Race / Meet days (Version 41 guard)', () => {
    const entry = getVdotEntry(52, VDOT_TABLE);
    const raceSplit = computeWorkoutSplitText(
      { workoutCategory: 'Race / Meet', primaryPaceZone: '5K_1K', repDistanceM: 1000 },
      entry
    );
    expect(raceSplit.zoneLabel).toContain('5K / RACE PACE (1K)');
    expect(raceSplit.paceDisplay).toContain('3:51');
    expect(raceSplit.paceDisplay).not.toContain('7:42');
    expect(defaultPaceZoneForCategory('Race / Meet')).toBe('5K_1K');
  });

  it('computes accurate custom splits for track distances', () => {
    const entry = getVdotEntry(70, VDOT_TABLE); // 1600m race = 4:15 (255s)
    const split400 = computeCustomSplit(400, '1600m', entry);
    expect(split400.splitSeconds).toBeCloseTo(63.75, 2);
    expect(split400.splitDisplay).toBe('1:03.8');
  });

  it('sanitizes and counts per-athlete coach pace overrides accurately', () => {
    expect(sanitizeAthletePaceOverrides(null)).toBeNull();
    expect(sanitizeAthletePaceOverrides({ note: 'Note only, no paces' })).toBeNull();
    expect(sanitizeAthletePaceOverrides({ easyLowSec: 9999, tempo30Sec: 60 })).toBeNull();

    // Auto-swaps inverted Easy range and strips out-of-range fields
    const sanitized = sanitizeAthletePaceOverrides({
      easyLowSec: 540,
      easyHighSec: 480,
      tempo30Sec: 410.4,
      pace5kMileSec: 120, // out of range (< 180)
      note: '  Recovery build week  ',
    });
    expect(sanitized).toEqual({
      easyLowSec: 480,
      easyHighSec: 540,
      tempo30Sec: 410,
      note: 'Recovery build week',
    });
    expect(countActivePaceOverrides(sanitized)).toBe(2); // Easy (low+high) counts as 1 + Tempo30 = 2
    expect(hasActivePaceOverrides(sanitized)).toBe(true);
    expect(isZoneOverridden('Easy', sanitized)).toBe(true);
    expect(isZoneOverridden('Tempo_30', sanitized)).toBe(true);
    expect(isZoneOverridden('Tempo_Low', sanitized)).toBe(false);
  });

  it('applies per-athlete overrides cleanly without mutating unrelated VDOT zones', () => {
    const base52 = getVdotEntry(52, VDOT_TABLE);
    expect(applyAthletePaceOverrides(base52, null)).toBe(base52);

    // Partial Easy Low-only override faster/slower clamp keeps easyLowSec <= easyHighSec
    const slowEasyLow = applyAthletePaceOverrides(base52, { easyLowSec: 600 });
    expect(slowEasyLow.easyLowSec).toBe(600);
    expect(slowEasyLow.easyHighSec).toBe(600);
    expect(isZoneOverridden('Easy', slowEasyLow)).toBe(true);
    expect(isZoneOverridden('Tempo_30', slowEasyLow)).toBe(false);

    // Multi-zone override: 5K, 1600m, Marathon
    const overridden = applyAthletePaceOverrides(base52, {
      tempo30Sec: 400,
      pace5kMileSec: 360, // 6:00/mi -> 3:44/1K
      pace1600mSec: 310, // ~308s 1600m
      marathonMileSec: 430,
    });
    expect(overridden.tempo30Sec).toBe(400);
    expect(overridden.pace5kMileSec).toBe(360);
    expect(overridden.pace5k1kSec).toBe(Math.round(360 / 1.609344));
    expect(overridden.race5kSec).toBe(base52.race5kSec); // non-overridden road basis stays intact
    expect(overridden.pace1600mSec).toBe(310);
    expect(overridden.race1600mSec).toBe(Math.round(310 * (1600 / 1609.344)));

    const road = deriveRoadRaceTimesAndPaces(overridden);
    const baseRoad = deriveRoadRaceTimesAndPaces(base52);
    expect(road.paceMarathonMileSec).toBe(430);
    expect(road.paceHalfMileSec).toBe(baseRoad.paceHalfMileSec); // non-overridden half unchanged

    const maraBanner = computeWorkoutSplitText(
      { workoutCategory: 'Long Run', primaryPaceZone: 'Marathon', repDistanceM: null },
      overridden
    );
    expect(maraBanner.isCoachOverride).toBe(true);
    expect(maraBanner.zoneLabel).toContain('CUSTOM');
    expect(maraBanner.paceDisplay).toContain('7:10 /mi');

    const easyBanner = computeWorkoutSplitText(
      { workoutCategory: 'Easy / Base Run', primaryPaceZone: 'Easy', repDistanceM: null },
      overridden
    );
    expect(easyBanner.isCoachOverride).toBe(false);

    const customHalfSplit = computeCustomSplit(1609.344, 'Marathon', overridden);
    expect(customHalfSplit.splitSeconds).toBeCloseTo(430, 1);
  });
});

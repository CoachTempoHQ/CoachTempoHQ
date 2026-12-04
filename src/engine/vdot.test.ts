import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import {
  computeCustomSplit,
  computeWorkoutSplitText,
  defaultPaceZoneForCategory,
  formatSeconds,
  getVdotEntry,
  parseTimeToSeconds,
  resolveAthleteVdot,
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
});

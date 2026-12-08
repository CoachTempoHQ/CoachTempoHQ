import { describe, expect, it } from 'vitest';
import {
  aggregateTeamBodyPartSoreness,
  buildConsistencyHeatmap,
  buildVdotProgression,
  buildWeeklyMileageSeries,
  computeCourseAndDistancePrs,
  computeMileageClub,
  computeSprintVolumeStats,
} from './progress';
import type { RaceResult, WorkoutLog } from '../types/domain';

function makeLog(overrides: Partial<WorkoutLog>): WorkoutLog {
  return {
    id: `log-${Math.random().toString(36).slice(2)}`,
    logDate: '2026-12-03',
    seasonId: 'S1',
    workoutId: null,
    athleteId: 'ATH-1',
    trainingGroup: 'Blue',
    completionStatus: 'Completed',
    actualMinutes: 35,
    actualMiles: 5,
    rpe: 5,
    feelRating: 4,
    splitsHit: '',
    routinesCompleted: [],
    injuryFlag: 'None',
    injuryBodyParts: [],
    injuryAcknowledgedAt: null,
    injuryAcknowledgedBy: null,
    notes: '',
    source: 'manual',
    externalActivityId: null,
    checkInPending: false,
    updatedAt: '2026-12-03T18:00:00Z',
    ...overrides,
  };
}

describe('Progress analytics engine', () => {
  it('builds a 12-week consistency heatmap and computes streaks', () => {
    const logs: WorkoutLog[] = [
      makeLog({ logDate: '2026-11-23', actualMiles: 4 }),
      makeLog({ logDate: '2026-11-25', actualMiles: 6 }),
      makeLog({ logDate: '2026-12-01', actualMiles: 5 }),
      makeLog({ logDate: '2026-12-03', actualMiles: 7 }),
    ];

    const stats = buildConsistencyHeatmap(logs, 'ATH-1', '2026-12-04', 12);
    expect(stats.weeks).toHaveLength(12);
    expect(stats.weeks[0]).toHaveLength(7);
    expect(stats.totalLoggedSessions).toBe(4);
    expect(stats.currentWeeklyStreak).toBe(2);
    expect(stats.longestWeeklyStreak).toBe(2);
  });

  it('aggregates weekly mileage and Mileage Club thresholds', () => {
    const logs: WorkoutLog[] = [
      makeLog({ seasonId: 'S1', logDate: '2026-12-01', actualMiles: 60 }),
      makeLog({ seasonId: 'S1', logDate: '2026-12-02', actualMiles: 55 }),
      makeLog({ seasonId: 'S0', logDate: '2025-10-01', actualMiles: 40 }),
    ];

    const series = buildWeeklyMileageSeries(logs, 'ATH-1', '2026-12-04', 4);
    expect(series).toHaveLength(4);
    expect(series[series.length - 1].miles).toBe(115);

    const club = computeMileageClub(logs, 'ATH-1', 'S1');
    expect(club.seasonMiles).toBe(115);
    expect(club.careerMiles).toBe(155);
    expect(club.currentBadge).toBe('100 Mile Club');
    expect(club.nextMilestone).toBe(200);
  });

  it('computes distance PRs and VDOT curve retaining excluded flags', () => {
    const results: RaceResult[] = [
      {
        id: 'R1',
        raceDate: '2026-09-12',
        seasonId: 'S1',
        meetName: 'Invite A',
        distance: '5K',
        athleteId: 'ATH-1',
        formattedTime: '20:18',
        timeSeconds: 1218,
        calculatedVdot: 49,
        teamPlace: 4,
        isPr: false,
        isSb: false,
        countForVdot: true,
        notes: '',
      },
      {
        id: 'R2',
        raceDate: '2026-10-03',
        seasonId: 'S1',
        meetName: 'Muddy Invite',
        distance: '5K',
        athleteId: 'ATH-1',
        formattedTime: '20:50',
        timeSeconds: 1250,
        calculatedVdot: 47,
        teamPlace: 3,
        isPr: false,
        isSb: false,
        countForVdot: false,
        notes: '',
      },
      {
        id: 'R3',
        raceDate: '2026-10-17',
        seasonId: 'S1',
        meetName: 'Regional',
        distance: '5K',
        athleteId: 'ATH-1',
        formattedTime: '19:17',
        timeSeconds: 1157,
        calculatedVdot: 52,
        teamPlace: 1,
        isPr: true,
        isSb: true,
        countForVdot: true,
        notes: '',
      },
    ];

    const curve = buildVdotProgression(results, 'ATH-1');
    expect(curve).toHaveLength(3);
    expect(curve[1].countForVdot).toBe(false);

    const prs = computeCourseAndDistancePrs(results, 'ATH-1');
    expect(prs[0].bestTime).toBe('19:17');
    expect(prs[0].vdot).toBe(52);
  });

  it('aggregates recent and unacknowledged team body-part soreness counts', () => {
    const logs: WorkoutLog[] = [
      makeLog({
        logDate: '2026-12-03',
        injuryFlag: 'Tightness',
        injuryBodyParts: ['Shin', 'Calf'],
      }),
      makeLog({
        athleteId: 'ATH-2',
        logDate: '2026-11-01',
        injuryFlag: 'Pain - Need Trainer',
        injuryBodyParts: ['Shin'],
        injuryAcknowledgedAt: null, // Still unacknowledged, must be counted!
      }),
      makeLog({
        athleteId: 'ATH-3',
        logDate: '2026-10-01',
        injuryFlag: 'Tightness',
        injuryBodyParts: ['Knee'],
        injuryAcknowledgedAt: '2026-10-02T10:00:00Z', // Old & acknowledged, ignored
      }),
    ];

    const counts = aggregateTeamBodyPartSoreness(logs, '2026-12-04', 14);
    expect(counts.Shin).toBe(2);
    expect(counts.Calf).toBe(1);
    expect(counts.Knee).toBeUndefined();
  });

  it('aggregates weekly and season sprint total meters and >=90% high-intensity meters', () => {
    const logs: WorkoutLog[] = [
      makeLog({
        seasonId: 'S1',
        logDate: '2026-12-01',
        actualMiles: null,
        actualMeters: 800,
        highIntensityMeters: 300,
      }),
      makeLog({
        seasonId: 'S1',
        logDate: '2026-12-03',
        actualMiles: null,
        actualMeters: 400,
        highIntensityMeters: 400,
      }),
      makeLog({
        seasonId: 'S0',
        logDate: '2026-04-10',
        actualMiles: null,
        actualMeters: 500,
        highIntensityMeters: 500,
      }),
    ];

    const series = buildWeeklyMileageSeries(logs, 'ATH-1', '2026-12-04', 4);
    expect(series[series.length - 1].meters).toBe(1200);
    expect(series[series.length - 1].highIntensityMeters).toBe(700);

    const sprintStats = computeSprintVolumeStats(logs, 'ATH-1', 'S1');
    expect(sprintStats.seasonMeters).toBe(1200);
    expect(sprintStats.seasonHighIntensityMeters).toBe(700);
    expect(sprintStats.careerMeters).toBe(1700);
    expect(sprintStats.highIntensityPct).toBe(58);
  });

  it('normalizes hurdle variants (100mH/110mH/300mH/400mH vs H) into unified distance PRs', () => {
    const results: RaceResult[] = [
      {
        id: 'HR-1',
        raceDate: '2026-04-02',
        seasonId: 'S1',
        meetName: 'Dual Meet',
        distance: '110mH',
        athleteId: 'ATH-1',
        formattedTime: '15.42',
        timeSeconds: 15.42,
        calculatedVdot: null,
        teamPlace: 1,
        isPr: true,
        isSb: true,
        countForVdot: false,
        notes: '',
      },
      {
        id: 'HR-2',
        raceDate: '2026-04-16',
        seasonId: 'S1',
        meetName: 'City Meet',
        distance: '110H',
        athleteId: 'ATH-1',
        formattedTime: '15.10',
        timeSeconds: 15.1,
        calculatedVdot: null,
        teamPlace: 1,
        isPr: true,
        isSb: true,
        countForVdot: false,
        notes: '',
      },
      {
        id: 'HR-3',
        raceDate: '2026-04-16',
        seasonId: 'S1',
        meetName: 'City Meet',
        distance: '300mH',
        athleteId: 'ATH-1',
        formattedTime: '40.85',
        timeSeconds: 40.85,
        calculatedVdot: null,
        teamPlace: 2,
        isPr: true,
        isSb: true,
        countForVdot: false,
        notes: '',
      },
    ];

    const prs = computeCourseAndDistancePrs(results, 'ATH-1');
    const hurdle110 = prs.find((p) => p.distance === '110H');
    const hurdle300 = prs.find((p) => p.distance === '300H');
    expect(hurdle110?.bestTime).toBe('15.10');
    expect(hurdle110?.meetName).toBe('City Meet');
    expect(hurdle300?.bestTime).toBe('40.85');
    expect(prs.filter((p) => p.distance.includes('110'))).toHaveLength(1);
  });
});

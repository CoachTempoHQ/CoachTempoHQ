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
});

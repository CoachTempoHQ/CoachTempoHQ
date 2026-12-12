import { describe, expect, it } from 'vitest';
import type { AdminProgramSummary } from '../types/domain';
import {
  computePlatformAdminStats,
  filterAdminPrograms,
  formatRelativeTimestamp,
  isProtectedProgram,
} from './admin';
import { hydrateAdminPreviewDataset } from './sync';

const SAMPLE_PROGRAMS: AdminProgramSummary[] = [
  {
    programId: 'cathedral',
    teamName: 'Cathedral Distance Hub',
    teamSubtitle: 'Irish Cross Country & Distance Track',
    coachingMode: 'high_school',
    coachCount: 3,
    athleteCount: 45,
    userCount: 38,
    workoutCount: 120,
    isSuspended: false,
    updatedAt: '2026-12-07T10:00:00Z',
  },
  {
    programId: 'PRG-MARSHALL',
    teamName: 'TM Distance',
    teamSubtitle: 'Private Distance Coaching',
    coachingMode: 'adult',
    coachCount: 1,
    athleteCount: 6,
    userCount: 5,
    workoutCount: 18,
    isSuspended: false,
    updatedAt: '2026-12-07T11:30:00Z',
  },
  {
    programId: 'PRG-PAUSED',
    teamName: 'Summit Trial Club',
    teamSubtitle: 'Expired trial',
    coachingMode: 'adult',
    coachCount: 1,
    athleteCount: 2,
    userCount: 3,
    workoutCount: 4,
    isSuspended: true,
    suspendedReason: 'Trial ended',
    updatedAt: '2026-12-05T15:00:00Z',
  },
];

describe('Super-admin tenant monitor helpers', () => {
  it('protects the primary cathedral workspace and active admin workspace', () => {
    expect(isProtectedProgram('cathedral')).toBe(true);
    expect(isProtectedProgram('PRG-CUSTOM', 'PRG-CUSTOM')).toBe(true);
    expect(isProtectedProgram('PRG-MARSHALL', 'cathedral')).toBe(false);
  });

  it('filters programs by search query, status, and coaching mode', () => {
    expect(filterAdminPrograms(SAMPLE_PROGRAMS, {})).toHaveLength(3);
    expect(
      filterAdminPrograms(SAMPLE_PROGRAMS, { statusFilter: 'suspended' }).map((p) => p.programId)
    ).toEqual(['PRG-PAUSED']);
    expect(
      filterAdminPrograms(SAMPLE_PROGRAMS, {
        statusFilter: 'active',
        modeFilter: 'adult',
      }).map((p) => p.programId)
    ).toEqual(['PRG-MARSHALL']);
    expect(
      filterAdminPrograms(SAMPLE_PROGRAMS, { search: 'marshall' }).map((p) => p.programId)
    ).toEqual(['PRG-MARSHALL']);
  });

  it('aggregates platform-wide KPI totals accurately', () => {
    const stats = computePlatformAdminStats(SAMPLE_PROGRAMS);
    expect(stats).toEqual({
      totalPrograms: 3,
      activePrograms: 2,
      suspendedPrograms: 1,
      totalCoaches: 5,
      totalAthletes: 53,
      totalUsers: 46,
      totalWorkouts: 142,
    });
  });

  it('formats timestamps and handles missing values gracefully', () => {
    expect(formatRelativeTimestamp(null)).toBe('Never');
    expect(formatRelativeTimestamp('not-a-date')).toBe('Never');
    const formatted = formatRelativeTimestamp('2026-12-07T15:30:00Z');
    expect(formatted).toContain('2026');
    expect(formatted).toContain('Dec');
  });

  it('hydrates an admin live tenant preview payload with teamSettings, contacts, and billing', () => {
    const { dataset, teamSettings } = hydrateAdminPreviewDataset(
      {
        teamSettings: {
          program_id: 'PRG-COLLEGE',
          coaching_mode: 'high_school',
          team_level: 'collegiate',
          team_name: 'Midwest State XC',
          team_subtitle: 'D1 Track & Cross Country',
          primary_color: '#1E3A8A',
          accent_color: '#F59E0B',
        },
        seasons: [
          {
            id: 'SEA-1',
            program_id: 'PRG-COLLEGE',
            name: '2027 XC',
            sport: 'XC',
            start_date: '2027-08-15',
            end_date: '2027-11-22',
            is_active: true,
          },
        ],
        athletes: [
          {
            id: 'ATH-1',
            program_id: 'PRG-COLLEGE',
            first_name: 'Sam',
            last_name: 'Miller',
            display_name: 'Sam Miller',
            gender: 'M',
            training_group: 'Blue',
            manual_vdot: 68,
            is_active: true,
          },
        ],
        athleteContacts: [{ athlete_id: 'ATH-1', email: 'smiller@midwest.edu' }],
        workouts: [
          {
            id: 'W-1',
            program_id: 'PRG-COLLEGE',
            workout_date: '2027-09-01',
            season_id: 'SEA-1',
            week_num: 3,
            workout_category: 'Tempo',
            primary_pace_zone: 'Tempo_30',
            group_prescriptions: { Blue: { title: '8K Tempo', details: '6 mi progression' } },
          },
        ],
        subscription: {
          program_id: 'PRG-COLLEGE',
          plan_tier: 'hs_program',
          billing_interval: 'annual',
          billing_status: 'active',
        },
      },
      'PRG-COLLEGE'
    );

    expect(teamSettings.programId).toBe('PRG-COLLEGE');
    expect(teamSettings.teamLevel).toBe('collegiate');
    expect(teamSettings.teamName).toBe('Midwest State XC');
    expect(dataset.athletes).toHaveLength(1);
    expect(dataset.athletes[0].email).toBe('smiller@midwest.edu');
    expect(dataset.workouts).toHaveLength(1);
    expect(dataset.subscription?.planTier).toBe('hs_program');
  });
});

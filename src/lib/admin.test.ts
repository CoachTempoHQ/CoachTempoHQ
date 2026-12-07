import { describe, expect, it } from 'vitest';
import type { AdminProgramSummary } from '../types/domain';
import {
  computePlatformAdminStats,
  filterAdminPrograms,
  formatRelativeTimestamp,
  isProtectedProgram,
} from './admin';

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
});

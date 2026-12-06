import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import {
  computeGroupCounts,
  defaultSortDirForKey,
  filterAndSortRosterRows,
  groupRosterRowsByColor,
  type RosterRow,
} from './roster';
import { resolveAthleteVdot } from './vdot';
import type { Athlete } from '../types/domain';

function makeAthlete(
  id: string,
  firstName: string,
  lastName: string,
  trainingGroup: Athlete['trainingGroup'],
  overrides: Partial<Athlete> = {}
): Athlete {
  return {
    id,
    firstName,
    lastName,
    displayName: `${firstName} ${lastName}`,
    aliases: [],
    gradYear: 2027,
    gender: 'M',
    trainingGroup,
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
    ...overrides,
  };
}

const SAMPLE_ATHLETES: Athlete[] = [
  makeAthlete('A1', 'Zoe', 'Zimmerman', 'Orange', { gender: 'F', manualVdot: null }),
  makeAthlete('A2', 'Liam', 'Adams', 'Blue', {
    gender: 'M',
    postseasonGroup: 'Varsity',
    manualVdot: 58,
  }),
  makeAthlete('A3', 'Maya', 'Baker', 'Gold', {
    gender: 'F',
    postseasonGroup: 'JV',
    manualVdot: 49,
  }),
  makeAthlete('A4', 'Noah', 'Clark', 'Red', {
    gender: 'M',
    postseasonGroup: 'Varsity',
    manualVdot: 54,
  }),
  makeAthlete('A5', 'Emma', 'Davis', 'Green', {
    gender: 'F',
    isActive: false,
    manualVdot: 44,
  }),
  makeAthlete('A6', 'Ethan', 'Evans', 'Blue', {
    gender: 'M',
    postseasonGroup: 'JV',
    manualVdot: 52,
  }),
];

const SAMPLE_ROWS: RosterRow[] = SAMPLE_ATHLETES.map((athlete) => ({
  athlete,
  vdot: resolveAthleteVdot(athlete, [], 'S1', { mode: 'recent', customVdot: null }),
}));

describe('roster sort & slice engine', () => {
  it('sorts Group column in Cathedral hierarchy order (Blue -> Red -> Gold -> Green -> Orange)', () => {
    const sorted = filterAndSortRosterRows(
      SAMPLE_ROWS,
      {
        search: '',
        groupFilter: 'ALL',
        genderFilter: 'ALL',
        postseasonFilter: 'ALL',
        showInactive: true,
      },
      'group',
      'asc'
    );

    expect(sorted.map((r) => r.athlete.trainingGroup)).toEqual([
      'Blue',
      'Blue',
      'Red',
      'Gold',
      'Green',
      'Orange',
    ]);
    // Tie-break inside Blue places higher Active VDOT first
    expect(sorted[0].athlete.id).toBe('A2');
    expect(sorted[1].athlete.id).toBe('A6');
  });

  it('sorts numeric VDOT descending by default and keeps null manualVdot at bottom', () => {
    expect(defaultSortDirForKey('activeVdot')).toBe('desc');
    expect(defaultSortDirForKey('manualVdot')).toBe('desc');
    expect(defaultSortDirForKey('name')).toBe('asc');

    const byActive = filterAndSortRosterRows(
      SAMPLE_ROWS,
      {
        search: '',
        groupFilter: 'ALL',
        genderFilter: 'ALL',
        postseasonFilter: 'ALL',
        showInactive: false,
      },
      'activeVdot',
      'desc'
    );
    expect(byActive.map((r) => r.vdot.activeVdot)).toEqual([58, 54, 52, 49, 45]);

    const byManualAsc = filterAndSortRosterRows(
      SAMPLE_ROWS,
      {
        search: '',
        groupFilter: 'ALL',
        genderFilter: 'ALL',
        postseasonFilter: 'ALL',
        showInactive: false,
      },
      'manualVdot',
      'asc'
    );
    expect(byManualAsc[byManualAsc.length - 1].athlete.id).toBe('A1');
    expect(byManualAsc[0].athlete.manualVdot).toBe(49);
  });

  it('sorts Postseason tier cleanly (Varsity -> JV -> Unassigned)', () => {
    const byPost = filterAndSortRosterRows(
      SAMPLE_ROWS,
      {
        search: '',
        groupFilter: 'ALL',
        genderFilter: 'ALL',
        postseasonFilter: 'ALL',
        showInactive: false,
      },
      'postseason',
      'asc'
    );
    expect(byPost.map((r) => r.athlete.postseasonGroup)).toEqual([
      'Varsity',
      'Varsity',
      'JV',
      'JV',
      null,
    ]);
  });

  it('slices rows by Group, Gender, Postseason, and computes live group counts', () => {
    const counts = computeGroupCounts(SAMPLE_ROWS, {
      search: '',
      genderFilter: 'F',
      postseasonFilter: 'ALL',
      showInactive: false,
    });
    expect(counts).toEqual({
      ALL: 2,
      Blue: 0,
      Red: 0,
      Gold: 1,
      Green: 0,
      Orange: 1,
    });

    const blueVarsity = filterAndSortRosterRows(
      SAMPLE_ROWS,
      {
        search: '',
        groupFilter: 'Blue',
        genderFilter: 'ALL',
        postseasonFilter: 'Varsity',
        showInactive: false,
      },
      'name',
      'asc'
    );
    expect(blueVarsity).toHaveLength(1);
    expect(blueVarsity[0].athlete.id).toBe('A2');
  });

  it('groups sorted rows into color slices while preserving sort order inside each bucket', () => {
    const sorted = filterAndSortRosterRows(
      SAMPLE_ROWS,
      {
        search: '',
        groupFilter: 'ALL',
        genderFilter: 'ALL',
        postseasonFilter: 'ALL',
        showInactive: false,
      },
      'activeVdot',
      'asc'
    );

    const slices = groupRosterRowsByColor(sorted);
    expect(slices.map((s) => s.group)).toEqual(['Blue', 'Red', 'Gold', 'Orange']);
    expect(slices[0].rows.map((r) => r.athlete.id)).toEqual(['A6', 'A2']);
    expect(slices[0].avgVdot).toBe(55);
    expect(VDOT_TABLE.length).toBeGreaterThan(0);
  });

  it('orders and counts dynamically for custom/reordered band IDs while keeping unmapped groups visible', () => {
    const customGroupOrder = ['Orange', 'Purple', 'Blue'];
    const customRows: RosterRow[] = [
      ...SAMPLE_ROWS.slice(0, 2),
      {
        athlete: makeAthlete('A7', 'Owen', 'White', 'Purple', { manualVdot: 51 }),
        vdot: resolveAthleteVdot(
          makeAthlete('A7', 'Owen', 'White', 'Purple', { manualVdot: 51 }),
          [],
          'S1'
        ),
      },
    ];

    const counts = computeGroupCounts(
      customRows,
      { search: '', genderFilter: 'ALL', postseasonFilter: 'ALL', showInactive: false },
      customGroupOrder
    );
    expect(counts).toEqual({ ALL: 3, Orange: 1, Purple: 1, Blue: 1 });

    const sorted = filterAndSortRosterRows(
      customRows,
      {
        search: '',
        groupFilter: 'ALL',
        genderFilter: 'ALL',
        postseasonFilter: 'ALL',
        showInactive: false,
      },
      'group',
      'asc',
      customGroupOrder
    );
    expect(sorted.map((r) => r.athlete.trainingGroup)).toEqual(['Orange', 'Purple', 'Blue']);

    // If a band (e.g. Purple) is omitted from band order, athlete still appears in fallback slice
    const slicesWithoutPurple = groupRosterRowsByColor(sorted, ['Orange', 'Blue']);
    expect(slicesWithoutPurple.map((s) => s.group)).toEqual(['Orange', 'Blue', 'Purple']);
  });
});

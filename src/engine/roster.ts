import type { Athlete, PostseasonGroup, TrainingGroup } from '../types/domain';
import { TRAINING_GROUPS } from './schedule';
import type { ResolvedAthleteVdot } from './vdot';

export type RosterSortKey =
  | 'name'
  | 'group'
  | 'postseason'
  | 'manualVdot'
  | 'activeVdot'
  | 'status';

export type SortDir = 'asc' | 'desc';

export interface RosterRow {
  athlete: Athlete;
  vdot: ResolvedAthleteVdot;
}

export interface RosterFilterState {
  search: string;
  groupFilter: 'ALL' | TrainingGroup;
  genderFilter: 'ALL' | 'F' | 'M';
  postseasonFilter: 'ALL' | PostseasonGroup | 'NONE';
  showInactive: boolean;
}

const POSTSEASON_ORDER: Record<string, number> = {
  Varsity: 0,
  JV: 1,
  Alt: 2,
};

export function defaultSortDirForKey(key: RosterSortKey): SortDir {
  return key === 'activeVdot' || key === 'manualVdot' ? 'desc' : 'asc';
}

function compareByName(a: Athlete, b: Athlete): number {
  const lastCmp = a.lastName.localeCompare(b.lastName);
  if (lastCmp !== 0) return lastCmp;
  return a.firstName.localeCompare(b.firstName);
}

export function compareRosterRows(
  a: RosterRow,
  b: RosterRow,
  sortKey: RosterSortKey,
  sortDir: SortDir,
  groupIds: TrainingGroup[] = TRAINING_GROUPS
): number {
  const dir = sortDir === 'asc' ? 1 : -1;

  if (sortKey === 'manualVdot') {
    const aVal = a.athlete.manualVdot;
    const bVal = b.athlete.manualVdot;
    if (aVal == null && bVal == null) return compareByName(a.athlete, b.athlete);
    if (aVal == null) return 1; // Always push nulls to the bottom
    if (bVal == null) return -1;
    if (aVal !== bVal) return (aVal - bVal) * dir;
    return compareByName(a.athlete, b.athlete);
  }

  if (sortKey === 'activeVdot') {
    if (a.vdot.activeVdot !== b.vdot.activeVdot) {
      return (a.vdot.activeVdot - b.vdot.activeVdot) * dir;
    }
    return compareByName(a.athlete, b.athlete);
  }

  if (sortKey === 'group') {
    const aIdx = groupIds.indexOf(a.athlete.trainingGroup);
    const bIdx = groupIds.indexOf(b.athlete.trainingGroup);
    const normA = aIdx === -1 ? 99 : aIdx;
    const normB = bIdx === -1 ? 99 : bIdx;
    if (normA !== normB) return (normA - normB) * dir;
    if (a.vdot.activeVdot !== b.vdot.activeVdot) {
      return b.vdot.activeVdot - a.vdot.activeVdot;
    }
    return compareByName(a.athlete, b.athlete);
  }

  if (sortKey === 'postseason') {
    const aRank =
      a.athlete.postseasonGroup && a.athlete.postseasonGroup in POSTSEASON_ORDER
        ? POSTSEASON_ORDER[a.athlete.postseasonGroup]
        : 3;
    const bRank =
      b.athlete.postseasonGroup && b.athlete.postseasonGroup in POSTSEASON_ORDER
        ? POSTSEASON_ORDER[b.athlete.postseasonGroup]
        : 3;
    if (aRank === 3 && bRank !== 3 && sortDir === 'desc') return 1;
    if (bRank === 3 && aRank !== 3 && sortDir === 'desc') return -1;
    if (aRank !== bRank) return (aRank - bRank) * dir;
    if (a.vdot.activeVdot !== b.vdot.activeVdot) {
      return b.vdot.activeVdot - a.vdot.activeVdot;
    }
    return compareByName(a.athlete, b.athlete);
  }

  if (sortKey === 'status') {
    const aStat = a.athlete.isActive ? 0 : 1;
    const bStat = b.athlete.isActive ? 0 : 1;
    if (aStat !== bStat) return (aStat - bStat) * dir;
    return compareByName(a.athlete, b.athlete);
  }

  // 'name'
  return compareByName(a.athlete, b.athlete) * dir;
}

function matchesBaseFilters(
  row: RosterRow,
  filters: Omit<RosterFilterState, 'groupFilter'>
): boolean {
  const { athlete } = row;
  if (!filters.showInactive && !athlete.isActive) return false;

  if (filters.genderFilter !== 'ALL' && athlete.gender !== filters.genderFilter) {
    return false;
  }

  if (filters.postseasonFilter === 'NONE') {
    if (athlete.postseasonGroup !== null) return false;
  } else if (
    filters.postseasonFilter !== 'ALL' &&
    athlete.postseasonGroup !== filters.postseasonFilter
  ) {
    return false;
  }

  const q = filters.search.trim().toLowerCase();
  if (q) {
    const haystack = `${athlete.displayName} ${athlete.aliases.join(' ')}`.toLowerCase();
    if (!haystack.includes(q)) return false;
  }

  return true;
}

export function filterAndSortRosterRows(
  rows: RosterRow[],
  filters: RosterFilterState,
  sortKey: RosterSortKey,
  sortDir: SortDir,
  groupIds: TrainingGroup[] = TRAINING_GROUPS
): RosterRow[] {
  return rows
    .filter((row) => {
      if (!matchesBaseFilters(row, filters)) return false;
      if (filters.groupFilter !== 'ALL' && row.athlete.trainingGroup !== filters.groupFilter) {
        return false;
      }
      return true;
    })
    .sort((a, b) => compareRosterRows(a, b, sortKey, sortDir, groupIds));
}

export function computeGroupCounts(
  rows: RosterRow[],
  filters: Omit<RosterFilterState, 'groupFilter'>,
  groupIds: TrainingGroup[] = TRAINING_GROUPS
): Record<'ALL' | TrainingGroup, number> {
  const counts: Record<string, number> = { ALL: 0 };
  for (const g of groupIds) {
    counts[g] = 0;
  }

  for (const row of rows) {
    if (!matchesBaseFilters(row, filters)) continue;
    counts.ALL++;
    counts[row.athlete.trainingGroup] = (counts[row.athlete.trainingGroup] ?? 0) + 1;
  }

  return counts;
}

export function groupRosterRowsByColor(
  sortedRows: RosterRow[],
  groupIds: TrainingGroup[] = TRAINING_GROUPS
): { group: TrainingGroup; rows: RosterRow[]; avgVdot: number }[] {
  const buckets = new Map<TrainingGroup, RosterRow[]>();
  const orderedIds: TrainingGroup[] = [...groupIds];
  for (const g of groupIds) {
    buckets.set(g, []);
  }

  for (const row of sortedRows) {
    const grp = row.athlete.trainingGroup;
    let arr = buckets.get(grp);
    if (!arr) {
      arr = [];
      buckets.set(grp, arr);
      orderedIds.push(grp);
    }
    arr.push(row);
  }

  const slices: { group: TrainingGroup; rows: RosterRow[]; avgVdot: number }[] = [];
  for (const g of orderedIds) {
    const list = buckets.get(g) ?? [];
    if (list.length === 0) continue;
    const sumVdot = list.reduce((acc, r) => acc + r.vdot.activeVdot, 0);
    slices.push({
      group: g,
      rows: list,
      avgVdot: Math.round((sumVdot / list.length) * 10) / 10,
    });
  }

  return slices;
}

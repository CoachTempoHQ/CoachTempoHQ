import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearLocalCacheAndQueue,
  loadCachedBundle,
  loadSyncQueue,
  saveCachedBundle,
  saveSyncQueue,
} from './storage';
import { enqueueSyncOp, makeDailyLogId } from './sync';
import type { WorkoutLog } from '../types/domain';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

const SAMPLE_LOG: WorkoutLog = {
  id: makeDailyLogId('ATH-1', '2026-12-03'),
  logDate: '2026-12-03',
  seasonId: 'S1',
  workoutId: 'W1',
  athleteId: 'ATH-1',
  trainingGroup: 'Blue',
  completionStatus: 'Completed',
  actualMinutes: 35,
  actualMiles: 4.5,
  rpe: 5,
  feelRating: 4,
  splitsHit: '',
  routinesCompleted: ['Alpha Easy'],
  injuryFlag: 'None',
  injuryBodyParts: [],
  injuryAcknowledgedAt: null,
  injuryAcknowledgedBy: null,
  notes: '',
  source: 'manual',
  externalActivityId: null,
  checkInPending: false,
  updatedAt: '2026-12-03T18:00:00Z',
};

describe('Offline sync queue', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
    });
    saveSyncQueue([]);
  });

  it('builds deterministic duplicate-safe daily log IDs', () => {
    expect(makeDailyLogId('ATH-42', '2026-12-03')).toBe('log-ATH-42-2026-12-03');
  });

  it('deduplicates repeated upserts and collapses upsert when deleted', () => {
    enqueueSyncOp({ type: 'upsert_workout_log', payload: SAMPLE_LOG });
    enqueueSyncOp({
      type: 'upsert_workout_log',
      payload: { ...SAMPLE_LOG, actualMiles: 5.0 },
    });

    let q = loadSyncQueue();
    expect(q).toHaveLength(1);
    expect(q[0].type === 'upsert_workout_log' && q[0].payload.actualMiles).toBe(5.0);

    enqueueSyncOp({
      type: 'delete_workout_log',
      payload: { logId: SAMPLE_LOG.id },
    });
    q = loadSyncQueue();
    expect(q).toHaveLength(1);
    expect(q[0].type).toBe('delete_workout_log');
  });

  it('wipes cached dataset and pending sync queue cleanly on sign-out', () => {
    saveCachedBundle({
      dataset: {
        seasons: [],
        coaches: [],
        athletes: [],
        vdotTable: [],
        routines: [],
        workouts: [],
        results: [],
        workoutLogs: [],
        events: [],
        eventRsvps: [],
        planTemplates: [],
        inviteCodes: [],
      },
      userProfile: null,
      savedAt: '2026-12-06T00:00:00Z',
    });
    enqueueSyncOp({ type: 'upsert_workout_log', payload: SAMPLE_LOG });
    expect(loadCachedBundle()).not.toBeNull();
    expect(loadSyncQueue()).toHaveLength(1);

    clearLocalCacheAndQueue();
    expect(loadCachedBundle()).toBeNull();
    expect(loadSyncQueue()).toHaveLength(0);
  });
});

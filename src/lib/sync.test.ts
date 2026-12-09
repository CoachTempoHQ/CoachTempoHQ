import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLocalCacheAndQueue,
  loadCachedBundle,
  loadSyncQueue,
  saveCachedBundle,
  saveSyncQueue,
} from './storage';
import {
  applyPendingOpsToDataset,
  enqueueSyncOp,
  flushSyncQueue,
  formatSyncError,
  makeDailyLogId,
} from './sync';
import type { AppDataset, Athlete, WorkoutLog } from '../types/domain';

type MockTableHandler = (
  method: 'upsert' | 'update' | 'delete',
  payload?: unknown
) => Promise<{ error: unknown }> | { error: unknown };

let mockTableHandlers: Record<string, MockTableHandler> = {};

vi.mock('./supabase', () => ({
  getSupabaseClient: () => ({
    from: (table: string) => ({
      upsert: (payload: unknown) =>
        Promise.resolve(mockTableHandlers[table]?.('upsert', payload) ?? { error: null }),
      update: (payload: unknown) => ({
        eq: () =>
          Promise.resolve(mockTableHandlers[table]?.('update', payload) ?? { error: null }),
      }),
      delete: () => ({
        eq: () => Promise.resolve(mockTableHandlers[table]?.('delete') ?? { error: null }),
      }),
    }),
    rpc: () => Promise.resolve({ error: null }),
  }),
}));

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

const SAMPLE_ATHLETE: Athlete = {
  id: 'ATH-NEW-1',
  programId: 'PRG-MARSHALL',
  firstName: 'Alex',
  lastName: 'Rivera',
  displayName: 'Alex Rivera',
  aliases: [],
  gradYear: null,
  gender: 'M',
  trainingGroup: 'Marathon',
  postseasonGroup: null,
  manualVdot: 54,
  isActive: true,
};

function makeEmptyDataset(): AppDataset {
  return {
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
  };
}

describe('Offline sync queue', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
    });
    mockTableHandlers = {};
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

  it('formats Error objects and PostgREST error payloads cleanly', () => {
    expect(formatSyncError(new Error('Network timeout'))).toBe('Network timeout');
    expect(
      formatSyncError({
        code: '23514',
        message: 'new row violates check constraint',
        details: 'Failing row contains (manual_vdot=5)',
      })
    ).toBe(
      '[23514] new row violates check constraint (Failing row contains (manual_vdot=5))'
    );
    expect(formatSyncError(null)).toBe('Cloud sync failed');
  });

  it('merges update_athlete into an existing pending upsert_athlete', () => {
    enqueueSyncOp({ type: 'upsert_athlete', payload: SAMPLE_ATHLETE });
    enqueueSyncOp({
      type: 'update_athlete',
      payload: { ...SAMPLE_ATHLETE, trainingGroup: 'HalfMarathon', manualVdot: 56 },
    });

    const q = loadSyncQueue();
    expect(q).toHaveLength(1);
    expect(q[0].type).toBe('upsert_athlete');
    if (q[0].type === 'upsert_athlete') {
      expect(q[0].payload.trainingGroup).toBe('HalfMarathon');
      expect(q[0].payload.manualVdot).toBe(56);
    }
  });

  it('preserves pending local mutations on top of cloud dataset', () => {
    enqueueSyncOp({ type: 'upsert_athlete', payload: SAMPLE_ATHLETE });
    enqueueSyncOp({
      type: 'update_athlete',
      payload: { ...SAMPLE_ATHLETE, manualVdot: 58 },
    });
    enqueueSyncOp({ type: 'upsert_workout_log', payload: SAMPLE_LOG });

    const merged = applyPendingOpsToDataset(
      {
        ...makeEmptyDataset(),
        workoutLogs: [{ ...SAMPLE_LOG, id: 'log-OLD-1' }],
      },
      [
        ...loadSyncQueue(),
        {
          id: 'del-old',
          enqueuedAt: '2026-12-07T00:00:00Z',
          type: 'delete_workout_log',
          payload: { logId: 'log-OLD-1' },
        },
      ]
    );

    expect(merged.athletes).toHaveLength(1);
    expect(merged.athletes[0].id).toBe('ATH-NEW-1');
    expect(merged.athletes[0].trainingGroup).toBe('Marathon');
    expect(merged.athletes[0].manualVdot).toBe(58);
    expect(merged.workoutLogs.map((l) => l.id)).toEqual([SAMPLE_LOG.id]);
  });

  it('flushes an athlete enqueued mid-flight without wiping it', async () => {
    const flushedTables: string[] = [];
    let releaseFirstOp!: () => void;
    const firstOpGate = new Promise<void>((resolve) => {
      releaseFirstOp = resolve;
    });

    mockTableHandlers.workout_logs = async () => {
      flushedTables.push('workout_logs');
      await firstOpGate;
      return { error: null };
    };
    mockTableHandlers.athletes = () => {
      flushedTables.push('athletes');
      return { error: null };
    };

    enqueueSyncOp({ type: 'upsert_workout_log', payload: SAMPLE_LOG });
    const firstFlushPromise = flushSyncQueue();

    enqueueSyncOp({ type: 'upsert_athlete', payload: SAMPLE_ATHLETE });
    const secondFlushPromise = flushSyncQueue();

    releaseFirstOp();
    const [res1, res2] = await Promise.all([firstFlushPromise, secondFlushPromise]);

    expect(res1.error).toBeNull();
    expect(res2.error).toBeNull();
    expect(flushedTables).toEqual(['workout_logs', 'athletes']);
    expect(loadSyncQueue()).toHaveLength(0);
  });

  it('does not allow a failing earlier op to block subsequent independent athlete upserts', async () => {
    const syncedAthletes: unknown[] = [];
    mockTableHandlers.workout_logs = () => ({
      error: {
        code: '23514',
        message: 'check constraint failed',
      },
    });
    mockTableHandlers.athletes = (_method, payload) => {
      syncedAthletes.push(payload);
      return { error: null };
    };

    enqueueSyncOp({ type: 'upsert_workout_log', payload: SAMPLE_LOG });
    enqueueSyncOp({ type: 'upsert_athlete', payload: SAMPLE_ATHLETE });

    const res = await flushSyncQueue();
    expect(res.error).toBe('[23514] check constraint failed');
    expect(res.flushed).toBe(1);
    expect(res.remaining).toBe(1);
    expect(syncedAthletes).toHaveLength(1);
    expect(loadSyncQueue().map((op) => op.type)).toEqual(['upsert_workout_log']);
  });

  it('collapses pending athlete ops on delete_athlete and cascades local dataset removal', () => {
    enqueueSyncOp({ type: 'upsert_athlete', payload: SAMPLE_ATHLETE });
    enqueueSyncOp({ type: 'update_athlete', payload: { ...SAMPLE_ATHLETE, manualVdot: 56 } });
    enqueueSyncOp({
      type: 'upsert_workout_log',
      payload: { ...SAMPLE_LOG, id: 'log-ath-del', athleteId: SAMPLE_ATHLETE.id },
    });
    enqueueSyncOp({
      type: 'delete_athlete',
      payload: { athleteId: SAMPLE_ATHLETE.id },
    });

    const queue = loadSyncQueue();
    expect(queue.map((op) => op.type)).toEqual(['delete_athlete']);

    const baseDataset = makeEmptyDataset();
    baseDataset.athletes = [SAMPLE_ATHLETE];
    baseDataset.workoutLogs = [{ ...SAMPLE_LOG, id: 'log-ath-del', athleteId: SAMPLE_ATHLETE.id }];

    const reconciled = applyPendingOpsToDataset(baseDataset, queue);
    expect(reconciled.athletes).toHaveLength(0);
    expect(reconciled.workoutLogs).toHaveLength(0);
  });
});

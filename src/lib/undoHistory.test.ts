import { describe, expect, it } from 'vitest';
import {
  createUndoHistory,
  pushUndoSnapshot,
  stepRedo,
  stepUndo,
} from './undoHistory';

describe('undoHistory helper', () => {
  it('records snapshots, steps undo/redo, and clears redo future on a new edit', () => {
    let h = createUndoHistory<string>();
    h = pushUndoSnapshot(h, 'v0', { nowMs: 1000 });
    h = pushUndoSnapshot(h, 'v1', { nowMs: 2000 });
    expect(h.past).toEqual(['v0', 'v1']);

    const u1 = stepUndo(h, 'v2');
    expect(u1?.restored).toBe('v1');
    expect(u1?.history.past).toEqual(['v0']);
    expect(u1?.history.future).toEqual(['v2']);

    const u2 = stepUndo(u1!.history, u1!.restored);
    expect(u2?.restored).toBe('v0');
    expect(u2?.history.future).toEqual(['v1', 'v2']);

    const r1 = stepRedo(u2!.history, u2!.restored);
    expect(r1?.restored).toBe('v1');
    expect(r1?.history.past).toEqual(['v0']);
    expect(r1?.history.future).toEqual(['v2']);

    // New edit after undo clears future
    const branched = pushUndoSnapshot(u1!.history, 'v1-branch', { nowMs: 3000 });
    expect(branched.future).toEqual([]);
    expect(branched.past).toEqual(['v0', 'v1-branch']);
  });

  it('coalesces rapid edits with the same key and caps history depth', () => {
    let h = createUndoHistory<number>();
    h = pushUndoSnapshot(h, 0, { coalesceKey: 'cell:0:Blue', nowMs: 1000 });
    h = pushUndoSnapshot(h, 1, { coalesceKey: 'cell:0:Blue', nowMs: 1300 });
    expect(h.past).toEqual([0]);

    // Outside 650ms window starts a new snapshot
    h = pushUndoSnapshot(h, 2, { coalesceKey: 'cell:0:Blue', nowMs: 2500 });
    expect(h.past).toEqual([0, 2]);

    // Depth cap
    let capped = createUndoHistory<number>();
    for (let i = 0; i < 40; i++) {
      capped = pushUndoSnapshot(capped, i, { nowMs: i * 1000, maxDepth: 25 });
    }
    expect(capped.past).toHaveLength(25);
    expect(capped.past[0]).toBe(15);
    expect(capped.past[24]).toBe(39);
  });
});

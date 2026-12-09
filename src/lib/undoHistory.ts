export interface UndoHistoryState<T> {
  past: T[];
  future: T[];
  lastKey: string | null;
  lastAt: number;
}

const DEFAULT_MAX_DEPTH = 30;
const COALESCE_WINDOW_MS = 650;

export function createUndoHistory<T>(): UndoHistoryState<T> {
  return {
    past: [],
    future: [],
    lastKey: null,
    lastAt: 0,
  };
}

/**
 * Records the state BEFORE a mutation onto the undo stack.
 * Rapid edits sharing the same coalesceKey within 650ms merge into a single undo step.
 */
export function pushUndoSnapshot<T>(
  history: UndoHistoryState<T>,
  currentSnapshot: T,
  opts?: { coalesceKey?: string; nowMs?: number; maxDepth?: number }
): UndoHistoryState<T> {
  const nowMs = opts?.nowMs ?? Date.now();
  const maxDepth = opts?.maxDepth ?? DEFAULT_MAX_DEPTH;
  const key = opts?.coalesceKey ?? null;

  if (
    key !== null &&
    key === history.lastKey &&
    history.past.length > 0 &&
    nowMs - history.lastAt <= COALESCE_WINDOW_MS
  ) {
    return {
      ...history,
      future: [],
      lastAt: nowMs,
    };
  }

  const nextPast = [...history.past, currentSnapshot];
  const trimmedPast =
    nextPast.length > maxDepth ? nextPast.slice(nextPast.length - maxDepth) : nextPast;

  return {
    past: trimmedPast,
    future: [],
    lastKey: key,
    lastAt: nowMs,
  };
}

export function stepUndo<T>(
  history: UndoHistoryState<T>,
  currentSnapshot: T
): { history: UndoHistoryState<T>; restored: T } | null {
  if (history.past.length === 0) return null;
  const restored = history.past[history.past.length - 1];
  return {
    restored,
    history: {
      past: history.past.slice(0, -1),
      future: [currentSnapshot, ...history.future].slice(0, DEFAULT_MAX_DEPTH),
      lastKey: null,
      lastAt: 0,
    },
  };
}

export function stepRedo<T>(
  history: UndoHistoryState<T>,
  currentSnapshot: T
): { history: UndoHistoryState<T>; restored: T } | null {
  if (history.future.length === 0) return null;
  const restored = history.future[0];
  return {
    restored,
    history: {
      past: [...history.past, currentSnapshot].slice(-DEFAULT_MAX_DEPTH),
      future: history.future.slice(1),
      lastKey: null,
      lastAt: 0,
    },
  };
}

import { describe, expect, it } from 'vitest';
import { DEFAULT_ROUTINES, SPRINT_HURDLE_ROUTINES } from '../data/routines';
import type { PracticeFlowBlock, Routine } from '../types/domain';
import {
  getEffectiveRoutines,
  hasCustomPracticeFlowOrder,
  movePracticeFlowBlock,
  resolvePracticeFlow,
  sanitizeCustomRoutines,
  syncPracticeFlowWithRoutines,
} from './practiceFlow';

describe('practiceFlow & routines engine', () => {
  it('excludes Sprint/Hurdle presets when only distance is enabled, and adds them when sprints/hurdles are enabled', () => {
    const distanceOnly = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['distance'],
    });
    expect(distanceOnly.map((r) => r.name)).toEqual(
      DEFAULT_ROUTINES.map((r) => r.name)
    );

    const multiDisc = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['distance', 'sprints', 'hurdles'],
    });
    for (const preset of SPRINT_HURDLE_ROUTINES) {
      expect(multiDisc.some((r) => r.id === preset.id)).toBe(true);
    }
  });

  it('supports hiding built-ins, adding custom routines, and sorting scoped disciplines first', () => {
    const custom: Routine = {
      id: 'custom-mini-wickets',
      name: 'Mini Wickets 6ft',
      category: 'Mechanics',
      description: 'Pre-speed frequency wickets',
      sortOrder: 40,
      defaultSlot: 'before',
      disciplines: ['sprints'],
      isCustom: true,
      exercises: [
        { id: 'ex1', order: 1, name: '6-Wicket Run', reps: '3 x 6W', prescription: 'Tall hips' },
      ],
    };
    const res = getEffectiveRoutines(
      DEFAULT_ROUTINES,
      {
        enabledDisciplines: ['distance', 'sprints'],
        customRoutines: [custom],
        hiddenRoutineIds: ['routine-barefoot'],
      },
      { scopedDisciplines: ['sprints'] }
    );
    expect(res.some((r) => r.id === 'routine-barefoot')).toBe(false);
    expect(res.some((r) => r.id === 'custom-mini-wickets')).toBe(true);
    // Sprint/shared routines sort ahead of distance-only routines
    const sprintWuIdx = res.findIndex((r) => r.id === 'routine-sprint-dynamic-wu');
    const alphaEasyIdx = res.findIndex((r) => r.id === 'routine-alpha-easy');
    expect(sprintWuIdx).toBeGreaterThanOrEqual(0);
    expect(sprintWuIdx).toBeLessThan(alphaEasyIdx);
  });

  it('auto-slots before routines ahead of workout and after routines behind workout', () => {
    const all = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['distance', 'sprints', 'hurdles'],
    });
    const flow = resolvePracticeFlow({
      routines: ['Dynamic Sprint Warmup', 'Hurdle Mobility', 'CORE'],
      hasWorkout: true,
      hasStrides: false,
      allRoutines: all,
    });
    expect(flow).toEqual([
      { kind: 'routine', routineName: 'Dynamic Sprint Warmup' },
      { kind: 'routine', routineName: 'Hurdle Mobility' },
      { kind: 'workout' },
      { kind: 'routine', routineName: 'CORE' },
    ]);
    expect(hasCustomPracticeFlowOrder(flow)).toBe(true);
  });

  it('keeps legacy distance days workout-first when only post-run routines are selected', () => {
    const all = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['distance'],
    });
    const flow = resolvePracticeFlow({
      routines: ['Alpha Easy', 'CORE'],
      hasWorkout: true,
      hasStrides: true,
      allRoutines: all,
    });
    expect(flow).toEqual([
      { kind: 'workout' },
      { kind: 'strides' },
      { kind: 'routine', routineName: 'Alpha Easy' },
      { kind: 'routine', routineName: 'CORE' },
    ]);
    expect(hasCustomPracticeFlowOrder(flow)).toBe(false);
  });

  it('reorders practice flow blocks immutably and prunes/adds routines cleanly', () => {
    const all = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['sprints', 'hurdles'],
    });
    const start: PracticeFlowBlock[] = [
      { kind: 'routine', routineName: 'Dynamic Sprint Warmup' },
      { kind: 'workout' },
      { kind: 'routine', routineName: 'Plyo / Bounding Circuit' },
    ];
    const moved = movePracticeFlowBlock(start, 2, 1);
    expect(moved).toEqual([
      { kind: 'routine', routineName: 'Dynamic Sprint Warmup' },
      { kind: 'routine', routineName: 'Plyo / Bounding Circuit' },
      { kind: 'workout' },
    ]);
    // Adding Hurdle Mobility inserts it before Main Workout; removing Plyos drops it
    const synced = syncPracticeFlowWithRoutines(
      moved,
      ['Dynamic Sprint Warmup', 'Hurdle Mobility'],
      true,
      false,
      all
    );
    expect(synced).toEqual([
      { kind: 'routine', routineName: 'Dynamic Sprint Warmup' },
      { kind: 'routine', routineName: 'Hurdle Mobility' },
      { kind: 'workout' },
    ]);
  });

  it('sanitizes custom routines safely and omits invalid entries', () => {
    const cleaned = sanitizeCustomRoutines([
      { name: '  ', exercises: [] },
      {
        id: 'cr-1',
        name: 'Pre-Meet Rhythm',
        category: 'Warmup',
        defaultSlot: 'before',
        disciplines: ['hurdles', 'invalid_tag'],
        exercises: [{ name: 'Lead Leg Pop', reps: '30s', prescription: '30s popovers' }],
      },
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned?.[0].name).toBe('Pre-Meet Rhythm');
    expect(cleaned?.[0].disciplines).toEqual(['hurdles']);
    expect(cleaned?.[0].isCustom).toBe(true);
    expect(cleaned?.[0].exercises[0].reps).toBe('30s');
  });

  it('merges newly added Cathedral workout sheet activations even if Supabase only returns legacy 6 base routines', () => {
    const legacyBase = DEFAULT_ROUTINES.slice(0, 6);
    const merged = getEffectiveRoutines(legacyBase, {
      enabledDisciplines: ['distance'],
      hiddenRoutineIds: ['routine-waterloo-core'],
    });

    expect(merged.some((r) => r.id === 'routine-dynamic-flex')).toBe(true);
    expect(merged.some((r) => r.id === 'routine-xc-warmup')).toBe(true);
    expect(merged.some((r) => r.id === 'routine-hip-series')).toBe(true);
    expect(merged.some((r) => r.id === 'routine-cathedral-cooldown')).toBe(true);
    expect(merged.some((r) => r.id === 'routine-tf-dynamic-30')).toBe(true);
    expect(merged.some((r) => r.id === 'routine-waterloo-core')).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_ROUTINES, SPRINT_HURDLE_ROUTINES } from '../data/routines';
import type { PlanTemplate, PracticeFlowBlock, Routine, Workout } from '../types/domain';
import {
  buildAllowedRoutineNameSet,
  buildRenamedRoutineMap,
  getBuiltInRoutineMap,
  getEffectiveRoutines,
  hasCustomPracticeFlowOrder,
  movePracticeFlowBlock,
  reconcilePlanTemplateRoutines,
  reconcileWorkoutRoutines,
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

  it('reconcileWorkoutRoutines strips deleted custom routines across top-level and discipline overrides while keeping built-ins', () => {
    const allowed = buildAllowedRoutineNameSet(DEFAULT_ROUTINES);
    const workout: Workout = {
      id: 'w-prune-1',
      workoutDate: '2026-08-10',
      seasonId: 's-1',
      weekNum: 1,
      phase: 'Base',
      practiceTime: '3:30 PM',
      location: 'Track',
      isOyo: false,
      workoutCategory: 'Easy / Base Run',
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: {},
      structuredSteps: [],
      stridesRx: '4x100m',
      routines: ['Alpha Easy', 'Deleted Custom Circuit', 'CORE'],
      practiceFlow: [
        { kind: 'routine', routineName: 'deleted custom circuit' },
        { kind: 'workout' },
        { kind: 'strides' },
        { kind: 'routine', routineName: 'Alpha Easy' },
      ],
      customAthletePaces: {},
      coachNotes: '',
      disciplineDetails: {
        sprints: {
          routines: ['Deleted Custom Circuit', 'CORE'],
          practiceFlow: [
            { kind: 'routine', routineName: 'Deleted Custom Circuit' },
            { kind: 'workout' },
            { kind: 'routine', routineName: 'CORE' },
          ],
        },
        distance: {
          routines: ['Alpha Easy'],
        },
      },
    };

    const res = reconcileWorkoutRoutines(workout, { allowedRoutineNames: allowed });
    expect(res.changed).toBe(true);
    expect(res.workout.routines).toEqual(['Alpha Easy', 'CORE']);
    expect(res.workout.practiceFlow).toEqual([
      { kind: 'workout' },
      { kind: 'strides' },
      { kind: 'routine', routineName: 'Alpha Easy' },
    ]);
    expect(res.workout.disciplineDetails?.sprints?.routines).toEqual(['CORE']);
    expect(res.workout.disciplineDetails?.sprints?.practiceFlow).toEqual([
      { kind: 'workout' },
      { kind: 'routine', routineName: 'CORE' },
    ]);
    expect(res.workout.disciplineDetails?.distance?.routines).toEqual(['Alpha Easy']);

    const unchanged = reconcileWorkoutRoutines(res.workout, { allowedRoutineNames: allowed });
    expect(unchanged.changed).toBe(false);
    expect(unchanged.workout).toBe(res.workout);
  });

  it('reconcileWorkoutRoutines propagates renamed custom routines instead of dropping them', () => {
    const prevCustom: Routine[] = [
      {
        id: 'cr-hurdle',
        name: 'Old Hurdle Prep',
        category: 'Warmup',
        description: '',
        exercises: [],
        sortOrder: 50,
        isCustom: true,
      },
    ];
    const nextCustom: Routine[] = [
      {
        ...prevCustom[0],
        name: 'New Hurdle Prep',
      },
    ];
    const renamed = buildRenamedRoutineMap(prevCustom, nextCustom);
    const allowed = buildAllowedRoutineNameSet([...DEFAULT_ROUTINES, ...nextCustom]);
    const workout: Workout = {
      id: 'w-rename-1',
      workoutDate: '2026-08-11',
      seasonId: 's-1',
      weekNum: 1,
      phase: 'Base',
      practiceTime: '3:30 PM',
      location: 'Track',
      isOyo: false,
      workoutCategory: 'Speed / Technique',
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: {},
      structuredSteps: [],
      stridesRx: '',
      routines: ['Old Hurdle Prep', 'Alpha Easy'],
      practiceFlow: [
        { kind: 'routine', routineName: 'Old Hurdle Prep' },
        { kind: 'workout' },
      ],
      customAthletePaces: {},
      coachNotes: '',
    };

    const res = reconcileWorkoutRoutines(workout, {
      allowedRoutineNames: allowed,
      renamedRoutines: renamed,
    });
    expect(res.changed).toBe(true);
    expect(res.workout.routines).toEqual(['New Hurdle Prep', 'Alpha Easy']);
    expect(res.workout.practiceFlow).toEqual([
      { kind: 'routine', routineName: 'New Hurdle Prep' },
      { kind: 'workout' },
    ]);
  });

  it('reconcilePlanTemplateRoutines strips deleted routines from template days', () => {
    const allowed = buildAllowedRoutineNameSet(DEFAULT_ROUTINES);
    const template: PlanTemplate = {
      id: 'tpl-1',
      name: 'Week 1 Template',
      sport: 'XC',
      durationWeeks: 1,
      days: [
        {
          dayOffset: 0,
          practiceTime: '3:30 PM',
          location: 'Track',
          isOyo: false,
          workoutCategory: 'Easy / Base Run',
          primaryPaceZone: 'Easy',
          repDistanceM: null,
          groupPrescriptions: {},
          structuredSteps: [],
          stridesRx: '',
          routines: ['Alpha Easy', 'Ghost Custom'],
          practiceFlow: [
            { kind: 'workout' },
            { kind: 'routine', routineName: 'Ghost Custom' },
            { kind: 'routine', routineName: 'Alpha Easy' },
          ],
          coachNotes: '',
        },
        {
          dayOffset: 1,
          practiceTime: '3:30 PM',
          location: 'Track',
          isOyo: false,
          workoutCategory: 'Off',
          primaryPaceZone: 'Easy',
          repDistanceM: null,
          groupPrescriptions: {},
          structuredSteps: [],
          stridesRx: '',
          routines: ['CORE'],
          coachNotes: '',
        },
      ],
    };

    const res = reconcilePlanTemplateRoutines(template, { allowedRoutineNames: allowed });
    expect(res.changed).toBe(true);
    expect(res.template.days[0].routines).toEqual(['Alpha Easy']);
    expect(res.template.days[0].practiceFlow).toEqual([
      { kind: 'workout' },
      { kind: 'routine', routineName: 'Alpha Easy' },
    ]);
    expect(res.template.days[1]).toBe(template.days[1]);
  });

  it('allows overriding a built-in warmup/routine in-place per instance, propagating rename, and resetting to default', () => {
    const builtInMap = getBuiltInRoutineMap(DEFAULT_ROUTINES);
    const alphaBuiltIn = builtInMap.get('routine-alpha-easy');
    expect(alphaBuiltIn).toBeDefined();

    const editedBuiltIn: Routine = {
      ...alphaBuiltIn!,
      name: 'Alpha Easy (Modified)',
      exercises: [
        { id: 'ex-m1', order: 1, name: 'Planks', reps: '45s', prescription: 'Planks 45s' },
      ],
      isCustom: true,
    };

    const prevPool = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['distance'],
    });
    const nextPool = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['distance'],
      customRoutines: [editedBuiltIn],
    });

    // Replaced in-place without duplicating Alpha Easy
    expect(nextPool.filter((r) => r.id === 'routine-alpha-easy')).toHaveLength(1);
    expect(nextPool.some((r) => r.name === 'Alpha Easy')).toBe(false);
    expect(nextPool.find((r) => r.id === 'routine-alpha-easy')?.name).toBe('Alpha Easy (Modified)');

    // Rename map picks up built-in rename across full pool comparison
    const renamedMap = buildRenamedRoutineMap(prevPool, nextPool);
    expect(renamedMap.get('alpha easy')).toBe('Alpha Easy (Modified)');

    // Resetting removes custom override and restores built-in preset
    const resetPool = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['distance'],
      customRoutines: [],
    });
    expect(resetPool.find((r) => r.id === 'routine-alpha-easy')?.name).toBe('Alpha Easy');
  });

  it('deduplicates Strides across routines and practiceFlow while preserving custom placement', () => {
    const all = getEffectiveRoutines(DEFAULT_ROUTINES, {
      enabledDisciplines: ['distance'],
    });

    // When both hasStrides and legacy 'Strides' routine are present, only one { kind: 'strides' } block is emitted
    const deduped = resolvePracticeFlow({
      routines: ['Dynamic Warmup', 'Strides', 'Alpha Easy'],
      practiceFlow: [
        { kind: 'routine', routineName: 'Dynamic Warmup' },
        { kind: 'workout' },
        { kind: 'strides' },
        { kind: 'routine', routineName: 'Strides' },
        { kind: 'routine', routineName: 'Alpha Easy' },
      ],
      hasWorkout: true,
      hasStrides: true,
      allRoutines: all,
    });
    expect(deduped).toEqual([
      { kind: 'routine', routineName: 'Dynamic Warmup' },
      { kind: 'workout' },
      { kind: 'strides' },
      { kind: 'routine', routineName: 'Alpha Easy' },
    ]);

    // Legacy 'Strides'-only routine (empty stridesRx / hasStrides=false) still hydrates into { kind: 'strides' }
    const hydrated = resolvePracticeFlow({
      routines: ['Strides', 'CORE'],
      hasWorkout: true,
      hasStrides: false,
      allRoutines: all,
    });
    expect(hydrated).toEqual([
      { kind: 'workout' },
      { kind: 'strides' },
      { kind: 'routine', routineName: 'CORE' },
    ]);

    // Legacy pre-workout { kind: 'routine', routineName: 'Strides' } preserves its custom slot
    const customPre = resolvePracticeFlow({
      routines: ['Strides', 'Alpha Easy'],
      practiceFlow: [
        { kind: 'routine', routineName: 'Strides' },
        { kind: 'workout' },
        { kind: 'routine', routineName: 'Alpha Easy' },
      ],
      hasWorkout: true,
      hasStrides: false,
      allRoutines: all,
    });
    expect(customPre).toEqual([
      { kind: 'strides' },
      { kind: 'workout' },
      { kind: 'routine', routineName: 'Alpha Easy' },
    ]);
  });
});

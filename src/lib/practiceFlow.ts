import { ALL_BUILT_IN_ROUTINES, DEFAULT_ROUTINES, SPRINT_HURDLE_ROUTINES } from '../data/routines';
import type {
  DisciplineDayDetails,
  DisciplineId,
  PlanTemplate,
  PracticeFlowBlock,
  Routine,
  RoutineDefaultSlot,
  RoutineExercise,
  TeamSettings,
  Workout,
} from '../types/domain';
import { getEnabledDisciplines } from './disciplines';

export const ROUTINE_CATEGORIES = [
  'Warmup',
  'Mechanics',
  'Mobility',
  'Activation',
  'Speed',
  'Power',
  'Strength',
  'Recovery',
] as const;

const SPRINT_DISCIPLINES: DisciplineId[] = ['sprints', 'hurdles', 'mid_distance'];

function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function isStridesRoutineName(name: string | undefined | null): boolean {
  return normalizeNameKey(name ?? '') === 'strides';
}

export function isStridesRoutine(routine: Pick<Routine, 'id' | 'name'>): boolean {
  return routine.id === 'routine-strides' || isStridesRoutineName(routine.name);
}

export function stripStridesRoutineName(routines: string[]): string[] {
  return routines.filter((r) => !isStridesRoutineName(r));
}

function enrichBuiltInMetadata(routine: Routine): Routine {
  const match =
    ALL_BUILT_IN_ROUTINES.find((b) => b.id === routine.id) ??
    ALL_BUILT_IN_ROUTINES.find((b) => normalizeNameKey(b.name) === normalizeNameKey(routine.name));
  if (!match) {
    return routine;
  }
  return {
    ...routine,
    disciplines: routine.disciplines?.length ? routine.disciplines : match.disciplines,
    defaultSlot: routine.defaultSlot ?? match.defaultSlot,
  };
}

/**
 * Returns the canonical built-in routine catalog (seeded DB baseRoutines +
 * compiled-in DEFAULT_ROUTINES & SPRINT_HURDLE_ROUTINES) keyed by routine ID,
 * before any per-tenant custom overrides or hidden filters are applied.
 */
export function getBuiltInRoutineMap(baseRoutines: Routine[] = []): Map<string, Routine> {
  const byId = new Map<string, Routine>();
  const seenNames = new Set<string>();

  for (const r of baseRoutines) {
    const enriched = enrichBuiltInMetadata(r);
    byId.set(enriched.id, { ...enriched, isCustom: false });
    seenNames.add(normalizeNameKey(enriched.name));
  }

  for (const preset of ALL_BUILT_IN_ROUTINES) {
    const nameKey = normalizeNameKey(preset.name);
    if (!byId.has(preset.id) && !seenNames.has(nameKey)) {
      byId.set(preset.id, { ...preset, isCustom: false });
      seenNames.add(nameKey);
    }
  }

  return byId;
}

/**
 * Merges base DB/seeded routines, built-in Sprint/Hurdle presets (when enabled),
 * and tenant custom routines while respecting per-tenant hidden routine IDs.
 */
export function getEffectiveRoutines(
  baseRoutines: Routine[],
  settings?:
    | (Pick<TeamSettings, 'enabledDisciplines' | 'customRoutines' | 'hiddenRoutineIds'> &
        Partial<Pick<TeamSettings, 'trainingBands'>>)
    | null,
  options?: {
    scopedDisciplines?: DisciplineId[];
    includeHidden?: boolean;
    includeAllBuiltIns?: boolean;
  }
): Routine[] {
  const enabledDisciplines = getEnabledDisciplines(
    settings ? { enabledDisciplines: settings.enabledDisciplines, trainingBands: settings.trainingBands ?? [] } : undefined
  );
  const needsSprintPresets =
    Boolean(options?.includeAllBuiltIns) ||
    enabledDisciplines.some((d) => SPRINT_DISCIPLINES.includes(d));

  const hiddenSet = new Set(settings?.hiddenRoutineIds ?? []);
  const byId = new Map<string, Routine>();
  const seenNames = new Set<string>();

  for (const r of baseRoutines) {
    const enriched = enrichBuiltInMetadata(r);
    byId.set(enriched.id, enriched);
    seenNames.add(normalizeNameKey(enriched.name));
  }

  for (const preset of DEFAULT_ROUTINES) {
    const nameKey = normalizeNameKey(preset.name);
    if (!byId.has(preset.id) && !seenNames.has(nameKey)) {
      byId.set(preset.id, preset);
      seenNames.add(nameKey);
    }
  }

  if (needsSprintPresets) {
    for (const preset of SPRINT_HURDLE_ROUTINES) {
      const nameKey = normalizeNameKey(preset.name);
      if (!byId.has(preset.id) && !seenNames.has(nameKey)) {
        byId.set(preset.id, preset);
        seenNames.add(nameKey);
      }
    }
  }

  for (const custom of settings?.customRoutines ?? []) {
    const existingBuiltIn = byId.get(custom.id);
    byId.set(custom.id, {
      ...custom,
      sortOrder:
        typeof custom.sortOrder === 'number' && Number.isFinite(custom.sortOrder)
          ? custom.sortOrder
          : existingBuiltIn?.sortOrder ?? 50,
      isCustom: true,
    });
  }

  let list = Array.from(byId.values());
  if (!options?.includeHidden && hiddenSet.size > 0) {
    list = list.filter((r) => !hiddenSet.has(r.id));
  }

  const scoped = options?.scopedDisciplines;
  const scopeSet = scoped && scoped.length > 0 ? new Set(scoped) : null;

  return list.sort((a, b) => {
    if (scopeSet) {
      const aMatch =
        !a.disciplines?.length || a.disciplines.some((d) => scopeSet.has(d)) ? 0 : 1;
      const bMatch =
        !b.disciplines?.length || b.disciplines.some((d) => scopeSet.has(d)) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
    }
    const orderDiff = (a.sortOrder ?? 99) - (b.sortOrder ?? 99);
    if (orderDiff !== 0) return orderDiff;
    return a.name.localeCompare(b.name);
  });
}

export function getRoutineDefaultSlot(routineName: string, allRoutines: Routine[]): RoutineDefaultSlot {
  const key = normalizeNameKey(routineName);
  const found =
    allRoutines.find((r) => normalizeNameKey(r.name) === key) ??
    ALL_BUILT_IN_ROUTINES.find((r) => normalizeNameKey(r.name) === key);
  if (found?.defaultSlot) return found.defaultSlot;
  if (found && (found.category === 'Warmup' || found.category === 'Mechanics')) {
    return 'before';
  }
  return 'after';
}

export function buildDefaultPracticeFlow(params: {
  routines: string[];
  hasWorkout: boolean;
  hasStrides: boolean;
  allRoutines: Routine[];
}): PracticeFlowBlock[] {
  const { routines, hasWorkout, hasStrides, allRoutines } = params;
  const effectiveHasStrides = hasStrides || routines.some(isStridesRoutineName);
  const beforeBlocks: PracticeFlowBlock[] = [];
  const afterBlocks: PracticeFlowBlock[] = [];

  for (const rName of routines) {
    const clean = rName.trim();
    if (!clean || isStridesRoutineName(clean)) continue;
    const slot = getRoutineDefaultSlot(clean, allRoutines);
    const block: PracticeFlowBlock = { kind: 'routine', routineName: clean };
    if (slot === 'before') {
      beforeBlocks.push(block);
    } else {
      afterBlocks.push(block);
    }
  }

  return [
    ...beforeBlocks,
    ...(hasWorkout ? [{ kind: 'workout' } as const] : []),
    ...(effectiveHasStrides ? [{ kind: 'strides' } as const] : []),
    ...afterBlocks,
  ];
}

/**
 * Resolves a day's chronological practice flow by validating any saved custom sequence
 * against current selected routines, strides, and workout status, inserting missing items
 * in their natural before/after slots.
 */
export function resolvePracticeFlow(params: {
  routines: string[];
  practiceFlow?: PracticeFlowBlock[];
  hasWorkout: boolean;
  hasStrides: boolean;
  allRoutines: Routine[];
}): PracticeFlowBlock[] {
  const { routines, practiceFlow, hasWorkout, hasStrides, allRoutines } = params;
  const effectiveHasStrides = hasStrides || routines.some(isStridesRoutineName);
  if (!practiceFlow || practiceFlow.length === 0) {
    return buildDefaultPracticeFlow({
      routines,
      hasWorkout,
      hasStrides: effectiveHasStrides,
      allRoutines,
    });
  }

  const canonicalByKey = new Map<string, string>();
  for (const rName of routines) {
    const clean = rName.trim();
    if (clean && !isStridesRoutineName(clean)) {
      canonicalByKey.set(normalizeNameKey(clean), clean);
    }
  }

  const out: PracticeFlowBlock[] = [];
  const seenRoutines = new Set<string>();
  let seenWorkout = false;
  let seenStrides = false;

  for (const item of practiceFlow) {
    if (item.kind === 'workout') {
      if (hasWorkout && !seenWorkout) {
        out.push({ kind: 'workout' });
        seenWorkout = true;
      }
      continue;
    }
    if (item.kind === 'strides' || (item.kind === 'routine' && isStridesRoutineName(item.routineName))) {
      if (effectiveHasStrides && !seenStrides) {
        out.push({ kind: 'strides' });
        seenStrides = true;
      }
      continue;
    }
    if (item.kind === 'routine' && item.routineName) {
      const key = normalizeNameKey(item.routineName);
      const canonical = canonicalByKey.get(key);
      if (canonical && !seenRoutines.has(key)) {
        out.push({ kind: 'routine', routineName: canonical });
        seenRoutines.add(key);
      }
    }
  }

  if (hasWorkout && !seenWorkout) {
    // Insert main workout right before the first post-workout routine or at end
    const firstAfterIdx = out.findIndex(
      (b) =>
        b.kind === 'strides' ||
        (b.kind === 'routine' &&
          b.routineName &&
          getRoutineDefaultSlot(b.routineName, allRoutines) === 'after')
    );
    if (firstAfterIdx >= 0) {
      out.splice(firstAfterIdx, 0, { kind: 'workout' });
    } else {
      out.push({ kind: 'workout' });
    }
  }

  if (effectiveHasStrides && !seenStrides) {
    const workoutIdx = out.findIndex((b) => b.kind === 'workout');
    if (workoutIdx >= 0) {
      out.splice(workoutIdx + 1, 0, { kind: 'strides' });
    } else {
      out.push({ kind: 'strides' });
    }
  }

  // Insert any newly checked routines that weren't in the saved sequence yet
  for (const [key, canonical] of canonicalByKey) {
    if (seenRoutines.has(key)) continue;
    const slot = getRoutineDefaultSlot(canonical, allRoutines);
    const block: PracticeFlowBlock = { kind: 'routine', routineName: canonical };
    if (slot === 'before') {
      const workoutIdx = out.findIndex((b) => b.kind === 'workout');
      if (workoutIdx >= 0) {
        out.splice(workoutIdx, 0, block);
      } else {
        out.unshift(block);
      }
    } else {
      out.push(block);
    }
    seenRoutines.add(key);
  }

  return out;
}

export function syncPracticeFlowWithRoutines(
  currentFlow: PracticeFlowBlock[] | undefined,
  nextRoutines: string[],
  hasWorkout: boolean,
  hasStrides: boolean,
  allRoutines: Routine[]
): PracticeFlowBlock[] {
  return resolvePracticeFlow({
    routines: nextRoutines,
    practiceFlow: currentFlow,
    hasWorkout,
    hasStrides,
    allRoutines,
  });
}

export function movePracticeFlowBlock(
  flow: PracticeFlowBlock[],
  fromIndex: number,
  toIndex: number
): PracticeFlowBlock[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= flow.length ||
    toIndex >= flow.length
  ) {
    return flow;
  }
  const next = [...flow];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function hasCustomPracticeFlowOrder(flow: PracticeFlowBlock[]): boolean {
  const workoutIdx = flow.findIndex((b) => b.kind === 'workout');
  if (workoutIdx < 0) return false;
  return flow.slice(0, workoutIdx).some((b) => b.kind === 'routine' || b.kind === 'strides');
}

export function sanitizePracticeFlow(raw: unknown): PracticeFlowBlock[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid: PracticeFlowBlock[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (rec.kind === 'workout' || rec.kind === 'strides') {
      valid.push({ kind: rec.kind });
    } else if (rec.kind === 'routine' && typeof rec.routineName === 'string' && rec.routineName.trim()) {
      valid.push({ kind: 'routine', routineName: rec.routineName.trim() });
    }
  }
  return valid.length > 0 ? valid : undefined;
}

function sanitizeExercise(raw: unknown, idx: number): RoutineExercise | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const name = typeof rec.name === 'string' ? rec.name.trim() : '';
  const prescription = typeof rec.prescription === 'string' ? rec.prescription.trim() : '';
  if (!name && !prescription) return null;
  return {
    id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `ex-${idx + 1}`,
    order: typeof rec.order === 'number' && Number.isFinite(rec.order) ? Math.max(1, Math.round(rec.order)) : idx + 1,
    name: name || prescription,
    reps: typeof rec.reps === 'string' ? rec.reps.trim() : '',
    prescription: prescription || name,
  };
}

export function sanitizeCustomRoutines(raw: unknown): Routine[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const validDisciplines = new Set<DisciplineId>([
    'sprints',
    'hurdles',
    'mid_distance',
    'distance',
  ]);
  const out: Routine[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!name) continue;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `custom-routine-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const exercises = Array.isArray(rec.exercises)
      ? rec.exercises
          .map((ex, idx) => sanitizeExercise(ex, idx))
          .filter((ex): ex is RoutineExercise => ex !== null)
      : [];
    const disciplines = Array.isArray(rec.disciplines)
      ? rec.disciplines.filter(
          (d): d is DisciplineId => typeof d === 'string' && validDisciplines.has(d as DisciplineId)
        )
      : undefined;
    const defaultSlot: RoutineDefaultSlot | undefined =
      rec.defaultSlot === 'before' || rec.defaultSlot === 'after' ? rec.defaultSlot : undefined;

    out.push({
      id,
      name,
      category:
        typeof rec.category === 'string' && rec.category.trim() ? rec.category.trim() : 'Warmup',
      description: typeof rec.description === 'string' ? rec.description.trim() : '',
      exercises,
      sortOrder:
        typeof rec.sortOrder === 'number' && Number.isFinite(rec.sortOrder)
          ? Math.round(rec.sortOrder)
          : 50 + i,
      ...(disciplines && disciplines.length > 0 ? { disciplines } : {}),
      ...(defaultSlot ? { defaultSlot } : {}),
      isCustom: true,
    });
  }
  return out.length > 0 ? out : undefined;
}

export function buildAllowedRoutineNameSet(routines: Routine[]): Set<string> {
  const set = new Set<string>();
  for (const r of routines) {
    const key = normalizeNameKey(r.name);
    if (key) set.add(key);
  }
  return set;
}

export function buildRenamedRoutineMap(
  prevCustom: Routine[] = [],
  nextCustom: Routine[] = []
): Map<string, string> {
  const nextById = new Map<string, Routine>();
  for (const r of nextCustom) {
    nextById.set(r.id, r);
  }
  const renamed = new Map<string, string>();
  for (const prev of prevCustom) {
    const next = nextById.get(prev.id);
    if (!next) continue;
    const prevKey = normalizeNameKey(prev.name);
    const nextName = next.name.trim();
    const nextKey = normalizeNameKey(nextName);
    if (prevKey && nextKey && prevKey !== nextKey) {
      renamed.set(prevKey, nextName);
    }
  }
  return renamed;
}

function resolveReconciledRoutineName(
  rawName: string,
  options: { allowedRoutineNames: Set<string>; renamedRoutines?: Map<string, string> }
): { name: string; key: string } | null {
  const trimmed = rawName.trim();
  if (!trimmed) return null;
  const origKey = normalizeNameKey(trimmed);
  const mapped = options.renamedRoutines?.get(origKey);
  const effectiveName = mapped ? mapped.trim() : trimmed;
  const effectiveKey = normalizeNameKey(effectiveName);
  if (!effectiveKey || !options.allowedRoutineNames.has(effectiveKey)) {
    return null;
  }
  return { name: effectiveName, key: effectiveKey };
}

function reconcileRoutineList(
  routines: string[],
  options: { allowedRoutineNames: Set<string>; renamedRoutines?: Map<string, string> }
): { routines: string[]; changed: boolean } {
  const next: string[] = [];
  const seen = new Set<string>();
  let changed = false;

  for (const raw of routines) {
    const resolved = resolveReconciledRoutineName(raw, options);
    if (!resolved || seen.has(resolved.key)) {
      changed = true;
      continue;
    }
    seen.add(resolved.key);
    if (resolved.name !== raw) {
      changed = true;
    }
    next.push(resolved.name);
  }

  return changed ? { routines: next, changed: true } : { routines, changed: false };
}

function reconcileFlowBlocks(
  flow: PracticeFlowBlock[] | undefined,
  options: { allowedRoutineNames: Set<string>; renamedRoutines?: Map<string, string> }
): { practiceFlow: PracticeFlowBlock[] | undefined; changed: boolean } {
  if (!flow) {
    return { practiceFlow: flow, changed: false };
  }
  const next: PracticeFlowBlock[] = [];
  const seenRoutines = new Set<string>();
  let changed = false;

  for (const block of flow) {
    if (block.kind !== 'routine') {
      next.push(block);
      continue;
    }
    const resolved = resolveReconciledRoutineName(block.routineName ?? '', options);
    if (!resolved || seenRoutines.has(resolved.key)) {
      changed = true;
      continue;
    }
    seenRoutines.add(resolved.key);
    if (resolved.name !== block.routineName) {
      changed = true;
      next.push({ ...block, routineName: resolved.name });
    } else {
      next.push(block);
    }
  }

  if (!changed) {
    return { practiceFlow: flow, changed: false };
  }
  return { practiceFlow: next.length > 0 ? next : undefined, changed: true };
}

export function reconcileWorkoutRoutines(
  workout: Workout,
  options: { allowedRoutineNames: Set<string>; renamedRoutines?: Map<string, string> }
): { workout: Workout; changed: boolean } {
  const topRoutines = reconcileRoutineList(workout.routines, options);
  const topFlow = reconcileFlowBlocks(workout.practiceFlow, options);
  let anyDisciplineChanged = false;
  let nextDisciplineDetails = workout.disciplineDetails;

  if (workout.disciplineDetails) {
    const clonedDetails: Partial<Record<DisciplineId, DisciplineDayDetails>> = {
      ...workout.disciplineDetails,
    };
    for (const [discKey, details] of Object.entries(workout.disciplineDetails)) {
      if (!details) continue;
      const discRoutines = details.routines
        ? reconcileRoutineList(details.routines, options)
        : null;
      const discFlow = details.practiceFlow
        ? reconcileFlowBlocks(details.practiceFlow, options)
        : null;
      if (discRoutines?.changed || discFlow?.changed) {
        anyDisciplineChanged = true;
        clonedDetails[discKey as DisciplineId] = {
          ...details,
          ...(discRoutines ? { routines: discRoutines.routines } : {}),
          ...(discFlow ? { practiceFlow: discFlow.practiceFlow } : {}),
        };
      }
    }
    if (anyDisciplineChanged) {
      nextDisciplineDetails = clonedDetails;
    }
  }

  if (!topRoutines.changed && !topFlow.changed && !anyDisciplineChanged) {
    return { workout, changed: false };
  }

  return {
    workout: {
      ...workout,
      routines: topRoutines.routines,
      practiceFlow: topFlow.practiceFlow,
      ...(workout.disciplineDetails ? { disciplineDetails: nextDisciplineDetails } : {}),
    },
    changed: true,
  };
}

export function reconcilePlanTemplateRoutines(
  template: PlanTemplate,
  options: { allowedRoutineNames: Set<string>; renamedRoutines?: Map<string, string> }
): { template: PlanTemplate; changed: boolean } {
  let anyDayChanged = false;
  const nextDays = template.days.map((day) => {
    const dayRoutines = reconcileRoutineList(day.routines, options);
    const dayFlow = reconcileFlowBlocks(day.practiceFlow, options);
    if (!dayRoutines.changed && !dayFlow.changed) {
      return day;
    }
    anyDayChanged = true;
    return {
      ...day,
      routines: dayRoutines.routines,
      practiceFlow: dayFlow.practiceFlow,
    };
  });

  if (!anyDayChanged) {
    return { template, changed: false };
  }

  return {
    template: {
      ...template,
      days: nextDays,
    },
    changed: true,
  };
}

import type {
  AnyTrainingGroup,
  Athlete,
  Coach,
  DisciplineDayDetails,
  DisciplineId,
  GroupPrescription,
  PaceZone,
  PracticeFlowBlock,
  TeamSettings,
  TenantWorkoutType,
  TrainingBand,
  TrainingGroup,
  Workout,
  WorkoutCategory,
  WorkoutInputTemplate,
} from '../types/domain';

export interface DisciplineMeta {
  id: DisciplineId;
  label: string;
  shortLabel: string;
  description: string;
  defaultEvents: string[];
}

export const ALL_DISCIPLINES: DisciplineMeta[] = [
  {
    id: 'sprints',
    label: 'Sprints',
    shortLabel: 'Sprints',
    description: '60m, 100m, 200m, 400m & 4x100/4x200/4x400 relays',
    defaultEvents: ['60m', '100m', '200m', '400m', '4x100m', '4x200m', '4x400m'],
  },
  {
    id: 'hurdles',
    label: 'Hurdles',
    shortLabel: 'Hurdles',
    description: '100m/110m High Hurdles & 300m/400m Intermediate Hurdles',
    defaultEvents: ['100mH', '110mH', '300mH', '400mH'],
  },
  {
    id: 'mid_distance',
    label: 'Mid-Distance',
    shortLabel: 'Mid-D',
    description: '400m & 800m speed-endurance, 4x400m & 4x800m relays',
    defaultEvents: ['400m', '800m', '4x400m', '4x800m'],
  },
  {
    id: 'distance',
    label: 'Distance',
    shortLabel: 'Distance',
    description: '800m to 5K, XC/Track mileage progression & VDOT pacing',
    defaultEvents: ['800m', '1600m', '1 Mile', '3200m', '5K', '4x800m', 'DMR'],
  },
];

export const ALL_EVENT_OPTIONS: string[] = [
  '60m',
  '100m',
  '200m',
  '400m',
  '100mH',
  '110mH',
  '300mH',
  '400mH',
  '800m',
  '1500m',
  '1600m',
  '1 Mile',
  '3000m',
  '3000m Steeplechase',
  '3200m',
  '5000m',
  '5K',
  '6K',
  '8K',
  '10K',
  '10000m',
  '4x100m',
  '4x200m',
  '4x400m',
  '4x800m',
  'DMR',
  'Invite / Meet',
];

export const VALID_DISCIPLINE_IDS = new Set<DisciplineId>([
  'sprints',
  'hurdles',
  'mid_distance',
  'distance',
]);

export const DEFAULT_WORKOUT_TYPES: TenantWorkoutType[] = [
  {
    id: 'easy-base',
    label: 'Easy / Base Run',
    template: 'duration',
    enabled: true,
    disciplines: ['distance', 'mid_distance'],
    defaultPaceZone: 'Easy',
    supportsAutoCutdown: true,
  },
  {
    id: 'long-run',
    label: 'Long Run',
    template: 'duration',
    enabled: true,
    disciplines: ['distance', 'mid_distance'],
    defaultPaceZone: 'Easy',
    supportsAutoCutdown: true,
  },
  {
    id: 'tempo',
    label: 'Tempo',
    template: 'wu_main_cd',
    enabled: true,
    disciplines: ['distance', 'mid_distance'],
    defaultPaceZone: 'Tempo_30',
  },
  {
    id: 'progression',
    label: 'Progression',
    template: 'wu_main_cd',
    enabled: true,
    disciplines: ['distance', 'mid_distance'],
    defaultPaceZone: 'Tempo_30',
  },
  {
    id: 'ppm',
    label: 'PPM',
    template: 'wu_main_cd',
    enabled: true,
    disciplines: ['distance', 'mid_distance'],
    defaultPaceZone: '5K_1K',
  },
  {
    id: 'fartlek',
    label: 'Fartlek',
    template: 'reps_sets',
    enabled: true,
    disciplines: ['distance', 'mid_distance'],
    defaultPaceZone: '5K_1K',
  },
  {
    id: 'intervals',
    label: 'Intervals',
    template: 'reps_sets',
    enabled: true,
    disciplines: ['distance', 'mid_distance'],
    defaultPaceZone: 'vVO2_1K',
  },
  {
    id: 'block-starts',
    label: 'Block Starts / Accel',
    template: 'reps_sets',
    enabled: true,
    disciplines: ['sprints', 'hurdles'],
    defaultIntensityPct: 98,
  },
  {
    id: 'max-velocity',
    label: 'Max Velocity / Flys',
    template: 'reps_sets',
    enabled: true,
    disciplines: ['sprints', 'hurdles'],
    defaultIntensityPct: 100,
  },
  {
    id: 'speed-endurance',
    label: 'Speed Endurance',
    template: 'reps_sets',
    enabled: true,
    disciplines: ['sprints', 'hurdles', 'mid_distance'],
    defaultIntensityPct: 92,
  },
  {
    id: 'lactate-tolerance',
    label: 'Lactate Tolerance',
    template: 'reps_sets',
    enabled: true,
    disciplines: ['sprints', 'hurdles', 'mid_distance'],
    defaultIntensityPct: 90,
  },
  {
    id: 'extensive-tempo',
    label: 'Extensive Tempo',
    template: 'reps_sets',
    enabled: true,
    disciplines: ['sprints', 'hurdles', 'mid_distance'],
    defaultIntensityPct: 75,
  },
  {
    id: 'hurdle-rhythm',
    label: 'Hurdle Rhythm',
    template: 'freeform',
    enabled: true,
    disciplines: ['hurdles'],
  },
  {
    id: 'plyos-lift',
    label: 'Plyos / Lift',
    template: 'freeform',
    enabled: true,
    disciplines: ['sprints', 'hurdles', 'mid_distance', 'distance'],
  },
  {
    id: 'premeet',
    label: 'Premeet',
    template: 'duration',
    enabled: true,
    disciplines: ['distance', 'mid_distance', 'sprints', 'hurdles'],
    defaultPaceZone: 'Easy',
  },
  {
    id: 'race-meet',
    label: 'Race / Meet',
    template: 'race',
    enabled: true,
    disciplines: ['distance', 'mid_distance', 'sprints', 'hurdles'],
    defaultPaceZone: '5K_1K',
  },
  {
    id: 'recovery-xt',
    label: 'Recovery / XT',
    template: 'recovery',
    enabled: true,
    disciplines: ['distance', 'mid_distance', 'sprints', 'hurdles'],
    defaultPaceZone: 'Easy',
  },
  {
    id: 'off',
    label: 'Off',
    template: 'off',
    enabled: true,
    disciplines: ['distance', 'mid_distance', 'sprints', 'hurdles'],
    defaultPaceZone: 'Easy',
  },
];

const LEGACY_DISTANCE_CATEGORY_SET = new Set([
  'Easy / Base Run',
  'Long Run',
  'Tempo',
  'Progression',
  'PPM',
  'Fartlek',
  'Intervals',
  'Premeet',
  'Race / Meet',
  'Recovery / XT',
  'Off',
]);

export const DISCIPLINE_DISPLAY_ORDER: DisciplineId[] = [
  'distance',
  'mid_distance',
  'sprints',
  'hurdles',
];

export const DISTANCE_BAND_PRESETS: TrainingBand[] = [
  { id: 'Blue', name: 'Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
  { id: 'Red', name: 'Red', color: '#DC2626', discipline: 'distance', autoCascade: true },
  { id: 'Gold', name: 'Gold', color: '#C8A951', discipline: 'distance', autoCascade: true },
  { id: 'Green', name: 'Green', color: '#059669', discipline: 'distance', autoCascade: true },
  { id: 'Orange', name: 'Orange', color: '#F97316', discipline: 'distance', autoCascade: true },
];

export const SPRINT_HURDLE_BAND_PRESETS: TrainingBand[] = [
  {
    id: 'ShortSprints',
    name: 'Short Sprints',
    color: '#DC2626',
    discipline: 'sprints',
    autoCascade: false,
  },
  {
    id: 'LongSprints',
    name: 'Long Sprints (400m)',
    color: '#F97316',
    discipline: 'sprints',
    autoCascade: false,
  },
  {
    id: 'Hurdles',
    name: 'Hurdles',
    color: '#7C3AED',
    discipline: 'hurdles',
    autoCascade: false,
  },
];

export const MID_DISTANCE_BAND_PRESET: TrainingBand = {
  id: 'MidDistance',
  name: 'Mid-Distance (400/800)',
  color: '#0891B2',
  discipline: 'mid_distance',
  autoCascade: false,
};

export function getDefaultSubgroupsForDiscipline(discipline: DisciplineId): TrainingBand[] {
  if (discipline === 'distance') {
    return DISTANCE_BAND_PRESETS.map((b) => ({ ...b }));
  }
  if (discipline === 'mid_distance') {
    return [{ ...MID_DISTANCE_BAND_PRESET }];
  }
  return SPRINT_HURDLE_BAND_PRESETS.filter(
    (b) => (b.discipline ?? 'sprints') === discipline
  ).map((b) => ({ ...b }));
}

export function getDisciplineMeta(id: DisciplineId): DisciplineMeta {
  return ALL_DISCIPLINES.find((d) => d.id === id) ?? ALL_DISCIPLINES[3];
}

export function getDefaultEventsForDisciplines(disciplines: DisciplineId[]): string[] {
  const active = disciplines.length > 0 ? disciplines : (['distance'] as DisciplineId[]);
  const selected = new Set<string>();
  for (const dId of active) {
    for (const evt of getDisciplineMeta(dId).defaultEvents) {
      selected.add(evt);
    }
  }
  return ALL_EVENT_OPTIONS.filter((evt) => selected.has(evt));
}

export function getDefaultWorkoutTypesForDisciplines(
  disciplines: DisciplineId[]
): TenantWorkoutType[] {
  const active = disciplines.length > 0 ? disciplines : (['distance'] as DisciplineId[]);
  const isPureDistance = active.length === 1 && active[0] === 'distance';
  return DEFAULT_WORKOUT_TYPES.filter((wt) => {
    if (isPureDistance) return LEGACY_DISTANCE_CATEGORY_SET.has(wt.label);
    return wt.disciplines.some((d) => active.includes(d));
  }).map((wt) => ({ ...wt, disciplines: [...wt.disciplines] }));
}

export function getActiveWorkoutTypes(
  settings: Pick<TeamSettings, 'enabledDisciplines' | 'workoutTypes'>
): TenantWorkoutType[] {
  if (Array.isArray(settings.workoutTypes) && settings.workoutTypes.length > 0) {
    const enabled = settings.workoutTypes.filter((w) => w.enabled);
    if (enabled.length > 0) return enabled;
  }
  return getDefaultWorkoutTypesForDisciplines(settings.enabledDisciplines ?? ['distance']);
}

export function normalizeWorkoutCategory(raw: string | null | undefined): WorkoutCategory {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'Easy / Base Run';
  if (/^long(\s*\/\s*base)?\s*run$/i.test(trimmed) || /^long\s*\/\s*base$/i.test(trimmed)) {
    return 'Long Run';
  }
  if (/^(easy|base)(\s*\/\s*base)?\s*run$/i.test(trimmed) || /^easy$/i.test(trimmed)) {
    return 'Easy / Base Run';
  }
  if (
    /^(recovery|xt|cross[- ]?train)(\s*\/\s*(xt|recovery|cross[- ]?train))?$/i.test(trimmed)
  ) {
    return 'Recovery / XT';
  }
  if (/^pre[- ]?meet$/i.test(trimmed)) {
    return 'Premeet';
  }
  if (/^(race|meet)(\s*\/\s*(meet|race))?$/i.test(trimmed)) {
    return 'Race / Meet';
  }
  if (/^(off|rest)(\s*\/\s*(rest|off))?$/i.test(trimmed)) {
    return 'Off';
  }
  return trimmed as WorkoutCategory;
}

export function normalizeDisciplineDetailsMap(
  details: Partial<Record<DisciplineId, DisciplineDayDetails>> | undefined
): Partial<Record<DisciplineId, DisciplineDayDetails>> | undefined {
  if (!details || typeof details !== 'object') return undefined;
  const out: Partial<Record<DisciplineId, DisciplineDayDetails>> = {};
  for (const [disc, entry] of Object.entries(details) as [
    DisciplineId,
    DisciplineDayDetails | undefined,
  ][]) {
    if (!entry || typeof entry !== 'object') continue;
    out[disc] = {
      ...entry,
      ...(entry.workoutCategory
        ? { workoutCategory: normalizeWorkoutCategory(entry.workoutCategory) }
        : {}),
      ...(entry.routines ? { routines: [...entry.routines] } : {}),
      ...(entry.practiceFlow ? { practiceFlow: entry.practiceFlow.map((b) => ({ ...b })) } : {}),
    };
  }
  return out;
}

export function resolveWorkoutTemplate(
  category: WorkoutCategory,
  workoutTypes?: TenantWorkoutType[]
): WorkoutInputTemplate {
  const canonical = normalizeWorkoutCategory(category);
  const rawNorm = (category ?? '').trim().toLowerCase();
  const canonNorm = canonical.trim().toLowerCase();

  const customMatch = workoutTypes?.find((wt) => {
    const labelNorm = wt.label.trim().toLowerCase();
    return labelNorm === rawNorm || labelNorm === canonNorm;
  });
  if (customMatch) return customMatch.template;

  if (canonical === 'Off') return 'off';
  if (canonical === 'Race / Meet') return 'race';
  if (canonical === 'Recovery / XT') return 'recovery';
  if (canonical === 'Easy / Base Run' || canonical === 'Long Run' || canonical === 'Premeet') {
    return 'duration';
  }
  if (canonical === 'Tempo' || canonical === 'Progression' || canonical === 'PPM') {
    return 'wu_main_cd';
  }
  if (canonical === 'Fartlek' || canonical === 'Intervals') {
    return 'reps_sets';
  }

  const builtInMatch = DEFAULT_WORKOUT_TYPES.find(
    (wt) => wt.label.trim().toLowerCase() === canonNorm
  );
  if (builtInMatch) return builtInMatch.template;

  return 'freeform';
}

export function getBandDiscipline(band: TrainingBand | undefined): DisciplineId {
  return band?.discipline ?? 'distance';
}

export function doesBandAutoCascade(band: TrainingBand | undefined): boolean {
  if (!band) return true;
  if (typeof band.autoCascade === 'boolean') return band.autoCascade;
  const disc = getBandDiscipline(band);
  return disc === 'distance' || disc === 'mid_distance';
}

export function getSubgroupsForDiscipline<T extends TrainingGroup | TrainingBand>(
  bands: ReadonlyArray<T>,
  discipline: DisciplineId
): T[] {
  return bands.filter((b) => {
    const disc = typeof b === 'string' ? 'distance' : getBandDiscipline(b);
    return disc === discipline;
  });
}

export function getDisciplineLeaderBandId(
  bands: ReadonlyArray<TrainingGroup | TrainingBand>,
  discipline: DisciplineId
): TrainingGroup | null {
  const inDisc = getSubgroupsForDiscipline(bands, discipline);
  if (inDisc.length === 0) return null;
  const cascading = inDisc.find((b) => typeof b === 'string' || doesBandAutoCascade(b));
  const chosen = cascading ?? inDisc[0];
  return typeof chosen === 'string' ? chosen : chosen.id;
}

export function groupBandsByDiscipline(
  bands: TrainingBand[],
  enabledDisciplines?: DisciplineId[]
): Array<{ discipline: DisciplineMeta; bands: TrainingBand[]; isEnabled: boolean }> {
  const active =
    enabledDisciplines && enabledDisciplines.length > 0
      ? enabledDisciplines
      : (['distance'] as DisciplineId[]);
  const activeSet = new Set(active);
  const orderedIds: DisciplineId[] = [];
  for (const d of DISCIPLINE_DISPLAY_ORDER) {
    const hasBands = bands.some((b) => getBandDiscipline(b) === d);
    if (activeSet.has(d) || hasBands) {
      orderedIds.push(d);
    }
  }
  return orderedIds.map((d) => ({
    discipline: getDisciplineMeta(d),
    bands: bands.filter((b) => getBandDiscipline(b) === d),
    isEnabled: activeSet.has(d),
  }));
}

export function moveBandToDiscipline(
  bands: TrainingBand[],
  draggedBandId: string,
  targetDiscipline: DisciplineId,
  targetBandId?: string | null,
  position: 'before' | 'after' = 'before'
): TrainingBand[] {
  const dragged = bands.find((b) => b.id === draggedBandId);
  if (!dragged || targetBandId === draggedBandId) return bands;

  const prevDisc = getBandDiscipline(dragged);
  const { easyCutdownMin: _e, longCutdownMin: _l, ...draggedRest } = dragged;
  const updatedDragged: TrainingBand =
    prevDisc === targetDiscipline
      ? { ...dragged, discipline: targetDiscipline }
      : {
          ...draggedRest,
          discipline: targetDiscipline,
          autoCascade: targetDiscipline === 'distance' || targetDiscipline === 'mid_distance',
        };

  const without = bands.filter((b) => b.id !== draggedBandId);
  let insertIndex = -1;

  if (targetBandId) {
    const targetIdx = without.findIndex(
      (b) => b.id === targetBandId && getBandDiscipline(b) === targetDiscipline
    );
    if (targetIdx >= 0) {
      insertIndex = position === 'after' ? targetIdx + 1 : targetIdx;
    }
  }

  if (insertIndex < 0) {
    let lastDiscIdx = -1;
    without.forEach((b, idx) => {
      if (getBandDiscipline(b) === targetDiscipline) lastDiscIdx = idx;
    });
    insertIndex = lastDiscIdx >= 0 ? lastDiscIdx + 1 : without.length;
  }

  const next = [...without];
  next.splice(insertIndex, 0, updatedDragged);

  const affected = new Set<DisciplineId>([prevDisc, targetDiscipline]);
  const seenAffected = new Set<DisciplineId>();
  return next.map((b) => {
    const d = getBandDiscipline(b);
    if (!affected.has(d) || seenAffected.has(d)) return b;
    seenAffected.add(d);
    const { easyCutdownMin: _pe, longCutdownMin: _pl, ...rest } = b;
    return rest;
  });
}

export function getEnabledDisciplines(
  settings?: Pick<TeamSettings, 'enabledDisciplines' | 'trainingBands'> | null
): DisciplineId[] {
  if (settings?.enabledDisciplines && settings.enabledDisciplines.length > 0) {
    return settings.enabledDisciplines;
  }
  const fromBands = new Set<DisciplineId>();
  for (const band of settings?.trainingBands ?? []) {
    if (band.discipline) fromBands.add(band.discipline);
  }
  if (fromBands.size > 0) return Array.from(fromBands);
  return ['distance'];
}

export function getAthleteDisciplines(
  athlete: Pick<Athlete, 'trainingGroup' | 'disciplines'>,
  bands: TrainingBand[]
): DisciplineId[] {
  if (Array.isArray(athlete.disciplines) && athlete.disciplines.length > 0) {
    return athlete.disciplines;
  }
  const band = bands.find((b) => b.id === athlete.trainingGroup);
  return [getBandDiscipline(band)];
}

export function getCoachDisciplines(
  coach: Pick<Coach, 'disciplines'> | null | undefined,
  enabledDisciplines: DisciplineId[]
): DisciplineId[] {
  if (!coach?.disciplines || coach.disciplines.length === 0) {
    return enabledDisciplines;
  }
  const enabledSet = new Set(enabledDisciplines);
  const intersection = coach.disciplines.filter((d) => enabledSet.has(d));
  return intersection.length > 0 ? intersection : enabledDisciplines;
}

export function filterAthletesByDisciplines<
  T extends Pick<Athlete, 'trainingGroup' | 'disciplines'>,
>(athletes: T[], scopedDisciplines: DisciplineId[], bands: TrainingBand[]): T[] {
  if (scopedDisciplines.length === 0) return athletes;
  const scopeSet = new Set(scopedDisciplines);
  return athletes.filter((ath) =>
    getAthleteDisciplines(ath, bands).some((d) => scopeSet.has(d))
  );
}

export function filterBandsByDisciplines(
  bands: TrainingBand[],
  scopedDisciplines: DisciplineId[]
): TrainingBand[] {
  if (scopedDisciplines.length === 0) return bands;
  const scopeSet = new Set(scopedDisciplines);
  const matching = bands.filter((b) => scopeSet.has(getBandDiscipline(b)));
  return matching.length > 0 ? matching : bands;
}

export function resolveDisciplineDayDetails(
  workout: Workout,
  discipline: DisciplineId
): {
  practiceTime: string;
  location: string;
  isOyo: boolean;
  workoutCategory: WorkoutCategory;
  primaryPaceZone: PaceZone;
  routines: string[];
  practiceFlow?: PracticeFlowBlock[];
  stridesRx: string;
  coachNotes: string;
} {
  const override: DisciplineDayDetails | undefined = workout.disciplineDetails?.[discipline];
  return {
    practiceTime: override?.practiceTime ?? workout.practiceTime,
    location: override?.location ?? workout.location,
    isOyo: override?.isOyo ?? workout.isOyo,
    workoutCategory: override?.workoutCategory ?? workout.workoutCategory,
    primaryPaceZone: override?.primaryPaceZone ?? workout.primaryPaceZone,
    routines: override?.routines ?? workout.routines,
    ...(override?.practiceFlow
      ? { practiceFlow: override.practiceFlow.map((b) => ({ ...b })) }
      : workout.practiceFlow
        ? { practiceFlow: workout.practiceFlow.map((b) => ({ ...b })) }
        : {}),
    stridesRx: override?.stridesRx ?? workout.stridesRx,
    coachNotes: override?.coachNotes ?? workout.coachNotes,
  };
}

export function applyDisciplineDayDetailsToWorkout(
  workout: Workout,
  scopedDisciplines: DisciplineId[]
): Workout {
  if (scopedDisciplines.length === 0) return workout;
  const primaryDisc = scopedDisciplines[0];
  const resolved = resolveDisciplineDayDetails(workout, primaryDisc);
  return {
    ...workout,
    practiceTime: resolved.practiceTime,
    location: resolved.location,
    isOyo: resolved.isOyo,
    workoutCategory: resolved.workoutCategory,
    primaryPaceZone: resolved.primaryPaceZone,
    routines: [...resolved.routines],
    ...(resolved.practiceFlow
      ? { practiceFlow: resolved.practiceFlow.map((b) => ({ ...b })) }
      : {}),
    stridesRx: resolved.stridesRx,
    coachNotes: resolved.coachNotes,
  };
}

/**
 * Merges a scoped coach's edited Workout into an existing day without clobbering
 * other disciplines' group prescriptions or day-level practice details.
 */
export function mergeScopedWorkoutSave(params: {
  existing: Workout | undefined;
  edited: Workout;
  scopedBandIds: string[];
  scopedDisciplines: DisciplineId[];
  allBands: TrainingBand[];
}): Workout {
  const { existing, edited, scopedBandIds, scopedDisciplines, allBands } = params;
  const isFullTeam =
    allBands.length === 0 || allBands.every((b) => scopedBandIds.includes(b.id));

  if (!existing) {
    if (isFullTeam && scopedDisciplines.length <= 1) {
      return edited;
    }
    const nextDetails: Partial<Record<DisciplineId, DisciplineDayDetails>> = {
      ...(edited.disciplineDetails ?? {}),
    };
    for (const d of scopedDisciplines) {
      nextDetails[d] = {
        practiceTime: edited.practiceTime,
        location: edited.location,
        isOyo: edited.isOyo,
        workoutCategory: edited.workoutCategory,
        primaryPaceZone: edited.primaryPaceZone,
        routines: [...edited.routines],
        ...(edited.practiceFlow?.length
          ? { practiceFlow: edited.practiceFlow.map((b) => ({ ...b })) }
          : {}),
        stridesRx: edited.stridesRx,
        coachNotes: edited.coachNotes,
      };
    }
    return {
      ...edited,
      disciplineDetails: nextDetails,
    };
  }

  const scopedSet = new Set(scopedBandIds);
  const mergedPrescriptions: Partial<Record<AnyTrainingGroup, GroupPrescription>> = {
    ...existing.groupPrescriptions,
  };

  for (const [key, rx] of Object.entries(edited.groupPrescriptions) as [
    AnyTrainingGroup,
    GroupPrescription | undefined,
  ][]) {
    if (isFullTeam || scopedSet.has(key)) {
      if (rx) {
        mergedPrescriptions[key] = rx;
      } else {
        delete mergedPrescriptions[key];
      }
    }
  }

  const nextDetails: Partial<Record<DisciplineId, DisciplineDayDetails>> = {
    ...(existing.disciplineDetails ?? {}),
    ...(edited.disciplineDetails ?? {}),
  };

  // Before updating scoped disciplines, snapshot existing top-level day details for any
  // untouched discipline present on the team that didn't yet have an explicit entry.
  const otherDisciplines = Array.from(
    new Set(allBands.map((b) => getBandDiscipline(b)))
  ).filter((d) => !scopedDisciplines.includes(d));

  for (const otherDisc of otherDisciplines) {
    if (!nextDetails[otherDisc]) {
      nextDetails[otherDisc] = {
        practiceTime: existing.practiceTime,
        location: existing.location,
        isOyo: existing.isOyo,
        workoutCategory: existing.workoutCategory,
        primaryPaceZone: existing.primaryPaceZone,
        routines: [...existing.routines],
        ...(existing.practiceFlow?.length
          ? { practiceFlow: existing.practiceFlow.map((b) => ({ ...b })) }
          : {}),
        stridesRx: existing.stridesRx,
        coachNotes: existing.coachNotes,
      };
    }
  }

  for (const disc of scopedDisciplines) {
    nextDetails[disc] = {
      practiceTime: edited.practiceTime,
      location: edited.location,
      isOyo: edited.isOyo,
      workoutCategory: edited.workoutCategory,
      primaryPaceZone: edited.primaryPaceZone,
      routines: [...edited.routines],
      ...(edited.practiceFlow?.length
        ? { practiceFlow: edited.practiceFlow.map((b) => ({ ...b })) }
        : {}),
      stridesRx: edited.stridesRx,
      coachNotes: edited.coachNotes,
    };
  }

  const baseForTopLevel = isFullTeam ? edited : existing;
  return {
    ...baseForTopLevel,
    id: existing.id,
    weekNum: edited.weekNum,
    phase: edited.phase,
    groupPrescriptions: mergedPrescriptions,
    structuredSteps: isFullTeam ? edited.structuredSteps : existing.structuredSteps,
    customAthletePaces: {
      ...existing.customAthletePaces,
      ...edited.customAthletePaces,
    },
    disciplineDetails: nextDetails,
  };
}

const BUILTIN_SPRINT_HURDLE_ROUTINE_IDS = new Set([
  'routine-sprint-dynamic-wu',
  'routine-sprint-wickets',
  'routine-hurdle-mobility',
  'routine-block-starts',
  'routine-plyo-bounding',
  'routine-sprint-cooldown',
]);

function getExpectedPresetBandsForDisciplines(disciplines: DisciplineId[]): TrainingBand[] {
  const discSet = new Set(disciplines);
  const presets = SPRINT_HURDLE_BAND_PRESETS.filter((b) =>
    discSet.has(b.discipline ?? 'sprints')
  );
  if (discSet.has('mid_distance')) {
    presets.push(MID_DISTANCE_BAND_PRESET);
  }
  return presets;
}

export function needsSprintHurdleDefaults(
  settings: Pick<
    TeamSettings,
    'coachingMode' | 'enabledDisciplines' | 'trainingBands' | 'workoutTypes'
  >
): boolean {
  if (settings.coachingMode === 'adult') return false;
  const enabled = getEnabledDisciplines(settings);
  if (!enabled.includes('sprints') && !enabled.includes('hurdles')) {
    return false;
  }
  const existingIds = new Set(settings.trainingBands.map((b) => b.id.toLowerCase()));
  const expectedBands = SPRINT_HURDLE_BAND_PRESETS.filter((b) =>
    enabled.includes(b.discipline ?? 'sprints')
  );
  const missingBand = expectedBands.some((b) => !existingIds.has(b.id.toLowerCase()));
  const activeWorkouts = getActiveWorkoutTypes(settings);
  const hasRepsSets = activeWorkouts.some((w) => w.template === 'reps_sets');
  return missingBand || !hasRepsSets;
}

/**
 * One-click helper to populate Sprint/Hurdle preset bands, race events, workout types,
 * and unhide built-in Sprint/Hurdle routines without clobbering existing custom data.
 */
export function buildSprintHurdleSetupPatch(
  current: TeamSettings,
  disciplines?: DisciplineId[]
): Partial<TeamSettings> {
  const discs =
    disciplines && disciplines.length > 0 ? disciplines : getEnabledDisciplines(current);

  // 1. Add missing preset bands for enabled disciplines
  const expectedBands = getExpectedPresetBandsForDisciplines(discs);
  const existingBandIds = new Set(current.trainingBands.map((b) => b.id.toLowerCase()));
  const nextBands = [
    ...current.trainingBands.map((b) => ({ ...b })),
    ...expectedBands
      .filter((p) => !existingBandIds.has(p.id.toLowerCase()))
      .map((b) => ({ ...b })),
  ];

  // 2. Merge default events for enabled disciplines
  const defaultEvents = getDefaultEventsForDisciplines(discs);
  const mergedEventSet = new Set([...(current.enabledEvents ?? []), ...defaultEvents]);
  const nextEvents = ALL_EVENT_OPTIONS.filter((evt) => mergedEventSet.has(evt));

  // 3. Merge built-in workout types for enabled disciplines while preserving custom types
  const existingTypes =
    current.workoutTypes && current.workoutTypes.length > 0
      ? current.workoutTypes
      : getDefaultWorkoutTypesForDisciplines(['distance']);
  const defaultsForDiscs = getDefaultWorkoutTypesForDisciplines(discs);
  const defaultMap = new Map(defaultsForDiscs.map((wt) => [wt.id, wt]));
  const existingIds = new Set(existingTypes.map((wt) => wt.id));

  const nextWorkoutTypes: TenantWorkoutType[] = [
    ...existingTypes.map((wt) =>
      defaultMap.has(wt.id) ? { ...wt, enabled: true } : { ...wt }
    ),
    ...defaultsForDiscs
      .filter((wt) => !existingIds.has(wt.id))
      .map((wt) => ({ ...wt, disciplines: [...wt.disciplines] })),
  ];

  // 4. Ensure built-in sprint/hurdle routines are not hidden
  const nextHidden =
    current.hiddenRoutineIds && current.hiddenRoutineIds.length > 0
      ? current.hiddenRoutineIds.filter((id) => !BUILTIN_SPRINT_HURDLE_ROUTINE_IDS.has(id))
      : undefined;

  return {
    trainingBands: nextBands,
    enabledEvents: nextEvents,
    workoutTypes: nextWorkoutTypes,
    ...(nextHidden !== undefined ? { hiddenRoutineIds: nextHidden } : {}),
  };
}

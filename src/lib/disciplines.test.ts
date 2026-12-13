import { describe, expect, it } from 'vitest';
import type { Athlete, Coach, TeamSettings, TrainingBand, Workout } from '../types/domain';
import {
  MID_DISTANCE_BAND_PRESET,
  buildSprintHurdleSetupPatch,
  normalizeWorkoutCategory,
  filterAthletesByDisciplines,
  filterBandsByDisciplines,
  getAthleteDisciplines,
  getCoachDisciplines,
  getDefaultEventsForDisciplines,
  getDefaultSubgroupsForDiscipline,
  getDefaultWorkoutTypesForDisciplines,
  getDisciplineLeaderBandId,
  getSubgroupsForDiscipline,
  groupBandsByDiscipline,
  mergeScopedWorkoutSave,
  moveBandToDiscipline,
  needsSprintHurdleDefaults,
  resolveDisciplineDayDetails,
  resolveWorkoutTemplate,
} from './disciplines';

const BANDS: TrainingBand[] = [
  { id: 'Blue', name: 'Distance Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
  { id: 'Red', name: 'Distance Red', color: '#DC2626', discipline: 'distance', autoCascade: true },
  { id: 'MidD', name: 'Mid-Distance', color: '#0891B2', discipline: 'mid_distance', autoCascade: false },
  { id: 'ShortSprints', name: 'Short Sprints', color: '#EA580C', discipline: 'sprints', autoCascade: false },
  { id: 'Hurdles', name: 'Hurdles', color: '#7C3AED', discipline: 'hurdles', autoCascade: false },
];

const ATHLETES: Athlete[] = [
  {
    id: 'A-DIST',
    firstName: 'Liam',
    lastName: 'Grant',
    displayName: 'Liam Grant',
    aliases: [],
    gradYear: 2027,
    gender: 'M',
    trainingGroup: 'Blue',
    postseasonGroup: null,
    manualVdot: 55,
    isActive: true,
    disciplines: ['distance'],
  },
  {
    id: 'A-CROSS',
    firstName: 'Maya',
    lastName: 'Chen',
    displayName: 'Maya Chen',
    aliases: [],
    gradYear: 2027,
    gender: 'F',
    trainingGroup: 'MidD',
    postseasonGroup: null,
    manualVdot: 52,
    isActive: true,
    disciplines: ['mid_distance', 'distance'],
  },
  {
    id: 'A-SPR',
    firstName: 'Jalen',
    lastName: 'Brooks',
    displayName: 'Jalen Brooks',
    aliases: [],
    gradYear: 2028,
    gender: 'M',
    trainingGroup: 'ShortSprints',
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
  },
  {
    id: 'A-HURD',
    firstName: 'Zoe',
    lastName: 'Vance',
    displayName: 'Zoe Vance',
    aliases: [],
    gradYear: 2027,
    gender: 'F',
    trainingGroup: 'Hurdles',
    postseasonGroup: null,
    manualVdot: null,
    isActive: true,
    disciplines: ['hurdles', 'sprints'],
  },
];

describe('multi-discipline & coach scoping helpers', () => {
  it('derives events and workout types per enabled discipline cleanly', () => {
    const distOnlyTypes = getDefaultWorkoutTypesForDisciplines(['distance']);
    expect(distOnlyTypes.map((t) => t.label)).toContain('Easy / Base Run');
    expect(distOnlyTypes.map((t) => t.label)).not.toContain('Block Starts / Accel');

    const sprintHurdleTypes = getDefaultWorkoutTypesForDisciplines(['sprints', 'hurdles']);
    expect(sprintHurdleTypes.map((t) => t.label)).toEqual(
      expect.arrayContaining(['Block Starts / Accel', 'Max Velocity / Flys', 'Hurdle Rhythm'])
    );

    const events = getDefaultEventsForDisciplines(['sprints', 'hurdles']);
    expect(events).toEqual(expect.arrayContaining(['100m', '200m', '400m', '110mH', '300mH']));
    expect(events).not.toContain('5K');

    const midDistEvents = getDefaultEventsForDisciplines(['mid_distance']);
    expect(midDistEvents).toEqual(['400m', '800m', '4x400m', '4x800m']);
    expect(midDistEvents).not.toContain('1600m');
    expect(midDistEvents).not.toContain('1 Mile');
    expect(MID_DISTANCE_BAND_PRESET.name).toBe('Mid-Distance (400/800)');
  });

  it('scopes coaches, bands, and crossover athletes cleanly by discipline', () => {
    expect(getAthleteDisciplines(ATHLETES[2], BANDS)).toEqual(['sprints']);
    expect(getAthleteDisciplines(ATHLETES[1], BANDS)).toEqual(['mid_distance', 'distance']);

    const distCoach: Coach = {
      id: 'C1',
      firstName: 'Brian',
      lastName: 'Gross',
      displayName: 'Brian Gross',
      roleTitle: 'Distance Coach',
      isActive: true,
      disciplines: ['distance'],
    };
    const headCoach: Coach = {
      id: 'C2',
      firstName: 'John',
      lastName: "O'Hara",
      displayName: "John O'Hara",
      roleTitle: 'Head Coach',
      isActive: true,
      disciplines: ['sprints', 'hurdles', 'mid_distance'],
    };

    const enabled: ('sprints' | 'hurdles' | 'mid_distance' | 'distance')[] = [
      'sprints',
      'hurdles',
      'mid_distance',
      'distance',
    ];
    const brianScope = getCoachDisciplines(distCoach, enabled);
    const johnScope = getCoachDisciplines(headCoach, enabled);

    expect(filterBandsByDisciplines(BANDS, brianScope).map((b) => b.id)).toEqual(['Blue', 'Red']);
    expect(filterBandsByDisciplines(BANDS, johnScope).map((b) => b.id)).toEqual([
      'MidD',
      'ShortSprints',
      'Hurdles',
    ]);

    // Crossover Mid-D + Distance athlete appears in BOTH Brian's and John's rosters
    expect(filterAthletesByDisciplines(ATHLETES, brianScope, BANDS).map((a) => a.id)).toEqual([
      'A-DIST',
      'A-CROSS',
    ]);
    expect(filterAthletesByDisciplines(ATHLETES, johnScope, BANDS).map((a) => a.id)).toEqual([
      'A-CROSS',
      'A-SPR',
      'A-HURD',
    ]);
  });

  it('merges scoped same-day workout saves without overwriting other disciplines', () => {
    const existing: Workout = {
      id: 'W-1',
      workoutDate: '2027-04-06',
      seasonId: 'S1',
      weekNum: 4,
      phase: 'In Season',
      practiceTime: '3:30p',
      location: 'Fort Harrison',
      isOyo: false,
      workoutCategory: 'Easy / Base Run',
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: {
        Blue: { title: '42 min Easy Run', details: '' },
        Red: { title: '39 min Easy Run', details: '' },
      },
      structuredSteps: [],
      stridesRx: '4 x 20s',
      routines: ['Alpha Easy'],
      customAthletePaces: {},
      coachNotes: 'Bring water',
    };

    const johnEdit: Workout = {
      ...existing,
      location: 'Cathedral Track',
      practiceTime: '3:45p',
      workoutCategory: 'Block Starts / Accel',
      routines: ['Sprint Warmup'],
      coachNotes: 'Spikes on turf',
      groupPrescriptions: {
        ShortSprints: { title: '4 x 30m @ 98%', details: '4 x 30m @ 98% (3m rest)' },
        Hurdles: {
          title: '5 x 3H 3-step',
          details: '36" height',
          workoutCategory: 'Hurdle Rhythm',
        },
      },
    };

    const merged = mergeScopedWorkoutSave({
      existing,
      edited: johnEdit,
      scopedBandIds: ['ShortSprints', 'Hurdles'],
      scopedDisciplines: ['sprints', 'hurdles'],
      allBands: BANDS,
    });

    // Preserves Brian's Distance cells AND Fort Harrison details
    expect(merged.groupPrescriptions.Blue?.title).toBe('42 min Easy Run');
    expect(merged.groupPrescriptions.ShortSprints?.title).toBe('4 x 30m @ 98%');
    expect(merged.groupPrescriptions.Hurdles?.workoutCategory).toBe('Hurdle Rhythm');
    expect(resolveDisciplineDayDetails(merged, 'distance').location).toBe('Fort Harrison');
    expect(resolveDisciplineDayDetails(merged, 'sprints').location).toBe('Cathedral Track');
    expect(resolveDisciplineDayDetails(merged, 'hurdles').workoutCategory).toBe(
      'Block Starts / Accel'
    );
  });

  it('preserves independent practiceFlow sequences per discipline on same-day saves', () => {
    const existing: Workout = {
      id: 'W-flow-1',
      workoutDate: '2027-04-06',
      seasonId: 'season-2027-track',
      weekNum: 4,
      phase: 'In Season',
      practiceTime: '3:30 – 5:00p',
      location: 'Fort Harrison',
      isOyo: false,
      workoutCategory: 'Easy / Base Run',
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: { Blue: { title: '40 min Easy Run', details: '' } },
      structuredSteps: [],
      stridesRx: '4 x 20s',
      routines: ['Alpha Easy'],
      practiceFlow: [{ kind: 'workout' }, { kind: 'strides' }, { kind: 'routine', routineName: 'Alpha Easy' }],
      customAthletePaces: {},
      coachNotes: '',
    };

    const johnEdit: Workout = {
      ...existing,
      location: 'Cathedral Track',
      workoutCategory: 'Hurdle Rhythm',
      routines: ['Dynamic Sprint Warmup', 'Hurdle Mobility'],
      practiceFlow: [
        { kind: 'routine', routineName: 'Dynamic Sprint Warmup' },
        { kind: 'routine', routineName: 'Hurdle Mobility' },
        { kind: 'workout' },
      ],
      groupPrescriptions: {
        Hurdles: { title: '4 x 5H @ 33" (3-step)', details: 'Discounted -2 ft' },
      },
    };

    const merged = mergeScopedWorkoutSave({
      existing,
      edited: johnEdit,
      scopedBandIds: ['Hurdles'],
      scopedDisciplines: ['hurdles'],
      allBands: BANDS,
    });

    expect(resolveDisciplineDayDetails(merged, 'distance').practiceFlow).toEqual([
      { kind: 'workout' },
      { kind: 'strides' },
      { kind: 'routine', routineName: 'Alpha Easy' },
    ]);
    expect(resolveDisciplineDayDetails(merged, 'hurdles').practiceFlow).toEqual([
      { kind: 'routine', routineName: 'Dynamic Sprint Warmup' },
      { kind: 'routine', routineName: 'Hurdle Mobility' },
      { kind: 'workout' },
    ]);
  });

  it('resolves workout input templates for built-in and custom tenant categories', () => {
    expect(normalizeWorkoutCategory('Long / Base Run')).toBe('Long Run');
    expect(normalizeWorkoutCategory('Easy Run')).toBe('Easy / Base Run');
    expect(normalizeWorkoutCategory('Pre-meet')).toBe('Premeet');
    expect(normalizeWorkoutCategory('Wicket Runs')).toBe('Wicket Runs');
    expect(resolveWorkoutTemplate('Long / Base Run')).toBe('duration');
    expect(resolveWorkoutTemplate('Block Starts / Accel')).toBe('reps_sets');
    expect(resolveWorkoutTemplate('Hurdle Rhythm')).toBe('freeform');
    expect(
      resolveWorkoutTemplate('Wicket Runs', [
        {
          id: 'custom-wickets',
          label: 'Wicket Runs',
          template: 'freeform',
          enabled: true,
          disciplines: ['sprints'],
          isCustom: true,
        },
      ])
    ).toBe('freeform');
    expect(
      resolveWorkoutTemplate('Fartlek', [
        {
          id: 'fartlek',
          label: 'Fartlek',
          template: 'freeform',
          enabled: true,
          disciplines: ['distance'],
        },
      ])
    ).toBe('freeform');
  });

  it('detects missing Sprint/Hurdle defaults and builds a 1-click setup patch without dropping custom types', () => {
    const baseSettings: TeamSettings = {
      coachingMode: 'high_school',
      teamName: 'Cathedral Track & XC',
      teamSubtitle: 'Track & Field',
      primaryColor: '#0B1D3A',
      accentColor: '#C8A951',
      logoType: 'icon',
      logoIcon: 'Shield',
      logoDataUrl: null,
      enabledDisciplines: ['distance', 'sprints', 'hurdles'],
      trainingBands: [{ id: 'Blue', name: 'Blue', color: '#2563EB' }],
      workoutTypes: [
        {
          id: 'custom-hill-sprints',
          label: 'Hill Sprints',
          template: 'reps_sets',
          enabled: false,
          disciplines: ['sprints'],
          isCustom: true,
        },
      ],
      hiddenRoutineIds: ['routine-sprint-dynamic-wu', 'routine-barefoot'],
    };

    expect(needsSprintHurdleDefaults(baseSettings)).toBe(true);

    const patch = buildSprintHurdleSetupPatch(baseSettings, ['distance', 'sprints', 'hurdles']);
    expect(patch.trainingBands?.some((b) => b.id === 'ShortSprints')).toBe(true);
    expect(patch.trainingBands?.some((b) => b.id === 'Hurdles')).toBe(true);
    expect(patch.enabledEvents).toContain('100m');
    expect(patch.enabledEvents).toContain('110mH');
    expect(patch.workoutTypes?.some((w) => w.id === 'custom-hill-sprints')).toBe(true);
    expect(patch.workoutTypes?.some((w) => w.label === 'Block Starts / Accel' && w.enabled)).toBe(
      true
    );
    expect(patch.hiddenRoutineIds).toEqual(['routine-barefoot']);

    expect(
      needsSprintHurdleDefaults({
        ...baseSettings,
        ...patch,
      })
    ).toBe(false);
  });

  it('groups subgroups by discipline and resolves per-discipline leaders', () => {
    const distanceDefaults = getDefaultSubgroupsForDiscipline('distance');
    expect(distanceDefaults.map((b) => b.id)).toEqual(['Blue', 'Red', 'Gold', 'Green', 'Orange']);
    expect(distanceDefaults.every((b) => b.discipline === 'distance' && b.autoCascade === true)).toBe(
      true
    );
    expect(getDefaultSubgroupsForDiscipline('sprints').map((b) => b.id)).toEqual([
      'ShortSprints',
      'LongSprints',
    ]);
    expect(getDefaultSubgroupsForDiscipline('hurdles').map((b) => b.id)).toEqual(['Hurdles']);
    expect(getDefaultSubgroupsForDiscipline('mid_distance').map((b) => b.id)).toEqual([
      'MidDistance',
    ]);

    const mixed: TrainingBand[] = [
      { id: 'ShortSprints', name: 'Short Sprints', color: '#DC2626', discipline: 'sprints', autoCascade: false },
      { id: 'LongSprints', name: 'Long Sprints', color: '#F97316', discipline: 'sprints', autoCascade: true },
      { id: 'Blue', name: 'Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
      { id: 'Red', name: 'Red', color: '#DC2626', discipline: 'distance', autoCascade: true },
    ];

    expect(getSubgroupsForDiscipline(mixed, 'distance').map((b) => b.id)).toEqual(['Blue', 'Red']);
    expect(getSubgroupsForDiscipline(mixed, 'sprints').map((b) => b.id)).toEqual([
      'ShortSprints',
      'LongSprints',
    ]);
    expect(getDisciplineLeaderBandId(mixed, 'distance')).toBe('Blue');
    expect(getDisciplineLeaderBandId(mixed, 'sprints')).toBe('LongSprints');
    expect(getDisciplineLeaderBandId(mixed, 'hurdles')).toBeNull();

    const grouped = groupBandsByDiscipline(mixed, ['distance', 'hurdles']);
    expect(grouped.map((g) => `${g.discipline.id}:${g.bands.length}:${g.isEnabled}`)).toEqual([
      'distance:2:true',
      'sprints:2:false',
      'hurdles:0:true',
    ]);
  });

  it('reorders bands within a discipline and nests bands across disciplines via drag-and-drop', () => {
    const bands: TrainingBand[] = [
      { id: 'Blue', name: 'Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
      { id: 'Red', name: 'Red', color: '#DC2626', discipline: 'distance', autoCascade: true, easyCutdownMin: 3, longCutdownMin: 5 },
      { id: 'ShortSprints', name: 'Short Sprints', color: '#DC2626', discipline: 'sprints', autoCascade: false },
    ];

    // Reorder Red before Blue -> Red becomes Distance leader with cutdown overrides stripped
    const reordered = moveBandToDiscipline(bands, 'Red', 'distance', 'Blue', 'before');
    expect(reordered.map((b) => b.id)).toEqual(['Red', 'Blue', 'ShortSprints']);
    expect(reordered[0].easyCutdownMin).toBeUndefined();
    expect(reordered[0].longCutdownMin).toBeUndefined();

    // Drag Red into Hurdles (empty discipline) -> updates discipline and sets autoCascade: false
    const nestedToHurdles = moveBandToDiscipline(bands, 'Red', 'hurdles');
    const movedRed = nestedToHurdles.find((b) => b.id === 'Red')!;
    expect(movedRed.discipline).toBe('hurdles');
    expect(movedRed.autoCascade).toBe(false);
    expect(movedRed.easyCutdownMin).toBeUndefined();

    // Drag ShortSprints into Distance after Blue -> updates discipline & turns step-down on
    const nestedToDistance = moveBandToDiscipline(bands, 'ShortSprints', 'distance', 'Blue', 'after');
    expect(nestedToDistance.map((b) => b.id)).toEqual(['Blue', 'ShortSprints', 'Red']);
    expect(nestedToDistance[1].discipline).toBe('distance');
    expect(nestedToDistance[1].autoCascade).toBe(true);
  });
});

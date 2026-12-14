import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import {
  buildSeasonFromMilestones,
  buildSeasonMilestoneEvents,
  buildSportDefaultTeamSettingsPatch,
  computeLeveledPrescription,
  computeSeasonPhase,
  estimatePrescribedMinutesAndMiles,
  getAutoStridesForWeek,
  getBandCutdownMinutes,
  getUniformBandStep,
  isNonRunningCrossTraining,
  resolveEffectiveGroupDay,
  resolveGroupPrescription,
  resolveStateMeetDate,
  sanitizeWorkoutOnCategoryChange,
  validateSeasonMilestoneDates,
} from './schedule';
import { getVdotEntry } from './vdot';
import type { Season, TeamEvent, TrainingBand, Workout } from '../types/domain';

const SAMPLE_WORKOUT: Workout = {
  id: 'W-TEST-1',
  workoutDate: '2026-11-25',
  seasonId: 'S1',
  weekNum: 4,
  phase: 'Pre-Season',
  practiceTime: 'On Your Own',
  location: 'OYO',
  isOyo: true,
  workoutCategory: 'Tempo',
  primaryPaceZone: 'Tempo_30',
  repDistanceM: null,
  groupPrescriptions: {
    Blue: { title: '35 min Tempo', details: 'WU: 10 min • 15 min Tempo • CD: 10 min' },
  },
  structuredSteps: [],
  stridesRx: '',
  routines: ['Alpha Easy'],
  customAthletePaces: {},
  coachNotes: '',
};

describe('Schedule engine', () => {
  it('applies Easy (-3 min) and Long (-5 min) group step-down across Blue -> Orange', () => {
    const easyWorkout: Workout = {
      ...SAMPLE_WORKOUT,
      workoutCategory: 'Easy / Base Run',
      primaryPaceZone: 'Easy',
      groupPrescriptions: {
        Blue: { title: '40 min Easy Run', details: '' },
      },
    };
    expect(resolveGroupPrescription(easyWorkout, 'Blue').title).toBe('40 min Easy Run');
    expect(resolveGroupPrescription(easyWorkout, 'Red').title).toBe('37 min Easy Run');
    expect(resolveGroupPrescription(easyWorkout, 'Gold').title).toBe('34 min Easy Run');
    expect(resolveGroupPrescription(easyWorkout, 'Green').title).toBe('31 min Easy Run');
    expect(resolveGroupPrescription(easyWorkout, 'Orange').title).toBe('28 min Easy Run');

    const longWorkout: Workout = {
      ...easyWorkout,
      workoutCategory: 'Long Run',
      groupPrescriptions: {
        Blue: { title: '60 min Long Run', details: '' },
      },
    };
    expect(resolveGroupPrescription(longWorkout, 'Red').title).toBe('55 min Long Run');
    expect(resolveGroupPrescription(longWorkout, 'Orange').title).toBe('40 min Long Run');
  });

  it('clears stale WU/Tempo/CD details when switching to Easy / Base Run (Version 40 guard)', () => {
    const cleaned = sanitizeWorkoutOnCategoryChange(SAMPLE_WORKOUT, 'Easy / Base Run');
    expect(cleaned.workoutCategory).toBe('Easy / Base Run');
    expect(cleaned.primaryPaceZone).toBe('Easy');
    expect(cleaned.groupPrescriptions.Blue?.details).toBe('');

    const raceUpdated = sanitizeWorkoutOnCategoryChange(cleaned, 'Race / Meet');
    expect(raceUpdated.primaryPaceZone).toBe('5K_1K');
  });

  it('computes weekly auto-strides tiers and suppresses them on Race/Off/Interval days', () => {
    expect(getAutoStridesForWeek(2, 'Easy / Base Run')).toBe('4 x 20 seconds at 5k effort');
    expect(getAutoStridesForWeek(8, 'Premeet')).toContain('3200m effort');
    expect(getAutoStridesForWeek(4, 'Race / Meet')).toBe('');
    expect(getAutoStridesForWeek(4, 'Off')).toBe('');
    expect(getAutoStridesForWeek(4, 'Intervals')).toBe('');
  });

  it('estimates miles from prescribed minutes for quick Workout Log pre-fill', () => {
    const vdot50 = getVdotEntry(50, VDOT_TABLE);
    const est = estimatePrescribedMinutesAndMiles(
      { title: '40 min Easy Run', details: '' },
      vdot50
    );
    expect(est.minutes).toBe(40);
    expect(est.miles).toBeGreaterThan(4.0);
    expect(est.miles).toBeLessThan(5.5);
  });

  it('computes Postseason only inside [postseasonStart, endDate] and not after season ends', () => {
    const xcSeason: Season = {
      id: 'S-XC-26',
      name: '2026 XC',
      sport: 'XC',
      startDate: '2026-08-03',
      endDate: '2026-10-31',
      stateMeetDate: '2026-10-31',
      preseasonStart: '2026-06-01',
      inSeasonStart: '2026-08-03',
      compStartDate: '2026-09-28',
      postseasonStart: '2026-10-12',
      finishDate: '2026-10-31',
      isActive: true,
    };

    expect(computeSeasonPhase('2026-10-20', xcSeason).phase).toBe('Postseason');
    expect(computeSeasonPhase('2026-12-04', xcSeason).phase).toBe('Pre-Season');
  });

  it('scales Easy (-3m) and Long (-5m) leveling cleanly across custom 3-band and 6-band rosters', () => {
    const threeBands = ['VarsityA', 'VarsityB', 'Freshmen'];
    const customEasy: Workout = {
      ...SAMPLE_WORKOUT,
      workoutCategory: 'Easy / Base Run',
      groupPrescriptions: {
        VarsityA: { title: '45 min Easy Run', details: '' },
      },
    };
    expect(resolveGroupPrescription(customEasy, 'VarsityA', false, threeBands).title).toBe(
      '45 min Easy Run'
    );
    expect(resolveGroupPrescription(customEasy, 'VarsityB', false, threeBands).title).toBe(
      '42 min Easy Run'
    );
    expect(resolveGroupPrescription(customEasy, 'Freshmen', false, threeBands).title).toBe(
      '39 min Easy Run'
    );

    const sixBands = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'];
    const leveledLong = computeLeveledPrescription(
      { title: '65 min Long Run', details: '' },
      'B6',
      'Long Run',
      sixBands
    );
    expect(leveledLong.title).toBe('40 min Long Run');
  });

  it('honors custom uniform and non-uniform Easy/Long cut-downs from TrainingBand config', () => {
    const customBands: TrainingBand[] = [
      { id: 'Blue', name: 'Varsity', color: '#2563EB' },
      { id: 'Red', name: 'Red', color: '#DC2626', easyCutdownMin: 2, longCutdownMin: 0 },
      { id: 'Gold', name: 'Gold', color: '#C8A951', easyCutdownMin: 7, longCutdownMin: 12 },
    ];

    expect(getBandCutdownMinutes('Blue', false, customBands)).toBe(0);
    expect(getBandCutdownMinutes('Red', false, customBands)).toBe(2);
    expect(getBandCutdownMinutes('Red', true, customBands)).toBe(0);
    expect(getBandCutdownMinutes('Gold', false, customBands)).toBe(7);
    expect(getBandCutdownMinutes('Gold', true, customBands)).toBe(12);
    expect(getUniformBandStep(customBands, false)).toBeNull();

    const evenBands: TrainingBand[] = [
      { id: 'Blue', name: 'Blue', color: '#2563EB' },
      { id: 'Red', name: 'Red', color: '#DC2626', easyCutdownMin: 4, longCutdownMin: 6 },
      { id: 'Gold', name: 'Gold', color: '#C8A951', easyCutdownMin: 8, longCutdownMin: 12 },
    ];
    expect(getUniformBandStep(evenBands, false)).toBe(4);
    expect(getUniformBandStep(evenBands, true)).toBe(6);

    const easyWorkout: Workout = {
      ...SAMPLE_WORKOUT,
      workoutCategory: 'Easy / Base Run',
      groupPrescriptions: { Blue: { title: '40 min Easy Run', details: '' } },
    };
    const longWorkout: Workout = {
      ...SAMPLE_WORKOUT,
      workoutCategory: 'Long Run',
      groupPrescriptions: { Blue: { title: '70 min Long Run', details: '' } },
    };

    expect(resolveGroupPrescription(easyWorkout, 'Red', false, customBands).title).toBe(
      '38 min Easy Run'
    );
    expect(resolveGroupPrescription(easyWorkout, 'Gold', false, customBands).title).toBe(
      '33 min Easy Run'
    );
    expect(resolveGroupPrescription(longWorkout, 'Red', false, customBands).title).toBe(
      '70 min Long Run'
    );
    expect(resolveGroupPrescription(longWorkout, 'Gold', false, customBands).title).toBe(
      '58 min Long Run'
    );
  });

  it('validates & builds Season milestones with Boys/Girls State dates, optional Call Out & Banquet', () => {
    const invalidOrder = validateSeasonMilestoneDates({
      preseasonStart: '2027-03-01',
      inSeasonStart: '2027-02-15',
      postseasonStart: '2027-05-15',
    });
    expect(invalidOrder).toContain('Preseason Conditioning');

    const invalidBanquet = validateSeasonMilestoneDates({
      preseasonStart: '2027-03-01',
      inSeasonStart: '2027-03-15',
      postseasonStart: '2027-05-15',
      boysStateMeetDate: '2027-06-04',
      girlsStateMeetDate: '2027-06-05',
      banquetDate: '2027-02-20',
    });
    expect(invalidBanquet).toContain('Banquet');

    const season = buildSeasonFromMilestones({
      id: 'SEA-TRACK-2027',
      name: '2027 Track',
      sport: 'Track',
      isActive: true,
      preseasonStart: '2027-02-15',
      callOutMeetingDate: '2027-02-01',
      inSeasonStart: '2027-03-01',
      postseasonStart: '2027-05-18',
      boysStateMeetDate: '2027-06-04',
      girlsStateMeetDate: '2027-06-05',
      banquetDate: '2027-06-12',
    });

    // Call Out meeting is stored without shifting Week 1 startDate earlier
    expect(season.callOutMeetingDate).toBe('2027-02-01');
    expect(season.startDate).toBe('2027-02-15');
    // Postseason ends at championship finishDate; Banquet extends endDate
    expect(season.finishDate).toBe('2027-06-05');
    expect(season.endDate).toBe('2027-06-12');
    expect(season.stateMeetDate).toBe('2027-06-05');

    // Gender-specific State countdown math
    expect(resolveStateMeetDate(season, 'M')).toBe('2027-06-04');
    expect(resolveStateMeetDate(season, 'F')).toBe('2027-06-05');
    expect(computeSeasonPhase('2027-05-28', season, 'M')).toEqual({
      phase: 'Postseason',
      weeksToState: 1,
    });
    expect(computeSeasonPhase('2027-05-29', season, 'F')).toEqual({
      phase: 'Postseason',
      weeksToState: 1,
    });
    // Between last State meet and Banquet stays Postseason/done cleanly without resetting prematurely? Notice finishDate is 2027-06-05
    expect(computeSeasonPhase('2027-02-20', season).phase).toBe('Pre-Season');
    expect(computeSeasonPhase('2027-03-10', season).phase).toBe('In Season');
  });

  it('resolves per-group overrides, suppresses strides/routines appropriately, and counts XT minutes with 0 miles', () => {
    const vdot50 = getVdotEntry(50, VDOT_TABLE);
    const fridayWorkout: Workout = {
      ...SAMPLE_WORKOUT,
      workoutCategory: 'Easy / Base Run',
      primaryPaceZone: 'Easy',
      stridesRx: '4 x 20 seconds at 5k effort',
      routines: ['Core', 'Mobility'],
    };

    const xtRx = {
      title: '30 min Cross-Train',
      details: '',
      workoutCategory: 'Recovery / XT' as const,
      structured: { minutes: 30, mainWorkout: 'Cross-Train' },
    };
    expect(isNonRunningCrossTraining(xtRx)).toBe(true);
    expect(estimatePrescribedMinutesAndMiles(xtRx, vdot50)).toEqual({ minutes: 30, miles: 0 });

    const bikeRx = {
      title: '45 min Bike',
      details: '',
      workoutCategory: 'Recovery / XT' as const,
      structured: { minutes: 45, mainWorkout: 'Bike' },
    };
    expect(estimatePrescribedMinutesAndMiles(bikeRx, vdot50)).toEqual({ minutes: 45, miles: 0 });

    const recRunRx = {
      title: '25 min Recovery Run',
      details: '',
      workoutCategory: 'Recovery / XT' as const,
      structured: { minutes: 25, mainWorkout: 'Recovery Run' },
    };
    expect(isNonRunningCrossTraining(recRunRx)).toBe(false);
    const recRunEst = estimatePrescribedMinutesAndMiles(recRunRx, vdot50);
    expect(recRunEst.minutes).toBe(25);
    expect(recRunEst.miles).toBeGreaterThan(2.5);

    const effXt = resolveEffectiveGroupDay({ workout: fridayWorkout, rx: xtRx });
    expect(effXt.effectiveCategory).toBe('Recovery / XT');
    expect(effXt.isNonRunningXt).toBe(true);
    expect(effXt.effectiveStridesRx).toBe(''); // hidden for Bike/XT
    expect(effXt.effectiveRoutines).toEqual(['Core', 'Mobility']); // routines remain visible

    const effOff = resolveEffectiveGroupDay({
      workout: fridayWorkout,
      rx: { title: 'Off / Rest', details: '', workoutCategory: 'Off' },
    });
    expect(effOff.isOff).toBe(true);
    expect(effOff.effectiveStridesRx).toBe('');
    expect(effOff.effectiveRoutines).toEqual([]);
    expect(
      estimatePrescribedMinutesAndMiles({ title: '40 min', details: '' }, vdot50, 'Off')
    ).toEqual({ minutes: null, miles: null });

    const effTempo = resolveEffectiveGroupDay({
      workout: fridayWorkout,
      rx: {
        title: '20 min Tempo',
        details: '',
        workoutCategory: 'Tempo',
        primaryPaceZone: 'Tempo_Low',
      },
    });
    expect(effTempo.isOverridden).toBe(true);
    expect(effTempo.effectivePaceZone).toBe('Tempo_Low');
    expect(effTempo.effectiveStridesRx).toBe('4 x 20 seconds at 5k effort');

    // Legacy workouts that stored 'Strides' in routines hydrate into effectiveStridesRx and strip 'Strides' from effectiveRoutines
    const legacyStridesWorkout: Workout = {
      ...SAMPLE_WORKOUT,
      weekNum: 2,
      workoutCategory: 'Easy / Base Run',
      stridesRx: '',
      routines: ['Strides', 'Alpha Easy'],
    };
    const effLegacy = resolveEffectiveGroupDay({
      workout: legacyStridesWorkout,
      rx: { title: '35 min Easy', details: '' },
    });
    expect(effLegacy.effectiveStridesRx).toBe('4 x 20 seconds at 5k effort');
    expect(effLegacy.effectiveRoutines).toEqual(['Alpha Easy']);

    const effLegacyXt = resolveEffectiveGroupDay({ workout: legacyStridesWorkout, rx: xtRx });
    expect(effLegacyXt.effectiveStridesRx).toBe('');
    expect(effLegacyXt.effectiveRoutines).toEqual(['Alpha Easy']);

    const effLegacyOff = resolveEffectiveGroupDay({
      workout: legacyStridesWorkout,
      rx: { title: 'Off / Rest', details: '', workoutCategory: 'Off' },
    });
    expect(effLegacyOff.effectiveStridesRx).toBe('');
    expect(effLegacyOff.effectiveRoutines).toEqual([]);
  });

  it('builds sport-driven team settings defaults for XC and Track across team levels', () => {
    const xcPatch = buildSportDefaultTeamSettingsPatch('XC', {
      teamLevel: 'high_school',
      enabledDisciplines: ['distance', 'mid_distance'],
      hiddenRoutineIds: ['routine-xc-warmup', 'routine-alpha-easy'],
    });
    expect(xcPatch.enabledDisciplines).toEqual(['distance']);
    expect(xcPatch.enabledEvents).toEqual(['Varsity', 'JV']);
    expect(xcPatch.hiddenRoutineIds).toEqual(['routine-alpha-easy']);

    const trackCollegiatePatch = buildSportDefaultTeamSettingsPatch('Track', {
      teamLevel: 'collegiate',
      enabledDisciplines: ['distance', 'sprints'],
      hiddenRoutineIds: ['routine-tf-dynamic-30'],
    });
    expect(trackCollegiatePatch.enabledDisciplines).toEqual(['distance', 'sprints', 'mid_distance']);
    expect(trackCollegiatePatch.enabledEvents).toContain('1500m');
    expect(trackCollegiatePatch.enabledEvents).toContain('3000m Steeplechase');
    expect(trackCollegiatePatch.hiddenRoutineIds).toEqual([]);
  });

  it('auto-creates milestone calendar events and preserves custom coach edits on date updates', () => {
    const season = buildSeasonFromMilestones({
      id: 'SEA-TRACK-2027',
      programId: 'cathedral',
      name: '2027 Track',
      sport: 'Track',
      isActive: true,
      preseasonStart: '2027-02-15',
      callOutMeetingDate: '2027-02-01',
      inSeasonStart: '2027-03-01',
      postseasonStart: '2027-05-18',
      boysStateMeetDate: '2027-06-04',
      girlsStateMeetDate: '2027-06-05',
      banquetDate: '2027-06-12',
    });

    const created = buildSeasonMilestoneEvents(season, [], { teamLevel: 'high_school' });
    expect(created.map((e) => e.id)).toEqual([
      'EVT-SEA-TRACK-2027-callout',
      'EVT-SEA-TRACK-2027-banquet',
      'EVT-SEA-TRACK-2027-state-boys',
      'EVT-SEA-TRACK-2027-state-girls',
    ]);

    const callOut = created.find((e) => e.id === 'EVT-SEA-TRACK-2027-callout')!;
    expect(callOut.eventDate).toBe('2027-02-01');
    expect(callOut.includeParents).toBe(true);
    expect(callOut.eventCategory).toBe('Call-Out Meeting');
    expect(callOut.timeline?.length).toBeGreaterThanOrEqual(4);

    const banquet = created.find((e) => e.id === 'EVT-SEA-TRACK-2027-banquet')!;
    expect(banquet.eventDate).toBe('2027-06-12');
    expect(banquet.includeParents).toBe(true);
    expect(banquet.eventCategory).toBe('Banquet');

    // Simulate coach customizing location & date edit later -> preserves location and updates date without duplicates
    const customizedCallOut: TeamEvent = {
      ...callOut,
      location: 'Student Life Center',
      notes: 'Pizza served after',
    };
    const updatedSeason: Season = {
      ...season,
      callOutMeetingDate: '2027-02-03',
    };
    const resynced = buildSeasonMilestoneEvents(updatedSeason, [customizedCallOut, banquet], {
      teamLevel: 'high_school',
    });
    const resyncedCallOut = resynced.find((e) => e.id === 'EVT-SEA-TRACK-2027-callout')!;
    expect(resyncedCallOut.eventDate).toBe('2027-02-03');
    expect(resyncedCallOut.location).toBe('Student Life Center');
    expect(resyncedCallOut.notes).toBe('Pizza served after');

    // Combined state meet when boys and girls share date
    const xcSeason = buildSeasonFromMilestones({
      id: 'SEA-XC-2027',
      name: '2027 XC',
      sport: 'XC',
      isActive: true,
      preseasonStart: '2027-06-05',
      inSeasonStart: '2027-08-02',
      postseasonStart: '2027-10-16',
      boysStateMeetDate: '2027-10-30',
      girlsStateMeetDate: '2027-10-30',
    });
    const xcCreated = buildSeasonMilestoneEvents(xcSeason, [], { teamLevel: 'high_school' });
    expect(xcCreated).toHaveLength(1);
    expect(xcCreated[0].id).toBe('EVT-SEA-XC-2027-state');
    expect(xcCreated[0].meetType).toBe('xc');
  });

  it('computes cutdowns, uniform step, and leveled prescriptions independently per discipline', () => {
    const multiBands: TrainingBand[] = [
      { id: 'ShortSprints', name: 'Short Sprints', color: '#DC2626', discipline: 'sprints', autoCascade: false },
      { id: 'Blue', name: 'Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
      { id: 'Red', name: 'Red', color: '#DC2626', discipline: 'distance', autoCascade: true },
      { id: 'MidLead', name: 'Mid Lead', color: '#0891B2', discipline: 'mid_distance', autoCascade: true },
      { id: 'MidB', name: 'Mid B', color: '#06B6D4', discipline: 'mid_distance', autoCascade: true, easyCutdownMin: 5, longCutdownMin: 10 },
    ];

    // Even when ShortSprints appears first globally, Blue is still Distance leader (0m cutdown) and Red is -3m
    expect(getBandCutdownMinutes('Blue', false, multiBands)).toBe(0);
    expect(getBandCutdownMinutes('Red', false, multiBands)).toBe(3);
    expect(getBandCutdownMinutes('MidLead', false, multiBands)).toBe(0);
    expect(getBandCutdownMinutes('MidB', false, multiBands)).toBe(5);
    expect(getUniformBandStep(multiBands, false)).toBe(3);

    const workout: Workout = {
      ...SAMPLE_WORKOUT,
      workoutCategory: 'Easy / Base Run',
      groupPrescriptions: {
        Blue: { title: '45 min Easy Run', details: '' },
        MidLead: { title: '35 min Easy Run', details: '' },
      },
    };
    expect(resolveGroupPrescription(workout, 'Blue', false, multiBands).title).toBe('45 min Easy Run');
    expect(resolveGroupPrescription(workout, 'Red', false, multiBands).title).toBe('42 min Easy Run');
    expect(resolveGroupPrescription(workout, 'MidLead', false, multiBands).title).toBe('35 min Easy Run');
    expect(resolveGroupPrescription(workout, 'MidB', false, multiBands).title).toBe('30 min Easy Run');
  });
});

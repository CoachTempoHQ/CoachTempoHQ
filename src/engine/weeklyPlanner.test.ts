import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import { computeLeveledPrescription } from './schedule';
import {
  buildDraftWeek,
  changeDayCategoryInDraft,
  computeWeeklyGroupTotals,
  copyWeekIntoDraft,
  draftWeekToTemplate,
  relinkSingleGroup,
  resyncOrCopyBlueDown,
  setGroupCategoryOverrideInDraft,
  setGroupPaceZoneOverrideInDraft,
  updateGroupCellInDraft,
  updateStructuredCellInDraft,
} from './weeklyPlanner';
import type { Athlete, Season, TrainingBand, Workout } from '../types/domain';

const TRACK_SEASON: Season = {
  id: 'season-2027-track',
  name: '2027 Track',
  sport: 'Track',
  startDate: '2027-02-15',
  endDate: '2027-06-05',
  stateMeetDate: '2027-06-05',
  preseasonStart: '2027-02-15',
  inSeasonStart: '2027-03-15',
  compStartDate: '2027-04-26',
  postseasonStart: '2027-05-17',
  finishDate: '2027-06-05',
  isActive: true,
};

const PAST_XC_SEASON: Season = {
  ...TRACK_SEASON,
  id: 'season-2026-xc',
  name: '2026 XC',
  sport: 'XC',
  startDate: '2026-08-03',
  endDate: '2026-10-31',
  isActive: false,
};

const SAMPLE_ATHLETES: Athlete[] = [
  {
    id: 'ATH-BLUE',
    firstName: 'Sam',
    lastName: 'Runner',
    displayName: 'Sam Runner',
    aliases: [],
    gradYear: 2027,
    gender: 'M',
    trainingGroup: 'Blue',
    postseasonGroup: null,
    manualVdot: 54,
    isActive: true,
  },
  {
    id: 'ATH-ORANGE',
    firstName: 'Mia',
    lastName: 'Runner',
    displayName: 'Mia Runner',
    aliases: [],
    gradYear: 2030,
    gender: 'F',
    trainingGroup: 'Orange',
    postseasonGroup: null,
    manualVdot: 40,
    isActive: true,
  },
];

describe('weeklyPlanner engine', () => {
  it('enforces Easy (-3 min, 15m floor) and Long (-5 min, 25m floor) + mile fallback', () => {
    const easyShort = { title: '22 min Easy Run', details: '' };
    expect(computeLeveledPrescription(easyShort, 'Red', 'Easy / Base Run').title).toBe(
      '19 min Easy Run'
    );
    expect(computeLeveledPrescription(easyShort, 'Gold', 'Easy / Base Run').title).toBe(
      '16 min Easy Run'
    );
    expect(computeLeveledPrescription(easyShort, 'Green', 'Easy / Base Run').title).toBe(
      '15 min Easy Run'
    );
    expect(computeLeveledPrescription(easyShort, 'Orange', 'Easy / Base Run').title).toBe(
      '15 min Easy Run'
    );

    const longShort = { title: '35 min Long Run', details: '' };
    expect(computeLeveledPrescription(longShort, 'Red', 'Long Run').title).toBe('30 min Long Run');
    expect(computeLeveledPrescription(longShort, 'Gold', 'Long Run').title).toBe('25 min Long Run');
    expect(computeLeveledPrescription(longShort, 'Orange', 'Long Run').title).toBe(
      '25 min Long Run'
    );

    const longMiles = { title: '6 mi Long Run', details: '' };
    expect(computeLeveledPrescription(longMiles, 'Red', 'Long Run').title).toBe('5 mi Long Run');
    expect(computeLeveledPrescription(longMiles, 'Orange', 'Long Run').title).toBe(
      '3 mi Long Run'
    );

    const easyMiles = { title: '3 mi Easy', details: '' };
    expect(computeLeveledPrescription(easyMiles, 'Red', 'Easy / Base Run').title).toBe(
      '2.5 mi Easy'
    );
    expect(computeLeveledPrescription(easyMiles, 'Orange', 'Easy / Base Run').title).toBe(
      '2 mi Easy'
    );
  });

  it('live-cascades Blue edits to linked groups, unlinks on override, and re-links cleanly', () => {
    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TRACK_SEASON,
      seasonWorkouts: [],
    });

    // Edit Monday (Easy) Blue -> Red..Orange update automatically (-3 min each)
    let mon = updateGroupCellInDraft(draft[0], 'Blue', 'title', '42 min Easy Run');
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('39 min Easy Run');
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('36 min Easy Run');
    expect(mon.workout.groupPrescriptions.Green?.title).toBe('33 min Easy Run');
    expect(mon.workout.groupPrescriptions.Orange?.title).toBe('30 min Easy Run');

    // Manual override on Gold unlinks Gold while others keep cascading
    mon = updateGroupCellInDraft(mon, 'Gold', 'title', '32 min Grass Easy');
    expect(mon.linkedGroups.Gold).toBe(false);
    expect(mon.linkedGroups.Red).toBe(true);

    mon = updateGroupCellInDraft(mon, 'Blue', 'title', '45 min Easy Run');
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('42 min Easy Run');
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('32 min Grass Easy');
    expect(mon.workout.groupPrescriptions.Orange?.title).toBe('33 min Easy Run');

    // Switch category Easy -> Long Run updates linked groups to -5 min step-down & Long Run suffix
    mon = changeDayCategoryInDraft(mon, 'Long Run');
    expect(mon.workout.groupPrescriptions.Blue?.title).toBe('45 min Long Run');
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('40 min Long Run');
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('32 min Long Run');
    expect(mon.workout.groupPrescriptions.Orange?.title).toBe('25 min Long Run');

    // Re-link single group Gold
    mon = relinkSingleGroup(mon, 'Gold');
    expect(mon.linkedGroups.Gold).toBe(true);
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('35 min Long Run');

    // Non-Easy/non-Long (Tempo): Blue edits do NOT overwrite Red..Orange until Copy Blue down
    let tue = changeDayCategoryInDraft(draft[1], 'Tempo');
    tue = updateGroupCellInDraft(tue, 'Red', 'title', '25 min Tempo');
    tue = updateGroupCellInDraft(tue, 'Blue', 'title', '35 min Cruise Tempo');
    expect(tue.workout.groupPrescriptions.Red?.title).toBe('25 min Tempo');

    tue = resyncOrCopyBlueDown(tue);
    expect(tue.workout.groupPrescriptions.Red?.title).toBe('35 min Cruise Tempo');
    expect(tue.workout.groupPrescriptions.Orange?.title).toBe('35 min Cruise Tempo');
  });

  it('inherits previous week practice time/location when initializing blank future week', () => {
    const prevMon: Workout = {
      id: 'W-PREV-MON',
      workoutDate: '2027-03-01',
      seasonId: TRACK_SEASON.id,
      weekNum: 3,
      phase: 'Pre-Season',
      practiceTime: '3:45 – 5:15p',
      location: 'Holliday Park',
      isOyo: false,
      workoutCategory: 'Easy / Base Run',
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: { Blue: { title: '40 min Easy', details: '' } },
      structuredSteps: [],
      stridesRx: '',
      routines: ['CORE'],
      customAthletePaces: {},
      coachNotes: '',
    };

    const nextWeek = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TRACK_SEASON,
      seasonWorkouts: [prevMon],
    });

    expect(nextWeek[0].workout.practiceTime).toBe('3:45 – 5:15p');
    expect(nextWeek[0].workout.location).toBe('Holliday Park');
    expect(nextWeek[6].workout.workoutCategory).toBe('Off');
  });

  it('copies a week from another season into draft while preserving existing target workout IDs', () => {
    const pastMon: Workout = {
      id: 'W-XC-2026-08-10',
      workoutDate: '2026-08-10',
      seasonId: PAST_XC_SEASON.id,
      weekNum: 2,
      phase: 'Pre-Season',
      practiceTime: '7:00 AM',
      location: 'Northview',
      isOyo: false,
      workoutCategory: 'Easy / Base Run',
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: { Blue: { title: '45 min Easy + Strides', details: 'Grass loops' } },
      structuredSteps: [],
      stridesRx: '',
      routines: ['Alpha Easy'],
      customAthletePaces: {},
      coachNotes: 'Hydrate',
    };

    const existingTargetMon: Workout = {
      ...pastMon,
      id: 'W-EXISTING-TARGET-MON',
      seasonId: TRACK_SEASON.id,
      workoutDate: '2027-03-22',
      weekNum: 6,
    };

    const copied = copyWeekIntoDraft({
      sourceWorkouts: [pastMon],
      targetMondayIso: '2027-03-22',
      targetWeekNum: 6,
      season: TRACK_SEASON,
      existingTargetWorkouts: { '2027-03-22': existingTargetMon },
    });

    expect(copied[0].workout.id).toBe('W-EXISTING-TARGET-MON');
    expect(copied[0].workout.seasonId).toBe(TRACK_SEASON.id);
    expect(copied[0].workout.weekNum).toBe(6);
    expect(copied[0].workout.phase).toBe('In Season');
    expect(copied[0].workout.groupPrescriptions.Blue?.title).toBe('45 min Easy Run');
    expect(copied[0].workout.groupPrescriptions.Red?.title).toBe('42 min Easy Run');
    expect(copied[0].linkedGroups.Orange).toBe(true);
  });

  it('computes weekly group volume totals and flags >20% week-over-week mileage jumps', () => {
    const prevMon: Workout = {
      id: 'W-PREV-1',
      workoutDate: '2027-03-01',
      seasonId: TRACK_SEASON.id,
      weekNum: 3,
      phase: 'Pre-Season',
      practiceTime: '3:30p',
      location: 'Track',
      isOyo: false,
      workoutCategory: 'Easy / Base Run',
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: { Blue: { title: '85 min Base', details: '' } },
      structuredSteps: [],
      stridesRx: '',
      routines: [],
      customAthletePaces: {},
      coachNotes: '',
    };

    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TRACK_SEASON,
      seasonWorkouts: [],
    });

    const d0 = updateGroupCellInDraft(draft[0], 'Blue', 'title', '65 min Easy');
    const d1 = updateGroupCellInDraft(draft[1], 'Blue', 'title', '65 min Easy');
    draft[0] = d0;
    draft[1] = d1;

    const totals = computeWeeklyGroupTotals(
      draft,
      [prevMon],
      VDOT_TABLE,
      SAMPLE_ATHLETES,
      [],
      TRACK_SEASON.id
    );

    expect(totals.Blue.totalMinutes).toBe(130);
    expect(totals.Blue.estMiles).toBeGreaterThan(13);
    expect(totals.Blue.hasJumpWarning).toBe(true);
    expect(totals.Orange.totalMinutes).toBeLessThan(totals.Blue.totalMinutes);
  });

  it('cascades and totals dynamically across a custom 6-band configuration', () => {
    const customBands = ['Lead', 'Band2', 'Band3', 'Band4', 'Band5', 'Purple'];
    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TRACK_SEASON,
      seasonWorkouts: [],
      groupIds: customBands,
    });

    const mon = updateStructuredCellInDraft(
      draft[0],
      'Lead',
      { minutes: 48 },
      customBands
    );
    expect(mon.workout.groupPrescriptions.Lead?.title).toBe('48 min Easy Run');
    expect(mon.workout.groupPrescriptions.Band2?.title).toBe('45 min Easy Run');
    expect(mon.workout.groupPrescriptions.Purple?.title).toBe('33 min Easy Run');

    draft[0] = mon;
    const totals = computeWeeklyGroupTotals(
      draft,
      [],
      VDOT_TABLE,
      SAMPLE_ATHLETES,
      [],
      TRACK_SEASON.id,
      customBands
    );
    expect(totals.Lead.totalMinutes).toBe(48);
    expect(totals.Purple.totalMinutes).toBe(33);
  });

  it('cascades custom Easy and Long band cut-downs in weekly planner edits and re-sync', () => {
    const bands = [
      { id: 'Blue', name: 'Blue', color: '#2563EB' },
      { id: 'Red', name: 'Red', color: '#DC2626', easyCutdownMin: 2, longCutdownMin: 4 },
      { id: 'Gold', name: 'Gold', color: '#C8A951', easyCutdownMin: 7, longCutdownMin: 11 },
    ];
    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TRACK_SEASON,
      seasonWorkouts: [],
      trainingBands: bands,
    });

    let mon = updateStructuredCellInDraft(draft[0], 'Blue', { minutes: 45 }, bands);
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('43 min Easy Run');
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('38 min Easy Run');

    mon = changeDayCategoryInDraft(mon, 'Long Run', bands);
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('41 min Long Run');
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('34 min Long Run');

    // Manual override on Red, then resync with custom bands
    mon = updateStructuredCellInDraft(mon, 'Red', { minutes: 50 }, bands);
    expect(mon.linkedGroups.Red).toBe(false);
    mon = resyncOrCopyBlueDown(mon, bands);
    expect(mon.linkedGroups.Red).toBe(true);
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('41 min Long Run');
  });

  it('supports per-group category overrides and skips auto-cascade on Sprint/Hurdle bands', () => {
    const mixedBands: TrainingBand[] = [
      { id: 'Blue', name: 'Distance', color: '#2563EB', discipline: 'distance', autoCascade: true },
      { id: 'ShortSprints', name: 'Short Sprints', color: '#DC2626', discipline: 'sprints', autoCascade: false },
      { id: 'Hurdles', name: 'Hurdles', color: '#7C3AED', discipline: 'hurdles', autoCascade: false },
    ];
    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TRACK_SEASON,
      seasonWorkouts: [],
      trainingBands: mixedBands,
    });

    let mon = updateStructuredCellInDraft(draft[0], 'Blue', { minutes: 45 }, mixedBands);
    // Sprint/Hurdle bands should NOT receive auto-cascaded Distance minutes
    expect(mon.workout.groupPrescriptions.ShortSprints?.title ?? '').toBe('');

    // Override Hurdles cell to Hurdle Rhythm on a Block Starts day
    mon = changeDayCategoryInDraft(mon, 'Block Starts / Accel', mixedBands);
    mon = setGroupCategoryOverrideInDraft(mon, 'Hurdles', 'Hurdle Rhythm', mixedBands);
    mon = updateStructuredCellInDraft(
      mon,
      'Hurdles',
      { mainWorkout: '4 x 5H 3-step', workTime: '36" height' },
      mixedBands
    );
    expect(mon.workout.groupPrescriptions.Hurdles?.workoutCategory).toBe('Hurdle Rhythm');
    expect(mon.workout.groupPrescriptions.Hurdles?.title).toBe('4 x 5H 3-step');
  });

  it('normalizes legacy Long / Base Run category when copying a week into draft and cascades cutdowns', () => {
    const legacyLongMon: Workout = {
      id: 'W-LEGACY-LONG',
      workoutDate: '2026-12-21',
      seasonId: TRACK_SEASON.id,
      weekNum: 1,
      phase: 'Pre-Season',
      practiceTime: 'On Your Own',
      location: 'OYO',
      isOyo: true,
      workoutCategory: 'Long / Base Run' as Workout['workoutCategory'],
      primaryPaceZone: 'Easy',
      repDistanceM: null,
      groupPrescriptions: {
        Blue: { title: '60 min Long Run', details: '' },
      },
      structuredSteps: [],
      stridesRx: '',
      routines: [],
      customAthletePaces: {},
      coachNotes: '',
    };

    const copied = copyWeekIntoDraft({
      sourceWorkouts: [legacyLongMon],
      targetMondayIso: '2026-12-28',
      targetWeekNum: 2,
      season: TRACK_SEASON,
      existingTargetWorkouts: {},
    });

    expect(copied[0].workout.workoutCategory).toBe('Long Run');
    expect(copied[0].workout.groupPrescriptions.Blue?.title).toBe('60 min Long Run');
    expect(copied[0].workout.groupPrescriptions.Red?.title).toBe('55 min Long Run');
    expect(copied[0].workout.groupPrescriptions.Gold?.title).toBe('50 min Long Run');
  });

  it('supports inline Friday Cross-Train overrides, pace zone overrides, Off-day overrides, and template preservation', () => {
    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TRACK_SEASON,
      seasonWorkouts: [],
    });

    // Friday (day 4): Easy Run 42 min for Blue -> 30 min for Orange
    let fri = updateStructuredCellInDraft(draft[4], 'Blue', { minutes: 42 });
    expect(fri.workout.groupPrescriptions.Orange?.title).toBe('30 min Easy Run');

    // Switch Orange cell inline to Recovery / XT -> carries over 30 min and defaults to Cross-Train
    fri = setGroupCategoryOverrideInDraft(fri, 'Orange', 'Recovery / XT');
    expect(fri.workout.groupPrescriptions.Orange?.workoutCategory).toBe('Recovery / XT');
    expect(fri.workout.groupPrescriptions.Orange?.structured?.mainWorkout).toBe('Cross-Train');
    expect(fri.workout.groupPrescriptions.Orange?.title).toBe('30 min Cross-Train');
    expect(fri.linkedGroups.Orange).toBe(false);

    // Override Gold to Tempo -> sets default PaceZone Tempo_30 and keeps day primaryPaceZone Easy
    fri = setGroupCategoryOverrideInDraft(fri, 'Gold', 'Tempo');
    expect(fri.workout.groupPrescriptions.Gold?.workoutCategory).toBe('Tempo');
    expect(fri.workout.groupPrescriptions.Gold?.primaryPaceZone).toBe('Tempo_30');
    expect(fri.workout.primaryPaceZone).toBe('Easy');

    // Coach fine-tunes Gold's override pace zone to Tempo_Low, then edits Gold minutes -> pace zone preserved
    fri = setGroupPaceZoneOverrideInDraft(fri, 'Gold', 'Tempo_Low');
    fri = updateStructuredCellInDraft(fri, 'Gold', { mainValue: 20, mainUnit: 'min' });
    expect(fri.workout.groupPrescriptions.Gold?.primaryPaceZone).toBe('Tempo_Low');
    expect(fri.workout.groupPrescriptions.Gold?.workoutCategory).toBe('Tempo');
    expect(fri.workout.primaryPaceZone).toBe('Easy');

    // Sunday (day 6) is Off -> override Blue to 30 min Easy Run
    let sun = draft[6];
    expect(sun.workout.workoutCategory).toBe('Off');
    sun = setGroupCategoryOverrideInDraft(sun, 'Blue', 'Easy / Base Run');
    sun = updateStructuredCellInDraft(sun, 'Blue', { minutes: 30 });
    expect(sun.workout.groupPrescriptions.Blue?.workoutCategory).toBe('Easy / Base Run');

    draft[4] = fri;
    draft[6] = sun;

    const totals = computeWeeklyGroupTotals(
      draft,
      [],
      VDOT_TABLE,
      SAMPLE_ATHLETES,
      [],
      TRACK_SEASON.id
    );
    // Blue: 42m Easy + 30m Easy on Sunday
    expect(totals.Blue.totalMinutes).toBe(72);
    expect(totals.Blue.estMiles).toBeGreaterThan(7);
    // Orange: 30m Cross-Train on Friday -> 30 min, 0 running miles!
    expect(totals.Orange.totalMinutes).toBe(30);
    expect(totals.Orange.estMiles).toBe(0);

    // Clearing Orange back to Match Day re-links to Blue's 42 min (-12 min = 30 min Easy Run)
    const cleared = setGroupCategoryOverrideInDraft(fri, 'Orange', null);
    expect(cleared.workout.groupPrescriptions.Orange?.workoutCategory).toBeUndefined();
    expect(cleared.workout.groupPrescriptions.Orange?.primaryPaceZone).toBeUndefined();
    expect(cleared.linkedGroups.Orange).toBe(true);
    expect(cleared.workout.groupPrescriptions.Orange?.title).toBe('30 min Easy Run');

    // Preserve overrides when copying week and exporting template
    const tpl = draftWeekToTemplate(draft, 'Summer Base', TRACK_SEASON);
    expect(tpl.days[4].groupPrescriptions.Orange?.workoutCategory).toBe('Recovery / XT');
    expect(tpl.days[4].groupPrescriptions.Gold?.primaryPaceZone).toBe('Tempo_Low');

    const copied = copyWeekIntoDraft({
      sourceWorkouts: draft.map((d) => d.workout),
      targetMondayIso: '2027-03-15',
      targetWeekNum: 5,
      season: TRACK_SEASON,
      existingTargetWorkouts: {},
    });
    expect(copied[4].workout.groupPrescriptions.Orange?.workoutCategory).toBe('Recovery / XT');
    expect(copied[4].workout.groupPrescriptions.Gold?.primaryPaceZone).toBe('Tempo_Low');
  });

  it('cascades and relinks subgroups independently per discipline without cross-contaminating leaders', () => {
    const multiBands: TrainingBand[] = [
      { id: 'ShortSprints', name: 'Short Sprints', color: '#DC2626', discipline: 'sprints', autoCascade: false },
      { id: 'Blue', name: 'Blue', color: '#2563EB', discipline: 'distance', autoCascade: true },
      { id: 'Red', name: 'Red', color: '#DC2626', discipline: 'distance', autoCascade: true },
      { id: 'MidLead', name: 'Mid Lead', color: '#0891B2', discipline: 'mid_distance', autoCascade: true },
      { id: 'MidB', name: 'Mid B', color: '#06B6D4', discipline: 'mid_distance', autoCascade: true, easyCutdownMin: 4 },
    ];

    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TRACK_SEASON,
      seasonWorkouts: [],
      trainingBands: multiBands,
    });

    // Editing Distance leader (Blue) cascades to Red (-3m), but NOT MidLead/MidB/ShortSprints
    let mon = updateStructuredCellInDraft(draft[0], 'Blue', { minutes: 45 }, multiBands);
    expect(mon.workout.groupPrescriptions.Blue?.title).toBe('45 min Easy Run');
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('42 min Easy Run');
    expect(mon.workout.groupPrescriptions.MidLead?.title ?? '').not.toBe('45 min Easy Run');
    expect(mon.workout.groupPrescriptions.ShortSprints?.title ?? '').not.toBe('45 min Easy Run');

    // Editing Mid-Distance leader (MidLead) cascades ONLY to MidB (-4m), leaving Blue/Red intact
    mon = updateStructuredCellInDraft(mon, 'MidLead', { minutes: 34 }, multiBands);
    expect(mon.workout.groupPrescriptions.MidLead?.title).toBe('34 min Easy Run');
    expect(mon.workout.groupPrescriptions.MidB?.title).toBe('30 min Easy Run');
    expect(mon.workout.groupPrescriptions.Blue?.title).toBe('45 min Easy Run');

    // Override MidB manually, then relinkSingleGroup -> relinks back to MidLead (NOT ShortSprints or Blue)
    mon = updateStructuredCellInDraft(mon, 'MidB', { minutes: 20 }, multiBands);
    expect(mon.linkedGroups.MidB).toBe(false);
    mon = relinkSingleGroup(mon, 'MidB', multiBands);
    expect(mon.linkedGroups.MidB).toBe(true);
    expect(mon.workout.groupPrescriptions.MidB?.title).toBe('30 min Easy Run');
  });
});

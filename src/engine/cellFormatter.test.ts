import { describe, expect, it } from 'vitest';
import { VDOT_TABLE } from '../data/vdotTable';
import {
  formatStructuredToPrescription,
  levelMinutesFromBlue,
  parsePrescriptionToStructured,
} from './cellFormatter';
import { estimatePrescribedMinutesAndMiles } from './schedule';
import { getVdotEntry } from './vdot';
import {
  buildDraftWeek,
  changeDayCategoryInDraft,
  relinkSingleGroup,
  resyncOrCopyBlueDown,
  updateStructuredCellInDraft,
} from './weeklyPlanner';
import type { Season } from '../types/domain';

const TEST_SEASON: Season = {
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

describe('cellFormatter & number-first planner cells', () => {
  it('formats locked Easy Run / Long Run / Premeet / Recovery suffixes cleanly', () => {
    const easyRx = formatStructuredToPrescription({ minutes: 40 }, 'Easy / Base Run');
    expect(easyRx.title).toBe('40 min Easy Run');
    expect(easyRx.details).toBe('');
    expect(easyRx.structured).toEqual({ minutes: 40 });

    const longRx = formatStructuredToPrescription({ minutes: 65 }, 'Long Run');
    expect(longRx.title).toBe('65 min Long Run');
    expect(longRx.details).toBe('');

    const premeetRx = formatStructuredToPrescription({ minutes: 25 }, 'Premeet');
    expect(premeetRx.title).toBe('25 min Premeet');
    expect(premeetRx.details).toBe('');

    const recoveryRx = formatStructuredToPrescription(
      { minutes: 30, mainWorkout: 'Bike' },
      'Recovery / XT'
    );
    expect(recoveryRx.title).toBe('30 min Bike');

    expect(levelMinutesFromBlue(40, 'Red', 'Easy / Base Run')).toBe(37);
    expect(levelMinutesFromBlue(20, 'Orange', 'Easy / Base Run')).toBe(15);
    expect(levelMinutesFromBlue(65, 'Red', 'Long Run')).toBe(60);
    expect(levelMinutesFromBlue(35, 'Orange', 'Long Run')).toBe(25);

    const customBands = [
      { id: 'Blue', name: 'Blue', color: '#2563EB' },
      { id: 'Red', name: 'Red', color: '#DC2626', easyCutdownMin: 0, longCutdownMin: 8 },
      { id: 'Gold', name: 'Gold', color: '#C8A951', easyCutdownMin: 6, longCutdownMin: 15 },
    ];
    expect(levelMinutesFromBlue(40, 'Red', 'Easy / Base Run', customBands)).toBe(40);
    expect(levelMinutesFromBlue(40, 'Gold', 'Easy / Base Run', customBands)).toBe(34);
    expect(levelMinutesFromBlue(70, 'Red', 'Long Run', customBands)).toBe(62);
    expect(levelMinutesFromBlue(70, 'Gold', 'Long Run', customBands)).toBe(55);
  });

  it('formats and parses Sprint/Hurdle reps_sets and freeform drill cells cleanly', () => {
    const sprintRx = formatStructuredToPrescription(
      {
        sets: 2,
        reps: 4,
        workAmount: 60,
        workUnit: 'm',
        recoveryAmount: 3,
        recoveryUnit: 'min',
        setRestAmount: 6,
        setRestUnit: 'min',
        intensityPct: 95,
      },
      'Speed Endurance'
    );
    expect(sprintRx.title).toBe('2 x 4 x 60m @ 95%');
    expect(sprintRx.details).toBe('2 x 4 x 60m @ 95% (3m rest / 6m set)');
    expect(sprintRx.intensityPct).toBe(95);

    const parsedSprint = parsePrescriptionToStructured(
      { title: sprintRx.title, details: sprintRx.details },
      'Speed Endurance'
    );
    expect(parsedSprint.sets).toBe(2);
    expect(parsedSprint.reps).toBe(4);
    expect(parsedSprint.workAmount).toBe(60);
    expect(parsedSprint.intensityPct).toBe(95);

    const hurdleRx = formatStructuredToPrescription(
      { mainWorkout: '4 x 5H 3-step', workTime: '36" spacing -1 ft' },
      'Hurdle Rhythm'
    );
    expect(hurdleRx.title).toBe('4 x 5H 3-step');
    expect(hurdleRx.details).toBe('36" spacing -1 ft');
    expect(parsePrescriptionToStructured(hurdleRx, 'Hurdle Rhythm').mainWorkout).toBe(
      '4 x 5H 3-step'
    );
  });

  it('formats number-first Tempo, Progression, PPM, Fartlek, Intervals & Race presets', () => {
    const tempo = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 10, mainValue: 20, mainUnit: 'min' },
      'Tempo'
    );
    expect(tempo.title).toBe('20 min Tempo');
    expect(tempo.details).toBe('WU: 10 min • 20 min Tempo • CD: 10 min');

    const prog = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 5, mainValue: 25, mainUnit: 'min' },
      'Progression'
    );
    expect(prog.title).toBe('25 min Progression');
    expect(prog.details).toBe('WU: 10 min • 25 min Progression • CD: 5 min');

    const ppm = formatStructuredToPrescription(
      { warmupMin: 12, cooldownMin: 8, mainValue: 3.5, mainUnit: 'mi' },
      'PPM'
    );
    expect(ppm.title).toBe('3.5 mi PPM');
    expect(ppm.details).toBe('WU: 12 min • 3.5 mi PPM • CD: 8 min');

    const fartlek = formatStructuredToPrescription(
      {
        warmupMin: 10,
        cooldownMin: 10,
        reps: 8,
        workAmount: 2,
        workUnit: 'min',
        recoveryAmount: 1,
        recoveryUnit: 'min',
      },
      'Fartlek'
    );
    expect(fartlek.title).toBe('8 x 2 min Fartlek');
    expect(fartlek.details).toBe('WU: 10 min • 8 x 2 min on / 1 min rec • CD: 10 min');

    const intervals = formatStructuredToPrescription(
      {
        warmupMin: 15,
        cooldownMin: 10,
        reps: 5,
        workAmount: 1000,
        workUnit: 'm',
        recoveryAmount: 2,
        recoveryUnit: 'min',
      },
      'Intervals'
    );
    expect(intervals.title).toBe('5 x 1000m');
    expect(intervals.details).toBe('WU: 15 min • 5 x 1000m (2 min rec) • CD: 10 min');

    const race = formatStructuredToPrescription(
      { warmupMin: 15, cooldownMin: 10, mainWorkout: '1600m' },
      'Race / Meet'
    );
    expect(race.title).toBe('1600m Race');
    expect(race.details).toBe('WU: 15 min • 1600m • CD: 10 min');
  });

  it('parses legacy text prescriptions into structured numeric fields cleanly', () => {
    expect(
      parsePrescriptionToStructured({ title: '42 min Easy Run', details: '' }, 'Easy / Base Run')
    ).toEqual({ minutes: 42 });

    expect(
      parsePrescriptionToStructured(
        { title: '20 min Tempo', details: 'WU: 10 min • 20 min Tempo • CD: 10 min' },
        'Tempo'
      )
    ).toEqual({
      warmupMin: 10,
      cooldownMin: 10,
      mainValue: 20,
      mainUnit: 'min',
      mainWorkout: undefined,
    });

    expect(
      parsePrescriptionToStructured(
        { title: '3 mi PPM', details: 'WU: 10 min • 3 mi PPM • CD: 10 min' },
        'PPM'
      )
    ).toEqual({
      warmupMin: 10,
      cooldownMin: 10,
      mainValue: 3,
      mainUnit: 'mi',
      mainWorkout: undefined,
    });

    expect(
      parsePrescriptionToStructured(
        { title: '8 x 2:00 Fartlek', details: 'WU: 10 min • 8 x 2:00 on / 1:00 rec • CD: 10 min' },
        'Fartlek'
      )
    ).toEqual({
      warmupMin: 10,
      cooldownMin: 10,
      reps: 8,
      workAmount: 2,
      workUnit: 'min',
      recoveryAmount: 1,
      recoveryUnit: 'min',
    });

    expect(
      parsePrescriptionToStructured(
        { title: '5 x 1000m', details: 'WU: 12 min • 5 x 1000m (2:00 rec) • CD: 8 min' },
        'Intervals'
      )
    ).toEqual({
      warmupMin: 12,
      cooldownMin: 8,
      reps: 5,
      workAmount: 1000,
      workUnit: 'm',
      recoveryAmount: 2,
      recoveryUnit: 'min',
    });
  });

  it('auto-syncs Tempo paceZone and Intervals repDistanceM from Blue numeric inputs', () => {
    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TEST_SEASON,
      seasonWorkouts: [],
    });

    // Easy -> Long Run cascade
    let mon = updateStructuredCellInDraft(draft[0], 'Blue', { minutes: 45 });
    expect(mon.workout.groupPrescriptions.Orange?.title).toBe('33 min Easy Run');
    mon = updateStructuredCellInDraft(mon, 'Gold', { minutes: 30 });
    mon = changeDayCategoryInDraft(mon, 'Long Run');
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('40 min Long Run');
    mon = relinkSingleGroup(mon, 'Gold');
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('35 min Long Run');

    // Tempo auto-aligns primaryPaceZone (20 -> Tempo_25, 30 -> Tempo_30, 45 -> Tempo_45)
    let tue = changeDayCategoryInDraft(draft[1], 'Tempo');
    tue = updateStructuredCellInDraft(tue, 'Blue', { mainValue: 20, mainUnit: 'min' });
    expect(tue.workout.primaryPaceZone).toBe('Tempo_25');
    tue = updateStructuredCellInDraft(tue, 'Blue', { mainValue: 40, mainUnit: 'min' });
    expect(tue.workout.primaryPaceZone).toBe('Tempo_45');

    // Intervals auto-syncs repDistanceM and clears on switch back to Easy
    let thu = changeDayCategoryInDraft(draft[3], 'Intervals');
    thu = updateStructuredCellInDraft(thu, 'Blue', {
      reps: 5,
      workAmount: 1000,
      workUnit: 'm',
      recoveryAmount: 2,
      recoveryUnit: 'min',
    });
    expect(thu.workout.repDistanceM).toBe(1000);
    thu = changeDayCategoryInDraft(thu, 'Easy / Base Run');
    expect(thu.workout.repDistanceM).toBeNull();

    // Fartlek Copy Blue down
    let wed = changeDayCategoryInDraft(draft[2], 'Fartlek');
    wed = updateStructuredCellInDraft(wed, 'Blue', {
      warmupMin: 12,
      cooldownMin: 8,
      reps: 6,
      workAmount: 45,
      workUnit: 'sec',
      recoveryAmount: 90,
      recoveryUnit: 'sec',
    });
    wed = resyncOrCopyBlueDown(wed);
    expect(wed.workout.groupPrescriptions.Gold?.title).toBe('6 x 45 sec Fartlek');
    expect(wed.workout.groupPrescriptions.Gold?.structured?.recoveryAmount).toBe(90);
    expect(wed.workout.groupPrescriptions.Gold?.structured?.recoveryUnit).toBe('sec');
  });

  it('estimates total minutes & miles from numeric WU + main + CD for Tempo, PPM, Fartlek & Intervals', () => {
    const vdot50 = getVdotEntry(50, VDOT_TABLE);
    const tempo = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 10, mainValue: 20, mainUnit: 'min' },
      'Tempo'
    );
    expect(estimatePrescribedMinutesAndMiles(tempo, vdot50).minutes).toBe(40);

    const fartlek = formatStructuredToPrescription(
      {
        warmupMin: 10,
        cooldownMin: 10,
        reps: 6,
        workAmount: 2,
        workUnit: 'min',
        recoveryAmount: 1,
        recoveryUnit: 'min',
      },
      'Fartlek'
    );
    expect(estimatePrescribedMinutesAndMiles(fartlek, vdot50).minutes).toBe(38);

    const intervals = formatStructuredToPrescription(
      {
        warmupMin: 10,
        cooldownMin: 10,
        reps: 5,
        workAmount: 1000,
        workUnit: 'm',
        recoveryAmount: 2,
        recoveryUnit: 'min',
      },
      'Intervals'
    );
    expect(estimatePrescribedMinutesAndMiles(intervals, vdot50).minutes).toBeGreaterThanOrEqual(45);
  });

  it('formats and parses structured hurdle rhythm and reps_sets hurdle specs', () => {
    const hurdleRx = formatStructuredToPrescription(
      {
        reps: 4,
        hurdleCount: 5,
        hurdleHeight: '33"',
        hurdleRhythm: '3-step',
        hurdleSpacing: 'Discounted -2 ft',
        workTime: '4m rest',
      },
      'Hurdle Rhythm'
    );
    expect(hurdleRx.title).toBe('4 x 5H @ 33" (3-step)');
    expect(hurdleRx.details).toBe('Discounted -2 ft • 4m rest');
    expect(hurdleRx.structured?.hurdleCount).toBe(5);

    const reparsed = parsePrescriptionToStructured(
      { title: hurdleRx.title, details: hurdleRx.details },
      'Hurdle Rhythm'
    );
    expect(reparsed).toEqual({
      reps: 4,
      hurdleCount: 5,
      hurdleHeight: '33"',
      hurdleRhythm: '3-step',
      hurdleSpacing: 'Discounted -2 ft',
      workTime: '4m rest',
    });

    const repsWithHurdles = formatStructuredToPrescription(
      {
        sets: 1,
        reps: 4,
        workAmount: 150,
        workUnit: 'm',
        recoveryAmount: 5,
        recoveryUnit: 'min',
        intensityPct: 95,
        hurdleCount: 4,
        hurdleHeight: '36"',
        hurdleRhythm: '15-step',
      },
      'Speed Endurance'
    );
    expect(repsWithHurdles.title).toBe('4 x 150m @ 95%');
    expect(repsWithHurdles.details).toBe('4 x 150m @ 95% (5m rest) • 4H @ 36" • 15-step');
    expect(repsWithHurdles.structured?.hurdleHeight).toBe('36"');
  });

  it('supports miles and minutes round-trips on Easy, Long, Tempo, and Progression runs', () => {
    const easyMi = formatStructuredToPrescription({ miles: 6.5, minutes: null }, 'Easy / Base Run');
    expect(easyMi.title).toBe('6.5 mi Easy Run');
    expect(parsePrescriptionToStructured({ title: easyMi.title, details: '' }, 'Easy / Base Run')).toEqual({
      miles: 6.5,
    });

    const longMi = formatStructuredToPrescription({ miles: 14, minutes: null }, 'Long Run');
    expect(longMi.title).toBe('14 mi Long Run');
    expect(parsePrescriptionToStructured({ title: longMi.title, details: '' }, 'Long Run')).toEqual({
      miles: 14,
    });

    const tempoMi = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 10, mainValue: 4, mainUnit: 'mi' },
      'Tempo'
    );
    expect(tempoMi.title).toBe('4 mi Tempo');
    expect(tempoMi.details).toBe('WU: 10 min • 4 mi Tempo • CD: 10 min');
    expect(parsePrescriptionToStructured(tempoMi, 'Tempo')).toEqual({
      warmupMin: 10,
      cooldownMin: 10,
      mainValue: 4,
      mainUnit: 'mi',
    });

    const progMi = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 5, mainValue: 6, mainUnit: 'mi' },
      'Progression'
    );
    expect(progMi.title).toBe('6 mi Progression');
    expect(parsePrescriptionToStructured(progMi, 'Progression')).toEqual({
      warmupMin: 10,
      cooldownMin: 5,
      mainValue: 6,
      mainUnit: 'mi',
    });
  });
});

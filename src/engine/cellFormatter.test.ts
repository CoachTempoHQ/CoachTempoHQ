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

describe('cellFormatter & structured planner cells', () => {
  it('formats locked Easy Run / Long Run suffixes and levels minutes cleanly', () => {
    const easyRx = formatStructuredToPrescription({ minutes: 40 }, 'Easy / Base Run');
    expect(easyRx.title).toBe('40 min Easy Run');
    expect(easyRx.details).toBe('');
    expect(easyRx.structured).toEqual({ minutes: 40 });

    const longRx = formatStructuredToPrescription({ minutes: 65 }, 'Long Run');
    expect(longRx.title).toBe('65 min Long Run');
    expect(longRx.details).toBe('');

    expect(levelMinutesFromBlue(40, 'Red', 'Easy / Base Run')).toBe(37);
    expect(levelMinutesFromBlue(20, 'Orange', 'Easy / Base Run')).toBe(15);
    expect(levelMinutesFromBlue(65, 'Red', 'Long Run')).toBe(60);
    expect(levelMinutesFromBlue(35, 'Orange', 'Long Run')).toBe(25);
  });

  it('formats WU + Main + CD for Tempo/PPM, Fartlek, and Intervals', () => {
    const tempo = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 10, mainWorkout: '20 min Tempo' },
      'Tempo'
    );
    expect(tempo.title).toBe('20 min Tempo');
    expect(tempo.details).toBe('WU: 10 min • 20 min Tempo • CD: 10 min');

    const ppm = formatStructuredToPrescription(
      { warmupMin: 12, cooldownMin: 8, mainWorkout: '3 mi PPM' },
      'PPM'
    );
    expect(ppm.title).toBe('3 mi PPM');
    expect(ppm.details).toBe('WU: 12 min • 3 mi PPM • CD: 8 min');

    const fartlek = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 10, reps: 8, workTime: '2:00', recovery: '1:00' },
      'Fartlek'
    );
    expect(fartlek.title).toBe('8 x 2:00 Fartlek');
    expect(fartlek.details).toBe('WU: 10 min • 8 x 2:00 on / 1:00 rec • CD: 10 min');

    const intervals = formatStructuredToPrescription(
      { warmupMin: 15, cooldownMin: 10, reps: 5, workDistance: '1000m', recovery: '2:00' },
      'Intervals'
    );
    expect(intervals.title).toBe('5 x 1000m');
    expect(intervals.details).toBe('WU: 15 min • 5 x 1000m (2:00 rec) • CD: 10 min');
  });

  it('parses legacy text prescriptions into structured fields cleanly', () => {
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
      mainWorkout: '20 min Tempo',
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
      workDistance: '1000m',
      recovery: '2:00',
    });
  });

  it('cascades structured minutes on Easy/Long, switches suffixes smoothly, and copies WU/CD down on Fartlek', () => {
    const draft = buildDraftWeek({
      targetMondayIso: '2027-03-08',
      targetWeekNum: 4,
      season: TEST_SEASON,
      seasonWorkouts: [],
    });

    // Easy Run cascade from Blue 45 -> 42 / 39 / 36 / 33
    let mon = updateStructuredCellInDraft(draft[0], 'Blue', { minutes: 45 });
    expect(mon.workout.groupPrescriptions.Blue?.title).toBe('45 min Easy Run');
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('42 min Easy Run');
    expect(mon.workout.groupPrescriptions.Orange?.title).toBe('33 min Easy Run');

    // Override Gold, then switch Easy -> Long Run -> Blue stays 45 min Long Run, Red becomes 40, Gold stays 30
    mon = updateStructuredCellInDraft(mon, 'Gold', { minutes: 30 });
    expect(mon.linkedGroups.Gold).toBe(false);
    mon = changeDayCategoryInDraft(mon, 'Long Run');
    expect(mon.workout.groupPrescriptions.Blue?.title).toBe('45 min Long Run');
    expect(mon.workout.groupPrescriptions.Red?.title).toBe('40 min Long Run');
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('30 min Long Run');

    // Re-link Gold
    mon = relinkSingleGroup(mon, 'Gold');
    expect(mon.workout.groupPrescriptions.Gold?.title).toBe('35 min Long Run');

    // Fartlek structured fields & Copy Blue down
    let wed = changeDayCategoryInDraft(draft[2], 'Fartlek');
    expect(wed.workout.groupPrescriptions.Blue?.structured?.warmupMin).toBe(10);
    wed = updateStructuredCellInDraft(wed, 'Blue', {
      warmupMin: 12,
      cooldownMin: 8,
      reps: 6,
      workTime: '2:00',
      recovery: '1:00',
    });
    wed = resyncOrCopyBlueDown(wed);
    expect(wed.workout.groupPrescriptions.Gold?.title).toBe('6 x 2:00 Fartlek');
    expect(wed.workout.groupPrescriptions.Gold?.structured?.recovery).toBe('1:00');
  });

  it('estimates total minutes & miles from WU + main + CD for Tempo and Fartlek', () => {
    const vdot50 = getVdotEntry(50, VDOT_TABLE);
    const tempo = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 10, mainWorkout: '20 min Tempo' },
      'Tempo'
    );
    expect(estimatePrescribedMinutesAndMiles(tempo, vdot50).minutes).toBe(40);

    const fartlek = formatStructuredToPrescription(
      { warmupMin: 10, cooldownMin: 10, reps: 6, workTime: '2:00', recovery: '1:00' },
      'Fartlek'
    );
    // 10 + 10 + 6 * (2 + 1) = 38 min
    expect(estimatePrescribedMinutesAndMiles(fartlek, vdot50).minutes).toBe(38);
  });
});

import type {
  Athlete,
  GroupPrescription,
  PlanTemplate,
  PlanTemplateDay,
  RaceResult,
  Season,
  StructuredCellFields,
  StructuredStepNode,
  TenantWorkoutType,
  VdotEntry,
  VolumeUnit,
  Workout,
  WorkoutCategory,
} from '../types/domain';
import {
  formatStructuredToPrescription,
  isStructuredWuCdCategory,
  parsePrescriptionToStructured,
} from './cellFormatter';
import { resolveWorkoutTemplate } from '../lib/disciplines';
import {
  computeSeasonPhase,
  estimatePrescribedMinutesAndMiles,
  sanitizeWorkoutOnCategoryChange,
} from './schedule';
import { applyAthletePaceOverrides, getVdotEntry, resolveAthleteVdot } from './vdot';
import {
  addDaysIso,
  getMonToSunIndex,
  getMondayOfIsoDate,
  getWeekDatesFromMonday,
} from './weeklyPlanner';

export const INDIVIDUAL_RX_KEY = 'Individual';

export interface AdultDraftDay {
  date: string;
  dayIndex: number; // 0 = Mon .. 6 = Sun
  workout: Workout;
}

export interface AdultCopySource {
  key: string;
  label: string;
  athleteId?: string;
  weekNum?: number;
  mondayIso?: string;
  workouts?: Workout[];
  template?: PlanTemplate;
}

export interface AdultCopySourcesBundle {
  sameWeekOtherAthletes: AdultCopySource[];
  otherAthleteWeeks: AdultCopySource[];
  ownPriorWeeks: AdultCopySource[];
  templates: AdultCopySource[];
}

export interface AdultWeeklySummary {
  totalMinutes: number;
  estMiles: number;
  prevMiles: number | null;
  deltaPct: number | null;
  hasJumpWarning: boolean;
}

export interface AdultRunnerOverviewRow {
  athlete: Athlete;
  activeVdot: number;
  days: AdultDraftDay[];
  summary: AdultWeeklySummary;
}

function cloneStepNodes(nodes: StructuredStepNode[]): StructuredStepNode[] {
  return nodes.map((n) =>
    n.kind === 'repeat'
      ? {
          ...n,
          steps: n.steps.map((ch) => ({ ...ch, target: { ...ch.target } })),
        }
      : { ...n, target: { ...n.target } }
  );
}

export function resolveAdultWorkoutPrescription(workout: Workout): GroupPrescription {
  const direct = workout.groupPrescriptions[INDIVIDUAL_RX_KEY];
  if (direct && (direct.title || direct.details || direct.structured)) return direct;
  const blue = workout.groupPrescriptions.Blue;
  if (blue && (blue.title || blue.details || blue.structured)) return blue;
  for (const val of Object.values(workout.groupPrescriptions)) {
    if (val && (val.title || val.details || val.structured)) return val;
  }
  return { title: '', details: '' };
}

function createBlankAdultWorkout(
  athleteId: string,
  date: string,
  dayIndex: number,
  weekNum: number,
  season: Season | null
): Workout {
  const seasonId = season?.id ?? 'season-2027-track';
  const { phase } = computeSeasonPhase(date, season);
  const isSunday = dayIndex === 6;
  const workoutCategory: WorkoutCategory = isSunday ? 'Off' : 'Easy / Base Run';
  const rx: GroupPrescription = isSunday
    ? { title: 'Off / Rest', details: '', structured: {} }
    : { title: '', details: '' };

  return {
    id: `W-ATH-${athleteId}-${date}`,
    workoutDate: date,
    seasonId,
    athleteId,
    weekNum,
    phase,
    practiceTime: '',
    location: '',
    isOyo: false,
    workoutCategory,
    primaryPaceZone: 'Easy',
    repDistanceM: null,
    groupPrescriptions: { [INDIVIDUAL_RX_KEY]: rx },
    structuredSteps: [],
    stridesRx: '',
    routines: isSunday ? [] : ['Alpha Easy'],
    customAthletePaces: {},
    coachNotes: '',
  };
}

export function buildAdultDraftWeek(params: {
  athleteId: string;
  targetMondayIso: string;
  targetWeekNum: number;
  season: Season | null;
  allWorkouts: Workout[];
}): AdultDraftDay[] {
  const { athleteId, targetMondayIso, targetWeekNum, season, allWorkouts } = params;
  const byDate = new Map<string, Workout>();
  for (const w of allWorkouts) {
    if (w.athleteId === athleteId) {
      byDate.set(w.workoutDate, w);
    }
  }

  const dates = getWeekDatesFromMonday(targetMondayIso);
  return dates.map((date, dayIndex) => {
    const existing = byDate.get(date);
    if (existing) {
      const rx = resolveAdultWorkoutPrescription(existing);
      return {
        date,
        dayIndex,
        workout: {
          ...existing,
          athleteId,
          groupPrescriptions: {
            ...existing.groupPrescriptions,
            [INDIVIDUAL_RX_KEY]: {
              title: rx.title,
              details: rx.details,
              rawText: rx.rawText,
              ...(rx.structured ? { structured: { ...rx.structured } } : {}),
            },
          },
          structuredSteps: cloneStepNodes(existing.structuredSteps),
          routines: [...existing.routines],
          customAthletePaces: { ...existing.customAthletePaces },
        },
      };
    }

    return {
      date,
      dayIndex,
      workout: createBlankAdultWorkout(athleteId, date, dayIndex, targetWeekNum, season),
    };
  });
}

export function updateAdultDayStructuredCell(
  day: AdultDraftDay,
  patch: Partial<StructuredCellFields>,
  workoutTypes?: TenantWorkoutType[]
): AdultDraftDay {
  const cat = day.workout.workoutCategory;
  const currentRx = resolveAdultWorkoutPrescription(day.workout);
  const currentFields = parsePrescriptionToStructured(currentRx, cat, workoutTypes);
  const mergedFields: StructuredCellFields = { ...currentFields, ...patch };
  const formatted = formatStructuredToPrescription(mergedFields, cat, workoutTypes);

  let nextPaceZone = day.workout.primaryPaceZone;
  let nextRepDistanceM = day.workout.repDistanceM;

  if (cat === 'Tempo' && mergedFields.mainValue != null && mergedFields.mainValue > 0) {
    const mins =
      mergedFields.mainUnit === 'mi'
        ? Math.round(mergedFields.mainValue * 7)
        : mergedFields.mainValue;
    nextPaceZone = mins <= 25 ? 'Tempo_25' : mins <= 35 ? 'Tempo_30' : 'Tempo_45';
  }
  if (cat === 'Intervals' && mergedFields.workAmount != null && mergedFields.workAmount > 0) {
    nextRepDistanceM =
      mergedFields.workUnit === 'mi'
        ? Math.round(mergedFields.workAmount * 1609.344)
        : Math.round(mergedFields.workAmount);
  }

  return {
    ...day,
    workout: {
      ...day.workout,
      primaryPaceZone: nextPaceZone,
      repDistanceM: nextRepDistanceM,
      groupPrescriptions: {
        ...day.workout.groupPrescriptions,
        [INDIVIDUAL_RX_KEY]: formatted,
      },
    },
  };
}

export function changeAdultDayCategory(
  day: AdultDraftDay,
  nextCategory: WorkoutCategory,
  workoutTypes?: TenantWorkoutType[],
  defaultVolumeUnit: VolumeUnit = 'min'
): AdultDraftDay {
  const sanitized = sanitizeWorkoutOnCategoryChange(day.workout, nextCategory);
  const resolvedTemplate = resolveWorkoutTemplate(nextCategory, workoutTypes);
  const shouldKeepRep =
    nextCategory === 'Intervals' ||
    nextCategory === 'Race / Meet' ||
    resolvedTemplate === 'reps_sets' ||
    resolvedTemplate === 'race';
  const baseWorkout: Workout = {
    ...sanitized,
    repDistanceM: shouldKeepRep ? sanitized.repDistanceM : null,
  };

  if (nextCategory === 'Off' || resolvedTemplate === 'off') {
    return {
      ...day,
      workout: {
        ...baseWorkout,
        groupPrescriptions: {
          [INDIVIDUAL_RX_KEY]: formatStructuredToPrescription({}, 'Off', workoutTypes),
        },
      },
    };
  }

  const currentRx = resolveAdultWorkoutPrescription(baseWorkout);
  const parsed = parsePrescriptionToStructured(currentRx, nextCategory, workoutTypes);

  if (
    nextCategory === 'Easy / Base Run' ||
    nextCategory === 'Long Run' ||
    (resolvedTemplate === 'duration' && nextCategory !== 'Premeet')
  ) {
    const nextRx =
      parsed.miles != null || parsed.minutes != null
        ? formatStructuredToPrescription(
            parsed.miles != null ? { miles: parsed.miles } : { minutes: parsed.minutes },
            nextCategory,
            workoutTypes
          )
        : { title: '', details: '' };
    return {
      ...day,
      workout: {
        ...baseWorkout,
        groupPrescriptions: { [INDIVIDUAL_RX_KEY]: nextRx },
      },
    };
  }

  if (nextCategory === 'Recovery / XT' || nextCategory === 'Premeet' || resolvedTemplate === 'recovery') {
    const nextRx = formatStructuredToPrescription(
      {
        minutes: parsed.minutes ?? null,
        ...(nextCategory === 'Recovery / XT' || resolvedTemplate === 'recovery'
          ? { mainWorkout: parsed.mainWorkout || 'Recovery Run' }
          : {}),
      },
      nextCategory,
      workoutTypes
    );
    return {
      ...day,
      workout: {
        ...baseWorkout,
        groupPrescriptions: { [INDIVIDUAL_RX_KEY]: nextRx },
      },
    };
  }

  if (
    isStructuredWuCdCategory(nextCategory) ||
    resolvedTemplate === 'wu_main_cd' ||
    resolvedTemplate === 'reps_sets' ||
    resolvedTemplate === 'race'
  ) {
    const stripDefaultLabel = (text: string | undefined) =>
      text && /\b(easy run|long run|off\s*\/\s*rest)\b/i.test(text) ? '' : text ?? '';
    const matchedWt = workoutTypes?.find(
      (wt) => wt.label.trim().toLowerCase() === nextCategory.trim().toLowerCase()
    );

    const cleaned: StructuredCellFields = {
      ...parsed,
      mainWorkout: stripDefaultLabel(parsed.mainWorkout),
      ...(resolvedTemplate === 'wu_main_cd' || isStructuredWuCdCategory(nextCategory)
        ? {
            warmupMin: parsed.warmupMin ?? (nextCategory === 'Race / Meet' ? 15 : 10),
            cooldownMin: parsed.cooldownMin ?? 10,
          }
        : {}),
    };
    if (nextCategory === 'PPM') {
      cleaned.mainUnit = parsed.mainUnit ?? 'mi';
    } else if (
      nextCategory === 'Tempo' ||
      nextCategory === 'Progression' ||
      resolvedTemplate === 'wu_main_cd'
    ) {
      cleaned.mainUnit =
        parsed.mainValue != null && (parsed.mainUnit === 'mi' || parsed.mainUnit === 'min')
          ? parsed.mainUnit
          : defaultVolumeUnit;
    } else if (nextCategory === 'Fartlek') {
      cleaned.workUnit = parsed.workUnit === 'sec' ? 'sec' : 'min';
      cleaned.recoveryUnit = parsed.recoveryUnit === 'sec' ? 'sec' : 'min';
    } else if (nextCategory === 'Intervals') {
      cleaned.workUnit = parsed.workUnit === 'mi' ? 'mi' : 'm';
      cleaned.recoveryUnit = parsed.recoveryUnit ?? 'min';
    } else if (nextCategory === 'Race / Meet' || resolvedTemplate === 'race') {
      cleaned.mainWorkout = cleaned.mainWorkout || 'Half Marathon';
    } else if (resolvedTemplate === 'reps_sets') {
      cleaned.workUnit = parsed.workUnit ?? 'm';
      cleaned.recoveryUnit = parsed.recoveryUnit ?? 'min';
      if (cleaned.intensityPct == null && matchedWt?.defaultIntensityPct != null) {
        cleaned.intensityPct = matchedWt.defaultIntensityPct;
      }
    }

    return {
      ...day,
      workout: {
        ...baseWorkout,
        groupPrescriptions: {
          [INDIVIDUAL_RX_KEY]: formatStructuredToPrescription(
            cleaned,
            nextCategory,
            workoutTypes
          ),
        },
      },
    };
  }

  return { ...day, workout: baseWorkout };
}

export function copyWorkoutsIntoAdultDraft(params: {
  sourceWorkouts?: Workout[];
  template?: PlanTemplate;
  sourceGroupKey?: string;
  targetAthleteId: string;
  targetMondayIso: string;
  targetWeekNum: number;
  season: Season | null;
  existingTargetByDate: Record<string, Workout>;
}): AdultDraftDay[] {
  const {
    sourceWorkouts,
    template,
    sourceGroupKey,
    targetAthleteId,
    targetMondayIso,
    targetWeekNum,
    season,
    existingTargetByDate,
  } = params;
  const seasonId = season?.id ?? 'season-2027-track';

  const sourceByDay = new Map<number, Workout | PlanTemplateDay>();
  if (sourceWorkouts) {
    for (const w of sourceWorkouts) {
      const idx = getMonToSunIndex(w.workoutDate);
      if (!sourceByDay.has(idx)) sourceByDay.set(idx, w);
    }
  } else if (template) {
    for (const d of template.days) {
      if (d.dayOffset >= 0 && d.dayOffset <= 6 && !sourceByDay.has(d.dayOffset)) {
        sourceByDay.set(d.dayOffset, d);
      }
    }
  }

  const dates = getWeekDatesFromMonday(targetMondayIso);
  return dates.map((date, dayIndex) => {
    const src = sourceByDay.get(dayIndex);
    const existing = existingTargetByDate[date];
    const targetId = existing?.id ?? `W-ATH-${targetAthleteId}-${date}`;

    if (!src) {
      const blank = createBlankAdultWorkout(
        targetAthleteId,
        date,
        dayIndex,
        targetWeekNum,
        season
      );
      blank.id = targetId;
      return { date, dayIndex, workout: blank };
    }

    const pickedRx =
      src.groupPrescriptions[INDIVIDUAL_RX_KEY] ??
      (sourceGroupKey ? src.groupPrescriptions[sourceGroupKey] : undefined) ??
      src.groupPrescriptions.Blue ??
      Object.values(src.groupPrescriptions).find(
        (v) => v && (v.title || v.details || v.structured)
      ) ?? { title: '', details: '' };

    const { phase } = computeSeasonPhase(date, season);
    return {
      date,
      dayIndex,
      workout: {
        id: targetId,
        workoutDate: date,
        seasonId,
        athleteId: targetAthleteId,
        weekNum: targetWeekNum,
        phase,
        practiceTime: '',
        location: '',
        isOyo: false,
        workoutCategory: src.workoutCategory,
        primaryPaceZone: src.primaryPaceZone,
        repDistanceM: src.repDistanceM,
        groupPrescriptions: {
          [INDIVIDUAL_RX_KEY]: {
            title: pickedRx.title,
            details: pickedRx.details,
            rawText: pickedRx.rawText,
            ...(pickedRx.structured ? { structured: { ...pickedRx.structured } } : {}),
          },
        },
        structuredSteps: cloneStepNodes(src.structuredSteps),
        stridesRx: src.stridesRx,
        routines: [...src.routines],
        customAthletePaces: {},
        coachNotes: src.coachNotes,
      },
    };
  });
}

export function buildAdultCopySources(params: {
  targetAthleteId: string;
  athletes: Athlete[];
  allWorkouts: Workout[];
  planTemplates: PlanTemplate[];
  currentMondayIso: string;
}): AdultCopySourcesBundle {
  const { targetAthleteId, athletes, allWorkouts, planTemplates, currentMondayIso } = params;
  const athleteMap = new Map<string, Athlete>();
  for (const a of athletes) athleteMap.set(a.id, a);

  const byAthleteWeek = new Map<string, Workout[]>();
  for (const w of allWorkouts) {
    if (!w.athleteId) continue;
    const monday = getMondayOfIsoDate(w.workoutDate);
    const key = `${w.athleteId}::${monday}`;
    const arr = byAthleteWeek.get(key) ?? [];
    arr.push(w);
    byAthleteWeek.set(key, arr);
  }

  const sameWeekOtherAthletes: AdultCopySource[] = [];
  const otherAthleteWeeks: AdultCopySource[] = [];
  const ownPriorWeeks: AdultCopySource[] = [];

  for (const [key, list] of byAthleteWeek.entries()) {
    const [athId, mondayIso] = key.split('::');
    const ath = athleteMap.get(athId);
    const sorted = [...list].sort((a, b) => a.workoutDate.localeCompare(b.workoutDate));
    const weekNum = sorted[0]?.weekNum ?? 1;
    const name = ath?.displayName ?? athId;

    if (athId === targetAthleteId) {
      if (mondayIso !== currentMondayIso) {
        ownPriorWeeks.push({
          key: `ath:${athId}:${mondayIso}`,
          label: `My Week ${weekNum} (${mondayIso}) — ${sorted.length}d`,
          athleteId: athId,
          weekNum,
          mondayIso,
          workouts: sorted,
        });
      }
    } else if (mondayIso === currentMondayIso) {
      sameWeekOtherAthletes.push({
        key: `ath:${athId}:${mondayIso}`,
        label: `${name} — This Week (${mondayIso})`,
        athleteId: athId,
        weekNum,
        mondayIso,
        workouts: sorted,
      });
    } else {
      otherAthleteWeeks.push({
        key: `ath:${athId}:${mondayIso}`,
        label: `${name} — Wk ${weekNum} (${mondayIso})`,
        athleteId: athId,
        weekNum,
        mondayIso,
        workouts: sorted,
      });
    }
  }

  sameWeekOtherAthletes.sort((a, b) => a.label.localeCompare(b.label));
  otherAthleteWeeks.sort((a, b) => (b.mondayIso ?? '').localeCompare(a.mondayIso ?? ''));
  ownPriorWeeks.sort((a, b) => (b.mondayIso ?? '').localeCompare(a.mondayIso ?? ''));

  const templates: AdultCopySource[] = planTemplates.map((tpl) => ({
    key: `tpl:${tpl.id}`,
    label: `Template: ${tpl.name} (${tpl.days.length}d)`,
    template: tpl,
  }));

  return {
    sameWeekOtherAthletes,
    otherAthleteWeeks,
    ownPriorWeeks,
    templates,
  };
}

export function computeAdultWeeklySummary(
  days: AdultDraftDay[],
  prevWeekWorkouts: Workout[],
  athlete: Athlete,
  results: RaceResult[],
  activeSeasonId: string | null,
  vdotTable: VdotEntry[]
): AdultWeeklySummary {
  const resolved = resolveAthleteVdot(athlete, results, activeSeasonId);
  const vdotEntry = applyAthletePaceOverrides(
    getVdotEntry(resolved.activeVdot, vdotTable),
    athlete.customPaceOverrides
  );

  const sumList = (list: Workout[]) => {
    let totalMinutes = 0;
    let estMiles = 0;
    for (const w of list) {
      if (w.workoutCategory === 'Off') continue;
      const rx = resolveAdultWorkoutPrescription(w);
      const { minutes, miles } = estimatePrescribedMinutesAndMiles(rx, vdotEntry);
      if (minutes != null) totalMinutes += minutes;
      if (miles != null) estMiles += miles;
    }
    return {
      totalMinutes: Math.round(totalMinutes),
      estMiles: Math.round(estMiles * 10) / 10,
    };
  };

  const curr = sumList(days.map((d) => d.workout));
  const prev = prevWeekWorkouts.length > 0 ? sumList(prevWeekWorkouts) : null;
  const prevMiles = prev ? prev.estMiles : null;
  const deltaPct =
    prevMiles != null && prevMiles > 0
      ? Math.round(((curr.estMiles - prevMiles) / prevMiles) * 100)
      : null;

  return {
    totalMinutes: curr.totalMinutes,
    estMiles: curr.estMiles,
    prevMiles,
    deltaPct,
    hasJumpWarning: prevMiles != null && prevMiles >= 10 && deltaPct != null && deltaPct > 20,
  };
}

export function buildAdultMultiRunnerOverview(params: {
  athletes: Athlete[];
  allWorkouts: Workout[];
  targetMondayIso: string;
  targetWeekNum: number;
  season: Season | null;
  results: RaceResult[];
  activeSeasonId: string | null;
  vdotTable: VdotEntry[];
}): AdultRunnerOverviewRow[] {
  const {
    athletes,
    allWorkouts,
    targetMondayIso,
    targetWeekNum,
    season,
    results,
    activeSeasonId,
    vdotTable,
  } = params;

  const prevMonday = addDaysIso(targetMondayIso, -7);
  const prevEnd = addDaysIso(prevMonday, 6);

  return athletes
    .filter((a) => a.isActive)
    .map((athlete) => {
      const athWorkouts = allWorkouts.filter((w) => w.athleteId === athlete.id);
      const days = buildAdultDraftWeek({
        athleteId: athlete.id,
        targetMondayIso,
        targetWeekNum,
        season,
        allWorkouts: athWorkouts,
      });
      const prevWeekWorkouts = athWorkouts.filter(
        (w) => w.workoutDate >= prevMonday && w.workoutDate <= prevEnd
      );
      const resolved = resolveAthleteVdot(athlete, results, activeSeasonId);
      const summary = computeAdultWeeklySummary(
        days,
        prevWeekWorkouts,
        athlete,
        results,
        activeSeasonId,
        vdotTable
      );

      return {
        athlete,
        activeVdot: resolved.activeVdot,
        days,
        summary,
      };
    });
}

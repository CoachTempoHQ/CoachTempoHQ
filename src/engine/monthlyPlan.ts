import type {
  AnyTrainingGroup,
  Athlete,
  CoachingMode,
  DisciplineId,
  RaceResult,
  Season,
  TeamEvent,
  TrainingBand,
  VdotEntry,
  Workout,
  WorkoutCategory,
} from '../types/domain';
import { resolveAdultWorkoutPrescription } from './adultPlanner';
import { estimatePrescribedSprintMeters } from './sprintPaces';
import {
  computeSeasonPhase,
  estimatePrescribedMinutesAndMiles,
  resolveEffectiveGroupDay,
  resolveGroupPrescription,
} from './schedule';
import { applyAthletePaceOverrides, getVdotEntry, resolveAthleteVdot } from './vdot';
import { addDaysIso, buildSeasonWeekOptions, getMondayOfIsoDate } from './weeklyPlanner';
import { getBandDiscipline, resolveDisciplineDayDetails } from '../lib/disciplines';
import { DEFAULT_TRAINING_BANDS } from '../lib/teamSettings';

export type MonthlyCellTone = 'meet' | 'quality' | 'aerobic' | 'off' | 'empty';

export interface MonthlyBandSummary {
  bandId: string;
  bandName: string;
  color: string;
  category: WorkoutCategory;
  title: string;
  details: string;
  isOff: boolean;
  isOverride: boolean;
  estMiles: number;
  estMinutes: number;
  estMeters: number;
}

export interface MonthlyDayCell {
  date: string; // YYYY-MM-DD
  dayOfMonth: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  weekNum: number;
  workout: Workout | null;
  effectiveCategory: WorkoutCategory | null;
  prescriptionTitle: string;
  prescriptionDetails: string;
  location: string;
  practiceTime: string;
  stridesRx: string;
  routines: string[];
  isOyo: boolean;
  hasStrides: boolean;
  tone: MonthlyCellTone;
  estMiles: number;
  estMinutes: number;
  estMeters: number;
  bandSummaries?: MonthlyBandSummary[];
  events: TeamEvent[];
}

export interface MonthlyWeekRow {
  mondayIso: string;
  weekNum: number;
  phase: string;
  plannedDays: number;
  totalMiles: number;
  totalMinutes: number;
  totalMeters: number;
  days: MonthlyDayCell[];
}

export interface MonthlyPlanModel {
  year: number;
  monthIndex0: number;
  monthLabel: string;
  weeks: MonthlyWeekRow[];
  isSprintFocus: boolean;
  summaryDiscipline?: DisciplineId | null;
  summaryBands?: TrainingBand[];
  plannedSessionsInMonth: number;
  qualitySessionsInMonth: number;
  meetsInMonth: number;
  totalMonthMiles: number;
  totalMonthMeters: number;
}

const AEROBIC_CATEGORIES = new Set<string>([
  'Easy / Base Run',
  'Long Run',
  'Recovery / XT',
  'Premeet',
]);

const DEFAULT_BAND_VDOTS: Record<string, number> = {
  Blue: 52,
  Red: 48,
  Gold: 45,
  Green: 42,
  Orange: 39,
};

export function classifyCategoryTone(
  category: WorkoutCategory | null,
  hasMeetEvent: boolean
): MonthlyCellTone {
  if (category === 'Race / Meet' || hasMeetEvent) return 'meet';
  if (category === 'Off') return 'off';
  if (!category) return 'empty';
  if (AEROBIC_CATEGORIES.has(category)) return 'aerobic';
  return 'quality';
}

export function abbreviatePhaseLabel(phase: string): string {
  if (/post/i.test(phase)) return 'Post';
  if (/comp/i.test(phase)) return 'Comp';
  if (/in\s*season/i.test(phase)) return 'In';
  if (/pre/i.test(phase)) return 'Pre';
  return phase.slice(0, 6);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIsoYearMonth(year: number, monthIndex0: number, day: number): string {
  return `${year}-${pad2(monthIndex0 + 1)}-${pad2(day)}`;
}

export function getMonthDaysCount(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0, 12, 0, 0)).getUTCDate();
}

export function parseYearMonthFromIso(isoDate: string): { year: number; monthIndex0: number } {
  const parts = isoDate.split('-').map(Number);
  const year = parts[0] || 2026;
  const monthIndex0 = Math.max(0, Math.min(11, (parts[1] || 1) - 1));
  return { year, monthIndex0 };
}

function resolveRepresentativeVdotEntry(params: {
  isAdult: boolean;
  selectedBandId: AnyTrainingGroup;
  selectedAthleteId?: string | null;
  athletes: Athlete[];
  results: RaceResult[];
  activeSeasonId: string | null;
  vdotTable: VdotEntry[];
  trainingBands: TrainingBand[];
}): VdotEntry {
  const {
    isAdult,
    selectedBandId,
    selectedAthleteId,
    athletes,
    results,
    activeSeasonId,
    vdotTable,
    trainingBands,
  } = params;

  if (isAdult && selectedAthleteId) {
    const ath = athletes.find((a) => a.id === selectedAthleteId);
    if (ath) {
      const resolved = resolveAthleteVdot(ath, results, activeSeasonId);
      return applyAthletePaceOverrides(
        getVdotEntry(resolved.activeVdot, vdotTable),
        ath.customPaceOverrides
      );
    }
  }

  const bandVals: number[] = [];
  for (const a of athletes) {
    if (!a.isActive || a.trainingGroup !== selectedBandId) continue;
    bandVals.push(resolveAthleteVdot(a, results, activeSeasonId).activeVdot);
  }
  if (bandVals.length > 0) {
    bandVals.sort((a, b) => a - b);
    return getVdotEntry(bandVals[Math.floor(bandVals.length / 2)], vdotTable);
  }

  const bandIdx = trainingBands.findIndex((b) => b.id === selectedBandId);
  const fallback =
    DEFAULT_BAND_VDOTS[selectedBandId] ?? Math.max(32, 52 - (bandIdx >= 0 ? bandIdx : 2) * 3);
  return getVdotEntry(fallback, vdotTable);
}

export interface BuildMonthlyPlanParams {
  year: number;
  monthIndex0: number;
  season: Season | null;
  workouts: Workout[];
  events: TeamEvent[];
  todayIso: string;
  vdotTable: VdotEntry[];
  athletes: Athlete[];
  results: RaceResult[];
  trainingBands?: TrainingBand[];
  coachingMode?: CoachingMode;
  selectedBandId?: AnyTrainingGroup;
  selectedDisciplineSummary?: DisciplineId | null;
  selectedAthleteId?: string | null;
}

export function buildMonthlyPlanModel(params: BuildMonthlyPlanParams): MonthlyPlanModel {
  const {
    year,
    monthIndex0,
    season,
    workouts,
    events,
    todayIso,
    vdotTable,
    athletes,
    results,
    trainingBands = DEFAULT_TRAINING_BANDS,
    coachingMode = 'high_school',
    selectedBandId,
    selectedDisciplineSummary = null,
    selectedAthleteId,
  } = params;

  const isAdult = coachingMode === 'adult';
  const summaryBandsList =
    !isAdult && selectedDisciplineSummary
      ? (() => {
          const filtered = trainingBands.filter(
            (b) => getBandDiscipline(b) === selectedDisciplineSummary
          );
          return filtered.length > 0 ? filtered : trainingBands;
        })()
      : null;

  const activeBand = summaryBandsList
    ? (summaryBandsList[0] ?? DEFAULT_TRAINING_BANDS[0])
    : (trainingBands.find((b) => b.id === selectedBandId) ??
      trainingBands[0] ??
      DEFAULT_TRAINING_BANDS[0]);
  const effectiveBandId = activeBand.id as AnyTrainingGroup;
  const bandDiscipline = getBandDiscipline(activeBand);
  const isSprintFocus =
    !isAdult && (bandDiscipline === 'sprints' || bandDiscipline === 'hurdles');

  const scopedWorkouts = isAdult
    ? selectedAthleteId
      ? workouts.filter((w) => w.athleteId === selectedAthleteId)
      : []
    : workouts.filter((w) => !w.athleteId && (!season || w.seasonId === season.id));

  const workoutByDate = new Map<string, Workout>();
  for (const w of scopedWorkouts) {
    workoutByDate.set(w.workoutDate, w);
  }

  const eventsByDate = new Map<string, TeamEvent[]>();
  for (const evt of events) {
    if (isAdult && evt.athleteId && selectedAthleteId && evt.athleteId !== selectedAthleteId) {
      continue;
    }
    const list = eventsByDate.get(evt.eventDate) ?? [];
    list.push(evt);
    eventsByDate.set(evt.eventDate, list);
  }

  const weekOptions = buildSeasonWeekOptions(season, scopedWorkouts, todayIso);
  const week1Monday =
    weekOptions[0]?.mondayIso ?? getMondayOfIsoDate(season?.startDate || todayIso);
  const week1Ms = new Date(`${week1Monday}T12:00:00Z`).getTime();

  const vdotEntry = resolveRepresentativeVdotEntry({
    isAdult,
    selectedBandId: effectiveBandId,
    selectedAthleteId,
    athletes,
    results,
    activeSeasonId: season?.id ?? null,
    vdotTable,
    trainingBands,
  });

  const summaryVdotMap = new Map<string, VdotEntry>();
  if (summaryBandsList) {
    for (const sb of summaryBandsList) {
      summaryVdotMap.set(
        sb.id,
        sb.id === effectiveBandId
          ? vdotEntry
          : resolveRepresentativeVdotEntry({
              isAdult: false,
              selectedBandId: sb.id as AnyTrainingGroup,
              athletes,
              results,
              activeSeasonId: season?.id ?? null,
              vdotTable,
              trainingBands,
            })
      );
    }
  }

  const firstOfMonthIso = formatIsoYearMonth(year, monthIndex0, 1);
  const daysInMonth = getMonthDaysCount(year, monthIndex0);
  const lastOfMonthIso = formatIsoYearMonth(year, monthIndex0, daysInMonth);
  const monthPrefix = `${year}-${pad2(monthIndex0 + 1)}-`;

  const monthLabel = new Date(`${firstOfMonthIso}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const gridStartMonday = getMondayOfIsoDate(firstOfMonthIso);
  const gridEndMonday = getMondayOfIsoDate(lastOfMonthIso);

  const weeks: MonthlyWeekRow[] = [];
  let cursorMonday = gridStartMonday;
  let plannedSessionsInMonth = 0;
  let qualitySessionsInMonth = 0;
  let meetsInMonth = 0;
  let totalMonthMiles = 0;
  let totalMonthMeters = 0;

  while (cursorMonday <= gridEndMonday) {
    const days: MonthlyDayCell[] = [];
    let rowPlannedDays = 0;
    let rowMiles = 0;
    let rowMinutes = 0;
    let rowMeters = 0;
    let explicitWeekNum: number | null = null;

    for (let i = 0; i < 7; i++) {
      const date = addDaysIso(cursorMonday, i);
      const inCurrentMonth = date.startsWith(monthPrefix);
      const dayOfMonth = Number(date.slice(8, 10));
      const w = workoutByDate.get(date) ?? null;
      const dayEvents = eventsByDate.get(date) ?? [];
      const hasMeetEvent = dayEvents.some((e) => e.eventType === 'Meet');

      if (w && explicitWeekNum == null && Number.isFinite(w.weekNum) && w.weekNum >= 1) {
        explicitWeekNum = w.weekNum;
      }

      const diffDays = Math.round(
        (new Date(`${cursorMonday}T12:00:00Z`).getTime() - week1Ms) / 86400000
      );
      const computedWeekNum = Math.max(1, Math.round(diffDays / 7) + 1);

      let effectiveCategory: WorkoutCategory | null = null;
      let prescriptionTitle = '';
      let prescriptionDetails = '';
      let location = '';
      let practiceTime = '';
      let stridesRx = '';
      let routines: string[] = [];
      let isOyo = false;
      let hasStrides = false;
      let estMiles = 0;
      let estMinutes = 0;
      let estMeters = 0;
      let bandSummaries: MonthlyBandSummary[] | undefined;

      if (w) {
        const dayDetails = isAdult
          ? {
              practiceTime: w.practiceTime,
              location: w.location,
              isOyo: w.isOyo,
              workoutCategory: w.workoutCategory,
              routines: w.routines,
              stridesRx: w.stridesRx,
            }
          : resolveDisciplineDayDetails(w, bandDiscipline);

        const rx = isAdult
          ? resolveAdultWorkoutPrescription(w)
          : resolveGroupPrescription(w, effectiveBandId, false, trainingBands);

        const effective = resolveEffectiveGroupDay({
          workout: w,
          rx,
          dayCategory: dayDetails.workoutCategory,
          dayStridesRx: dayDetails.stridesRx,
          dayRoutines: dayDetails.routines,
        });

        effectiveCategory = effective.effectiveCategory;
        prescriptionTitle = rx.title;
        prescriptionDetails = rx.details;
        location = dayDetails.location;
        practiceTime = dayDetails.practiceTime;
        stridesRx = effective.effectiveStridesRx;
        routines = effective.effectiveRoutines;
        isOyo = dayDetails.isOyo;
        hasStrides = Boolean(stridesRx);

        if (!effective.isOff) {
          const minMi = estimatePrescribedMinutesAndMiles(rx, vdotEntry, effectiveCategory);
          estMinutes = minMi.minutes ?? 0;
          estMiles = minMi.miles ?? 0;
          const sprintVol = estimatePrescribedSprintMeters(rx, effectiveCategory);
          estMeters = sprintVol.totalMeters;
        }

        if (summaryBandsList && summaryBandsList.length > 0) {
          bandSummaries = summaryBandsList.map((sb) => {
            const bandRx = resolveGroupPrescription(
              w,
              sb.id as AnyTrainingGroup,
              false,
              trainingBands
            );
            const bandEff = resolveEffectiveGroupDay({
              workout: w,
              rx: bandRx,
              dayCategory: dayDetails.workoutCategory,
              dayStridesRx: dayDetails.stridesRx,
              dayRoutines: dayDetails.routines,
            });
            const bandVdot = summaryVdotMap.get(sb.id) ?? vdotEntry;
            let bMiles = 0;
            let bMinutes = 0;
            let bMeters = 0;
            if (!bandEff.isOff) {
              const bMinMi = estimatePrescribedMinutesAndMiles(
                bandRx,
                bandVdot,
                bandEff.effectiveCategory
              );
              bMinutes = bMinMi.minutes ?? 0;
              bMiles = bMinMi.miles ?? 0;
              bMeters = estimatePrescribedSprintMeters(
                bandRx,
                bandEff.effectiveCategory
              ).totalMeters;
            }
            const isOverride = bandEff.isOff
              ? dayDetails.workoutCategory !== 'Off'
              : bandEff.effectiveCategory !== dayDetails.workoutCategory;
            return {
              bandId: sb.id,
              bandName: sb.name || sb.id,
              color: sb.color || '#2563EB',
              category: bandEff.effectiveCategory,
              title: bandEff.isOff ? 'Off' : bandRx.title || bandEff.effectiveCategory,
              details: bandEff.isOff ? '' : bandRx.details,
              isOff: bandEff.isOff,
              isOverride,
              estMiles: Math.round(bMiles * 10) / 10,
              estMinutes: Math.round(bMinutes),
              estMeters: Math.round(bMeters),
            };
          });

          if (bandSummaries.every((bs) => bs.isOff)) {
            effectiveCategory = 'Off';
          }
        }
      }

      const tone = classifyCategoryTone(effectiveCategory, hasMeetEvent);

      if (w && effectiveCategory !== 'Off') {
        rowPlannedDays++;
        rowMiles += estMiles;
        rowMinutes += estMinutes;
        rowMeters += estMeters;
      }

      if (inCurrentMonth) {
        if (w && effectiveCategory && effectiveCategory !== 'Off') {
          plannedSessionsInMonth++;
          totalMonthMiles += estMiles;
          totalMonthMeters += estMeters;
        }
        if (tone === 'quality') {
          qualitySessionsInMonth++;
        }
        if (tone === 'meet') {
          meetsInMonth++;
        }
      }

      days.push({
        date,
        dayOfMonth,
        inCurrentMonth,
        isToday: date === todayIso,
        weekNum: w?.weekNum ?? computedWeekNum,
        workout: w,
        effectiveCategory,
        prescriptionTitle,
        prescriptionDetails,
        location,
        practiceTime,
        stridesRx,
        routines,
        isOyo,
        hasStrides,
        tone,
        estMiles: Math.round(estMiles * 10) / 10,
        estMinutes: Math.round(estMinutes),
        estMeters: Math.round(estMeters),
        ...(bandSummaries ? { bandSummaries } : {}),
        events: dayEvents,
      });
    }

    const diffDays = Math.round(
      (new Date(`${cursorMonday}T12:00:00Z`).getTime() - week1Ms) / 86400000
    );
    const weekNum = explicitWeekNum ?? Math.max(1, Math.round(diffDays / 7) + 1);
    for (const d of days) {
      if (!d.workout) d.weekNum = weekNum;
    }

    const { phase } = computeSeasonPhase(cursorMonday, season);
    weeks.push({
      mondayIso: cursorMonday,
      weekNum,
      phase: abbreviatePhaseLabel(phase),
      plannedDays: rowPlannedDays,
      totalMiles: Math.round(rowMiles * 10) / 10,
      totalMinutes: Math.round(rowMinutes),
      totalMeters: Math.round(rowMeters),
      days,
    });

    cursorMonday = addDaysIso(cursorMonday, 7);
    if (weeks.length >= 6) break;
  }

  return {
    year,
    monthIndex0,
    monthLabel,
    weeks,
    isSprintFocus,
    summaryDiscipline: summaryBandsList ? selectedDisciplineSummary : null,
    summaryBands: summaryBandsList ?? undefined,
    plannedSessionsInMonth,
    qualitySessionsInMonth,
    meetsInMonth,
    totalMonthMiles: Math.round(totalMonthMiles * 10) / 10,
    totalMonthMeters: Math.round(totalMonthMeters),
  };
}

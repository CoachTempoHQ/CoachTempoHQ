import { Encoder, Profile } from '@garmin/fitsdk';
import type { FileIdMesg, WorkoutMesg, WorkoutStepMesg } from '@garmin/fitsdk';
import type {
  AnyTrainingGroup,
  PaceZone,
  VdotEntry,
  Workout,
} from '../types/domain';
import {
  type BandOrderInput,
  getAutoStridesForWeek,
  resolveGroupPrescription,
} from './schedule';
import { deriveRoadRaceTimesAndPaces, formatSeconds } from './vdot';

export type WatchIntensity = 'warmup' | 'active' | 'recovery' | 'rest' | 'cooldown';

export interface WatchLeafStep {
  kind: 'step';
  label: string;
  intensity: WatchIntensity;
  durationType: 'time' | 'distance' | 'open';
  durationValue: number; // seconds when time, meters when distance
  fastSecPerKm: number | null;
  slowSecPerKm: number | null;
  paceZoneLabel: string;
}

export interface WatchRepeatBlock {
  kind: 'repeat';
  title: string;
  repeatCount: number;
  steps: WatchLeafStep[];
}

export type WatchWorkoutNode = WatchLeafStep | WatchRepeatBlock;

const METERS_PER_MILE = 1609.344;

export function resolvePaceBoundsSecPerKm(
  zone: PaceZone,
  entry: VdotEntry
): { fastSecPerKm: number; slowSecPerKm: number; displayRange: string } {
  const toSecPerKm = (secPerMile: number) => secPerMile / 1.609344;

  let fastSecPerKm = toSecPerKm(entry.easyLowSec);
  let slowSecPerKm = toSecPerKm(entry.easyHighSec);
  let displayRange = `${formatSeconds(entry.easyLowSec)}-${formatSeconds(entry.easyHighSec)}/mi`;

  const pointWindow = (secPerMile: number, marginSec = 6) => {
    const fast = Math.max(120, toSecPerKm(secPerMile - marginSec));
    const slow = toSecPerKm(secPerMile + marginSec);
    return {
      fast,
      slow,
      displayRange: `${formatSeconds(secPerMile - marginSec)}-${formatSeconds(secPerMile + marginSec)}/mi`,
    };
  };

  switch (zone) {
    case 'Easy':
      break;
    case 'Tempo_Low': {
      const w = pointWindow(entry.tempoLowSec, 5);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case 'Tempo_25': {
      const w = pointWindow(entry.tempo25Sec, 5);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case 'Tempo_30':
    case 'Tempo_45':
    case 'Tempo_High': {
      const base =
        zone === 'Tempo_45'
          ? entry.tempo45Sec
          : zone === 'Tempo_High'
            ? entry.tempoHighSec
            : entry.tempo30Sec;
      const w = pointWindow(base, 5);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case '5K_Mile':
    case '5K_1K': {
      const w = pointWindow(entry.pace5kMileSec, 5);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case 'vVO2_Mile':
    case 'vVO2_1K': {
      const w = pointWindow(entry.vvo2MileSec, 5);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case '3200m': {
      const w = pointWindow(entry.pace3200mSec, 4);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case '1600m': {
      const w = pointWindow(entry.pace1600mSec, 4);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case '800m': {
      const w = pointWindow(entry.pace800mSec, 4);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case 'Half_Marathon': {
      const road = deriveRoadRaceTimesAndPaces(entry);
      const w = pointWindow(road.paceHalfMileSec, 5);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
    case 'Marathon': {
      const road = deriveRoadRaceTimesAndPaces(entry);
      const w = pointWindow(road.paceMarathonMileSec, 5);
      fastSecPerKm = w.fast;
      slowSecPerKm = w.slow;
      displayRange = w.displayRange;
      break;
    }
  }

  return { fastSecPerKm, slowSecPerKm, displayRange };
}

function makePaceLeaf(
  label: string,
  intensity: WatchIntensity,
  durationType: 'time' | 'distance' | 'open',
  durationValue: number,
  zone: PaceZone,
  entry: VdotEntry
): WatchLeafStep {
  if (intensity === 'recovery' || intensity === 'rest') {
    return {
      kind: 'step',
      label,
      intensity,
      durationType,
      durationValue,
      fastSecPerKm: null,
      slowSecPerKm: null,
      paceZoneLabel: 'recovery',
    };
  }

  const bounds = resolvePaceBoundsSecPerKm(zone, entry);
  return {
    kind: 'step',
    label,
    intensity,
    durationType,
    durationValue,
    fastSecPerKm: bounds.fastSecPerKm,
    slowSecPerKm: bounds.slowSecPerKm,
    paceZoneLabel: `${bounds.displayRange} Pace`,
  };
}

function parseMinutes(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 60) : null;
}

function parseRepeatSpec(text: string): { count: number; meters: number } | null {
  const m = text.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(km|k|meters|meter|m|miles|mile|mi)\b/i);
  if (!m) return null;
  const count = Math.max(2, Math.min(30, Number(m[1])));
  const val = Number(m[2]);
  const unit = m[3].toLowerCase();
  let meters = val;
  if (unit.startsWith('k')) meters = val * 1000;
  else if (unit.startsWith('mi')) meters = val * METERS_PER_MILE;
  return { count, meters: Math.round(meters) };
}

/**
 * Synthesizes watch-ready structured steps for any Cathedral daily workout
 * using the athlete's training group prescription + VDOT pace table.
 */
export function buildWatchStepsForCathedralWorkout(
  workout: Workout,
  group: AnyTrainingGroup,
  vdotEntry: VdotEntry,
  bands?: BandOrderInput
): WatchWorkoutNode[] {
  if (workout.workoutCategory === 'Off') return [];

  if (workout.structuredSteps && workout.structuredSteps.length > 0) {
    const converted: WatchWorkoutNode[] = [];
    for (const node of workout.structuredSteps) {
      if (node.kind === 'repeat' && node.children?.length) {
        converted.push({
          kind: 'repeat',
          title: 'Main Set',
          repeatCount: Math.max(2, node.repeatCount ?? 2),
          steps: node.children.map((ch) =>
            makePaceLeaf(
              ch.phase ?? 'Active',
              (ch.phase?.toLowerCase() as WatchIntensity) ?? 'active',
              ch.durationType ?? 'distance',
              ch.durationValue ?? 400,
              ch.paceZone ?? workout.primaryPaceZone,
              vdotEntry
            )
          ),
        });
      } else {
        converted.push(
          makePaceLeaf(
            node.phase ?? 'Run',
            (node.phase?.toLowerCase() as WatchIntensity) ?? 'active',
            node.durationType ?? 'open',
            node.durationValue ?? 600,
            node.paceZone ?? workout.primaryPaceZone,
            vdotEntry
          )
        );
      }
    }
    return converted;
  }

  const rx = resolveGroupPrescription(workout, group, false, bands);
  const combined = `${rx.title} ${rx.details}`.trim();
  const nodes: WatchWorkoutNode[] = [];
  const s = rx.structured;

  const isQualityOrRace =
    workout.workoutCategory === 'Intervals' ||
    workout.workoutCategory === 'Fartlek' ||
    workout.workoutCategory === 'Tempo' ||
    workout.workoutCategory === 'Progression' ||
    workout.workoutCategory === 'PPM' ||
    workout.workoutCategory === 'Race / Meet';

  if (isQualityOrRace) {
    const wuMatch =
      combined.match(/\bWU\b[:\s]*(\d+)\s*(?:min|minutes|m)\b/i) ??
      combined.match(/(\d+)\s*min\s*WU/i);
    const wuMin = s?.warmupMin != null && s.warmupMin > 0 ? s.warmupMin : wuMatch ? Number(wuMatch[1]) : 10;
    if (wuMin > 0) {
      nodes.push(makePaceLeaf('Warmup', 'warmup', 'time', Math.round(wuMin * 60), 'Easy', vdotEntry));
    }

    if (workout.workoutCategory === 'Fartlek' && s?.reps && s.reps >= 1 && s.workAmount && s.workAmount > 0) {
      const workSec =
        s.workUnit === 'sec' ? Math.round(s.workAmount) : Math.round(s.workAmount * 60);
      const recSec =
        s.recoveryAmount && s.recoveryAmount > 0
          ? s.recoveryUnit === 'sec'
            ? Math.round(s.recoveryAmount)
            : Math.round(s.recoveryAmount * 60)
          : 60;
      nodes.push({
        kind: 'repeat',
        title: 'Fartlek Set',
        repeatCount: Math.max(2, Math.round(s.reps)),
        steps: [
          makePaceLeaf('Surge', 'active', 'time', workSec, workout.primaryPaceZone, vdotEntry),
          makePaceLeaf('Recovery Jog', 'recovery', 'time', recSec, 'Easy', vdotEntry),
        ],
      });
    } else if (
      workout.workoutCategory === 'Intervals' &&
      s?.reps &&
      s.reps >= 1 &&
      s.workAmount &&
      s.workAmount > 0
    ) {
      const meters =
        s.workUnit === 'mi'
          ? Math.round(s.workAmount * METERS_PER_MILE)
          : Math.round(s.workAmount);
      const recType: 'time' | 'distance' = s.recoveryUnit === 'm' ? 'distance' : 'time';
      const recVal =
        s.recoveryAmount && s.recoveryAmount > 0
          ? s.recoveryUnit === 'sec' || s.recoveryUnit === 'm'
            ? Math.round(s.recoveryAmount)
            : Math.round(s.recoveryAmount * 60)
          : 120;
      nodes.push({
        kind: 'repeat',
        title: 'Main Set',
        repeatCount: Math.max(2, Math.round(s.reps)),
        steps: [
          makePaceLeaf(`${meters}m Rep`, 'active', 'distance', meters, workout.primaryPaceZone, vdotEntry),
          makePaceLeaf('Recovery Jog', 'recovery', recType, recVal, 'Easy', vdotEntry),
        ],
      });
    } else if (s?.mainValue != null && s.mainValue > 0) {
      if (s.mainUnit === 'mi') {
        nodes.push(
          makePaceLeaf(
            rx.title || workout.workoutCategory,
            'active',
            'distance',
            Math.round(s.mainValue * METERS_PER_MILE),
            workout.primaryPaceZone,
            vdotEntry
          )
        );
      } else {
        nodes.push(
          makePaceLeaf(
            rx.title || workout.workoutCategory,
            'active',
            'time',
            Math.round(s.mainValue * 60),
            workout.primaryPaceZone,
            vdotEntry
          )
        );
      }
    } else {
      const repeatSpec = parseRepeatSpec(combined);
      if (repeatSpec) {
        nodes.push({
          kind: 'repeat',
          title: 'Main Set',
          repeatCount: repeatSpec.count,
          steps: [
            makePaceLeaf(
              `${repeatSpec.meters}m Rep`,
              'active',
              'distance',
              repeatSpec.meters,
              workout.primaryPaceZone,
              vdotEntry
            ),
            makePaceLeaf('Recovery Jog', 'recovery', 'time', 120, 'Easy', vdotEntry),
          ],
        });
      } else {
        const tempoMatch = combined.match(/(\d+)\s*min\s*(?:Cruise\s*)?(?:Tempo|Threshold|PPM)/i);
        const mainSec = tempoMatch ? Number(tempoMatch[1]) * 60 : parseMinutes(rx.title) ?? 20 * 60;
        nodes.push(
          makePaceLeaf(
            rx.title || workout.workoutCategory,
            'active',
            'time',
            mainSec,
            workout.primaryPaceZone,
            vdotEntry
          )
        );
      }
    }

    const cdMatch =
      combined.match(/\bCD\b[:\s]*(\d+)\s*(?:min|minutes|m)\b/i) ??
      combined.match(/(\d+)\s*min\s*CD/i);
    const cdMin = s?.cooldownMin != null && s.cooldownMin > 0 ? s.cooldownMin : cdMatch ? Number(cdMatch[1]) : 10;
    if (cdMin > 0) {
      nodes.push(makePaceLeaf('Cooldown', 'cooldown', 'time', Math.round(cdMin * 60), 'Easy', vdotEntry));
    }
  } else {
    // Easy, Long Run, Premeet, Recovery
    if (s?.miles != null && s.miles > 0) {
      nodes.push(
        makePaceLeaf(
          rx.title || workout.workoutCategory,
          'active',
          'distance',
          Math.round(s.miles * METERS_PER_MILE),
          'Easy',
          vdotEntry
        )
      );
    } else {
      const mainSec =
        s?.minutes != null && s.minutes > 0
          ? Math.round(s.minutes * 60)
          : parseMinutes(rx.title) ?? 35 * 60;
      nodes.push(
        makePaceLeaf(rx.title || workout.workoutCategory, 'active', 'time', mainSec, 'Easy', vdotEntry)
      );
    }

    const strides = workout.stridesRx || getAutoStridesForWeek(workout.weekNum, workout.workoutCategory);
    const strideSpec = strides.match(/(\d+)\s*x\s*(\d+)\s*(?:s|sec|seconds)/i);
    if (strideSpec) {
      nodes.push({
        kind: 'repeat',
        title: 'Strides',
        repeatCount: Math.max(2, Number(strideSpec[1])),
        steps: [
          makePaceLeaf('Stride', 'active', 'time', Number(strideSpec[2]), '1600m', vdotEntry),
          makePaceLeaf('Walk/Jog Back', 'recovery', 'time', 45, 'Easy', vdotEntry),
        ],
      });
    }
  }

  return nodes;
}

function leafToFitStep(leaf: WatchLeafStep, messageIndex: number): WorkoutStepMesg {
  const step: WorkoutStepMesg = {
    messageIndex,
    wktStepName: leaf.label.slice(0, 63),
    intensity: leaf.intensity,
  };

  if (leaf.durationType === 'distance') {
    step.durationType = 'distance';
    step.durationValue = Math.max(100, Math.round(leaf.durationValue * 100)); // cm
  } else if (leaf.durationType === 'time') {
    step.durationType = 'time';
    step.durationValue = Math.max(1, Math.round(leaf.durationValue)) * 1000; // ms
  } else {
    step.durationType = 'open';
  }

  if (leaf.fastSecPerKm && leaf.slowSecPerKm) {
    // Garmin speed target in mm/s (m/s * 1000): slower pace => lower speed
    const lowMmPerSec = Math.max(500, Math.round((1000 / leaf.slowSecPerKm) * 1000));
    const highMmPerSec = Math.max(lowMmPerSec + 50, Math.round((1000 / leaf.fastSecPerKm) * 1000));
    step.targetType = 'speed';
    step.targetValue = 0;
    step.customTargetValueLow = lowMmPerSec;
    step.customTargetValueHigh = highMmPerSec;
  } else {
    step.targetType = 'open';
  }

  return step;
}

/**
 * Encodes a Cathedral workout directly into a Garmin/ANT+ binary `.fit` file.
 */
export function encodeCathedralWorkoutToFitBytes(
  workout: Workout,
  group: AnyTrainingGroup,
  vdotEntry: VdotEntry,
  bands?: BandOrderInput
): Uint8Array | null {
  const nodes = buildWatchStepsForCathedralWorkout(workout, group, vdotEntry, bands);
  if (nodes.length === 0) return null;

  const rx = resolveGroupPrescription(workout, group, false, bands);
  const fitSteps: WorkoutStepMesg[] = [];

  for (const node of nodes) {
    if (node.kind === 'step') {
      fitSteps.push(leafToFitStep(node, fitSteps.length));
    } else if (node.steps.length > 0) {
      const startIdx = fitSteps.length;
      for (const child of node.steps) {
        fitSteps.push(leafToFitStep(child, fitSteps.length));
      }
      fitSteps.push({
        messageIndex: fitSteps.length,
        durationType: 'repeatUntilStepsCmplt',
        durationValue: startIdx,
        targetType: 'open',
        targetValue: Math.max(2, Math.round(node.repeatCount)),
      });
    }
  }

  const encoder = new Encoder();
  const fileIdMesg: FileIdMesg = {
    type: 'workout',
    manufacturer: 'development',
    product: 1,
    serialNumber: 2027,
    timeCreated: new Date(),
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

  const workoutMesg: WorkoutMesg = {
    sport: 'running',
    subSport: 'generic',
    wktName: `${workout.workoutDate} ${rx.title || workout.workoutCategory}`.slice(0, 63),
    numValidSteps: fitSteps.length,
  };
  encoder.onMesg(Profile.MesgNum.WORKOUT, workoutMesg);

  for (const step of fitSteps) {
    encoder.onMesg(Profile.MesgNum.WORKOUT_STEP, step);
  }

  return encoder.close();
}

function formatIntervalsLeafLine(leaf: WatchLeafStep): string {
  let dur = 'Press lap';
  if (leaf.durationType === 'distance') {
    dur = `${Math.round(leaf.durationValue)}mtr`;
  } else if (leaf.durationType === 'time') {
    const mins = Math.floor(leaf.durationValue / 60);
    const secs = Math.round(leaf.durationValue % 60);
    dur = mins > 0 ? (secs > 0 ? `${mins}m${secs}s` : `${mins}m`) : `${secs}s`;
  }
  const tgt = leaf.paceZoneLabel ? ` ${leaf.paceZoneLabel}` : '';
  return `- ${leaf.label} ${dur}${tgt}`;
}

/**
 * Compiles structured Intervals.icu workout DSL with exact Cathedral VDOT paces.
 */
export function compileCathedralWorkoutToIntervalsDsl(
  workout: Workout,
  group: AnyTrainingGroup,
  vdotEntry: VdotEntry,
  bands?: BandOrderInput
): string {
  const nodes = buildWatchStepsForCathedralWorkout(workout, group, vdotEntry, bands);
  if (nodes.length === 0) return workout.workoutCategory;

  const sections = nodes.map((node) => {
    if (node.kind === 'repeat') {
      const lines = [`${node.title} ${node.repeatCount}x`];
      for (const ch of node.steps) lines.push(formatIntervalsLeafLine(ch));
      return lines.join('\n');
    }
    const line = formatIntervalsLeafLine(node);
    if (node.intensity === 'warmup') return `Warmup\n${line}`;
    if (node.intensity === 'cooldown') return `Cooldown\n${line}`;
    return line;
  });

  return sections.join('\n\n');
}

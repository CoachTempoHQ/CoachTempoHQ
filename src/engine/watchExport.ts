import { Encoder, Profile } from '@garmin/fitsdk';
import type { FileIdMesg, WorkoutMesg, WorkoutStepMesg } from '@garmin/fitsdk';
import type {
  AnyTrainingGroup,
  PaceZone,
  VdotEntry,
  Workout,
} from '../types/domain';
import {
  createRunStepId,
  mapVdotZoneToPaceZoneId,
  normalizeStructuredSteps,
  stepDistanceToMeters,
  type RunLeafStep,
  type RunStepIntensity,
  type RunWorkoutNode,
} from '../types/running';
import {
  type BandOrderInput,
  isNonRunningCrossTraining,
  resolveGroupPrescription,
} from './schedule';
import {
  defaultPaceZoneForCategory,
  deriveRoadRaceTimesAndPaces,
  formatSeconds,
} from './vdot';

export type WatchIntensity = RunStepIntensity;
export type WatchLeafStep = RunLeafStep;
export type WatchWorkoutNode = RunWorkoutNode;

const METERS_PER_MILE = 1609.344;

const VDOT_ZONE_LABELS: Record<PaceZone, string> = {
  Easy: 'Easy',
  Tempo_Low: 'Tempo Low',
  Tempo_25: 'Tempo 25',
  Tempo_30: 'Tempo 30',
  Tempo_45: 'Tempo 45',
  Tempo_High: 'Tempo High',
  '5K_Mile': '5K',
  '5K_1K': '5K',
  vVO2_Mile: 'vVO2',
  vVO2_1K: 'vVO2',
  '3200m': '3200m',
  '1600m': '1600m',
  '800m': '800m',
  Half_Marathon: 'Half Marathon',
  Marathon: 'Marathon',
};

export function formatSecPerKmToMinPerMi(secPerKm: number): string {
  const secPerMile = Math.round(secPerKm * 1.609344);
  return formatSeconds(secPerMile);
}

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

export function resolveLeafStepPaceLabel(leaf: RunLeafStep): string {
  if (leaf.intensity === 'recovery' || leaf.intensity === 'rest') {
    if (
      leaf.target.type === 'pace_range' &&
      leaf.target.fastSecPerKm &&
      leaf.target.slowSecPerKm
    ) {
      return `${formatSecPerKmToMinPerMi(leaf.target.fastSecPerKm)}-${formatSecPerKmToMinPerMi(leaf.target.slowSecPerKm)}/mi Pace`;
    }
    return 'recovery';
  }
  if (
    leaf.target.type === 'pace_range' &&
    leaf.target.fastSecPerKm &&
    leaf.target.slowSecPerKm
  ) {
    return `${formatSecPerKmToMinPerMi(leaf.target.fastSecPerKm)}-${formatSecPerKmToMinPerMi(leaf.target.slowSecPerKm)}/mi Pace`;
  }
  if (leaf.target.type === 'hr_zone' && leaf.target.hrZone) {
    return `HR Zone ${leaf.target.hrZone}`;
  }
  if (leaf.target.type === 'hr_range' && leaf.target.hrLowBpm && leaf.target.hrHighBpm) {
    return `${leaf.target.hrLowBpm}-${leaf.target.hrHighBpm} bpm`;
  }
  if (leaf.target.type === 'rpe' && (leaf.target.rpeMin || leaf.target.rpeMax)) {
    const low = leaf.target.rpeMin ?? leaf.target.rpeMax ?? 5;
    const high = leaf.target.rpeMax ?? low;
    return low === high ? `RPE ${low}/10` : `RPE ${low}-${high}/10`;
  }
  if (leaf.target.type === 'pace_zone' && leaf.target.vdotZone) {
    return `${VDOT_ZONE_LABELS[leaf.target.vdotZone]} pace`;
  }
  return 'Open';
}

function makePaceLeaf(
  baseLabel: string,
  intensity: RunStepIntensity,
  durationType: 'time' | 'distance' | 'open',
  durationValue: number,
  durationUnit: 'm' | 'mi' | 'km' | undefined,
  zone: PaceZone,
  entry: VdotEntry
): RunLeafStep {
  if (intensity === 'recovery' || intensity === 'rest') {
    return {
      kind: 'step',
      id: createRunStepId(),
      label: baseLabel,
      intensity,
      durationType,
      ...(durationType !== 'open' ? { durationValue } : {}),
      ...(durationType === 'distance' ? { durationUnit: durationUnit ?? 'm' } : {}),
      target: { type: 'open' },
    };
  }

  const bounds = resolvePaceBoundsSecPerKm(zone, entry);
  const zoneName = VDOT_ZONE_LABELS[zone] ?? zone;
  const cleanBase = baseLabel.trim() || 'Run';
  const bakedLabel = cleanBase.toLowerCase().includes(zoneName.toLowerCase())
    ? `${cleanBase} · ${bounds.displayRange.replace('/mi', '/mi')}`
    : `${cleanBase} · ${zoneName} ${bounds.displayRange}`;

  return {
    kind: 'step',
    id: createRunStepId(),
    label: bakedLabel,
    intensity,
    durationType,
    ...(durationType !== 'open' ? { durationValue } : {}),
    ...(durationType === 'distance' ? { durationUnit: durationUnit ?? 'm' } : {}),
    target: {
      type: 'pace_range',
      paceZone: mapVdotZoneToPaceZoneId(zone),
      vdotZone: zone,
      fastSecPerKm: Number(bounds.fastSecPerKm.toFixed(2)),
      slowSecPerKm: Number(bounds.slowSecPerKm.toFixed(2)),
    },
  };
}

function bakeCanonicalLeafTarget(
  leaf: RunLeafStep,
  fallbackZone: PaceZone,
  entry: VdotEntry
): RunLeafStep {
  if (leaf.intensity === 'recovery' || leaf.intensity === 'rest') {
    return {
      ...leaf,
      target: leaf.target.type === 'pace_zone' ? { type: 'open' } : leaf.target,
    };
  }
  if (leaf.target.type === 'pace_range' && leaf.target.fastSecPerKm && leaf.target.slowSecPerKm) {
    return leaf;
  }
  if (leaf.target.type === 'pace_zone') {
    const zone = leaf.target.vdotZone ?? fallbackZone;
    const bounds = resolvePaceBoundsSecPerKm(zone, entry);
    const zoneName = VDOT_ZONE_LABELS[zone] ?? zone;
    const baseLabel = leaf.label?.trim() || zoneName;
    const bakedLabel = baseLabel.includes('/mi')
      ? baseLabel
      : `${baseLabel} · ${zoneName} ${bounds.displayRange}`;
    return {
      ...leaf,
      label: bakedLabel,
      target: {
        type: 'pace_range',
        paceZone: leaf.target.paceZone ?? mapVdotZoneToPaceZoneId(zone),
        vdotZone: zone,
        fastSecPerKm: Number(bounds.fastSecPerKm.toFixed(2)),
        slowSecPerKm: Number(bounds.slowSecPerKm.toFixed(2)),
      },
    };
  }
  return leaf;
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
 * Synthesizes canonical Foundry-compatible `RunWorkoutNode[]` structured steps
 * for any TempoHQ daily workout using the athlete's training group prescription
 * and live VDOT pace table (baking exact `pace_range` targets per step).
 */
export function buildWatchStepsForCathedralWorkout(
  workout: Workout,
  group: AnyTrainingGroup,
  vdotEntry: VdotEntry,
  bands?: BandOrderInput
): RunWorkoutNode[] {
  const rx = resolveGroupPrescription(workout, group, false, bands);
  const effectiveCategory = rx.workoutCategory ?? workout.workoutCategory;
  const isOverriddenCategory = Boolean(
    rx.workoutCategory && rx.workoutCategory !== workout.workoutCategory
  );
  const effectivePaceZone: PaceZone =
    rx.primaryPaceZone ??
    (isOverriddenCategory
      ? defaultPaceZoneForCategory(effectiveCategory)
      : workout.primaryPaceZone);
  const isNonRunningXt = isNonRunningCrossTraining(rx, effectiveCategory);

  if (effectiveCategory === 'Off' || isNonRunningXt) return [];

  if (!isOverriddenCategory && workout.structuredSteps && workout.structuredSteps.length > 0) {
    const normalized = normalizeStructuredSteps(workout.structuredSteps);
    return normalized.map((node) => {
      if (node.kind === 'repeat') {
        return {
          ...node,
          steps: node.steps.map((ch) =>
            bakeCanonicalLeafTarget(ch, effectivePaceZone, vdotEntry)
          ),
        };
      }
      return bakeCanonicalLeafTarget(node, effectivePaceZone, vdotEntry);
    });
  }

  const combined = `${rx.title} ${rx.details}`.trim();
  const nodes: RunWorkoutNode[] = [];
  const s = rx.structured;

  const isQualityOrRace =
    effectiveCategory === 'Intervals' ||
    effectiveCategory === 'Fartlek' ||
    effectiveCategory === 'Tempo' ||
    effectiveCategory === 'Progression' ||
    effectiveCategory === 'PPM' ||
    effectiveCategory === 'Race / Meet';

  if (isQualityOrRace) {
    const wuMatch =
      combined.match(/\bWU\b[:\s]*(\d+)\s*(?:min|minutes|m)\b/i) ??
      combined.match(/(\d+)\s*min\s*WU/i);
    const wuMin =
      s?.warmupMin != null && s.warmupMin > 0 ? s.warmupMin : wuMatch ? Number(wuMatch[1]) : 10;
    if (wuMin > 0) {
      nodes.push(
        makePaceLeaf('Warmup', 'warmup', 'time', Math.round(wuMin * 60), undefined, 'Easy', vdotEntry)
      );
    }

    if (
      effectiveCategory === 'Fartlek' &&
      s?.reps &&
      s.reps >= 1 &&
      s.workAmount &&
      s.workAmount > 0
    ) {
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
        id: createRunStepId(),
        repeatCount: Math.max(2, Math.round(s.reps)),
        steps: [
          makePaceLeaf(
            'Surge',
            'active',
            'time',
            workSec,
            undefined,
            effectivePaceZone,
            vdotEntry
          ),
          makePaceLeaf('Recovery Jog', 'recovery', 'time', recSec, undefined, 'Easy', vdotEntry),
        ],
      });
    } else if (
      effectiveCategory === 'Intervals' &&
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
        id: createRunStepId(),
        repeatCount: Math.max(2, Math.round(s.reps)),
        steps: [
          makePaceLeaf(
            `${meters}m Rep`,
            'active',
            'distance',
            meters,
            'm',
            effectivePaceZone,
            vdotEntry
          ),
          makePaceLeaf(
            'Recovery Jog',
            'recovery',
            recType,
            recVal,
            recType === 'distance' ? 'm' : undefined,
            'Easy',
            vdotEntry
          ),
        ],
      });
    } else if (s?.mainValue != null && s.mainValue > 0) {
      if (s.mainUnit === 'mi') {
        nodes.push(
          makePaceLeaf(
            rx.title || effectiveCategory,
            'active',
            'distance',
            s.mainValue,
            'mi',
            effectivePaceZone,
            vdotEntry
          )
        );
      } else {
        nodes.push(
          makePaceLeaf(
            rx.title || effectiveCategory,
            'active',
            'time',
            Math.round(s.mainValue * 60),
            undefined,
            effectivePaceZone,
            vdotEntry
          )
        );
      }
    } else {
      const repeatSpec = parseRepeatSpec(combined);
      if (repeatSpec) {
        nodes.push({
          kind: 'repeat',
          id: createRunStepId(),
          repeatCount: repeatSpec.count,
          steps: [
            makePaceLeaf(
              `${repeatSpec.meters}m Rep`,
              'active',
              'distance',
              repeatSpec.meters,
              'm',
              effectivePaceZone,
              vdotEntry
            ),
            makePaceLeaf('Recovery Jog', 'recovery', 'time', 120, undefined, 'Easy', vdotEntry),
          ],
        });
      } else {
        const tempoMatch = combined.match(/(\d+)\s*min\s*(?:Cruise\s*)?(?:Tempo|Threshold|PPM)/i);
        const mainSec = tempoMatch ? Number(tempoMatch[1]) * 60 : parseMinutes(rx.title) ?? 20 * 60;
        nodes.push(
          makePaceLeaf(
            rx.title || effectiveCategory,
            'active',
            'time',
            mainSec,
            undefined,
            effectivePaceZone,
            vdotEntry
          )
        );
      }
    }

    const cdMatch =
      combined.match(/\bCD\b[:\s]*(\d+)\s*(?:min|minutes|m)\b/i) ??
      combined.match(/(\d+)\s*min\s*CD/i);
    const cdMin =
      s?.cooldownMin != null && s.cooldownMin > 0 ? s.cooldownMin : cdMatch ? Number(cdMatch[1]) : 10;
    if (cdMin > 0) {
      nodes.push(
        makePaceLeaf('Cooldown', 'cooldown', 'time', Math.round(cdMin * 60), undefined, 'Easy', vdotEntry)
      );
    }
  } else {
    // Easy, Long Run, Premeet, Recovery Run
    if (s?.miles != null && s.miles > 0) {
      nodes.push(
        makePaceLeaf(
          rx.title || effectiveCategory,
          'active',
          'distance',
          s.miles,
          'mi',
          effectivePaceZone || 'Easy',
          vdotEntry
        )
      );
    } else {
      const mainSec =
        s?.minutes != null && s.minutes > 0
          ? Math.round(s.minutes * 60)
          : parseMinutes(rx.title) ?? 35 * 60;
      nodes.push(
        makePaceLeaf(
          rx.title || effectiveCategory,
          'active',
          'time',
          mainSec,
          undefined,
          effectivePaceZone || 'Easy',
          vdotEntry
        )
      );
    }

    const strides = workout.stridesRx.trim();
    const strideSpec = strides.match(/(\d+)\s*x\s*(\d+)\s*(?:s|sec|seconds)/i);
    if (strideSpec) {
      nodes.push({
        kind: 'repeat',
        id: createRunStepId(),
        repeatCount: Math.max(2, Number(strideSpec[1])),
        steps: [
          makePaceLeaf(
            'Stride',
            'active',
            'time',
            Number(strideSpec[2]),
            undefined,
            '1600m',
            vdotEntry
          ),
          makePaceLeaf('Walk/Jog Back', 'recovery', 'time', 45, undefined, 'Easy', vdotEntry),
        ],
      });
    }
  }

  return nodes;
}

export function estimateRunTotalsFromNodes(nodes: RunWorkoutNode[]): {
  estimatedDistanceMeters: number | null;
  estimatedDurationSec: number | null;
} {
  let meters = 0;
  let seconds = 0;
  let hasDist = false;
  let hasTime = false;

  const walkLeaf = (leaf: RunLeafStep, mult: number) => {
    if (leaf.durationType === 'distance' && leaf.durationValue && leaf.durationValue > 0) {
      const m = stepDistanceToMeters(leaf.durationValue, leaf.durationUnit ?? 'm');
      meters += m * mult;
      hasDist = true;
      const pace =
        leaf.target.type === 'pace_range' && leaf.target.fastSecPerKm && leaf.target.slowSecPerKm
          ? (leaf.target.fastSecPerKm + leaf.target.slowSecPerKm) / 2
          : 330;
      seconds += (m / 1000) * pace * mult;
      hasTime = true;
    } else if (leaf.durationType === 'time' && leaf.durationValue && leaf.durationValue > 0) {
      seconds += leaf.durationValue * mult;
      hasTime = true;
      if (leaf.target.type === 'pace_range' && leaf.target.fastSecPerKm && leaf.target.slowSecPerKm) {
        const pace = (leaf.target.fastSecPerKm + leaf.target.slowSecPerKm) / 2;
        meters += ((leaf.durationValue / pace) * 1000) * mult;
        hasDist = true;
      }
    }
  };

  for (const node of nodes) {
    if (node.kind === 'step') {
      walkLeaf(node, 1);
    } else {
      const reps = Math.max(2, Math.round(node.repeatCount || 2));
      for (const child of node.steps) {
        walkLeaf(child, reps);
      }
    }
  }

  return {
    estimatedDistanceMeters: hasDist ? Math.round(meters) : null,
    estimatedDurationSec: hasTime ? Math.round(seconds) : null,
  };
}

function leafToFitStep(leaf: RunLeafStep, messageIndex: number): WorkoutStepMesg {
  const step: WorkoutStepMesg = {
    messageIndex,
    wktStepName: (leaf.label?.trim() || leaf.intensity).slice(0, 63),
    intensity: leaf.intensity,
  };

  if (leaf.durationType === 'distance') {
    const meters = stepDistanceToMeters(leaf.durationValue ?? 0, leaf.durationUnit ?? 'm');
    step.durationType = 'distance';
    step.durationValue = Math.max(100, Math.round(meters * 100)); // cm
  } else if (leaf.durationType === 'time') {
    step.durationType = 'time';
    step.durationValue = Math.max(1, Math.round(leaf.durationValue ?? 60)) * 1000; // ms
  } else {
    step.durationType = 'open';
  }

  if (
    leaf.target.type === 'pace_range' &&
    leaf.target.fastSecPerKm &&
    leaf.target.slowSecPerKm &&
    leaf.intensity !== 'recovery' &&
    leaf.intensity !== 'rest'
  ) {
    // Garmin speed target in mm/s (m/s * 1000): slower pace => lower speed
    const lowMmPerSec = Math.max(
      500,
      Math.round((1000 / Math.max(leaf.target.fastSecPerKm, leaf.target.slowSecPerKm)) * 1000)
    );
    const highMmPerSec = Math.max(
      lowMmPerSec + 50,
      Math.round((1000 / Math.min(leaf.target.fastSecPerKm, leaf.target.slowSecPerKm)) * 1000)
    );
    step.targetType = 'speed';
    step.targetValue = 0;
    step.customTargetValueLow = lowMmPerSec;
    step.customTargetValueHigh = highMmPerSec;
  } else if (leaf.target.type === 'hr_zone' && leaf.target.hrZone) {
    step.targetType = 'heartRate';
    step.targetValue = Math.max(1, Math.min(5, Math.round(leaf.target.hrZone)));
  } else if (leaf.target.type === 'hr_range' && leaf.target.hrLowBpm && leaf.target.hrHighBpm) {
    const low = Math.max(40, Math.min(leaf.target.hrLowBpm, leaf.target.hrHighBpm));
    const high = Math.max(low + 1, Math.max(leaf.target.hrLowBpm, leaf.target.hrHighBpm));
    step.targetType = 'heartRate';
    step.targetValue = 0;
    step.customTargetValueLow = Math.round(low + 100);
    step.customTargetValueHigh = Math.round(high + 100);
  } else {
    step.targetType = 'open';
  }

  if (leaf.notes?.trim()) {
    step.notes = leaf.notes.trim().slice(0, 63);
  }

  return step;
}

/**
 * Encodes a TempoHQ workout directly into a Garmin/ANT+ binary `.fit` file.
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
    wktName: `${workout.workoutDate} ${rx.title || rx.workoutCategory || workout.workoutCategory}`.slice(
      0,
      63
    ),
    numValidSteps: fitSteps.length,
  };
  encoder.onMesg(Profile.MesgNum.WORKOUT, workoutMesg);

  for (const step of fitSteps) {
    encoder.onMesg(Profile.MesgNum.WORKOUT_STEP, step);
  }

  return encoder.close();
}

function formatIntervalsLeafLine(leaf: RunLeafStep): string {
  let dur = 'Press lap';
  if (leaf.durationType === 'distance') {
    const meters = Math.round(stepDistanceToMeters(leaf.durationValue ?? 0, leaf.durationUnit ?? 'm'));
    dur = `${meters}mtr`;
  } else if (leaf.durationType === 'time') {
    const totalSec = Math.max(1, Math.round(leaf.durationValue ?? 60));
    const mins = Math.floor(totalSec / 60);
    const secs = Math.round(totalSec % 60);
    dur = mins > 0 ? (secs > 0 ? `${mins}m${secs}s` : `${mins}m`) : `${secs}s`;
  }
  const label = leaf.label?.trim() || leaf.intensity;
  const tgt = resolveLeafStepPaceLabel(leaf);
  return `- ${label} ${dur} ${tgt}`;
}

/**
 * Compiles structured Intervals.icu workout DSL with exact TempoHQ VDOT paces.
 */
export function compileCathedralWorkoutToIntervalsDsl(
  workout: Workout,
  group: AnyTrainingGroup,
  vdotEntry: VdotEntry,
  bands?: BandOrderInput
): string {
  const rx = resolveGroupPrescription(workout, group, false, bands);
  const effCat = rx.workoutCategory ?? workout.workoutCategory;
  const nodes = buildWatchStepsForCathedralWorkout(workout, group, vdotEntry, bands);
  if (nodes.length === 0) return rx.title || effCat;

  const sections = nodes.map((node) => {
    if (node.kind === 'repeat') {
      const hasStride = node.steps.some((s) => (s.label ?? '').toLowerCase().includes('stride'));
      const title = hasStride ? 'Strides' : 'Main Set';
      const lines = [`${title} ${node.repeatCount}x`];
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

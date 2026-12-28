import {
  stepDistanceToMeters,
  type RunLeafStep,
  type RunStepIntensity,
  type RunWorkoutNode,
} from '../types/running';

export type GarminIntensity =
  | 'WARMUP'
  | 'ACTIVE'
  | 'RECOVERY'
  | 'REST'
  | 'COOLDOWN';

export type GarminDurationType = 'DISTANCE' | 'TIME' | 'OPEN';

export type GarminTargetType = 'PACE' | 'HEART_RATE' | 'OPEN';

export interface GarminWorkoutStepItem {
  type: 'WorkoutStep';
  stepOrder: number;
  intensity: GarminIntensity;
  description?: string;
  durationType: GarminDurationType;
  durationValue?: number;
  targetType: GarminTargetType;
  targetValue?: number; // HR zone (1..5)
  targetValueLow?: number; // Speed in m/s (slower pace) or low bpm
  targetValueHigh?: number; // Speed in m/s (faster pace) or high bpm
}

export interface GarminRepeatStepItem {
  type: 'WorkoutRepeatStep';
  stepOrder: number;
  repeatType: 'REPEAT_UNTIL_STEPS_CMPLT';
  repeatValue: number;
  steps: GarminWorkoutStepItem[];
}

export type GarminWorkoutStep = GarminWorkoutStepItem | GarminRepeatStepItem;

export interface GarminTrainingWorkoutPayload {
  workoutName: string;
  description?: string;
  sport: 'RUNNING';
  workoutProvider: string;
  workoutSourceId: string;
  segments: Array<{
    segmentOrder: 1;
    sport: 'RUNNING';
    steps: GarminWorkoutStep[];
  }>;
}

function mapGarminIntensity(intensity: RunStepIntensity): GarminIntensity {
  if (intensity === 'warmup') return 'WARMUP';
  if (intensity === 'recovery') return 'RECOVERY';
  if (intensity === 'rest') return 'REST';
  if (intensity === 'cooldown') return 'COOLDOWN';
  return 'ACTIVE';
}

function buildGarminWorkoutStep(
  leaf: RunLeafStep,
  stepOrder: number
): GarminWorkoutStepItem {
  const step: GarminWorkoutStepItem = {
    type: 'WorkoutStep',
    stepOrder,
    intensity: mapGarminIntensity(leaf.intensity),
    durationType: 'OPEN',
    targetType: 'OPEN',
  };

  if (leaf.durationType === 'distance') {
    step.durationType = 'DISTANCE';
    step.durationValue = Math.max(
      1,
      Math.round(stepDistanceToMeters(leaf.durationValue ?? 1, leaf.durationUnit ?? 'm'))
    );
  } else if (leaf.durationType === 'time') {
    step.durationType = 'TIME';
    step.durationValue = Math.max(1, Math.round(leaf.durationValue ?? 60));
  }

  const descParts: string[] = [];
  if (leaf.label?.trim()) descParts.push(leaf.label.trim());

  if (
    leaf.target.type === 'pace_range' &&
    leaf.target.fastSecPerKm &&
    leaf.target.slowSecPerKm &&
    leaf.intensity !== 'recovery' &&
    leaf.intensity !== 'rest'
  ) {
    const lowMps = Number(
      (1000 / Math.max(leaf.target.fastSecPerKm, leaf.target.slowSecPerKm)).toFixed(3)
    );
    const highMps = Number(
      (1000 / Math.min(leaf.target.fastSecPerKm, leaf.target.slowSecPerKm)).toFixed(3)
    );
    step.targetType = 'PACE';
    step.targetValueLow = lowMps;
    step.targetValueHigh = highMps;
  } else if (leaf.target.type === 'hr_zone' && leaf.target.hrZone) {
    step.targetType = 'HEART_RATE';
    step.targetValue = Math.max(1, Math.min(5, Math.round(leaf.target.hrZone)));
  } else if (leaf.target.type === 'hr_range' && leaf.target.hrLowBpm && leaf.target.hrHighBpm) {
    step.targetType = 'HEART_RATE';
    step.targetValueLow = Math.min(leaf.target.hrLowBpm, leaf.target.hrHighBpm);
    step.targetValueHigh = Math.max(leaf.target.hrLowBpm, leaf.target.hrHighBpm);
  } else if (leaf.target.type === 'pace_zone' && (leaf.target.vdotZone || leaf.target.paceZone)) {
    descParts.push(`${leaf.target.vdotZone ?? leaf.target.paceZone} pace`);
  } else if (leaf.target.type === 'rpe' && (leaf.target.rpeMin || leaf.target.rpeMax)) {
    const low = leaf.target.rpeMin ?? leaf.target.rpeMax ?? 5;
    const high = leaf.target.rpeMax ?? low;
    descParts.push(low === high ? `RPE ${low}/10` : `RPE ${low}-${high}/10`);
  }

  if (descParts.length > 0) {
    step.description = descParts.join(' · ');
  }

  return step;
}

/**
 * Compiles canonical `RunWorkoutNode[]` steps into Garmin's official Partner
 * Training API v2 JSON (`WorkoutStep` / `WorkoutRepeatStep`).
 */
export function compileRunWorkoutToGarminTrainingJson(
  workoutName: string,
  description: string | undefined,
  nodes: RunWorkoutNode[],
  workoutProvider = 'TempoHQ'
): GarminTrainingWorkoutPayload {
  const steps: GarminWorkoutStep[] = [];
  let order = 1;

  for (const node of nodes) {
    if (node.kind === 'step') {
      steps.push(buildGarminWorkoutStep(node, order++));
      continue;
    }
    if (node.steps.length === 0) continue;
    let innerOrder = 1;
    steps.push({
      type: 'WorkoutRepeatStep',
      stepOrder: order++,
      repeatType: 'REPEAT_UNTIL_STEPS_CMPLT',
      repeatValue: Math.max(2, Math.round(node.repeatCount || 2)),
      steps: node.steps.map((child) => buildGarminWorkoutStep(child, innerOrder++)),
    });
  }

  return {
    workoutName: (workoutName || 'TempoHQ Run').slice(0, 63),
    ...(description?.trim() ? { description: description.trim() } : {}),
    sport: 'RUNNING',
    workoutProvider,
    workoutSourceId: workoutProvider,
    segments: [
      {
        segmentOrder: 1,
        sport: 'RUNNING',
        steps,
      },
    ],
  };
}

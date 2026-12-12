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

export type GarminEndCondition = 'DISTANCE' | 'TIME' | 'LAP_BUTTON';

export type GarminTargetType =
  | 'PACE'
  | 'HEART_RATE_ZONE'
  | 'HEART_RATE'
  | 'NO_TARGET';

export interface GarminExecutableStep {
  type: 'ExecutableStepDTO';
  stepOrder: number;
  intensity: GarminIntensity;
  description?: string;
  endCondition: GarminEndCondition;
  endConditionValue?: number;
  targetType: GarminTargetType;
  targetValueOne?: number; // Speed in m/s (low) or HR zone or low bpm
  targetValueTwo?: number; // Speed in m/s (high) or high bpm
}

export interface GarminRepeatGroup {
  type: 'RepeatGroupDTO';
  stepOrder: number;
  numberOfIterations: number;
  smartRepeat: false;
  steps: GarminExecutableStep[];
}

export type GarminWorkoutStep = GarminExecutableStep | GarminRepeatGroup;

export interface GarminTrainingWorkoutPayload {
  workoutName: string;
  description?: string;
  sport: 'RUNNING';
  workoutProvider: string;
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

function buildGarminExecutableStep(
  leaf: RunLeafStep,
  stepOrder: number
): GarminExecutableStep {
  const step: GarminExecutableStep = {
    type: 'ExecutableStepDTO',
    stepOrder,
    intensity: mapGarminIntensity(leaf.intensity),
    endCondition: 'LAP_BUTTON',
    targetType: 'NO_TARGET',
  };

  if (leaf.durationType === 'distance') {
    step.endCondition = 'DISTANCE';
    step.endConditionValue = Math.round(
      stepDistanceToMeters(leaf.durationValue ?? 1, leaf.durationUnit ?? 'm')
    );
  } else if (leaf.durationType === 'time') {
    step.endCondition = 'TIME';
    step.endConditionValue = Math.max(1, Math.round(leaf.durationValue ?? 60));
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
    step.targetValueOne = lowMps;
    step.targetValueTwo = highMps;
  } else if (leaf.target.type === 'hr_zone' && leaf.target.hrZone) {
    step.targetType = 'HEART_RATE_ZONE';
    step.targetValueOne = Math.max(1, Math.min(5, Math.round(leaf.target.hrZone)));
  } else if (leaf.target.type === 'hr_range' && leaf.target.hrLowBpm && leaf.target.hrHighBpm) {
    step.targetType = 'HEART_RATE';
    step.targetValueOne = Math.min(leaf.target.hrLowBpm, leaf.target.hrHighBpm);
    step.targetValueTwo = Math.max(leaf.target.hrLowBpm, leaf.target.hrHighBpm);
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
 * Compiles canonical `RunWorkoutNode[]` steps into Garmin Training API v2 JSON
 * matching Foundry's `compilePlannedRunToGarminTrainingJson` contract.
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
      steps.push(buildGarminExecutableStep(node, order++));
      continue;
    }
    if (node.steps.length === 0) continue;
    let innerOrder = 1;
    steps.push({
      type: 'RepeatGroupDTO',
      stepOrder: order++,
      numberOfIterations: Math.max(2, Math.round(node.repeatCount || 2)),
      smartRepeat: false,
      steps: node.steps.map((child) => buildGarminExecutableStep(child, innerOrder++)),
    });
  }

  return {
    workoutName: (workoutName || 'TempoHQ Run').slice(0, 63),
    ...(description?.trim() ? { description: description.trim() } : {}),
    sport: 'RUNNING',
    workoutProvider,
    segments: [
      {
        segmentOrder: 1,
        sport: 'RUNNING',
        steps,
      },
    ],
  };
}

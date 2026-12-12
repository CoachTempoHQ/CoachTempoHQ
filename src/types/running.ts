import type { PaceZone } from './domain';

export type RunDistanceUnit = 'mi' | 'km';
export type RunStepDistanceUnit = 'mi' | 'km' | 'm';
export type RunStepDurationType = 'distance' | 'time' | 'open';
export type RunStepIntensity = 'warmup' | 'active' | 'recovery' | 'rest' | 'cooldown';

export type PaceZoneId = 'easy' | 'marathon' | 'threshold' | 'interval' | 'repetition';
export type RunTargetType = 'open' | 'pace_zone' | 'pace_range' | 'hr_zone' | 'hr_range' | 'rpe';

export interface RunStepTarget {
  type: RunTargetType;
  paceZone?: PaceZoneId;
  /** Optional TempoHQ VDOT zone identifier preserved alongside canonical Foundry pace_range/pace_zone. */
  vdotZone?: PaceZone;
  fastSecPerKm?: number;
  slowSecPerKm?: number;
  hrZone?: number;
  hrLowBpm?: number;
  hrHighBpm?: number;
  rpeMin?: number;
  rpeMax?: number;
}

export interface RunLeafStep {
  kind: 'step';
  id: string;
  label?: string;
  intensity: RunStepIntensity;
  durationType: RunStepDurationType;
  durationValue?: number;
  durationUnit?: RunStepDistanceUnit;
  target: RunStepTarget;
  notes?: string;
}

export interface RunRepeatBlock {
  kind: 'repeat';
  id: string;
  repeatCount: number;
  steps: RunLeafStep[];
}

export type RunWorkoutNode = RunLeafStep | RunRepeatBlock;

export type RunCategory = 'easy' | 'workout' | 'tempo' | 'long_run' | 'race' | 'recovery';
export type RunPriority = 'easy' | 'key' | 'long_run' | 'race';

export function createRunStepId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `step-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function mapVdotZoneToPaceZoneId(zone: PaceZone | undefined): PaceZoneId {
  switch (zone) {
    case 'Marathon':
      return 'marathon';
    case 'Half_Marathon':
    case 'Tempo_Low':
    case 'Tempo_25':
    case 'Tempo_30':
    case 'Tempo_45':
    case 'Tempo_High':
      return 'threshold';
    case '5K_Mile':
    case '5K_1K':
    case 'vVO2_Mile':
    case 'vVO2_1K':
    case '3200m':
    case '1600m':
      return 'interval';
    case '800m':
      return 'repetition';
    case 'Easy':
    default:
      return 'easy';
  }
}

export function stepDistanceToMeters(
  value: number,
  unit: RunStepDistanceUnit = 'm'
): number {
  const safe = Number.isFinite(value) && value > 0 ? value : 0;
  if (unit === 'km') return safe * 1000;
  if (unit === 'mi') return safe * 1609.344;
  return safe;
}

function normalizeIntensity(raw: unknown): RunStepIntensity {
  const s = typeof raw === 'string' ? raw.toLowerCase() : '';
  if (s === 'warmup') return 'warmup';
  if (s === 'recovery') return 'recovery';
  if (s === 'rest') return 'rest';
  if (s === 'cooldown') return 'cooldown';
  return 'active';
}

function normalizeDurationType(raw: unknown): RunStepDurationType {
  if (raw === 'distance' || raw === 'time' || raw === 'open') return raw;
  return 'open';
}

function normalizeDistanceUnit(raw: unknown): RunStepDistanceUnit {
  if (raw === 'mi' || raw === 'km' || raw === 'm') return raw;
  return 'm';
}

function normalizeLeafStep(raw: Record<string, unknown>, idx: number): RunLeafStep {
  const id = typeof raw.id === 'string' && raw.id ? raw.id : `step-${idx}-${createRunStepId()}`;
  const isCanonical = 'intensity' in raw || 'target' in raw;

  if (isCanonical) {
    const durationType = normalizeDurationType(raw.durationType);
    const rawTarget =
      raw.target && typeof raw.target === 'object'
        ? (raw.target as Record<string, unknown>)
        : { type: 'open' };
    const targetType =
      rawTarget.type === 'pace_zone' ||
      rawTarget.type === 'pace_range' ||
      rawTarget.type === 'hr_zone' ||
      rawTarget.type === 'hr_range' ||
      rawTarget.type === 'rpe' ||
      rawTarget.type === 'open'
        ? rawTarget.type
        : 'open';

    const target: RunStepTarget = {
      type: targetType,
      ...(typeof rawTarget.paceZone === 'string'
        ? { paceZone: rawTarget.paceZone as PaceZoneId }
        : {}),
      ...(typeof rawTarget.vdotZone === 'string'
        ? { vdotZone: rawTarget.vdotZone as PaceZone }
        : {}),
      ...(typeof rawTarget.fastSecPerKm === 'number'
        ? { fastSecPerKm: rawTarget.fastSecPerKm }
        : {}),
      ...(typeof rawTarget.slowSecPerKm === 'number'
        ? { slowSecPerKm: rawTarget.slowSecPerKm }
        : {}),
      ...(typeof rawTarget.hrZone === 'number' ? { hrZone: rawTarget.hrZone } : {}),
      ...(typeof rawTarget.hrLowBpm === 'number' ? { hrLowBpm: rawTarget.hrLowBpm } : {}),
      ...(typeof rawTarget.hrHighBpm === 'number' ? { hrHighBpm: rawTarget.hrHighBpm } : {}),
      ...(typeof rawTarget.rpeMin === 'number' ? { rpeMin: rawTarget.rpeMin } : {}),
      ...(typeof rawTarget.rpeMax === 'number' ? { rpeMax: rawTarget.rpeMax } : {}),
    };

    return {
      kind: 'step',
      id,
      ...(typeof raw.label === 'string' && raw.label ? { label: raw.label } : {}),
      intensity: normalizeIntensity(raw.intensity),
      durationType,
      ...(durationType !== 'open' && typeof raw.durationValue === 'number'
        ? { durationValue: raw.durationValue }
        : {}),
      ...(durationType === 'distance'
        ? { durationUnit: normalizeDistanceUnit(raw.durationUnit) }
        : {}),
      target,
      ...(typeof raw.notes === 'string' && raw.notes ? { notes: raw.notes } : {}),
    };
  }

  // Legacy StructuredStepNode conversion
  const intensity = normalizeIntensity(raw.phase);
  const durationType = normalizeDurationType(raw.durationType);
  const vdotZone = typeof raw.paceZone === 'string' ? (raw.paceZone as PaceZone) : undefined;
  const durationValue =
    durationType === 'open'
      ? undefined
      : typeof raw.durationValue === 'number' && Number.isFinite(raw.durationValue)
        ? raw.durationValue
        : durationType === 'distance'
          ? 400
          : 600;

  return {
    kind: 'step',
    id,
    label: typeof raw.phase === 'string' && raw.phase ? raw.phase : 'Run',
    intensity,
    durationType,
    ...(durationValue !== undefined ? { durationValue } : {}),
    ...(durationType === 'distance' ? { durationUnit: 'm' as const } : {}),
    target:
      intensity === 'recovery' || intensity === 'rest'
        ? { type: 'open' }
        : vdotZone
          ? {
              type: 'pace_zone',
              paceZone: mapVdotZoneToPaceZoneId(vdotZone),
              vdotZone,
            }
          : { type: 'open' },
  };
}

/**
 * Normalizes stored `structured_steps` JSON (supporting both legacy `StructuredStepNode[]`
 * and canonical Foundry `RunWorkoutNode[]`) into canonical `RunWorkoutNode[]`.
 */
export function normalizeStructuredSteps(raw: unknown): RunWorkoutNode[] {
  if (!Array.isArray(raw)) return [];
  const out: RunWorkoutNode[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (obj.kind === 'repeat') {
      const rawChildren = Array.isArray(obj.steps)
        ? obj.steps
        : Array.isArray(obj.children)
          ? obj.children
          : [];
      const steps = rawChildren
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c, cIdx) => normalizeLeafStep(c, cIdx));
      if (steps.length === 0) continue;
      const repeatCount =
        typeof obj.repeatCount === 'number' && Number.isFinite(obj.repeatCount)
          ? Math.max(2, Math.round(obj.repeatCount))
          : 2;
      out.push({
        kind: 'repeat',
        id: typeof obj.id === 'string' && obj.id ? obj.id : `rep-${i}-${createRunStepId()}`,
        repeatCount,
        steps,
      });
    } else {
      out.push(normalizeLeafStep(obj, i));
    }
  }

  return out;
}

import type {
  DistanceUnit,
  DurationUnit,
  GroupPrescription,
  RecoveryUnit,
  StructuredCellFields,
  TenantWorkoutType,
  TrainingGroup,
  WorkoutCategory,
} from '../types/domain';
import {
  TRAINING_GROUPS,
  type BandOrderInput,
  getBandCutdownMinutes,
} from './schedule';
import { normalizeWorkoutCategory, resolveWorkoutTemplate } from '../lib/disciplines';

export const STRUCTURED_WU_CD_CATEGORIES: WorkoutCategory[] = [
  'Tempo',
  'Progression',
  'PPM',
  'Fartlek',
  'Intervals',
  'Race / Meet',
];

export const ALL_WORKOUT_CATEGORIES: WorkoutCategory[] = [
  'Easy / Base Run',
  'Long Run',
  'Tempo',
  'Progression',
  'PPM',
  'Fartlek',
  'Intervals',
  'Premeet',
  'Race / Meet',
  'Recovery / XT',
  'Off',
];

export const RECOVERY_ACTIVITIES = [
  'Recovery Run',
  'Bike',
  'Pool / Aqua Jog',
  'Elliptical',
  'Cross-Train',
] as const;

export const RACE_DISTANCES = [
  '5K',
  '3200m',
  '1600m',
  '800m',
  '4x800m',
  'DMR',
  'Invite / Meet',
] as const;

export const ADULT_RACE_DISTANCES = [
  'Marathon',
  'Half Marathon',
  '10 Mile',
  '10K',
  '5K',
  'Trail / Ultra',
  '1 Mile',
] as const;

export const PRACTICE_TIME_PRESETS = [
  '3:30 – 5:00p',
  '3:45 – 5:15p',
  '6:30 – 8:00a',
  '7:00 – 8:30a',
  '8:00 – 9:30a',
  '8:30 – 10:00a',
  'On Your Own',
  'Meet Schedule',
] as const;

export const LOCATION_PRESETS = [
  'Cathedral Track',
  'Cathedral / Campus',
  'Fort Harrison',
  'Holliday Park',
  'Broad Ripple / Monon',
  'Fall Creek Trail',
  'Northview',
  'OYO',
  'Meet Venue',
] as const;

export const STRIDE_EFFORT_PRESETS = [
  '5k effort',
  '3200m effort',
  '1600m effort',
  'closing 800m effort',
] as const;

export const HURDLE_HEIGHT_OPTIONS = ['30"', '33"', '36"', '39"', '42"'] as const;

export const HURDLE_SPACING_OPTIONS = [
  'Race Spacing',
  'Discounted -1 ft',
  'Discounted -2 ft',
  'Discounted -3 ft',
  'Discounted -4 ft',
  '27 ft (Girls 100H)',
  '30 ft (Boys 110H)',
  '35m (300H/400H)',
] as const;

export const HURDLE_RHYTHM_OPTIONS = [
  '3-step',
  '4-step',
  '5-step',
  '1-step',
  '13-step',
  '15-step',
  '17-step',
] as const;

export function isHurdleCategory(category: WorkoutCategory): boolean {
  return /\bhurdle/i.test(category);
}

export function formatHurdleSpecSummary(
  fields: Pick<
    StructuredCellFields,
    'hurdleCount' | 'hurdleHeight' | 'hurdleSpacing' | 'hurdleRhythm'
  >
): string {
  const count = normalizePosInt(fields.hurdleCount);
  const height = (fields.hurdleHeight ?? '').trim();
  const rhythm = (fields.hurdleRhythm ?? '').trim();
  const spacing = (fields.hurdleSpacing ?? '').trim();
  const mainPart = [count != null ? `${count}H` : '', height ? `@ ${height}` : '']
    .filter(Boolean)
    .join(' ');
  const subParts = [rhythm, spacing].filter(Boolean);
  return [mainPart, ...subParts].filter(Boolean).join(' • ');
}

function parseHurdleSpecsFromText(text: string): {
  reps: number | null;
  hurdleCount: number | null;
  hurdleHeight?: string;
  hurdleRhythm?: string;
  hurdleSpacing?: string;
} {
  const repHurdle = text.match(/(\d+)\s*[x×]\s*(\d+)\s*H\b/i);
  const bareHurdle = text.match(/\b(\d+)\s*H\b/i);
  const heightMatch = text.match(/\b(30|33|36|39|42)\s*(?:"|in\b)/i);
  const lower = text.toLowerCase();
  const rhythmMatch = HURDLE_RHYTHM_OPTIONS.find((r) => lower.includes(r.toLowerCase()));
  const spacingMatch = HURDLE_SPACING_OPTIONS.find((s) => lower.includes(s.toLowerCase()));
  return {
    reps: repHurdle ? Number(repHurdle[1]) : null,
    hurdleCount: repHurdle
      ? Number(repHurdle[2])
      : bareHurdle
        ? Number(bareHurdle[1])
        : null,
    ...(heightMatch ? { hurdleHeight: `${heightMatch[1]}"` } : {}),
    ...(rhythmMatch ? { hurdleRhythm: rhythmMatch } : {}),
    ...(spacingMatch ? { hurdleSpacing: spacingMatch } : {}),
  };
}

export function isStructuredWuCdCategory(category: WorkoutCategory): boolean {
  return STRUCTURED_WU_CD_CATEGORIES.includes(category);
}

function parseWuCdFromDetails(details: string): {
  warmupMin: number | null;
  cooldownMin: number | null;
} {
  const wuMatch = details.match(/\bWU\b[:\s]*(\d+)\s*(?:min|minutes|m)?\b/i);
  const cdMatch = details.match(/\bCD\b[:\s]*(\d+)\s*(?:min|minutes|m)?\b/i);
  return {
    warmupMin: wuMatch ? Number(wuMatch[1]) : null,
    cooldownMin: cdMatch ? Number(cdMatch[1]) : null,
  };
}

function parseNumericDurationToken(raw: string | undefined): {
  amount: number | null;
  unit: DurationUnit;
} {
  if (!raw) return { amount: null, unit: 'min' };
  const s = raw.trim().toLowerCase();
  if (!s) return { amount: null, unit: 'min' };

  const colon = s.match(/^(\d+):(\d{1,2})$/);
  if (colon) {
    const mins = Number(colon[1]);
    const secs = Number(colon[2]);
    if (mins === 0 && secs > 0) return { amount: secs, unit: 'sec' };
    if (secs === 0) return { amount: mins, unit: 'min' };
    return { amount: Math.round((mins + secs / 60) * 10) / 10, unit: 'min' };
  }

  const sec = s.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds)\b/);
  if (sec) return { amount: Math.round(Number(sec[1])), unit: 'sec' };

  const min = s.match(/^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minutes)?\b/);
  if (min) return { amount: Math.round(Number(min[1]) * 10) / 10, unit: 'min' };

  return { amount: null, unit: 'min' };
}

function parseNumericDistanceToken(raw: string | undefined): {
  amount: number | null;
  unit: DistanceUnit;
} {
  if (!raw) return { amount: null, unit: 'm' };
  const s = raw.trim().toLowerCase();
  if (!s) return { amount: null, unit: 'm' };

  const mi = s.match(/^(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/);
  if (mi) return { amount: Math.round(Number(mi[1]) * 100) / 100, unit: 'mi' };

  const km = s.match(/^(\d+(?:\.\d+)?)\s*(?:km|k)\b/);
  if (km) return { amount: Math.round(Number(km[1]) * 1000), unit: 'm' };

  const m = s.match(/^(\d+(?:\.\d+)?)\s*(?:m|meters|meter)?\b/);
  if (m) return { amount: Math.round(Number(m[1])), unit: 'm' };

  return { amount: null, unit: 'm' };
}

function parseNumericRecoveryToken(raw: string | undefined): {
  amount: number | null;
  unit: RecoveryUnit;
} {
  if (!raw) return { amount: null, unit: 'min' };
  const s = raw.trim().toLowerCase();
  if (!s) return { amount: null, unit: 'min' };

  const jogMeters = s.match(/^(\d+(?:\.\d+)?)\s*(?:m|meter|meters)(?:\s|$)/);
  if (jogMeters && !/min/i.test(s)) {
    return { amount: Math.round(Number(jogMeters[1])), unit: 'm' };
  }

  const dur = parseNumericDurationToken(s);
  return { amount: dur.amount, unit: dur.unit };
}

function normalizePosInt(val: number | null | undefined): number | null {
  if (val == null || !Number.isFinite(val) || val <= 0) return null;
  return Math.round(val);
}

function normalizePosNum(val: number | null | undefined): number | null {
  if (val == null || !Number.isFinite(val) || val <= 0) return null;
  return Math.round(val * 100) / 100;
}

export function parsePrescriptionToStructured(
  rx: GroupPrescription | undefined,
  category: WorkoutCategory,
  workoutTypes?: TenantWorkoutType[]
): StructuredCellFields {
  const effectiveCat = normalizeWorkoutCategory(rx?.workoutCategory ?? category);
  const resolvedTemplate = resolveWorkoutTemplate(effectiveCat, workoutTypes);
  if (rx?.structured) {
    const s = { ...rx.structured };

    if (resolvedTemplate === 'duration' && s.minutes == null && s.miles == null && rx.title?.trim()) {
      const miMatch = rx.title.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/i);
      const minMatch = rx.title.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
      if (miMatch) {
        const val = Math.round(Number(miMatch[1]) * 100) / 100;
        if (Number.isFinite(val) && val > 0) s.miles = val;
      } else if (minMatch) {
        const val = Math.round(Number(minMatch[1]));
        if (Number.isFinite(val)) s.minutes = val;
      }
    }

    if (resolvedTemplate === 'freeform') {
      if (!s.mainWorkout && rx.title?.trim()) {
        s.mainWorkout = rx.title.trim();
      }
      if (!s.workTime && rx.details?.trim()) {
        s.workTime = rx.details.trim();
      }
    }

    if (
      (resolvedTemplate === 'wu_main_cd' ||
        effectiveCat === 'Tempo' ||
        effectiveCat === 'Progression' ||
        effectiveCat === 'PPM') &&
      s.mainValue == null &&
      s.mainWorkout
    ) {
      const mi = s.mainWorkout.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/i);
      const min = s.mainWorkout.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
      if (mi) {
        s.mainValue = Number(mi[1]);
        s.mainUnit = 'mi';
      } else if (min) {
        s.mainValue = Number(min[1]);
        s.mainUnit = 'min';
      }
    }

    if (effectiveCat === 'Fartlek') {
      if (s.workAmount == null && s.workTime) {
        const parsed = parseNumericDurationToken(s.workTime);
        s.workAmount = parsed.amount;
        s.workUnit = parsed.unit;
      }
      if (s.recoveryAmount == null && s.recovery) {
        const parsed = parseNumericDurationToken(s.recovery);
        s.recoveryAmount = parsed.amount;
        s.recoveryUnit = parsed.unit;
      }
    }

    if (effectiveCat === 'Intervals') {
      if (s.workAmount == null && s.workDistance) {
        const parsed = parseNumericDistanceToken(s.workDistance);
        s.workAmount = parsed.amount;
        s.workUnit = parsed.unit;
      }
      if (s.recoveryAmount == null && s.recovery) {
        const parsed = parseNumericRecoveryToken(s.recovery);
        s.recoveryAmount = parsed.amount;
        s.recoveryUnit = parsed.unit;
      }
    }

    return s;
  }

  const title = (rx?.title ?? '').trim();
  const details = (rx?.details ?? '').trim();

  if (resolvedTemplate === 'off' || effectiveCat === 'Off') {
    return {};
  }

  if (
    resolvedTemplate === 'duration' ||
    effectiveCat === 'Easy / Base Run' ||
    effectiveCat === 'Long Run'
  ) {
    if (effectiveCat === 'Premeet') {
      const minMatch = title.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
      return {
        minutes: minMatch ? Math.round(Number(minMatch[1])) : null,
      };
    }
    const miMatch = title.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/i);
    if (miMatch) {
      const val = Math.round(Number(miMatch[1]) * 100) / 100;
      return { miles: Number.isFinite(val) && val > 0 ? val : null };
    }
    const minMatch = title.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
    const bareMatch = !minMatch && /^\d+$/.test(title) ? [title, title] : null;
    const val = minMatch ? Math.round(Number(minMatch[1])) : bareMatch ? Number(bareMatch[1]) : null;
    return { minutes: val != null && Number.isFinite(val) ? val : null };
  }

  if (resolvedTemplate === 'recovery' || effectiveCat === 'Recovery / XT') {
    const minMatch = title.match(/^(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)\s*(.*)$/i);
    const rawActivity = minMatch ? minMatch[2].trim() : title;
    const matchedPreset =
      RECOVERY_ACTIVITIES.find((a) => a.toLowerCase() === rawActivity.toLowerCase()) ??
      (/bike|spin|cycl/i.test(rawActivity)
        ? 'Bike'
        : /pool|swim|aqua/i.test(rawActivity)
          ? 'Pool / Aqua Jog'
          : /ellip/i.test(rawActivity)
            ? 'Elliptical'
            : /xt|cross/i.test(rawActivity)
              ? 'Cross-Train'
              : 'Recovery Run');
    return {
      minutes: minMatch ? Math.round(Number(minMatch[1])) : null,
      mainWorkout: matchedPreset,
    };
  }

  if (isHurdleCategory(effectiveCat)) {
    const parsedHurdles = parseHurdleSpecsFromText(`${title} ${details}`);
    let restNotes = details;
    if (parsedHurdles.hurdleSpacing) {
      restNotes = restNotes
        .replace(parsedHurdles.hurdleSpacing, '')
        .replace(/^\s*•\s*|\s*•\s*$/g, '')
        .trim();
    }
    return {
      ...(parsedHurdles.reps != null ? { reps: parsedHurdles.reps } : {}),
      ...(parsedHurdles.hurdleCount != null ? { hurdleCount: parsedHurdles.hurdleCount } : {}),
      ...(parsedHurdles.hurdleHeight ? { hurdleHeight: parsedHurdles.hurdleHeight } : {}),
      ...(parsedHurdles.hurdleRhythm ? { hurdleRhythm: parsedHurdles.hurdleRhythm } : {}),
      ...(parsedHurdles.hurdleSpacing ? { hurdleSpacing: parsedHurdles.hurdleSpacing } : {}),
      ...(parsedHurdles.reps == null && parsedHurdles.hurdleCount == null && title
        ? { mainWorkout: title }
        : {}),
      ...(restNotes ? { workTime: restNotes } : {}),
    };
  }

  if (resolvedTemplate === 'freeform') {
    return {
      mainWorkout: title,
      workTime: details,
    };
  }

  const { warmupMin, cooldownMin } = parseWuCdFromDetails(details);
  const combined = `${title} ${details}`;

  if (effectiveCat === 'Fartlek') {
    const repTimeMatch = combined.match(
      /(\d+)\s*[x×]\s*([0-9:]+\s*(?:sec|secs|s|min|mins|minutes|m)?)/i
    );
    const onRecMatch = details.match(/on\s*\/\s*([^•]+?)\s*(?:rec|recovery|off)?(?:\s*•|$)/i);
    const parenRec = combined.match(/\(([^)]+?)\)/);
    const onParsed = parseNumericDurationToken(repTimeMatch?.[2]);
    const recStr = onRecMatch
      ? onRecMatch[1]
      : parenRec
        ? parenRec[1].replace(/\s*(?:rec|recovery)\s*$/i, '')
        : '';
    const recParsed = parseNumericDurationToken(recStr);
    return {
      warmupMin,
      cooldownMin,
      reps: repTimeMatch ? Number(repTimeMatch[1]) : null,
      workAmount: onParsed.amount,
      workUnit: onParsed.unit,
      recoveryAmount: recParsed.amount,
      recoveryUnit: recParsed.unit,
    };
  }

  if (effectiveCat === 'Intervals') {
    const repDistMatch = combined.match(/(\d+)\s*[x×]\s*([0-9.]+\s*(?:mi|miles|km|k|m)?)/i);
    const parenRec = combined.match(/\(([^)]+?)\)/);
    const distParsed = parseNumericDistanceToken(repDistMatch?.[2]);
    const recStr = parenRec ? parenRec[1].replace(/\s*(?:rec|recovery)\s*$/i, '') : '';
    const recParsed = parseNumericRecoveryToken(recStr);
    return {
      warmupMin,
      cooldownMin,
      reps: repDistMatch ? Number(repDistMatch[1]) : null,
      workAmount: distParsed.amount,
      workUnit: distParsed.unit,
      recoveryAmount: recParsed.amount,
      recoveryUnit: recParsed.unit,
    };
  }

  if (resolvedTemplate === 'reps_sets') {
    const setRepMatch = combined.match(
      /(?:(\d+)\s*[x×]\s*)?(\d+)\s*[x×]\s*([0-9.]+\s*(?:sec|secs|s|min|mins|minutes|mi|miles|km|k|m)?)/i
    );
    const pctMatch = combined.match(/@\s*(\d{2,3})\s*%/);
    const amtRaw = setRepMatch?.[3] ?? '';
    const isSecOrMin = /(?:sec|secs|s|min|mins|minutes)\b/i.test(amtRaw);
    const parsedWork = isSecOrMin
      ? parseNumericDurationToken(amtRaw)
      : parseNumericDistanceToken(amtRaw);
    const parenRec = combined.match(/\(([^)]+?)\)/);
    const recParsed = parenRec
      ? parseNumericRecoveryToken(parenRec[1].replace(/\s*(?:rec|recovery|rest)\s*$/i, ''))
      : { amount: null, unit: 'min' as RecoveryUnit };
    return {
      sets: setRepMatch?.[1] ? Number(setRepMatch[1]) : null,
      reps: setRepMatch?.[2] ? Number(setRepMatch[2]) : null,
      workAmount: parsedWork.amount,
      workUnit: parsedWork.unit,
      recoveryAmount: recParsed.amount,
      recoveryUnit: recParsed.unit,
      intensityPct: pctMatch ? Number(pctMatch[1]) : rx?.intensityPct ?? null,
    };
  }

  if (resolvedTemplate === 'race' || effectiveCat === 'Race / Meet') {
    const allKnown = [...ADULT_RACE_DISTANCES, ...RACE_DISTANCES];
    const matchedRace =
      allKnown.find((d) => combined.toLowerCase().includes(d.toLowerCase())) ??
      (title || '5K');
    return {
      warmupMin,
      cooldownMin,
      mainWorkout: matchedRace,
    };
  }

  // Tempo, Progression, PPM, or custom wu_main_cd
  const miMatch = title.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/i);
  const minMatch = title.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
  const defaultUnit: 'min' | 'mi' = effectiveCat === 'PPM' ? 'mi' : 'min';

  return {
    warmupMin,
    cooldownMin,
    mainValue: miMatch
      ? Number(miMatch[1])
      : minMatch
        ? Number(minMatch[1])
        : null,
    mainUnit: miMatch ? 'mi' : minMatch ? 'min' : defaultUnit,
    mainWorkout: !miMatch && !minMatch && title ? title : undefined,
  };
}

export function formatStructuredToPrescription(
  fields: StructuredCellFields,
  category: WorkoutCategory,
  workoutTypes?: TenantWorkoutType[]
): GroupPrescription {
  const canonicalCat = normalizeWorkoutCategory(category);
  const resolvedTemplate = resolveWorkoutTemplate(canonicalCat, workoutTypes);
  if (resolvedTemplate === 'off' || canonicalCat === 'Off') {
    return {
      title: 'Off / Rest',
      details: '',
      structured: {},
    };
  }

  if (canonicalCat === 'Easy / Base Run') {
    const miles = normalizePosNum(fields.miles);
    if (miles != null) {
      return {
        title: `${miles} mi Easy Run`,
        details: '',
        structured: { miles, minutes: null },
      };
    }
    const min = normalizePosInt(fields.minutes);
    return {
      title: min != null ? `${min} min Easy Run` : '',
      details: '',
      structured: { minutes: min },
    };
  }

  if (canonicalCat === 'Long Run') {
    const miles = normalizePosNum(fields.miles);
    if (miles != null) {
      return {
        title: `${miles} mi Long Run`,
        details: '',
        structured: { miles, minutes: null },
      };
    }
    const min = normalizePosInt(fields.minutes);
    return {
      title: min != null ? `${min} min Long Run` : '',
      details: '',
      structured: { minutes: min },
    };
  }

  if (category === 'Premeet') {
    const min = normalizePosInt(fields.minutes);
    return {
      title: min != null ? `${min} min Premeet` : '',
      details: '',
      structured: { minutes: min },
    };
  }

  if (resolvedTemplate === 'duration') {
    const miles = normalizePosNum(fields.miles);
    if (miles != null) {
      return {
        title: `${miles} mi ${category}`,
        details: '',
        structured: { miles, minutes: null },
      };
    }
    const min = normalizePosInt(fields.minutes);
    return {
      title: min != null ? `${min} min ${category}` : '',
      details: '',
      structured: { minutes: min },
    };
  }

  if (resolvedTemplate === 'recovery' || category === 'Recovery / XT') {
    const min = normalizePosInt(fields.minutes);
    const activity = (fields.mainWorkout ?? '').trim() || 'Recovery Run';
    return {
      title: min != null ? `${min} min ${activity}` : activity,
      details: '',
      structured: { minutes: min, mainWorkout: activity },
    };
  }

  if (isHurdleCategory(category) && resolvedTemplate !== 'reps_sets') {
    const reps = normalizePosInt(fields.reps);
    const hurdleCount = normalizePosInt(fields.hurdleCount);
    const hurdleHeight = (fields.hurdleHeight ?? '').trim() || undefined;
    const hurdleSpacing = (fields.hurdleSpacing ?? '').trim() || undefined;
    const hurdleRhythm = (fields.hurdleRhythm ?? '').trim() || undefined;
    const notes = (fields.workTime ?? '').trim();
    const rawFallback = (fields.mainWorkout ?? '').trim();

    const hasStructuredHurdle =
      reps != null ||
      hurdleCount != null ||
      Boolean(hurdleHeight) ||
      Boolean(hurdleSpacing) ||
      Boolean(hurdleRhythm);

    let title = rawFallback;
    if (hasStructuredHurdle) {
      const countPart =
        reps != null && hurdleCount != null
          ? `${reps} x ${hurdleCount}H`
          : reps != null
            ? `${reps} x Hurdles`
            : hurdleCount != null
              ? `${hurdleCount}H`
              : rawFallback || 'Hurdle Rhythm';
      const heightPart = hurdleHeight ? ` @ ${hurdleHeight}` : '';
      const rhythmPart = hurdleRhythm ? ` (${hurdleRhythm})` : '';
      title = `${countPart}${heightPart}${rhythmPart}`.trim();
    }

    const details = [hurdleSpacing, notes].filter(Boolean).join(' • ');
    return {
      title,
      details,
      structured: {
        ...(reps != null ? { reps } : {}),
        ...(hurdleCount != null ? { hurdleCount } : {}),
        ...(hurdleHeight ? { hurdleHeight } : {}),
        ...(hurdleSpacing ? { hurdleSpacing } : {}),
        ...(hurdleRhythm ? { hurdleRhythm } : {}),
        ...(rawFallback && !hasStructuredHurdle ? { mainWorkout: rawFallback } : {}),
        ...(notes ? { workTime: notes } : {}),
      },
    };
  }

  if (resolvedTemplate === 'freeform') {
    const title = (fields.mainWorkout ?? '').trim();
    const notes = (fields.workTime ?? '').trim();
    return {
      title,
      details: notes,
      structured: {
        mainWorkout: title,
        ...(notes ? { workTime: notes } : {}),
      },
    };
  }

  const wu = normalizePosInt(fields.warmupMin);
  const cd = normalizePosInt(fields.cooldownMin);
  const wuPart = wu != null ? `WU: ${wu} min` : '';
  const cdPart = cd != null ? `CD: ${cd} min` : '';

  if (category === 'Fartlek') {
    const reps = normalizePosInt(fields.reps);
    const workAmount = normalizePosNum(fields.workAmount);
    const workUnit: DurationUnit = fields.workUnit === 'sec' ? 'sec' : 'min';
    const recoveryAmount = normalizePosNum(fields.recoveryAmount);
    const recoveryUnit: DurationUnit = fields.recoveryUnit === 'sec' ? 'sec' : 'min';

    const onLabel = workAmount != null ? `${workAmount} ${workUnit}` : '';
    const recLabel = recoveryAmount != null ? `${recoveryAmount} ${recoveryUnit}` : '';

    const title =
      reps != null && onLabel
        ? `${reps} x ${onLabel} Fartlek`
        : onLabel
          ? `${onLabel} Fartlek`
          : '';
    const mainSeg =
      reps != null && onLabel
        ? `${reps} x ${onLabel}${recLabel ? ` on / ${recLabel} rec` : ''}`
        : onLabel
          ? `${onLabel}${recLabel ? ` on / ${recLabel} rec` : ''}`
          : '';

    const details = [wuPart, mainSeg, cdPart].filter(Boolean).join(' • ');
    return {
      title,
      details,
      structured: {
        warmupMin: wu,
        cooldownMin: cd,
        reps,
        workAmount,
        workUnit,
        recoveryAmount,
        recoveryUnit,
      },
    };
  }

  if (category === 'Intervals') {
    const reps = normalizePosInt(fields.reps);
    const workAmount = normalizePosNum(fields.workAmount);
    const workUnit: DistanceUnit = fields.workUnit === 'mi' ? 'mi' : 'm';
    const recoveryAmount = normalizePosNum(fields.recoveryAmount);
    const recoveryUnit: RecoveryUnit =
      fields.recoveryUnit === 'sec' || fields.recoveryUnit === 'm'
        ? fields.recoveryUnit
        : 'min';

    const distLabel =
      workAmount != null
        ? workUnit === 'mi'
          ? `${workAmount} mi`
          : `${Math.round(workAmount)}m`
        : '';
    const recLabel =
      recoveryAmount != null
        ? recoveryUnit === 'm'
          ? `${Math.round(recoveryAmount)}m`
          : `${recoveryAmount} ${recoveryUnit}`
        : '';

    const title = reps != null && distLabel ? `${reps} x ${distLabel}` : distLabel;
    const mainSeg = title ? `${title}${recLabel ? ` (${recLabel} rec)` : ''}` : '';
    const details = [wuPart, mainSeg, cdPart].filter(Boolean).join(' • ');

    return {
      title,
      details,
      structured: {
        warmupMin: wu,
        cooldownMin: cd,
        reps,
        workAmount,
        workUnit,
        recoveryAmount,
        recoveryUnit,
      },
    };
  }

  if (resolvedTemplate === 'reps_sets') {
    const sets = normalizePosInt(fields.sets);
    const reps = normalizePosInt(fields.reps);
    const workAmount = normalizePosNum(fields.workAmount);
    const workUnit: DurationUnit | DistanceUnit =
      fields.workUnit === 'sec' || fields.workUnit === 'min' || fields.workUnit === 'mi'
        ? fields.workUnit
        : 'm';
    const recoveryAmount = normalizePosNum(fields.recoveryAmount);
    const recoveryUnit: RecoveryUnit =
      fields.recoveryUnit === 'sec' || fields.recoveryUnit === 'm'
        ? fields.recoveryUnit
        : 'min';
    const setRestAmount = normalizePosNum(fields.setRestAmount);
    const setRestUnit: DurationUnit = fields.setRestUnit === 'sec' ? 'sec' : 'min';
    const intensityPct =
      fields.intensityPct != null && Number.isFinite(fields.intensityPct) && fields.intensityPct > 0
        ? Math.max(50, Math.min(100, Math.round(fields.intensityPct)))
        : null;

    const amtLabel =
      workAmount != null
        ? workUnit === 'm'
          ? `${Math.round(workAmount)}m`
          : workUnit === 'sec'
            ? `${Math.round(workAmount)}s`
            : `${workAmount} ${workUnit}`
        : '';
    const countLabel =
      sets != null && sets > 1 && reps != null
        ? `${sets} x ${reps}`
        : reps != null
          ? `${reps}`
          : '';
    const intensitySuffix = intensityPct != null ? ` @ ${intensityPct}%` : '';
    const baseWork =
      countLabel && amtLabel
        ? `${countLabel} x ${amtLabel}${intensitySuffix}`
        : amtLabel
          ? `${amtLabel}${intensitySuffix}`
          : '';

    const repRecLabel =
      recoveryAmount != null
        ? recoveryUnit === 'm'
          ? `${Math.round(recoveryAmount)}m`
          : `${recoveryAmount}${recoveryUnit === 'min' ? 'm' : 's'}`
        : '';
    const setRecLabel =
      sets != null && sets > 1 && setRestAmount != null
        ? `${setRestAmount}${setRestUnit === 'min' ? 'm' : 's'} set`
        : '';
    const recSeg = [repRecLabel ? `${repRecLabel} rest` : '', setRecLabel]
      .filter(Boolean)
      .join(' / ');
    const hurdleCount = normalizePosInt(fields.hurdleCount);
    const hurdleHeight = (fields.hurdleHeight ?? '').trim() || undefined;
    const hurdleSpacing = (fields.hurdleSpacing ?? '').trim() || undefined;
    const hurdleRhythm = (fields.hurdleRhythm ?? '').trim() || undefined;
    const hurdleSeg = formatHurdleSpecSummary({
      hurdleCount,
      hurdleHeight,
      hurdleSpacing,
      hurdleRhythm,
    });
    const baseDetails = baseWork && recSeg ? `${baseWork} (${recSeg})` : baseWork;
    const details = [baseDetails, hurdleSeg].filter(Boolean).join(' • ');

    return {
      title: baseWork,
      details,
      ...(intensityPct != null ? { intensityPct } : {}),
      structured: {
        sets,
        reps,
        workAmount,
        workUnit,
        recoveryAmount,
        recoveryUnit,
        setRestAmount,
        setRestUnit,
        intensityPct,
        ...(hurdleCount != null ? { hurdleCount } : {}),
        ...(hurdleHeight ? { hurdleHeight } : {}),
        ...(hurdleSpacing ? { hurdleSpacing } : {}),
        ...(hurdleRhythm ? { hurdleRhythm } : {}),
      },
    };
  }

  if (resolvedTemplate === 'race' || category === 'Race / Meet') {
    const dist = (fields.mainWorkout ?? '').trim() || '5K';
    const title = dist === 'Invite / Meet' ? 'Invite / Meet' : `${dist} Race`;
    const details = [wuPart, dist, cdPart].filter(Boolean).join(' • ');
    return {
      title,
      details,
      structured: {
        warmupMin: wu,
        cooldownMin: cd,
        mainWorkout: dist,
      },
    };
  }

  // Tempo, Progression, PPM, or custom wu_main_cd
  const mainValue = normalizePosNum(fields.mainValue);
  const mainUnit: 'min' | 'mi' =
    fields.mainUnit === 'mi' || fields.mainUnit === 'min'
      ? fields.mainUnit
      : category === 'PPM'
        ? 'mi'
        : 'min';
  const legacyText = (fields.mainWorkout ?? '').trim();

  const label = category;

  const title =
    mainValue != null
      ? `${mainUnit === 'min' ? Math.round(mainValue) : mainValue} ${mainUnit} ${label}`
      : legacyText;
  const details = [wuPart, title, cdPart].filter(Boolean).join(' • ');

  return {
    title,
    details,
    structured: {
      warmupMin: wu,
      cooldownMin: cd,
      mainValue,
      mainUnit,
      ...(mainValue == null && legacyText ? { mainWorkout: legacyText } : {}),
    },
  };
}

export function levelMinutesFromBlue(
  blueMinutes: number | null | undefined,
  group: TrainingGroup,
  category: WorkoutCategory,
  bands: BandOrderInput = TRAINING_GROUPS
): number | null {
  if (blueMinutes == null || !Number.isFinite(blueMinutes) || blueMinutes <= 0) {
    return null;
  }
  const rounded = Math.round(blueMinutes);
  if (category !== 'Long Run' && category !== 'Easy / Base Run') {
    return rounded;
  }
  const isLongRun = category === 'Long Run';
  const cutdown = getBandCutdownMinutes(group, isLongRun, bands);
  if (cutdown <= 0) return rounded;

  const floor = isLongRun ? 25 : 15;
  return Math.max(Math.min(rounded, floor), rounded - cutdown);
}

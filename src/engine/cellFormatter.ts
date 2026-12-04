import type {
  GroupPrescription,
  StructuredCellFields,
  TrainingGroup,
  WorkoutCategory,
} from '../types/domain';
import { TRAINING_GROUPS } from './schedule';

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

export function parsePrescriptionToStructured(
  rx: GroupPrescription | undefined,
  category: WorkoutCategory
): StructuredCellFields {
  if (rx?.structured) {
    return { ...rx.structured };
  }

  const title = (rx?.title ?? '').trim();
  const details = (rx?.details ?? '').trim();

  if (category === 'Off') {
    return {};
  }

  if (category === 'Easy / Base Run' || category === 'Long Run') {
    const minMatch = title.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
    const bareMatch = !minMatch && /^\d+$/.test(title) ? [title, title] : null;
    const val = minMatch ? Math.round(Number(minMatch[1])) : bareMatch ? Number(bareMatch[1]) : null;
    return { minutes: val != null && Number.isFinite(val) ? val : null };
  }

  if (category === 'Premeet') {
    const minMatch = title.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
    return {
      minutes: minMatch ? Math.round(Number(minMatch[1])) : null,
      mainWorkout: details || (!minMatch ? title : ''),
    };
  }

  if (category === 'Recovery / XT') {
    const minMatch = title.match(/^(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)\s*(.*)$/i);
    if (minMatch) {
      return {
        minutes: Math.round(Number(minMatch[1])),
        mainWorkout: minMatch[2].trim(),
      };
    }
    return { minutes: null, mainWorkout: title };
  }

  const { warmupMin, cooldownMin } = parseWuCdFromDetails(details);
  const combined = `${title} ${details}`;

  if (category === 'Fartlek') {
    const repTimeMatch = combined.match(/(\d+)\s*[x×]\s*([0-9:]+\s*(?:sec|s|min|m)?)/i);
    const onRecMatch = details.match(/on\s*\/\s*([^•]+?)\s*(?:rec|recovery|off)?(?:\s*•|$)/i);
    const parenRec = combined.match(/\(([^)]+?)\)/);
    return {
      warmupMin,
      cooldownMin,
      reps: repTimeMatch ? Number(repTimeMatch[1]) : null,
      workTime: repTimeMatch ? repTimeMatch[2].trim() : '',
      recovery: onRecMatch
        ? onRecMatch[1].trim()
        : parenRec
          ? parenRec[1].replace(/\s*(?:rec|recovery)\s*$/i, '').trim()
          : '',
    };
  }

  if (category === 'Intervals') {
    const repDistMatch = combined.match(/(\d+)\s*[x×]\s*([0-9.]+\s*(?:m|km|k|mi)?)/i);
    const parenRec = combined.match(/\(([^)]+?)\)/);
    return {
      warmupMin,
      cooldownMin,
      reps: repDistMatch ? Number(repDistMatch[1]) : null,
      workDistance: repDistMatch ? repDistMatch[2].replace(/\s+/g, '').trim() : '',
      recovery: parenRec ? parenRec[1].replace(/\s*(?:rec|recovery)\s*$/i, '').trim() : '',
    };
  }

  // Tempo, Progression, PPM, Race / Meet
  return {
    warmupMin,
    cooldownMin,
    mainWorkout: title,
  };
}

export function formatStructuredToPrescription(
  fields: StructuredCellFields,
  category: WorkoutCategory
): GroupPrescription {
  const cleanFields: StructuredCellFields = { ...fields };

  if (category === 'Off') {
    return {
      title: 'Off / Rest',
      details: '',
      structured: {},
    };
  }

  if (category === 'Easy / Base Run') {
    const min =
      cleanFields.minutes != null && Number.isFinite(cleanFields.minutes) && cleanFields.minutes > 0
        ? Math.round(cleanFields.minutes)
        : null;
    cleanFields.minutes = min;
    return {
      title: min != null ? `${min} min Easy Run` : '',
      details: '',
      structured: { minutes: min },
    };
  }

  if (category === 'Long Run') {
    const min =
      cleanFields.minutes != null && Number.isFinite(cleanFields.minutes) && cleanFields.minutes > 0
        ? Math.round(cleanFields.minutes)
        : null;
    cleanFields.minutes = min;
    return {
      title: min != null ? `${min} min Long Run` : '',
      details: '',
      structured: { minutes: min },
    };
  }

  if (category === 'Premeet') {
    const min =
      cleanFields.minutes != null && Number.isFinite(cleanFields.minutes) && cleanFields.minutes > 0
        ? Math.round(cleanFields.minutes)
        : null;
    const note = (cleanFields.mainWorkout ?? '').trim();
    return {
      title: min != null ? `${min} min Premeet` : note,
      details: note,
      structured: { minutes: min, mainWorkout: note },
    };
  }

  if (category === 'Recovery / XT') {
    const min =
      cleanFields.minutes != null && Number.isFinite(cleanFields.minutes) && cleanFields.minutes > 0
        ? Math.round(cleanFields.minutes)
        : null;
    const activity = (cleanFields.mainWorkout ?? '').trim();
    const title =
      min != null ? `${min} min ${activity || 'Recovery / XT'}` : activity;
    return {
      title,
      details: '',
      structured: { minutes: min, mainWorkout: activity },
    };
  }

  const wu =
    cleanFields.warmupMin != null && Number.isFinite(cleanFields.warmupMin) && cleanFields.warmupMin > 0
      ? Math.round(cleanFields.warmupMin)
      : null;
  const cd =
    cleanFields.cooldownMin != null &&
    Number.isFinite(cleanFields.cooldownMin) &&
    cleanFields.cooldownMin > 0
      ? Math.round(cleanFields.cooldownMin)
      : null;

  const wuPart = wu != null ? `WU: ${wu} min` : '';
  const cdPart = cd != null ? `CD: ${cd} min` : '';

  if (category === 'Fartlek') {
    const reps =
      cleanFields.reps != null && Number.isFinite(cleanFields.reps) && cleanFields.reps > 0
        ? Math.round(cleanFields.reps)
        : null;
    const workTime = (cleanFields.workTime ?? '').trim();
    const recovery = (cleanFields.recovery ?? '').trim();

    const baseTitle =
      reps != null && workTime
        ? `${reps} x ${workTime} Fartlek`
        : workTime
          ? `${workTime} Fartlek`
          : '';
    const mainSeg =
      reps != null && workTime
        ? `${reps} x ${workTime}${recovery ? ` on / ${recovery} rec` : ''}`
        : workTime
          ? `${workTime}${recovery ? ` on / ${recovery} rec` : ''}`
          : '';

    const details = [wuPart, mainSeg, cdPart].filter(Boolean).join(' • ');
    return {
      title: baseTitle,
      details,
      structured: { warmupMin: wu, cooldownMin: cd, reps, workTime, recovery },
    };
  }

  if (category === 'Intervals') {
    const reps =
      cleanFields.reps != null && Number.isFinite(cleanFields.reps) && cleanFields.reps > 0
        ? Math.round(cleanFields.reps)
        : null;
    const workDistance = (cleanFields.workDistance ?? '').trim();
    const recovery = (cleanFields.recovery ?? '').trim();

    const baseTitle =
      reps != null && workDistance ? `${reps} x ${workDistance}` : workDistance;
    const mainSeg = baseTitle
      ? `${baseTitle}${recovery ? ` (${recovery} rec)` : ''}`
      : '';
    const details = [wuPart, mainSeg, cdPart].filter(Boolean).join(' • ');
    return {
      title: baseTitle,
      details,
      structured: { warmupMin: wu, cooldownMin: cd, reps, workDistance, recovery },
    };
  }

  // Tempo, PPM, Progression, Race / Meet
  const mainWorkout = (cleanFields.mainWorkout ?? '').trim();
  const details = [wuPart, mainWorkout, cdPart].filter(Boolean).join(' • ');
  return {
    title: mainWorkout,
    details,
    structured: { warmupMin: wu, cooldownMin: cd, mainWorkout },
  };
}

export function levelMinutesFromBlue(
  blueMinutes: number | null | undefined,
  group: TrainingGroup,
  category: WorkoutCategory
): number | null {
  if (blueMinutes == null || !Number.isFinite(blueMinutes) || blueMinutes <= 0) {
    return null;
  }
  const rounded = Math.round(blueMinutes);
  const bandIndex = TRAINING_GROUPS.indexOf(group);
  if (bandIndex <= 0) return rounded;

  if (category === 'Long Run') {
    return Math.max(25, rounded - bandIndex * 5);
  }
  if (category === 'Easy / Base Run') {
    return Math.max(15, rounded - bandIndex * 3);
  }
  return rounded;
}

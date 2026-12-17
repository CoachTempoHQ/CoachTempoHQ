import type { CoachingMode, TeamSettings } from '../types/domain';
import { sanitizeTeamSettings } from './teamSettings';

export type SettingsSubtab = 'account' | 'branding' | 'training' | 'billing' | 'admin';

export type DesktopSettingsSectionId =
  | 'identity'
  | 'seasons'
  | 'logistics'
  | 'bands'
  | 'disciplines'
  | 'workouts'
  | 'routines'
  | 'integrations'
  | 'account'
  | 'billing'
  | 'admin'
  | 'all';

export type DirtySettingsSectionKey =
  | 'identity'
  | 'logistics'
  | 'bands'
  | 'disciplines'
  | 'workouts'
  | 'routines'
  | 'integrations';

export type DirtySettingsSectionsMap = Record<DirtySettingsSectionKey, boolean>;

export function mapSubtabToDesktopSection(
  subtab: SettingsSubtab,
  canEditTeamSettings: boolean
): DesktopSettingsSectionId {
  switch (subtab) {
    case 'account':
      return 'account';
    case 'branding':
      return canEditTeamSettings ? 'identity' : 'account';
    case 'training':
      return canEditTeamSettings ? 'bands' : 'account';
    case 'billing':
      return canEditTeamSettings ? 'billing' : 'account';
    case 'admin':
      return 'admin';
  }
}

export function resolveVisibleDesktopSection(
  current: DesktopSettingsSectionId,
  opts: {
    canEditTeamSettings: boolean;
    isAdmin: boolean;
    coachingMode: CoachingMode;
    hasSeasonManager: boolean;
  }
): DesktopSettingsSectionId {
  if (!opts.canEditTeamSettings) return 'account';
  if (current === 'admin' && !opts.isAdmin) return 'identity';
  if (current === 'seasons' && !opts.hasSeasonManager) return 'identity';
  if (opts.coachingMode === 'adult' && (current === 'disciplines' || current === 'routines')) {
    return 'bands';
  }
  return current;
}

function stableEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function computeDirtySettingsSections(
  draft: TeamSettings,
  saved: TeamSettings,
  bandReassignments: Record<string, string>
): DirtySettingsSectionsMap {
  const cleanDraft = sanitizeTeamSettings(draft);
  const cleanSaved = sanitizeTeamSettings(saved);

  return {
    identity:
      cleanDraft.coachingMode !== cleanSaved.coachingMode ||
      (cleanDraft.teamLevel ?? 'high_school') !== (cleanSaved.teamLevel ?? 'high_school') ||
      cleanDraft.teamName !== cleanSaved.teamName ||
      (cleanDraft.teamShortName ?? '') !== (cleanSaved.teamShortName ?? '') ||
      cleanDraft.teamSubtitle !== cleanSaved.teamSubtitle ||
      cleanDraft.primaryColor !== cleanSaved.primaryColor ||
      cleanDraft.accentColor !== cleanSaved.accentColor ||
      cleanDraft.logoType !== cleanSaved.logoType ||
      cleanDraft.logoIcon !== cleanSaved.logoIcon ||
      (cleanDraft.logoDataUrl ?? null) !== (cleanSaved.logoDataUrl ?? null) ||
      !stableEqual(cleanDraft.allowedJoinDomains ?? [], cleanSaved.allowedJoinDomains ?? []) ||
      Boolean(cleanDraft.requireStudentEmailDomain) !==
        Boolean(cleanSaved.requireStudentEmailDomain),
    logistics:
      (cleanDraft.weatherLabel ?? '') !== (cleanSaved.weatherLabel ?? '') ||
      (cleanDraft.weatherLat ?? null) !== (cleanSaved.weatherLat ?? null) ||
      (cleanDraft.weatherLon ?? null) !== (cleanSaved.weatherLon ?? null) ||
      !stableEqual(cleanDraft.practiceLocations, cleanSaved.practiceLocations) ||
      !stableEqual(cleanDraft.practiceTimes, cleanSaved.practiceTimes),
    bands:
      (cleanDraft.defaultVolumeUnit ?? 'min') !== (cleanSaved.defaultVolumeUnit ?? 'min') ||
      !stableEqual(cleanDraft.trainingBands, cleanSaved.trainingBands) ||
      Object.keys(bandReassignments).length > 0,
    disciplines:
      !stableEqual(cleanDraft.enabledDisciplines, cleanSaved.enabledDisciplines) ||
      !stableEqual(cleanDraft.enabledEvents, cleanSaved.enabledEvents) ||
      !stableEqual(cleanDraft.meetEventDefaults, cleanSaved.meetEventDefaults),
    workouts: !stableEqual(cleanDraft.workoutTypes, cleanSaved.workoutTypes),
    routines:
      !stableEqual(cleanDraft.customRoutines, cleanSaved.customRoutines) ||
      !stableEqual(cleanDraft.hiddenRoutineIds, cleanSaved.hiddenRoutineIds),
    integrations:
      (cleanDraft.showFoundryLink !== false) !== (cleanSaved.showFoundryLink !== false) ||
      Boolean(cleanDraft.messagingEnabled) !== Boolean(cleanSaved.messagingEnabled),
  };
}

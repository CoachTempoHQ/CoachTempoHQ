import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  CalendarPlus,
  Check,
  CreditCard,
  Dumbbell,
  Edit3,
  ExternalLink,
  GripVertical,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Link2,
  ListChecks,
  LogOut,
  MapPin,
  Moon,
  Navigation,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Watch,
} from 'lucide-react';
import type {
  Athlete,
  DisciplineId,
  MeetEventDefaults,
  MeetType,
  ParentAthleteLink,
  ParentInviteSummary,
  ProgramSubscription,
  Routine,
  Season,
  TeamSettings,
  TenantWorkoutType,
  ThemeMode,
  TrainingBand,
  UserRole,
  VolumeUnit,
  WeatherLocationPreference,
  WorkoutInputTemplate,
} from '../types/domain';
import { DEFAULT_ROUTINES } from '../data/routines';
import { RoutinesManagerSection } from '../components/coach/RoutinesManagerSection';
import {
  ALL_DISCIPLINES,
  ALL_EVENT_OPTIONS,
  buildSprintHurdleSetupPatch,
  doesBandAutoCascade,
  getBandDiscipline,
  getDefaultEventsForDisciplines,
  getDefaultSubgroupsForDiscipline,
  getDefaultWorkoutTypesForDisciplines,
  getDisciplineMeta,
  getEnabledDisciplines,
  groupBandsByDiscipline,
  moveBandToDiscipline,
  needsSprintHurdleDefaults,
} from '../lib/disciplines';
import {
  DEFAULT_MEET_EVENT_DEFAULTS,
  MEET_EVENT_CATALOG,
  getDefaultEventsForMeetType,
  getMeetEventDefaultsForTeamLevel,
  resolveMeetEventDefaults,
} from '../engine/meets';
import {
  ADULT_COHORT_PRESETS,
  ALLOWED_LOGO_ICONS,
  BAND_COLOR_SWATCHES,
  BRAND_COLOR_PRESETS,
  DEFAULT_PRACTICE_LOCATIONS,
  DEFAULT_PRACTICE_TIMES,
  DEFAULT_TEAM_SETTINGS,
  TEAM_LEVEL_OPTIONS,
  deriveTeamShortName,
  generateBandId,
  getContrastTextColor,
  getEffectiveTeamLevel,
  getTeamModeLabel,
  normalizeHexColor,
  resizeLogoFileToDataUrl,
  sanitizeTeamSettings,
} from '../lib/teamSettings';
import { getBandPillProps } from '../lib/groupColors';
import {
  detectGeneralLocation,
  geocodeWeatherLocation,
  type WeatherTargetSource,
} from '../lib/weather';
import type { NotificationPermissionState } from '../lib/announcements';
import {
  DEFAULT_EASY_CUTDOWN_MIN,
  DEFAULT_LONG_CUTDOWN_MIN,
  getBandCutdownMinutes,
  getUniformBandStep,
} from '../engine/schedule';
import { PLATFORM_NAME } from '../lib/platform';
import { LATEST_RELEASE } from '../data/releases';
import { TeamLogo, renderTeamLogoGlyph } from '../components/TeamLogo';
import { SeasonManagerPanel } from '../components/coach/SeasonManagerPanel';
import { AdminProgramsPanel } from '../components/coach/AdminProgramsPanel';
import { BillingSettingsPanel } from '../components/coach/BillingSettingsPanel';
import { LegalDocModal, type LegalDocKind } from '../components/LegalDocModal';
import {
  computeDirtySettingsSections,
  mapSubtabToDesktopSection,
  resolveVisibleDesktopSection,
  type DesktopSettingsSectionId,
  type SettingsSubtab,
} from '../lib/settingsNav';
import { buildInviteUrl } from '../lib/invites';
import { parseAllowedDomainsInput } from '../lib/joinRequests';
import { isIosNative, openExternalAuthUrl } from '../lib/nativePlatform';
import {
  DEFAULT_GARMIN_STATUS,
  disconnectGarmin,
  fetchGarminStatus,
  getGarminAuthorizeUrl,
  updateGarminPreferences,
  type GarminStatus,
} from '../lib/garminClient';
import {
  createParentInviteCodeInCloud,
  linkAdditionalChildInCloud,
  revokeParentLinkInCloud,
} from '../lib/parentAccess';
import {
  DEFAULT_FOUNDRY_STATUS,
  disconnectFoundryLink,
  fetchFoundryLinkStatus,
  mintFoundryConnectUrl,
  type FoundryLinkStatus,
} from '../lib/foundryClient';

interface SettingsViewProps {
  settings: TeamSettings;
  theme: ThemeMode;
  athletes: Athlete[];
  seasons?: Season[];
  baseRoutines?: Routine[];
  canEditTeamSettings: boolean;
  isAdmin?: boolean;
  userRole?: UserRole;
  isParent?: boolean;
  parentLinks?: ParentAthleteLink[];
  parentInvites?: ParentInviteSummary[];
  onRefreshParentLinks?: () => Promise<void> | void;
  onParentLinkNotice?: (message: string) => void;
  currentUserId?: string | null;
  coachName?: string;
  subscription?: ProgramSubscription | null;
  isBillingReadOnly?: boolean;
  initialSubtab?: SettingsSubtab;
  navNonce?: number;
  onActiveAreaChange?: (area: 'settings' | 'billing' | 'admin') => void;
  onBillingUpdated?: () => Promise<void> | void;
  onBillingNotice?: (message: string) => void;
  userWeatherOverride?: WeatherLocationPreference | null;
  activeWeatherLabel?: string;
  activeWeatherSource?: WeatherTargetSource;
  notificationStatus?: NotificationPermissionState;
  onEnableNotifications?: () => void;
  demoProgramId?: string;
  onSwitchDemoProgram?: (programId: string) => void;
  liveDemoMode?: boolean;
  onEnterLiveDemo?: (
    programId: 'cathedral' | 'demo-adult-coach',
    role?: 'coach' | 'athlete'
  ) => void;
  onExitLiveDemo?: () => void;
  onPreviewTenant?: (programId: string) => Promise<void> | void;
  previewLoadingProgramId?: string | null;
  onChangeTheme: (theme: ThemeMode) => void;
  onSaveUserWeatherOverride?: (override: WeatherLocationPreference | null) => void;
  onSaveSettings: (
    nextSettings: TeamSettings,
    bandReassignments: Record<string, string>
  ) => void;
  onSaveSeason?: (
    season: Season,
    options?: { applySportDefaults?: boolean; syncMilestoneEvents?: boolean }
  ) => void;
  onOpenWhatsNew?: () => void;
  onOpenCalendarSubscribe?: (initialOnly?: 'all' | 'events') => void;
  onSignOut?: () => void;
  onDeleteAccount?: () => Promise<void>;
  isSignedIn?: boolean;
  userEmail?: string;
  garminStatus?: GarminStatus;
  onGarminStatusChange?: (next: GarminStatus) => void;
  hasPersonalAthleteProfile?: boolean;
}

export type { SettingsSubtab };

const DEFAULT_NEW_BAND_NAMES = [
  'Purple',
  'Teal',
  'Pink',
  'Indigo',
  'Lime',
  'Navy',
  'Slate',
];

function cloneSettings(s: TeamSettings): TeamSettings {
  return {
    ...s,
    trainingBands: s.trainingBands.map((b) => ({ ...b })),
    ...(s.teamLevel ? { teamLevel: s.teamLevel } : {}),
    ...(s.enabledDisciplines ? { enabledDisciplines: [...s.enabledDisciplines] } : {}),
    ...(s.enabledEvents ? { enabledEvents: [...s.enabledEvents] } : {}),
    ...(s.meetEventDefaults
      ? {
          meetEventDefaults: {
            xc: [...s.meetEventDefaults.xc],
            indoor_track: [...s.meetEventDefaults.indoor_track],
            outdoor_track: [...s.meetEventDefaults.outdoor_track],
          },
        }
      : {}),
    ...(s.workoutTypes
      ? { workoutTypes: s.workoutTypes.map((wt) => ({ ...wt, disciplines: [...wt.disciplines] })) }
      : {}),
    ...(s.customRoutines
      ? {
          customRoutines: s.customRoutines.map((r) => ({
            ...r,
            exercises: r.exercises.map((ex) => ({ ...ex })),
            ...(r.disciplines ? { disciplines: [...r.disciplines] } : {}),
          })),
        }
      : {}),
    ...(s.hiddenRoutineIds ? { hiddenRoutineIds: [...s.hiddenRoutineIds] } : {}),
    ...(s.allowedJoinDomains ? { allowedJoinDomains: [...s.allowedJoinDomains] } : {}),
  };
}

export function SettingsView({
  settings,
  theme,
  athletes,
  seasons = [],
  baseRoutines = DEFAULT_ROUTINES,
  canEditTeamSettings,
  isAdmin = false,
  userRole = 'athlete',
  isParent = false,
  parentLinks = [],
  parentInvites = [],
  onRefreshParentLinks,
  onParentLinkNotice,
  currentUserId = null,
  coachName = 'Head Coach',
  subscription = null,
  isBillingReadOnly = false,
  initialSubtab,
  navNonce = 0,
  onActiveAreaChange,
  onBillingUpdated,
  onBillingNotice,
  userWeatherOverride = null,
  activeWeatherLabel = '',
  activeWeatherSource = 'none',
  notificationStatus = 'unsupported',
  onEnableNotifications,
  demoProgramId,
  onSwitchDemoProgram,
  liveDemoMode = false,
  onEnterLiveDemo,
  onExitLiveDemo,
  onPreviewTenant,
  previewLoadingProgramId = null,
  onChangeTheme,
  onSaveUserWeatherOverride,
  onSaveSettings,
  onSaveSeason,
  onOpenWhatsNew,
  onOpenCalendarSubscribe,
  onSignOut,
  onDeleteAccount,
  isSignedIn = false,
  userEmail = '',
  garminStatus,
  onGarminStatusChange,
  hasPersonalAthleteProfile = false,
}: SettingsViewProps) {
  const [settingsTab, setSettingsTab] = useState<SettingsSubtab>(() =>
    initialSubtab ?? (canEditTeamSettings ? 'branding' : 'account')
  );
  const [desktopSection, setDesktopSection] = useState<DesktopSettingsSectionId>(() =>
    mapSubtabToDesktopSection(
      initialSubtab ?? (canEditTeamSettings ? 'branding' : 'account'),
      canEditTeamSettings
    )
  );

  useEffect(() => {
    if (initialSubtab) {
      setSettingsTab(initialSubtab);
      setDesktopSection(mapSubtabToDesktopSection(initialSubtab, canEditTeamSettings));
    }
  }, [initialSubtab, navNonce, canEditTeamSettings]);
  const [draft, setDraft] = useState<TeamSettings>(() => cloneSettings(settings));
  const [domainsInput, setDomainsInput] = useState(() =>
    (settings.allowedJoinDomains ?? []).join(', ')
  );
  const [bandReassignments, setBandReassignments] = useState<Record<string, string>>({});
  const [expandedColorBandId, setExpandedColorBandId] = useState<string | null>(null);
  const [draggingBandId, setDraggingBandId] = useState<string | null>(null);
  const [dragOverDiscipline, setDragOverDiscipline] = useState<DisciplineId | null>(null);
  const [dragOverBandTarget, setDragOverBandTarget] = useState<{
    bandId: string;
    position: 'before' | 'after';
  } | null>(null);
  const [editingCutdown, setEditingCutdown] = useState<Record<string, string>>({});
  const [editingWorkoutTypeId, setEditingWorkoutTypeId] = useState<string | null>(null);
  const [newWorkoutLabel, setNewWorkoutLabel] = useState('');
  const [newWorkoutTemplate, setNewWorkoutTemplate] =
    useState<WorkoutInputTemplate>('reps_sets');
  const [newWorkoutIntensity, setNewWorkoutIntensity] = useState('90');
  const [newWorkoutDisciplines, setNewWorkoutDisciplines] = useState<DisciplineId[]>([]);
  const [activeMeetDefaultType, setActiveMeetDefaultType] = useState<MeetType>('outdoor_track');
  const [newMeetDefaultEvent, setNewMeetDefaultEvent] = useState('');
  const buildInitialStepInputs = (
    bands: TrainingBand[]
  ): Partial<Record<DisciplineId, { easy: string; long: string }>> => {
    const out: Partial<Record<DisciplineId, { easy: string; long: string }>> = {};
    for (const d of ALL_DISCIPLINES) {
      const discBands = bands.filter((b) => getBandDiscipline(b) === d.id);
      const easyS = getUniformBandStep(discBands, false);
      const longS = getUniformBandStep(discBands, true);
      out[d.id] = {
        easy: easyS != null ? String(easyS) : '',
        long: longS != null ? String(longS) : '',
      };
    }
    return out;
  };
  const [stepInputsByDisc, setStepInputsByDisc] = useState<
    Partial<Record<DisciplineId, { easy: string; long: string }>>
  >(() => buildInitialStepInputs(settings.trainingBands));
  const [logoError, setLogoError] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [weatherQuery, setWeatherQuery] = useState('');
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [myWeatherQuery, setMyWeatherQuery] = useState('');
  const [myWeatherBusy, setMyWeatherBusy] = useState(false);
  const [myWeatherError, setMyWeatherError] = useState<string | null>(null);
  const [foundryStatus, setFoundryStatus] = useState<FoundryLinkStatus>(DEFAULT_FOUNDRY_STATUS);
  const [foundryBusy, setFoundryBusy] = useState(false);
  const [foundryError, setFoundryError] = useState<string | null>(null);
  const [localGarminStatus, setLocalGarminStatus] = useState<GarminStatus>(
    garminStatus ?? DEFAULT_GARMIN_STATUS
  );
  const [garminBusy, setGarminBusy] = useState(false);
  const [garminError, setGarminError] = useState<string | null>(null);
  const effectiveGarminStatus = garminStatus ?? localGarminStatus;
  const updateGarminStatus = (next: GarminStatus) => {
    setLocalGarminStatus(next);
    onGarminStatusChange?.(next);
  };
  const [parentBusy, setParentBusy] = useState(false);
  const [parentError, setParentError] = useState<string | null>(null);
  const [extraChildCode, setExtraChildCode] = useState('');
  const [copiedParentCode, setCopiedParentCode] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hideExternalPromos = isIosNative();

  useEffect(() => {
    if (!isSignedIn) {
      setFoundryStatus(DEFAULT_FOUNDRY_STATUS);
      return;
    }
    let cancelled = false;
    void fetchFoundryLinkStatus().then((st) => {
      if (!cancelled) setFoundryStatus(st);
    });
    void fetchGarminStatus().then((st) => {
      if (!cancelled) {
        setLocalGarminStatus(st);
        onGarminStatusChange?.(st);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  useEffect(() => {
    setDraft(cloneSettings(settings));
    setDomainsInput((settings.allowedJoinDomains ?? []).join(', '));
    setBandReassignments({});
    setExpandedColorBandId(null);
    setEditingCutdown({});
    setEditingWorkoutTypeId(null);
    setNewWorkoutDisciplines([]);
    setStepInputsByDisc(buildInitialStepInputs(settings.trainingBands));
    setLogoError(null);
    setWeatherError(null);
  }, [settings]);

  const parsedDomains = useMemo(
    () => parseAllowedDomainsInput(domainsInput),
    [domainsInput]
  );

  const dirtySections = useMemo(
    () => computeDirtySettingsSections(draft, settings, bandReassignments),
    [draft, settings, bandReassignments]
  );

  const isDirty = useMemo(() => {
    return (
      JSON.stringify(sanitizeTeamSettings(draft)) !==
        JSON.stringify(sanitizeTeamSettings(settings)) ||
      Object.keys(bandReassignments).length > 0
    );
  }, [draft, settings, bandReassignments]);

  const effectiveDesktopSection = resolveVisibleDesktopSection(desktopSection, {
    canEditTeamSettings,
    isAdmin,
    coachingMode: draft.coachingMode,
    hasSeasonManager: Boolean(onSaveSeason),
  });

  useEffect(() => {
    onActiveAreaChange?.(
      effectiveDesktopSection === 'billing'
        ? 'billing'
        : effectiveDesktopSection === 'admin'
          ? 'admin'
          : 'settings'
    );
  }, [effectiveDesktopSection, onActiveAreaChange]);

  // Compute effective athlete counts mapped through pending band reassignments
  const athleteCountsByBand = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const b of draft.trainingBands) counts[b.id] = 0;

    for (const a of athletes) {
      let target = a.trainingGroup;
      let guard = 0;
      while (bandReassignments[target] && guard < 10) {
        target = bandReassignments[target];
        guard++;
      }
      counts[target] = (counts[target] ?? 0) + 1;
    }
    return counts;
  }, [athletes, draft.trainingBands, bandReassignments]);

  const removedBandsPendingReassign = useMemo(() => {
    return Object.entries(bandReassignments)
      .map(([fromId, toId]) => {
        const origBand = settings.trainingBands.find((b) => b.id === fromId);
        const affectedCount = athletes.filter((a) => a.trainingGroup === fromId).length;
        if (affectedCount === 0) return null;
        return {
          fromId,
          fromName: origBand?.name ?? fromId,
          toId,
          affectedCount,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [bandReassignments, settings.trainingBands, athletes]);

  const handleUploadLogo = async (file: File | null) => {
    if (!file) return;
    setLogoError(null);
    setUploadingLogo(true);
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file, 160);
      setDraft((prev) => ({
        ...prev,
        logoType: 'image',
        logoDataUrl: dataUrl,
      }));
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to upload image');
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUpdateBand = (bandId: string, patch: Partial<TrainingBand>) => {
    setDraft((prev) => ({
      ...prev,
      trainingBands: prev.trainingBands.map((b) =>
        b.id === bandId ? { ...b, ...patch } : b
      ),
    }));
  };

  const handleMoveBandFlat = (index: number, delta: -1 | 1) => {
    setDraft((prev) => {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= prev.trainingBands.length) return prev;
      const copy = [...prev.trainingBands];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, item);
      const normalized = copy.map((b, idx) => {
        if (idx !== 0) return b;
        const { easyCutdownMin: _e, longCutdownMin: _l, ...rest } = b;
        return rest;
      });
      return { ...prev, trainingBands: normalized };
    });
  };

  const handleMoveBandWithinDiscipline = (bandId: string, delta: -1 | 1) => {
    setDraft((prev) => {
      const target = prev.trainingBands.find((b) => b.id === bandId);
      if (!target) return prev;
      const disc = getBandDiscipline(target);
      const discIndices: number[] = [];
      prev.trainingBands.forEach((b, idx) => {
        if (getBandDiscipline(b) === disc) discIndices.push(idx);
      });
      const globalIndex = prev.trainingBands.findIndex((b) => b.id === bandId);
      const posInDisc = discIndices.indexOf(globalIndex);
      const swapPosInDisc = posInDisc + delta;
      if (posInDisc < 0 || swapPosInDisc < 0 || swapPosInDisc >= discIndices.length) {
        return prev;
      }
      const copy = [...prev.trainingBands];
      const idxA = discIndices[posInDisc];
      const idxB = discIndices[swapPosInDisc];
      const temp = copy[idxA];
      copy[idxA] = copy[idxB];
      copy[idxB] = temp;

      const firstInDiscIdx = discIndices[0];
      const normalized = copy.map((b, idx) => {
        if (idx !== firstInDiscIdx) return b;
        const { easyCutdownMin: _e, longCutdownMin: _l, ...rest } = b;
        return rest;
      });
      return { ...prev, trainingBands: normalized };
    });
  };

  const handleApplyUniformCutdownsForDiscipline = (discId: DisciplineId) => {
    const curInputs = stepInputsByDisc[discId] ?? { easy: '', long: '' };
    const parsedEasy = curInputs.easy.trim() === '' ? DEFAULT_EASY_CUTDOWN_MIN : Number(curInputs.easy);
    const parsedLong = curInputs.long.trim() === '' ? DEFAULT_LONG_CUTDOWN_MIN : Number(curInputs.long);
    const easyStep = Number.isFinite(parsedEasy)
      ? Math.max(0, Math.min(60, Math.round(parsedEasy)))
      : DEFAULT_EASY_CUTDOWN_MIN;
    const longStep = Number.isFinite(parsedLong)
      ? Math.max(0, Math.min(90, Math.round(parsedLong)))
      : DEFAULT_LONG_CUTDOWN_MIN;

    setStepInputsByDisc((prev) => ({
      ...prev,
      [discId]: { easy: String(easyStep), long: String(longStep) },
    }));
    setEditingCutdown({});
    setDraft((prev) => {
      let cascadeIdx = 0;
      return {
        ...prev,
        trainingBands: prev.trainingBands.map((b) => {
          if (getBandDiscipline(b) !== discId || !doesBandAutoCascade(b)) return b;
          const idx = cascadeIdx;
          cascadeIdx += 1;
          if (idx === 0) {
            const { easyCutdownMin: _e, longCutdownMin: _l, ...rest } = b;
            return rest;
          }
          return {
            ...b,
            easyCutdownMin: Math.min(120, idx * easyStep),
            longCutdownMin: Math.min(120, idx * longStep),
          };
        }),
      };
    });
  };

  const handleAddBandForDiscipline = (discId: DisciplineId) => {
    setDraft((prev) => {
      const usedColors = new Set(prev.trainingBands.map((b) => b.color.toUpperCase()));
      const unusedSwatch =
        BAND_COLOR_SWATCHES.find((s) => !usedColors.has(s.hex.toUpperCase())) ??
        BAND_COLOR_SWATCHES[prev.trainingBands.length % BAND_COLOR_SWATCHES.length];

      const discBands = prev.trainingBands.filter((b) => getBandDiscipline(b) === discId);
      const existingNames = new Set(
        prev.trainingBands.map((b) => b.name.trim().toLowerCase())
      );
      const meta = getDisciplineMeta(discId);
      const suggestedName =
        prev.coachingMode === 'adult'
          ? `Cohort ${prev.trainingBands.length + 1}`
          : discId === 'distance'
            ? (DEFAULT_NEW_BAND_NAMES.find((n) => !existingNames.has(n.toLowerCase())) ??
                `Distance ${discBands.length + 1}`)
            : `${meta.shortLabel} ${discBands.length + 1}`;
      const id = generateBandId(suggestedName, prev.trainingBands);
      const autoCascade = prev.coachingMode === 'adult' ? true : discId === 'distance' || discId === 'mid_distance';

      const newBand: TrainingBand = {
        id,
        name: suggestedName,
        color: unusedSwatch.hex,
        ...(prev.coachingMode !== 'adult' ? { discipline: discId, autoCascade } : {}),
      };

      const cascadingInDisc = discBands.filter((b) => doesBandAutoCascade(b));
      const hasCustomCutdowns = cascadingInDisc.some(
        (b, idx) => idx > 0 && (b.easyCutdownMin !== undefined || b.longCutdownMin !== undefined)
      );
      if (autoCascade && hasCustomCutdowns && cascadingInDisc.length > 0) {
        const lastBand = cascadingInDisc[cascadingInDisc.length - 1];
        const curInputs = stepInputsByDisc[discId] ?? { easy: '', long: '' };
        const parsedEasyStep = Number(curInputs.easy);
        const parsedLongStep = Number(curInputs.long);
        const easyStep =
          curInputs.easy.trim() !== '' && Number.isFinite(parsedEasyStep)
            ? Math.max(0, Math.min(60, Math.round(parsedEasyStep)))
            : DEFAULT_EASY_CUTDOWN_MIN;
        const longStep =
          curInputs.long.trim() !== '' && Number.isFinite(parsedLongStep)
            ? Math.max(0, Math.min(90, Math.round(parsedLongStep)))
            : DEFAULT_LONG_CUTDOWN_MIN;
        const prevEasy = getBandCutdownMinutes(lastBand.id, false, prev.trainingBands);
        const prevLong = getBandCutdownMinutes(lastBand.id, true, prev.trainingBands);
        newBand.easyCutdownMin = Math.min(120, prevEasy + easyStep);
        newBand.longCutdownMin = Math.min(120, prevLong + longStep);
      }

      if (prev.coachingMode === 'adult') {
        return {
          ...prev,
          trainingBands: [...prev.trainingBands, newBand],
        };
      }

      let lastDiscIdx = -1;
      prev.trainingBands.forEach((b, idx) => {
        if (getBandDiscipline(b) === discId) lastDiscIdx = idx;
      });
      const nextBands = [...prev.trainingBands];
      if (lastDiscIdx >= 0) {
        nextBands.splice(lastDiscIdx + 1, 0, newBand);
      } else {
        nextBands.push(newBand);
      }
      return {
        ...prev,
        trainingBands: nextBands,
      };
    });
  };

  const handleRemoveBandById = (bandId: string) => {
    if (draft.trainingBands.length <= 1) return;
    const index = draft.trainingBands.findIndex((b) => b.id === bandId);
    if (index < 0) return;
    const removed = draft.trainingBands[index];
    const removedDisc = getBandDiscipline(removed);
    const remainingAll = draft.trainingBands.filter((b) => b.id !== removed.id);
    const remainingSameDisc = remainingAll.filter((b) => getBandDiscipline(b) === removedDisc);
    const fallback =
      remainingSameDisc[0] ?? remainingAll[Math.min(index, remainingAll.length - 1)] ?? remainingAll[0];

    setDraft((prev) => ({
      ...prev,
      trainingBands: prev.trainingBands.filter((b) => b.id !== removed.id),
    }));

    setBandReassignments((prev) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        next[k] = v === removed.id ? fallback.id : v;
      }
      if (athletes.some((a) => a.trainingGroup === removed.id)) {
        next[removed.id] = fallback.id;
      }
      return next;
    });
  };

  const handleAddDefaultsForDiscipline = (discId: DisciplineId) => {
    const presets = getDefaultSubgroupsForDiscipline(discId);
    if (presets.length === 0) {
      handleAddBandForDiscipline(discId);
      return;
    }
    setDraft((prev) => {
      const existingIds = new Set(prev.trainingBands.map((b) => b.id.toLowerCase()));
      const existingNames = new Set(prev.trainingBands.map((b) => b.name.trim().toLowerCase()));
      const toAdd = presets
        .filter(
          (p) =>
            !existingIds.has(p.id.toLowerCase()) && !existingNames.has(p.name.trim().toLowerCase())
        )
        .map((p) => ({ ...p }));
      if (toAdd.length === 0) return prev;
      let lastDiscIdx = -1;
      prev.trainingBands.forEach((b, idx) => {
        if (getBandDiscipline(b) === discId) lastDiscIdx = idx;
      });
      const nextBands = [...prev.trainingBands];
      if (lastDiscIdx >= 0) {
        nextBands.splice(lastDiscIdx + 1, 0, ...toAdd);
      } else {
        nextBands.push(...toAdd);
      }
      return { ...prev, trainingBands: nextBands };
    });
  };

  const handleChangeReassignmentTarget = (fromBandId: string, toBandId: string) => {
    setBandReassignments((prev) => ({
      ...prev,
      [fromBandId]: toBandId,
    }));
  };

  const handleLoadAdultCohortPresets = () => {
    const presetBands = ADULT_COHORT_PRESETS.map((b) => ({ ...b }));
    const presetIds = new Set(presetBands.map((b) => b.id));
    const reassignments: Record<string, string> = {};
    const fallbackId = presetBands[presetBands.length - 1]?.id ?? 'BaseFitness';

    for (const a of athletes) {
      if (!presetIds.has(a.trainingGroup)) {
        const curIdx = draft.trainingBands.findIndex((b) => b.id === a.trainingGroup);
        reassignments[a.trainingGroup] =
          presetBands[Math.min(Math.max(0, curIdx), presetBands.length - 1)]?.id ??
          fallbackId;
      }
    }

    setDraft((prev) => ({
      ...prev,
      trainingBands: presetBands,
    }));
    setBandReassignments(reassignments);
    setExpandedColorBandId(null);
  };

  const draftDisciplines = useMemo(
    () => getEnabledDisciplines(draft),
    [draft]
  );

  const draftEvents = useMemo(
    () =>
      draft.enabledEvents && draft.enabledEvents.length > 0
        ? draft.enabledEvents
        : getDefaultEventsForDisciplines(draftDisciplines),
    [draft.enabledEvents, draftDisciplines]
  );

  const draftWorkoutTypes = useMemo<TenantWorkoutType[]>(() => {
    const scope =
      draft.coachingMode === 'adult' ? (['distance'] as DisciplineId[]) : draftDisciplines;
    return draft.workoutTypes && draft.workoutTypes.length > 0
      ? draft.workoutTypes
      : getDefaultWorkoutTypesForDisciplines(scope);
  }, [draft.workoutTypes, draft.coachingMode, draftDisciplines]);

  const showMultiDisciplineControls =
    draft.coachingMode !== 'adult' &&
    (draftDisciplines.length > 1 || draftDisciplines.some((d) => d !== 'distance'));

  const handleToggleDiscipline = (discId: DisciplineId) => {
    setDraft((prev) => {
      const current = getEnabledDisciplines(prev);
      const isRemoving = current.includes(discId);
      if (isRemoving && current.length <= 1) return prev;

      const nextDiscs = isRemoving
        ? current.filter((d) => d !== discId)
        : [...current, discId];

      const curEvents =
        prev.enabledEvents && prev.enabledEvents.length > 0
          ? prev.enabledEvents
          : getDefaultEventsForDisciplines(current);
      let nextEvents = [...curEvents];
      if (!isRemoving) {
        const addedDefaults = getDefaultEventsForDisciplines([discId]);
        nextEvents = ALL_EVENT_OPTIONS.filter(
          (evt) => curEvents.includes(evt) || addedDefaults.includes(evt)
        );
      }

      const existingTypes =
        prev.workoutTypes && prev.workoutTypes.length > 0
          ? prev.workoutTypes
          : getDefaultWorkoutTypesForDisciplines(current);
      const existingById = new Map(existingTypes.map((wt) => [wt.id, wt]));

      let nextTypes: TenantWorkoutType[];
      if (!isRemoving) {
        const defaultsForNext = getDefaultWorkoutTypesForDisciplines(nextDiscs);
        nextTypes = [...existingTypes];
        for (const wt of defaultsForNext) {
          if (!existingById.has(wt.id)) {
            nextTypes.push({ ...wt, enabled: true });
          }
        }
      } else {
        nextTypes = existingTypes;
      }

      let nextBands = prev.trainingBands;
      if (!isRemoving) {
        const hasAnyForDisc = prev.trainingBands.some(
          (b) => getBandDiscipline(b) === discId
        );
        if (!hasAnyForDisc) {
          const existingIds = new Set(prev.trainingBands.map((b) => b.id.toLowerCase()));
          const seeded = getDefaultSubgroupsForDiscipline(discId).map((preset) => {
            const safeId = existingIds.has(preset.id.toLowerCase())
              ? generateBandId(preset.name, nextBands)
              : preset.id;
            existingIds.add(safeId.toLowerCase());
            return { ...preset, id: safeId };
          });
          nextBands = [...prev.trainingBands, ...seeded];
        }
      }

      return {
        ...prev,
        enabledDisciplines: nextDiscs,
        enabledEvents: nextEvents,
        workoutTypes: nextTypes,
        trainingBands: nextBands,
      };
    });
  };

  const handleToggleEventOption = (evtName: string) => {
    setDraft((prev) => {
      const discs = getEnabledDisciplines(prev);
      const cur =
        prev.enabledEvents && prev.enabledEvents.length > 0
          ? prev.enabledEvents
          : getDefaultEventsForDisciplines(discs);
      const exists = cur.includes(evtName);
      if (exists && cur.length <= 1) return prev;
      const next = exists
        ? cur.filter((e) => e !== evtName)
        : ALL_EVENT_OPTIONS.filter((e) => e === evtName || cur.includes(e));
      return { ...prev, enabledEvents: next };
    });
  };

  const resolveDraftWorkoutTypesList = (prev: TeamSettings): TenantWorkoutType[] => {
    const discs =
      prev.coachingMode === 'adult'
        ? (['distance'] as DisciplineId[])
        : getEnabledDisciplines(prev);
    return prev.workoutTypes && prev.workoutTypes.length > 0
      ? prev.workoutTypes
      : getDefaultWorkoutTypesForDisciplines(discs);
  };

  const handleToggleWorkoutType = (typeId: string) => {
    setDraft((prev) => {
      const list = resolveDraftWorkoutTypesList(prev);
      const enabledCount = list.filter((w) => w.enabled).length;
      const target = list.find((w) => w.id === typeId);
      if (target?.enabled && enabledCount <= 1) return prev;
      return {
        ...prev,
        workoutTypes: list.map((w) =>
          w.id === typeId ? { ...w, enabled: !w.enabled } : w
        ),
      };
    });
  };

  const handleUpdateWorkoutType = (
    typeId: string,
    patch: Partial<TenantWorkoutType>
  ) => {
    setDraft((prev) => {
      const list = resolveDraftWorkoutTypesList(prev);
      return {
        ...prev,
        workoutTypes: list.map((w) => (w.id === typeId ? { ...w, ...patch } : w)),
      };
    });
  };

  const handleToggleWorkoutTypeDiscipline = (typeId: string, discId: DisciplineId) => {
    setDraft((prev) => {
      const list = resolveDraftWorkoutTypesList(prev);
      return {
        ...prev,
        workoutTypes: list.map((w) => {
          if (w.id !== typeId) return w;
          const exists = w.disciplines.includes(discId);
          if (exists && w.disciplines.length <= 1) return w;
          const next = exists
            ? w.disciplines.filter((d) => d !== discId)
            : [...w.disciplines, discId];
          return { ...w, disciplines: next };
        }),
      };
    });
  };

  const handleMoveWorkoutType = (typeId: string, direction: -1 | 1) => {
    setDraft((prev) => {
      const list = [...resolveDraftWorkoutTypesList(prev)];
      const idx = list.findIndex((w) => w.id === typeId);
      const swapIdx = idx + direction;
      if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return prev;
      const [item] = list.splice(idx, 1);
      list.splice(swapIdx, 0, item);
      return { ...prev, workoutTypes: list };
    });
  };

  const handleAddCustomWorkoutType = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newWorkoutLabel.trim();
    if (!label) return;
    const scopeDiscs =
      draft.coachingMode === 'adult' ? (['distance'] as DisciplineId[]) : draftDisciplines;
    const baseList =
      draft.workoutTypes && draft.workoutTypes.length > 0
        ? draft.workoutTypes
        : getDefaultWorkoutTypesForDisciplines(scopeDiscs);
    if (baseList.some((w) => w.label.trim().toLowerCase() === label.toLowerCase())) {
      return;
    }
    const slug =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `custom-${Date.now().toString(36)}`;
    const parsedIntensity =
      newWorkoutTemplate === 'reps_sets' && newWorkoutIntensity.trim()
        ? Math.max(50, Math.min(100, Math.round(Number(newWorkoutIntensity))))
        : null;
    const assignedDiscs =
      draft.coachingMode === 'adult'
        ? (['distance'] as DisciplineId[])
        : newWorkoutDisciplines.length > 0
          ? newWorkoutDisciplines.filter((d) => draftDisciplines.includes(d))
          : draftDisciplines;
    const customItem: TenantWorkoutType = {
      id: `custom-${slug}-${Date.now().toString(36).slice(-4)}`,
      label,
      template: newWorkoutTemplate,
      enabled: true,
      disciplines: assignedDiscs.length > 0 ? assignedDiscs : [...scopeDiscs],
      ...(parsedIntensity != null && Number.isFinite(parsedIntensity)
        ? { defaultIntensityPct: parsedIntensity }
        : {}),
      isCustom: true,
    };
    setDraft((prev) => ({
      ...prev,
      workoutTypes: [...baseList, customItem],
    }));
    setNewWorkoutLabel('');
    setNewWorkoutDisciplines([]);
  };

  const handleRemoveCustomWorkoutType = (typeId: string) => {
    setDraft((prev) => {
      const list = prev.workoutTypes ?? [];
      return {
        ...prev,
        workoutTypes: list.filter((w) => !(w.id === typeId && w.isCustom)),
      };
    });
  };

  const handleResetDefaults = () => {
    if (
      isDirty &&
      !window.confirm(
        'Reset program name, brand colors, logo, and training bands back to defaults?'
      )
    ) {
      return;
    }
    const defaults = cloneSettings({
      ...DEFAULT_TEAM_SETTINGS,
      programId: settings.programId ?? DEFAULT_TEAM_SETTINGS.programId,
    });
    setDraft(defaults);

    // Remap any athlete currently assigned to a custom non-default band to Blue
    const defaultIds = new Set(defaults.trainingBands.map((b) => b.id));
    const reassignments: Record<string, string> = {};
    for (const a of athletes) {
      if (!defaultIds.has(a.trainingGroup)) {
        reassignments[a.trainingGroup] = 'Blue';
      }
    }
    setBandReassignments(reassignments);
    setExpandedColorBandId(null);
    setLogoError(null);
  };

  const handleWeatherLookup = async () => {
    const q = weatherQuery.trim();
    if (!q) return;
    setWeatherBusy(true);
    setWeatherError(null);
    try {
      const hit = await geocodeWeatherLocation(q);
      if (!hit) {
        setWeatherError('Could not find that city or ZIP code.');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        weatherLabel: hit.label,
        weatherLat: hit.lat,
        weatherLon: hit.lon,
      }));
      setWeatherQuery('');
    } finally {
      setWeatherBusy(false);
    }
  };

  const handleSave = () => {
    const clean = sanitizeTeamSettings(draft);
    onSaveSettings(clean, bandReassignments);
  };

  const previewOnPrimary = getContrastTextColor(normalizeHexColor(draft.primaryColor, '#0B1D3A'));
  const previewAccent = normalizeHexColor(draft.accentColor, '#C8A951');
  const previewPrimary = normalizeHexColor(draft.primaryColor, '#0B1D3A');
  const previewOnAccent = getContrastTextColor(previewAccent);
  const showSprintSetupCard =
    draft.coachingMode !== 'adult' && needsSprintHurdleDefaults(draft);

  const visibleTabs: { id: SettingsSubtab; label: string; icon: typeof SlidersHorizontal }[] = [
    { id: 'account', label: 'My App', icon: SlidersHorizontal },
    ...(canEditTeamSettings
      ? [
          { id: 'branding' as const, label: 'Program & Branding', icon: Palette },
          { id: 'training' as const, label: 'Training Setup', icon: Layers },
          { id: 'billing' as const, label: 'Billing & Plan', icon: CreditCard },
        ]
      : []),
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Platform Admin', icon: ShieldCheck }] : []),
  ];
  const activeSettingsTab: SettingsSubtab = visibleTabs.some((t) => t.id === settingsTab)
    ? settingsTab
    : visibleTabs[0].id;

  const sectionVisibilityClass = (
    mobileTabMatch: boolean,
    desktopId: Exclude<DesktopSettingsSectionId, 'all'>
  ): string => {
    const mobileClass = mobileTabMatch ? 'block' : 'hidden';
    const desktopClass =
      effectiveDesktopSection === 'all' || effectiveDesktopSection === desktopId
        ? 'lg:block'
        : 'lg:hidden';
    return `${mobileClass} ${desktopClass}`;
  };

  const desktopNavGroups: Array<{
    group: string;
    items: Array<{
      id: Exclude<DesktopSettingsSectionId, 'all'>;
      label: string;
      icon: typeof SlidersHorizontal;
      dirty?: boolean;
    }>;
  }> = canEditTeamSettings
    ? [
        {
          group: 'Program',
          items: [
            {
              id: 'identity',
              label: 'Identity & Branding',
              icon: Palette,
              dirty: dirtySections.identity,
            },
            ...(onSaveSeason
              ? [{ id: 'seasons' as const, label: 'Seasons & Calendar', icon: Calendar }]
              : []),
            {
              id: 'logistics',
              label: 'Weather & Practice',
              icon: MapPin,
              dirty: dirtySections.logistics,
            },
          ],
        },
        {
          group: 'Training',
          items: [
            {
              id: 'bands',
              label:
                draft.coachingMode === 'adult' ? 'Client Cohorts' : 'Disciplines & Subgroups',
              icon: Layers,
              dirty: dirtySections.bands,
            },
            ...(draft.coachingMode !== 'adult'
              ? [
                  {
                    id: 'disciplines' as const,
                    label: 'Disciplines & Meets',
                    icon: CalendarPlus,
                    dirty: dirtySections.disciplines,
                  },
                ]
              : []),
            {
              id: 'workouts',
              label: 'Workout Types',
              icon: ListChecks,
              dirty: dirtySections.workouts,
            },
            ...(draft.coachingMode !== 'adult'
              ? [
                  {
                    id: 'routines' as const,
                    label: 'Warmup & Routines',
                    icon: Activity,
                    dirty: dirtySections.routines,
                  },
                ]
              : []),
            {
              id: 'integrations',
              label: 'Integrations',
              icon: Link2,
              dirty: dirtySections.integrations,
            },
          ],
        },
        {
          group: 'Personal',
          items: [{ id: 'account', label: 'My App & Account', icon: SlidersHorizontal }],
        },
        {
          group: 'Workspace',
          items: [
            { id: 'billing', label: 'Billing & Plan', icon: CreditCard },
            ...(isAdmin
              ? [{ id: 'admin' as const, label: 'Platform Admin', icon: ShieldCheck }]
              : []),
          ],
        },
      ]
    : [];

  const garminConnectCard = (effectiveGarminStatus.configured ||
    effectiveGarminStatus.connected ||
    canEditTeamSettings ||
    isAdmin) && (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2 lg:pb-3.5 lg:border-b lg:border-[var(--border-subtle)]">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-accent)] flex items-center justify-center shrink-0">
            <Watch className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm lg:text-base font-bold">
                Garmin Connect Direct Watch Sync
              </h3>
              {isSignedIn && !effectiveGarminStatus.configured && !effectiveGarminStatus.connected && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] text-[10px] font-bold">
                  Setup Pending
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Link your Garmin Connect account via OAuth 2.0 to push individualized VDOT-paced
              workouts straight to your Garmin calendar and sync completed runs.
            </p>
          </div>
        </div>
        {effectiveGarminStatus.connected && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-[11px] font-bold">
            <Check className="w-3 h-3" />
            Connected
          </span>
        )}
      </div>

      {!isSignedIn ? (
        <p className="text-xs text-[var(--text-muted)]">
          Sign in with your TempoHQ account above to connect Garmin Connect.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[var(--text-muted)]">
            {effectiveGarminStatus.connected && effectiveGarminStatus.connectedAt
              ? `Connected ${new Date(effectiveGarminStatus.connectedAt).toLocaleDateString()}`
              : effectiveGarminStatus.connected
                ? 'Ready — open any workout’s Send to Watch modal to push to Garmin.'
                : effectiveGarminStatus.configured
                  ? 'One-click OAuth 2.0 link — disconnect anytime here.'
                  : 'Garmin Connect cloud credentials are finalizing — .FIT file export remains available on every workout.'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={garminBusy || !effectiveGarminStatus.configured}
              onClick={async () => {
                setGarminBusy(true);
                setGarminError(null);
                try {
                  const url = await getGarminAuthorizeUrl();
                  await openExternalAuthUrl(url);
                } catch (err) {
                  setGarminError(
                    err instanceof Error
                      ? err.message
                      : 'Unable to start Garmin Connect authorization.'
                  );
                } finally {
                  setGarminBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
            >
              <Link2 className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              {garminBusy
                ? 'Opening Garmin...'
                : effectiveGarminStatus.connected
                  ? 'Reconnect Garmin'
                  : 'Connect Garmin'}
              <ExternalLink className="w-3 h-3 opacity-80" />
            </button>
            {effectiveGarminStatus.connected && (
              <button
                type="button"
                disabled={garminBusy}
                onClick={async () => {
                  setGarminBusy(true);
                  setGarminError(null);
                  try {
                    const next = await disconnectGarmin();
                    updateGarminStatus(next);
                  } catch (err) {
                    setGarminError(
                      err instanceof Error
                        ? err.message
                        : 'Failed to disconnect Garmin Connect.'
                    );
                  } finally {
                    setGarminBusy(false);
                  }
                }}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[var(--rose)]"
              >
                Disconnect
              </button>
            )}
          </div>
        </div>
      )}

      {effectiveGarminStatus.connected && isSignedIn && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold">Rolling 4-Day Auto-Sync</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Automatically keeps today plus the next 3 days scheduled on your Garmin calendar (rolls forward nightly at 4:00 AM ET).
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[10px] font-bold tabular-nums text-[var(--text-secondary)]">
                {effectiveGarminStatus.pushedWorkouts.length} synced
              </span>
              <input
                type="checkbox"
                checked={effectiveGarminStatus.autoSync}
                disabled={garminBusy}
                onChange={async (e) => {
                  const nextAutoSync = e.target.checked;
                  setGarminBusy(true);
                  setGarminError(null);
                  try {
                    const next = await updateGarminPreferences({ autoSync: nextAutoSync });
                    updateGarminStatus(next);
                  } catch (err) {
                    setGarminError(
                      err instanceof Error
                        ? err.message
                        : 'Failed to update Garmin auto-sync preference.'
                    );
                  } finally {
                    setGarminBusy(false);
                  }
                }}
                className="rounded accent-[var(--brand-primary)]"
              />
              <span>{effectiveGarminStatus.autoSync ? 'On' : 'Off'}</span>
            </label>
          </div>

          {canEditTeamSettings && !hasPersonalAthleteProfile && (
            <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold">Watch Training Group (Coach Watch)</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Optional: pick a training group to mirror on your personal Garmin watch.
                </p>
              </div>
              <select
                value={effectiveGarminStatus.syncTrainingGroup ?? ''}
                disabled={garminBusy}
                onChange={async (e) => {
                  const nextGroup = e.target.value || null;
                  setGarminBusy(true);
                  setGarminError(null);
                  try {
                    const next = await updateGarminPreferences({
                      syncTrainingGroup: nextGroup,
                    });
                    updateGarminStatus(next);
                  } catch (err) {
                    setGarminError(
                      err instanceof Error
                        ? err.message
                        : 'Failed to update coach watch training group.'
                    );
                  } finally {
                    setGarminBusy(false);
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
              >
                <option value="">Manual 1-tap push only</option>
                {settings.trainingBands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {garminError && <p className="text-xs text-[var(--rose)]">{garminError}</p>}
    </section>
  );

  const foundryConnectCard = !hideExternalPromos && (settings.showFoundryLink !== false || canEditTeamSettings) && (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2 lg:pb-3.5 lg:border-b lg:border-[var(--border-subtle)]">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-accent)] flex items-center justify-center shrink-0">
            <Dumbbell className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm lg:text-base font-bold">Foundry Lift Calendar Sync</h3>
              <span className="px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-[10px] font-bold">
                50% Off TempoHQ Runners
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Send your upcoming TempoHQ runs straight to your Foundry Lift calendar with baked VDOT paces, plus unlock 50% off Foundry App Unlock &amp; Sync Pass forever.
            </p>
          </div>
        </div>
        {foundryStatus.connected && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-[11px] font-bold">
            <Check className="w-3 h-3" />
            Connected
          </span>
        )}
      </div>

      {!isSignedIn ? (
        <p className="text-xs text-[var(--text-muted)]">
          Sign in with your TempoHQ account above to connect Foundry Lift.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[var(--text-muted)]">
            {foundryStatus.connected && foundryStatus.lastSyncedAt
              ? `Last synced ${new Date(foundryStatus.lastSyncedAt).toLocaleString()}`
              : foundryStatus.connected
                ? 'Linked — Foundry automatically pulls your next 4 weeks of runs.'
                : 'One-click handoff links your account and syncs your next 4 weeks.'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={foundryBusy}
              onClick={async () => {
                setFoundryBusy(true);
                setFoundryError(null);
                const popup = window.open('about:blank', '_blank');
                try {
                  const { connectUrl } = await mintFoundryConnectUrl();
                  if (popup && !popup.closed) {
                    popup.location.href = connectUrl;
                  } else {
                    window.location.assign(connectUrl);
                  }
                } catch (err) {
                  if (popup && !popup.closed) popup.close();
                  setFoundryError(
                    err instanceof Error ? err.message : 'Unable to start Foundry connection.'
                  );
                } finally {
                  setFoundryBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
            >
              <Link2 className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              {foundryBusy
                ? 'Connecting...'
                : foundryStatus.connected
                  ? 'Open Foundry / Re-link'
                  : 'Connect to Foundry (50% Off)'}
              <ExternalLink className="w-3 h-3 opacity-80" />
            </button>
            {foundryStatus.connected && (
              <button
                type="button"
                disabled={foundryBusy}
                onClick={async () => {
                  setFoundryBusy(true);
                  setFoundryError(null);
                  try {
                    const next = await disconnectFoundryLink();
                    setFoundryStatus(next);
                  } catch (err) {
                    setFoundryError(
                      err instanceof Error ? err.message : 'Failed to disconnect Foundry.'
                    );
                  } finally {
                    setFoundryBusy(false);
                  }
                }}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[var(--rose)]"
              >
                Disconnect
              </button>
            )}
          </div>
        </div>
      )}

      {foundryError && <p className="text-xs text-[var(--rose)]">{foundryError}</p>}
    </section>
  );

  const calendarSyncCard = onOpenCalendarSubscribe ? (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <CalendarPlus className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm lg:text-base font-bold">
              Apple Calendar &amp; Google Calendar Sync
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {canEditTeamSettings ? (
                <>
                  Subscribe once to your Coach Master Calendar, a training group feed, or meets &amp; events (
                  <code className="font-mono">webcal://</code> for Apple Calendar or one-click Google
                  Calendar sync), or download <code className="font-mono">.ics</code> files.
                </>
              ) : (
                <>
                  Subscribe once to your live training schedule and meets feed (
                  <code className="font-mono">webcal://</code> for Apple Calendar or one-click Google
                  Calendar sync), or download <code className="font-mono">.ics</code> files.
                </>
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenCalendarSubscribe('all')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold hover:opacity-95 transition shrink-0"
        >
          <CalendarPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
          Subscribe to Calendar
        </button>
      </div>
    </section>
  ) : null;

  return (
    <div className={`space-y-4 lg:space-y-6 ${canEditTeamSettings && isDirty ? 'pb-16' : ''}`}>
      {/* Page Title & Action Bar */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:rounded-none lg:border-0 lg:border-b lg:bg-transparent lg:px-0 lg:pt-0 lg:pb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="lg:hidden h-9 w-9 rounded-xl flex items-center justify-center bg-[var(--brand-accent-soft)] border border-[var(--brand-accent)] shrink-0">
            <SettingsIcon className="w-5 h-5 text-[var(--brand-accent)]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base lg:text-2xl font-extrabold tracking-tight">
              {canEditTeamSettings ? 'Settings & Program Setup' : 'My App Settings'}
            </h2>
            <p className="text-xs lg:text-sm text-[var(--text-muted)]">
              {canEditTeamSettings
                ? 'Customize branding, training bands, workout formats, routines, integrations, and billing.'
                : 'Appearance, notifications, forecast location, watch sync, and account controls.'}{' '}
              <span className="font-medium lg:hidden">
                Powered by {PLATFORM_NAME} &bull; v{LATEST_RELEASE.version}
              </span>
            </p>
          </div>
        </div>

        {(canEditTeamSettings || (isSignedIn && onSignOut)) && (
          <div className="flex flex-wrap items-center gap-2">
            {canEditTeamSettings && (
              <>
                {isDirty && (
                  <span className="hidden lg:inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] text-[11px] font-bold">
                    Unsaved changes
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setDesktopSection((cur) =>
                      cur === 'all'
                        ? mapSubtabToDesktopSection(activeSettingsTab, canEditTeamSettings)
                        : 'all'
                    )
                  }
                  className="hidden lg:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  {effectiveDesktopSection === 'all' ? 'Focused View' : 'Show All Sections'}
                </button>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold transition ${
                    activeSettingsTab === 'branding' || activeSettingsTab === 'training'
                      ? ''
                      : 'hidden lg:inline-flex'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Defaults
                </button>

                <button
                  type="button"
                  onClick={handleSave}
                  disabled={!isDirty}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold shadow-xs hover:opacity-95 disabled:opacity-45 transition ${
                    activeSettingsTab === 'branding' || activeSettingsTab === 'training'
                      ? ''
                      : 'hidden lg:inline-flex'
                  }`}
                >
                  <Save className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  {isDirty ? 'Save Settings' : 'Saved'}
                </button>
              </>
            )}

            {isSignedIn && onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--rose)]/35 bg-[var(--rose-soft)] text-[var(--rose)] text-xs font-bold hover:opacity-90 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            )}
          </div>
        )}
      </div>

      {/* Mobile-Only Settings Sub-Navigation */}
      {visibleTabs.length > 1 && (
        <div className="lg:hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeSettingsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSettingsTab(tab.id);
                  setDesktopSection(mapSubtabToDesktopSection(tab.id, canEditTeamSettings));
                }}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
                  active
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--brand-accent)]' : ''}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div
        className={
          canEditTeamSettings
            ? 'lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-7 lg:items-start'
            : ''
        }
      >
        {canEditTeamSettings && (
          <aside
            aria-label="Settings sections"
            className="hidden lg:block lg:sticky lg:top-6 space-y-5"
          >
            {desktopNavGroups.map((grp) => (
              <div key={grp.group} className="space-y-1">
                <div className="px-3 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  {grp.group}
                </div>
                {grp.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = effectiveDesktopSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDesktopSection(item.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition ${
                        isActive
                          ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)] font-semibold'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.dirty && (
                        <span
                          title="Unsaved changes in this section"
                          className="h-2 w-2 rounded-full bg-[var(--amber)] shrink-0"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}

            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setDesktopSection('all')}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs transition ${
                  effectiveDesktopSection === 'all'
                    ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)] font-semibold'
                }`}
              >
                <LayoutGrid className="h-4 w-4 shrink-0" />
                <span>All Settings</span>
              </button>
            </div>
          </aside>
        )}

        <div className="space-y-4 lg:space-y-5 min-w-0">
      <section
        className={`${sectionVisibilityClass(
          activeSettingsTab === 'branding' && canEditTeamSettings,
          'identity'
        )} rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3`}
      >
        <div className="flex items-center justify-between gap-2 lg:pb-3.5 lg:border-b lg:border-[var(--border-subtle)]">
          <h3 className="text-xs lg:text-base font-bold uppercase lg:normal-case tracking-wide lg:tracking-normal text-[var(--text-muted)] lg:text-[var(--text-primary)]">
            Live Brand &amp; Band Preview
          </h3>
          {isDirty && (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)]">
              Unsaved changes
            </span>
          )}
        </div>

        <div
          className="rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 border-b-2"
          style={{
            backgroundColor: previewPrimary,
            color: previewOnPrimary,
            borderBottomColor: previewAccent,
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <TeamLogo
              settings={{
                ...draft,
                accentColor: previewAccent,
              }}
              size="md"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">
                {draft.teamName.trim() || DEFAULT_TEAM_SETTINGS.teamName}
              </p>
              <p className="text-[11px] opacity-80 truncate">
                {draft.teamSubtitle.trim() || DEFAULT_TEAM_SETTINGS.teamSubtitle}
              </p>
            </div>
          </div>

          <span
            className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full shrink-0"
            style={{
              backgroundColor: previewAccent,
              color: previewOnAccent,
            }}
          >
            {getTeamModeLabel(draft.coachingMode, draft.teamLevel)} &bull;{' '}
            {draft.trainingBands.length} {draft.coachingMode === 'adult' ? 'Cohorts' : 'Subgroups'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {draft.trainingBands.map((band) => {
            const pill = getBandPillProps(band.id, draft.trainingBands);
            const disc = getBandDiscipline(band);
            const discBands = draft.trainingBands.filter((b) => getBandDiscipline(b) === disc);
            const isDiscLeader =
              draft.coachingMode !== 'adult' &&
              discBands.length > 1 &&
              doesBandAutoCascade(band) &&
              discBands.find((b) => doesBandAutoCascade(b))?.id === band.id;
            return (
              <span
                key={band.id}
                style={pill.style}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold ${pill.className}`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: normalizeHexColor(band.color, '#2563EB') }}
                />
                <span>{band.name.trim() || band.id}</span>
                {isDiscLeader && <span className="text-[10px] opacity-75">(Leader)</span>}
              </span>
            );
          })}
        </div>
      </section>

      <div
        className={sectionVisibilityClass(activeSettingsTab === 'account', 'account')}
      >
      <div className="space-y-4">
      {((onSwitchDemoProgram && demoProgramId) || onEnterLiveDemo) && (
        <section className="rounded-2xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)] p-4 sm:p-5 lg:p-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm lg:text-base font-bold">
              {liveDemoMode
                ? 'Live Showcase Demo Workspace'
                : onSwitchDemoProgram && demoProgramId
                  ? 'Demo Coach Workspace Isolation'
                  : 'Interactive Showcase Demos'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {liveDemoMode || (onSwitchDemoProgram && demoProgramId)
                ? 'Switch between isolated 100% fictional High School and Adult Coaching workspaces (separate roster, schedules, custom paces, and branding).'
                : 'Preview High School Team mode or Adult 1-on-1 Coaching mode with rich fictional sample data without modifying your account.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onSwitchDemoProgram && demoProgramId ? (
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1 gap-1">
                <button
                  type="button"
                  onClick={() => onSwitchDemoProgram('cathedral')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    demoProgramId === 'cathedral'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Northridge HS
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchDemoProgram('demo-adult-coach')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    demoProgramId === 'demo-adult-coach'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Summit Endurance (Adult)
                </button>
              </div>
            ) : (
              onEnterLiveDemo && (
                <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => onEnterLiveDemo('cathedral', 'coach')}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--brand-primary)] text-[var(--brand-on-primary)] hover:opacity-95 transition"
                  >
                    Try High School Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterLiveDemo('demo-adult-coach', 'coach')}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--brand-accent)] transition"
                  >
                    Try Adult Coaching Demo
                  </button>
                </div>
              )
            )}
            {liveDemoMode && onExitLiveDemo && (
              <button
                type="button"
                onClick={onExitLiveDemo}
                className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-bold text-[var(--text-primary)] hover:border-[var(--brand-accent)] transition"
              >
                Exit Demo
              </button>
            )}
          </div>
        </section>
      )}

      {/* Appearance & Notifications 2-Column Desktop Pair */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Appearance (Light / Dark Mode) */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm lg:text-base font-bold">Appearance</h3>
          <p className="text-xs text-[var(--text-muted)]">
            Switch between light and dark surface mode on this device.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 gap-1">
          <button
            type="button"
            onClick={() => onChangeTheme('light')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              theme === 'light'
                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            Light
          </button>
          <button
            type="button"
            onClick={() => onChangeTheme('dark')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              theme === 'dark'
                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            Dark
          </button>
        </div>
      </section>

      {/* Announcement Alert Notifications */}
      {notificationStatus !== 'unsupported' && onEnableNotifications && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm lg:text-base font-bold">Announcement Notifications</h3>
              <p className="text-xs text-[var(--text-muted)]">
                {notificationStatus === 'granted'
                  ? 'Alerts enabled on this device for pinned coach announcements.'
                  : notificationStatus === 'denied'
                    ? 'Notifications are blocked in your browser site settings.'
                    : 'Get notified right away when your coach posts a pinned announcement.'}
              </p>
            </div>
          </div>

          {notificationStatus === 'granted' ? (
            <span className="px-2.5 py-1 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-xs font-bold shrink-0">
              Enabled
            </span>
          ) : notificationStatus === 'denied' ? (
            <span className="px-2.5 py-1 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] text-xs font-bold shrink-0">
              Blocked in Browser
            </span>
          ) : (
            <button
              type="button"
              onClick={onEnableNotifications}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold shrink-0"
            >
              <Bell className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Enable Notifications
            </button>
          )}
        </section>
      )}
      </div>

      {/* Personal Weather Location Override (available to all Athletes & Coaches) */}
      {onSaveUserWeatherOverride && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[var(--brand-accent)]" />
              <div>
                <h3 className="text-sm font-bold">My Weather Location</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Override the coach forecast if you train in another city or ZIP code.
                </p>
              </div>
            </div>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--blue-soft)] text-[var(--blue)]">
              {activeWeatherSource === 'personal'
                ? 'Personal Override'
                : activeWeatherSource === 'program'
                  ? 'Coach Default'
                  : activeWeatherSource === 'general'
                    ? 'General Location'
                    : 'Not Set'}
              {activeWeatherLabel ? ` • ${activeWeatherLabel}` : ''}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={myWeatherQuery}
              onChange={(e) => setMyWeatherQuery(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const q = myWeatherQuery.trim();
                  if (!q) return;
                  setMyWeatherBusy(true);
                  setMyWeatherError(null);
                  try {
                    const hit = await geocodeWeatherLocation(q);
                    if (!hit) {
                      setMyWeatherError('Could not find that ZIP code or city.');
                      return;
                    }
                    onSaveUserWeatherOverride(hit);
                    setMyWeatherQuery('');
                  } finally {
                    setMyWeatherBusy(false);
                  }
                }
              }}
              placeholder="Enter ZIP code or city (e.g. 80302 or Chicago, IL)..."
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
            />
            <button
              type="button"
              disabled={myWeatherBusy || !myWeatherQuery.trim()}
              onClick={async () => {
                const q = myWeatherQuery.trim();
                if (!q) return;
                setMyWeatherBusy(true);
                setMyWeatherError(null);
                try {
                  const hit = await geocodeWeatherLocation(q);
                  if (!hit) {
                    setMyWeatherError('Could not find that ZIP code or city.');
                    return;
                  }
                  onSaveUserWeatherOverride(hit);
                  setMyWeatherQuery('');
                } finally {
                  setMyWeatherBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              {myWeatherBusy ? 'Looking up...' : 'Set'}
            </button>
            <button
              type="button"
              disabled={myWeatherBusy}
              onClick={async () => {
                setMyWeatherBusy(true);
                setMyWeatherError(null);
                try {
                  const detected = await detectGeneralLocation();
                  if (!detected) {
                    setMyWeatherError('Unable to detect general location.');
                    return;
                  }
                  onSaveUserWeatherOverride(detected);
                } finally {
                  setMyWeatherBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold disabled:opacity-50"
            >
              <Navigation className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              Use General Location
            </button>
            {userWeatherOverride && (
              <button
                type="button"
                onClick={() => {
                  setMyWeatherError(null);
                  onSaveUserWeatherOverride(null);
                }}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold hover:border-[var(--brand-accent)]"
              >
                Use Coach Default
              </button>
            )}
          </div>
          {myWeatherError && <p className="text-xs text-[var(--rose)]">{myWeatherError}</p>}
        </section>
      )}

      {/* Apple & Google Calendar Live Sync (shown in Account when not already visible in Integrations on desktop) */}
      {calendarSyncCard && (!canEditTeamSettings || effectiveDesktopSection !== 'all') && (
        <div
          className={
            !canEditTeamSettings || effectiveDesktopSection === 'account' ? 'block' : 'lg:hidden'
          }
        >
          {calendarSyncCard}
        </div>
      )}

      {/* Garmin Connect Direct Watch Sync & Foundry Lift Interop */}
      {(!canEditTeamSettings || effectiveDesktopSection !== 'all') && !isParent && (
        <div
          className={`${
            !canEditTeamSettings || effectiveDesktopSection === 'account' ? 'block' : 'lg:hidden'
          } space-y-4`}
        >
          {garminConnectCard}
          {foundryConnectCard}
        </div>
      )}

      {/* Parent & Family View-Only Access (Team Mode) */}
      {settings.coachingMode !== 'adult' && isSignedIn && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
              <div>
                <h3 className="text-sm lg:text-base font-bold">Parent &amp; Family View-Only Access</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {isParent
                    ? 'View-only access linked to your student-athlete(s). Link siblings with their student invite code below.'
                    : userRole === 'athlete'
                      ? 'Invite a parent or guardian to follow your schedule, paces, messages, and RSVP to family events.'
                      : 'Linked parent/guardian view-only accounts in your program.'}
                </p>
              </div>
            </div>

            {userRole === 'athlete' && !isParent && (
              <button
                type="button"
                disabled={parentBusy}
                onClick={async () => {
                  setParentBusy(true);
                  setParentError(null);
                  try {
                    const res = await createParentInviteCodeInCloud();
                    await onRefreshParentLinks?.();
                    onParentLinkNotice?.(`Parent invite code ${res.code} created (valid 7 days).`);
                  } catch (err) {
                    setParentError(
                      err instanceof Error ? err.message : 'Unable to generate parent invite code.'
                    );
                  } finally {
                    setParentBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                {parentBusy ? 'Generating...' : 'Invite Parent / Guardian'}
              </button>
            )}
          </div>

          {parentError && (
            <p className="text-xs text-[var(--rose)] bg-[var(--rose-soft)] p-2 rounded-lg">
              {parentError}
            </p>
          )}

          {isParent && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const cleaned = extraChildCode.trim();
                if (!cleaned) return;
                setParentBusy(true);
                setParentError(null);
                try {
                  const res = await linkAdditionalChildInCloud(cleaned);
                  setExtraChildCode('');
                  await onRefreshParentLinks?.();
                  onParentLinkNotice?.(`Linked ${res.athleteName} to your parent account.`);
                } catch (err) {
                  setParentError(
                    err instanceof Error ? err.message : 'Unable to link child invite code.'
                  );
                } finally {
                  setParentBusy(false);
                }
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={extraChildCode}
                onChange={(e) => setExtraChildCode(e.target.value)}
                placeholder="Enter another child's PAR-... invite code"
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-mono"
              />
              <button
                type="submit"
                disabled={parentBusy || !extraChildCode.trim()}
                className="px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
              >
                {parentBusy ? 'Linking...' : 'Link Child'}
              </button>
            </form>
          )}

          {parentInvites.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Active Single-Use Parent Invite Codes
              </p>
              <div className="space-y-1.5">
                {parentInvites.map((inv) => {
                  const inviteUrl = buildInviteUrl(inv.code);
                  return (
                    <div
                      key={inv.code}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)] text-xs"
                    >
                      <div>
                        <span className="font-mono font-bold text-[var(--text-primary)]">
                          {inv.code}
                        </span>
                        {inv.expiresAt && (
                          <span className="ml-2 text-[11px] text-[var(--text-muted)]">
                            Expires {new Date(inv.expiresAt).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(inviteUrl);
                            setCopiedParentCode(inv.code);
                            setTimeout(() => setCopiedParentCode(null), 2000);
                          } catch {
                            onParentLinkNotice?.(`Share code: ${inv.code}`);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[11px] font-bold hover:border-[var(--brand-accent)]"
                      >
                        {copiedParentCode === inv.code ? 'Copied Link!' : 'Copy Invite Link'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {parentLinks.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {isParent
                ? 'No active student links found.'
                : userRole === 'athlete'
                  ? 'No parents linked yet. Tap Invite Parent / Guardian to generate a private 7-day link.'
                  : 'No parent view-only accounts linked to students yet.'}
            </p>
          ) : (
            <div className="space-y-1.5">
              {parentLinks.map((lnk) => (
                <div
                  key={lnk.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-[var(--text-primary)]">
                      {isParent
                        ? lnk.athleteName || lnk.athleteId
                        : lnk.parentName || lnk.parentEmail || 'Parent / Guardian'}
                    </span>
                    {!isParent && lnk.athleteName && (
                      <span className="text-[var(--text-secondary)]">
                        {' '}
                        &bull; Student: <strong>{lnk.athleteName}</strong>
                      </span>
                    )}
                    {isParent && lnk.trainingGroup && (
                      <span className="text-[var(--text-muted)]">
                        {' '}
                        &bull; {lnk.trainingGroup}
                        {lnk.gradYear ? ` '${String(lnk.gradYear).slice(-2)}` : ''}
                      </span>
                    )}
                    {lnk.parentEmail && !isParent && (
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        {lnk.parentEmail}
                      </span>
                    )}
                  </div>
                  {!isParent && (
                    <button
                      type="button"
                      disabled={parentBusy}
                      onClick={async () => {
                        setParentBusy(true);
                        setParentError(null);
                        try {
                          await revokeParentLinkInCloud(lnk.id);
                          await onRefreshParentLinks?.();
                          onParentLinkNotice?.('Parent access revoked.');
                        } catch (err) {
                          setParentError(
                            err instanceof Error ? err.message : 'Unable to revoke parent link.'
                          );
                        } finally {
                          setParentBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg border border-[var(--rose)]/35 bg-[var(--rose-soft)] text-[var(--rose)] text-[11px] font-bold hover:opacity-90"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* App Version, What's New & Account */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm lg:text-base font-bold">
              {PLATFORM_NAME} &bull; v{LATEST_RELEASE.version}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {isSignedIn && userEmail
                ? `Signed in as ${userEmail}`
                : 'Release history and account controls on this device.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenWhatsNew && (
              <button
                type="button"
                onClick={onOpenWhatsNew}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                What&apos;s New
              </button>
            )}
            {isSignedIn && onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--rose)]/35 bg-[var(--rose-soft)] text-[var(--rose)] text-xs font-bold"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            )}
            {isSignedIn && onDeleteAccount && (
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm((v) => !v);
                  setDeleteConfirmText('');
                  setDeleteError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--rose)] text-xs font-semibold text-[var(--rose)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Account
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-[var(--text-muted)]">
            <button
              type="button"
              onClick={() => setLegalDoc('privacy')}
              className="hover:text-[var(--text-primary)] underline"
            >
              Privacy Policy
            </button>
            <span>&bull;</span>
            <button
              type="button"
              onClick={() => setLegalDoc('terms')}
              className="hover:text-[var(--text-primary)] underline"
            >
              Terms of Service
            </button>
            <span>&bull;</span>
            <button
              type="button"
              onClick={() => setLegalDoc('support')}
              className="hover:text-[var(--text-primary)] underline"
            >
              Help &amp; Support
            </button>
          </div>
        </div>

        {isSignedIn && onDeleteAccount && showDeleteConfirm && (
          <div className="rounded-xl border border-[var(--rose)]/45 bg-[var(--rose-soft)]/50 p-3.5 space-y-2.5 text-xs">
            <p className="font-bold text-[var(--rose)]">Permanently Delete Your Account?</p>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              This permanently deletes your TempoHQ login account, personal feed tokens, parent
              links, and messages. This action cannot be undone.
              {canEditTeamSettings
                ? ' Deleting a Head Coach owner account also automatically cancels any active TempoHQ web subscription owned by your account.'
                : ''}
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Type <strong className="font-mono">DELETE</strong> to confirm
              </span>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full max-w-xs px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-mono uppercase"
              />
            </label>
            {deleteError && (
              <p className="text-xs text-[var(--rose)] font-semibold">{deleteError}</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={deleteBusy || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                onClick={async () => {
                  setDeleteBusy(true);
                  setDeleteError(null);
                  try {
                    await onDeleteAccount();
                  } catch (err) {
                    setDeleteError(
                      err instanceof Error ? err.message : 'Unable to delete account right now.'
                    );
                    setDeleteBusy(false);
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-[var(--rose)] text-white text-xs font-bold disabled:opacity-50"
              >
                {deleteBusy ? 'Deleting Account...' : 'Confirm Permanent Deletion'}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmText('');
                  setDeleteError(null);
                }}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
      </div>
      </div>

      {/* Brand Identity, Coaching Mode & Colors / Training Setup */}
      {canEditTeamSettings && (
      <fieldset disabled={!canEditTeamSettings} className="space-y-4 lg:space-y-5 disabled:opacity-75">
        <div
          className={`${sectionVisibilityClass(
            activeSettingsTab === 'branding',
            'identity'
          )} space-y-4`}
        >
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
          <div className="lg:pb-3.5 lg:border-b lg:border-[var(--border-subtle)]">
            <h3 className="text-sm lg:text-base font-bold uppercase lg:normal-case tracking-wide lg:tracking-normal text-[var(--text-secondary)] lg:text-[var(--text-primary)]">
              Coaching Mode
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Switches planning workflow, race distances, pace zones, and athlete labels. Existing
              workouts and tags are preserved.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setDraft((p) => ({ ...p, coachingMode: 'high_school' }))}
              className={`text-left p-3.5 rounded-xl border-2 transition space-y-1 ${
                draft.coachingMode === 'high_school'
                  ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold">Team Coaching (HS, College &amp; Club)</span>
                {draft.coachingMode === 'high_school' && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-on-primary)]">
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                5+ team training bands (editable Easy/Long step-down), Meets &amp; Relays, Postseason /
                Varsity tiers, and team practice logistics.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDraft((p) => ({ ...p, coachingMode: 'adult' }))}
              className={`text-left p-3.5 rounded-xl border-2 transition space-y-1 ${
                draft.coachingMode === 'adult'
                  ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold">Adult Runner Coaching</span>
                {draft.coachingMode === 'adult' && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-on-primary)]">
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                1-on-1 runner weekly plans + multi-runner overview, client cohorts, min/mi toggle,
                Marathon/Half-Marathon paces &amp; Goal Races.
              </p>
            </button>
          </div>

          {draft.coachingMode === 'high_school' && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    Competition Level Preset
                  </h4>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Tunes default XC distances (5K vs. 6K/8K/10K), Track events (1500m/3K/Steeple/5K/10K), and season milestone labels.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const level = getEffectiveTeamLevel(draft);
                    const defaults = getMeetEventDefaultsForTeamLevel(level);
                    const levelEvents =
                      level === 'collegiate'
                        ? ['800m', '1500m', '1 Mile', '3000m', '3000m Steeplechase', '5000m', '6K', '8K', '10K', '10000m', '4x400m', 'DMR']
                        : level === 'club'
                          ? ['800m', '1500m', '1 Mile', '3000m', '5000m', '5K', '6K', '8K', '10K', '4x400m', '4x800m']
                          : getDefaultEventsForDisciplines(getEnabledDisciplines(draft));
                    setDraft((p) => ({
                      ...p,
                      meetEventDefaults: defaults,
                      enabledEvents: levelEvents,
                    }));
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--brand-accent)]/50 bg-[var(--bg-card)] text-[11px] font-bold text-[var(--text-primary)] hover:border-[var(--brand-accent)] transition"
                >
                  Apply {TEAM_LEVEL_OPTIONS.find((o) => o.id === getEffectiveTeamLevel(draft))?.shortLabel} Event Defaults
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {TEAM_LEVEL_OPTIONS.map((opt) => {
                  const active = getEffectiveTeamLevel(draft) === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, teamLevel: opt.id }))}
                      className={`text-left p-2.5 rounded-xl border transition space-y-0.5 ${
                        active
                          ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold">{opt.label}</span>
                        {active && (
                          <span className="w-2 h-2 rounded-full bg-[var(--brand-accent)] shrink-0" />
                        )}
                      </div>
                      <p className="text-[10px] text-[var(--text-secondary)] leading-snug">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-4">
          <div className="flex items-center gap-2 lg:pb-3.5 lg:border-b lg:border-[var(--border-subtle)]">
            <Palette className="w-4 h-4 text-[var(--brand-accent)]" />
            <h3 className="text-sm lg:text-base font-bold uppercase lg:normal-case tracking-wide lg:tracking-normal text-[var(--text-secondary)] lg:text-[var(--text-primary)]">
              Team Identity &amp; Brand Colors
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Team / App Name
              </span>
              <input
                type="text"
                value={draft.teamName}
                onChange={(e) => setDraft((p) => ({ ...p, teamName: e.target.value }))}
                placeholder="e.g. Cathedral Distance Hub or Summit Endurance"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Abbreviated Name
              </span>
              <input
                type="text"
                maxLength={20}
                value={draft.teamShortName ?? ''}
                onChange={(e) => setDraft((p) => ({ ...p, teamShortName: e.target.value }))}
                placeholder="e.g. CHS or Northridge"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-medium"
              />
              <span className="block text-[11px] text-[var(--text-muted)]">
                {draft.coachingMode === 'adult'
                  ? `Calendar & compact title preview: "${deriveTeamShortName(draft.teamName, draft.teamShortName)} - Runner Name"`
                  : `Calendar & compact title preview: "${deriveTeamShortName(draft.teamName, draft.teamShortName)} Distance", "${deriveTeamShortName(draft.teamName, draft.teamShortName)} Track"`}
              </span>
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Program Subtitle
              </span>
              <input
                type="text"
                value={draft.teamSubtitle}
                onChange={(e) => setDraft((p) => ({ ...p, teamSubtitle: e.target.value }))}
                placeholder="e.g. Cross Country & Distance Track"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm"
              />
            </label>

            {draft.coachingMode !== 'adult' && (
              <div className="sm:col-span-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]/70 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[var(--text-primary)]">
                      Student Email Domain Policy
                    </h4>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Require students joining via team invite links or Request to Join to use your school email domain.
                    </p>
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Standard Student Email Domain(s)
                  </span>
                  <input
                    type="text"
                    value={domainsInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDomainsInput(val);
                      const nextParsed = parseAllowedDomainsInput(val);
                      setDraft((prev) => {
                        const hadDomains = (prev.allowedJoinDomains ?? []).length > 0;
                        const nextDomains = nextParsed.domains;
                        return {
                          ...prev,
                          allowedJoinDomains: nextDomains,
                          requireStudentEmailDomain:
                            nextDomains.length === 0
                              ? false
                              : !hadDomains
                                ? true
                                : Boolean(prev.requireStudentEmailDomain),
                        };
                      });
                    }}
                    placeholder="e.g. @gocathedral.com (separate multiple with commas)"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm"
                  />
                </label>

                {parsedDomains.domains.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {parsedDomains.domains.map((dom) => (
                      <span
                        key={dom}
                        className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-[11px] font-bold"
                      >
                        @{dom}
                      </span>
                    ))}
                  </div>
                )}

                {parsedDomains.invalidTokens.length > 0 && (
                  <p className="text-[11px] text-[var(--amber)] font-medium">
                    Include the full domain ending, like gocathedral.com (needs ending:{' '}
                    <span className="font-mono">{parsedDomains.invalidTokens.join(', ')}</span>).
                  </p>
                )}

                {parsedDomains.consumerWarnings.length > 0 && (
                  <p className="text-[11px] text-[var(--amber)] font-medium">
                    Heads up: {parsedDomains.consumerWarnings.map((d) => `@${d}`).join(', ')} is a public consumer email provider—most schools use a dedicated school domain instead.
                  </p>
                )}

                <label
                  className={`inline-flex items-center gap-2 text-xs font-semibold ${
                    parsedDomains.domains.length === 0
                      ? 'text-[var(--text-muted)] opacity-60 cursor-not-allowed'
                      : 'text-[var(--text-primary)] cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={parsedDomains.domains.length === 0}
                    checked={
                      parsedDomains.domains.length > 0 && Boolean(draft.requireStudentEmailDomain)
                    }
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        requireStudentEmailDomain: e.target.checked,
                      }))
                    }
                    className="rounded"
                  />
                  <span>Require this email domain for student accounts</span>
                </label>

                <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                  When enabled, students joining with your team invite link or Request to Join must sign in with an{' '}
                  {parsedDomains.domains.length > 0
                    ? parsedDomains.domains.map((d) => `@${d}`).join(' or ')
                    : '@school'}{' '}
                  email. Parents, coaches, and personal 1-to-1 coach invites are always exempt. Existing student accounts are unaffected.
                </p>
              </div>
            )}

            <div className="space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Primary Brand Color
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Primary brand color picker"
                  value={previewPrimary}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, primaryColor: e.target.value.toUpperCase() }))
                  }
                  className="h-10 w-12 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 cursor-pointer"
                />
                <input
                  type="text"
                  aria-label="Primary brand color hex"
                  value={draft.primaryColor}
                  onChange={(e) => setDraft((p) => ({ ...p, primaryColor: e.target.value }))}
                  className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-mono uppercase"
                />
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Accent Brand Color
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Accent brand color picker"
                  value={previewAccent}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, accentColor: e.target.value.toUpperCase() }))
                  }
                  className="h-10 w-12 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 cursor-pointer"
                />
                <input
                  type="text"
                  aria-label="Accent brand color hex"
                  value={draft.accentColor}
                  onChange={(e) => setDraft((p) => ({ ...p, accentColor: e.target.value }))}
                  className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-sm font-mono uppercase"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              Quick Presets
            </span>
            <div className="flex flex-wrap gap-1.5">
              {BRAND_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      primaryColor: preset.primaryColor,
                      accentColor: preset.accentColor,
                    }))
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold transition"
                >
                  <span
                    className="w-3 h-3 rounded-full border border-black/15"
                    style={{ backgroundColor: preset.primaryColor }}
                  />
                  <span
                    className="w-3 h-3 rounded-full border border-black/15"
                    style={{ backgroundColor: preset.accentColor }}
                  />
                  <span>{preset.name}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Team Logo Customization */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 lg:pb-3.5 lg:border-b lg:border-[var(--border-subtle)]">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[var(--brand-accent)]" />
              <h3 className="text-sm lg:text-base font-bold uppercase lg:normal-case tracking-wide lg:tracking-normal text-[var(--text-secondary)] lg:text-[var(--text-primary)]">
                Team Logo
              </h3>
            </div>

            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 gap-1">
              <button
                type="button"
                onClick={() => setDraft((p) => ({ ...p, logoType: 'icon' }))}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  draft.logoType === 'icon'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Emblem Icon
              </button>
              <button
                type="button"
                onClick={() => {
                  if (draft.logoDataUrl) {
                    setDraft((p) => ({ ...p, logoType: 'image' }));
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  draft.logoType === 'image'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Custom Image
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Built-in Emblems
              </span>
              <div className="flex flex-wrap gap-2">
                {ALLOWED_LOGO_ICONS.map((iconId) => {
                  const selected = draft.logoType === 'icon' && draft.logoIcon === iconId;
                  return (
                    <button
                      key={iconId}
                      type="button"
                      aria-label={`Select ${iconId} emblem`}
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          logoType: 'icon',
                          logoIcon: iconId,
                        }))
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                        selected
                          ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-accent)]'
                          : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
                      }`}
                    >
                      <span
                        style={
                          selected
                            ? { color: previewAccent }
                            : undefined
                        }
                      >
                        {renderTeamLogoGlyph(iconId, 'w-4 h-4')}
                      </span>
                      <span>{iconId}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Upload Custom Logo (PNG, JPG, WebP, SVG)
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={(e) => void handleUploadLogo(e.target.files?.[0] ?? null)}
                />

                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold transition"
                >
                  <Upload className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  {uploadingLogo
                    ? 'Processing...'
                    : draft.logoDataUrl
                      ? 'Replace Image'
                      : 'Upload Image'}
                </button>

                {draft.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        logoType: 'icon',
                        logoDataUrl: null,
                      }))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[var(--rose)]/35 bg-[var(--rose-soft)] text-[var(--rose)] text-xs font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Image
                  </button>
                )}
              </div>

              {logoError && (
                <p className="text-xs text-[var(--rose)] font-medium">{logoError}</p>
              )}
            </div>
          </div>
        </section>
        </div>

        {/* Disciplines, Events, Workout Types, Routines & Color Bands (Training Setup Tab) */}
        <div
          className={`${sectionVisibilityClass(
            activeSettingsTab === 'training',
            'bands'
          )} space-y-4`}
        >
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Default Run Volume Unit
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Choose whether empty Easy, Long, Tempo, and Progression cells start in Minutes or
                Miles. Coaches can still toggle individual cells anytime.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 gap-1 shrink-0">
              {(['min', 'mi'] as VolumeUnit[]).map((unitOpt) => {
                const active = (draft.defaultVolumeUnit ?? 'min') === unitOpt;
                return (
                  <button
                    key={unitOpt}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, defaultVolumeUnit: unitOpt }))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      active
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {unitOpt === 'min' ? 'Minutes (min)' : 'Miles (mi)'}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
        </div>

        <div
          className={`${sectionVisibilityClass(
            activeSettingsTab === 'training',
            'integrations'
          )} space-y-4`}
        >
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm lg:text-base font-bold">
                Team &amp; Group Messaging (FERPA &amp; SafeSport Mode)
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Enable Team Channels, Training Group channels, and monitored Coaching Staff messages. Head Coach oversees all messages, athlete-to-athlete DMs are always disabled, and linked parents always have read-only visibility on High School threads.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={Boolean(draft.messagingEnabled)}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, messagingEnabled: e.target.checked }))
                }
                className="rounded"
              />
              <span>{draft.messagingEnabled ? 'Messaging Enabled' : 'Messaging Off'}</span>
            </label>
          </div>
        </section>

        {!hideExternalPromos && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm lg:text-base font-bold">
                Foundry Lift Athlete Sync Link
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Allow athletes on your roster to see the one-click &ldquo;Connect to Foundry (50% Off)&rdquo; calendar sync button in their Settings and Watch Export modal.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={draft.showFoundryLink !== false}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, showFoundryLink: e.target.checked }))
                }
                className="rounded"
              />
              <span>{draft.showFoundryLink !== false ? 'Visible to Athletes' : 'Hidden from Athletes'}</span>
            </label>
          </div>
        </section>
        )}

        {calendarSyncCard && <div className="hidden lg:block">{calendarSyncCard}</div>}

        <div className="hidden lg:block">{garminConnectCard}</div>

        <div className="hidden lg:block">{foundryConnectCard}</div>
        </div>

        {draft.coachingMode !== 'adult' && (
          <div
            className={`${sectionVisibilityClass(
              activeSettingsTab === 'training',
              'disciplines'
            )} space-y-4`}
          >
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  Coached Disciplines &amp; Race Events
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Check every event group coached in this workspace. Enabling Sprints, Hurdles, or
                  Mid-Distance unlocks multi-template workouts, % of PR targets, and coach
                  discipline scoping while keeping your branding identical.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ALL_DISCIPLINES.map((disc) => {
                  const checked = draftDisciplines.includes(disc.id);
                  return (
                    <label
                      key={disc.id}
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                        checked
                          ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)]/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleDiscipline(disc.id)}
                        className="mt-0.5 rounded"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)]">{disc.label}</p>
                        <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                          {disc.description}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  Enabled Meet &amp; Race Distances ({draftEvents.length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_EVENT_OPTIONS.map((evt) => {
                    const active = draftEvents.includes(evt);
                    return (
                      <button
                        key={evt}
                        type="button"
                        onClick={() => handleToggleEventOption(evt)}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                          active
                            ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                            : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
                        }`}
                      >
                        {evt}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {(() => {
              const resolvedMeetDefaults: MeetEventDefaults = resolveMeetEventDefaults(draft);
              const activeDefaultsList = getDefaultEventsForMeetType(
                activeMeetDefaultType,
                resolvedMeetDefaults
              );
              const catalogEvents = Array.from(
                new Set([
                  ...MEET_EVENT_CATALOG[activeMeetDefaultType],
                  ...activeDefaultsList,
                ])
              );
              const setMeetDefaultList = (nextList: string[]) => {
                setDraft((prev) => {
                  const base = resolveMeetEventDefaults(prev);
                  return {
                    ...prev,
                    meetEventDefaults: {
                      ...base,
                      [activeMeetDefaultType]: nextList,
                    },
                  };
                });
              };
              const toggleMeetDefaultEvent = (evtName: string) => {
                if (activeDefaultsList.includes(evtName)) {
                  setMeetDefaultList(activeDefaultsList.filter((e) => e !== evtName));
                } else {
                  setMeetDefaultList([...activeDefaultsList, evtName]);
                }
              };
              const addCustomMeetDefaultEvent = () => {
                const clean = newMeetDefaultEvent.trim();
                if (!clean) return;
                if (!activeDefaultsList.includes(clean)) {
                  setMeetDefaultList([...activeDefaultsList, clean]);
                }
                setNewMeetDefaultEvent('');
              };
              const meetTabs: { id: MeetType; label: string }[] = [
                { id: 'outdoor_track', label: 'Outdoor Track (IHSAA)' },
                { id: 'indoor_track', label: 'Indoor Track (HSR)' },
                { id: 'xc', label: 'XC Meet' },
              ];

              return (
                <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)] flex items-center gap-1.5">
                        <CalendarPlus className="w-4 h-4 text-[var(--brand-accent)]" />
                        Meet Type Default Events (Indiana Standards)
                      </h3>
                      <p className="text-xs text-[var(--text-muted)]">
                        Customize the default events pre-filled when coaches create an Outdoor Track,
                        Indoor Track, or XC Meet. Coaches can still add/remove events per meet.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setMeetDefaultList([...DEFAULT_MEET_EVENT_DEFAULTS[activeMeetDefaultType]])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset to Indiana Defaults
                    </button>
                  </div>

                  <div className="inline-flex flex-wrap rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1 gap-1">
                    {meetTabs.map((tab) => {
                      const count = getDefaultEventsForMeetType(
                        tab.id,
                        resolvedMeetDefaults
                      ).length;
                      const active = activeMeetDefaultType === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveMeetDefaultType(tab.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                            active
                              ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {tab.label} ({count})
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-2">
                    <span className="block text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                      Click to toggle default events ({activeDefaultsList.length} selected)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {catalogEvents.map((evt) => {
                        const active = activeDefaultsList.includes(evt);
                        return (
                          <button
                            key={evt}
                            type="button"
                            onClick={() => toggleMeetDefaultEvent(evt)}
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                              active
                                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--brand-accent)]'
                            }`}
                          >
                            {evt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={newMeetDefaultEvent}
                      onChange={(e) => setNewMeetDefaultEvent(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomMeetDefaultEvent();
                        }
                      }}
                      placeholder={
                        activeMeetDefaultType === 'xc'
                          ? 'Add custom XC race (e.g. Freshman/Soph)...'
                          : 'Add custom event (e.g. SMR, Triple Jump)...'
                      }
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                    />
                    <button
                      type="button"
                      onClick={addCustomMeetDefaultEvent}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" /> Add Event
                    </button>
                  </div>
                </section>
              );
            })()}

            {showSprintSetupCard && (
              <section className="rounded-2xl border-2 border-[var(--brand-accent)]/60 bg-[var(--gold-soft)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-primary)] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    Recommended Sprint &amp; Hurdle Setup Ready
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Add Sprint/Hurdle color bands (non-cascading), sprint events, workout types (Sets/Reps/% PR), and built-in warmups in one click.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      ...buildSprintHurdleSetupPatch(prev, draftDisciplines),
                    }))
                  }
                  className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Apply Sprint/Hurdle Defaults
                </button>
              </section>
            )}
          </div>
        )}

        {draft.coachingMode !== 'adult' && (
          <div
            className={`${sectionVisibilityClass(
              activeSettingsTab === 'training',
              'routines'
            )} space-y-4`}
          >
            <RoutinesManagerSection
              baseRoutines={baseRoutines}
              customRoutines={draft.customRoutines ?? []}
              hiddenRoutineIds={draft.hiddenRoutineIds ?? []}
              enabledDisciplines={draftDisciplines}
              onChange={(patch) =>
                setDraft((prev) => ({
                  ...prev,
                  ...('customRoutines' in patch ? { customRoutines: patch.customRoutines } : {}),
                  ...('hiddenRoutineIds' in patch
                    ? { hiddenRoutineIds: patch.hiddenRoutineIds }
                    : {}),
                }))
              }
            />
          </div>
        )}

        <div
          className={`${sectionVisibilityClass(
            activeSettingsTab === 'training',
            'workouts'
          )} space-y-4`}
        >
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    Workout Types ({draftWorkoutTypes.filter((w) => w.enabled).length} active)
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Check, edit, reorder, or add workout types that appear in Weekly Planner
                    dropdowns.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => {
                      const existing = resolveDraftWorkoutTypesList(prev);
                      const existingIds = new Set(existing.map((w) => w.id));
                      const scope =
                        prev.coachingMode === 'adult'
                          ? (['distance'] as DisciplineId[])
                          : draftDisciplines;
                      const missingDefaults = getDefaultWorkoutTypesForDisciplines(scope).filter(
                        (wt) => !existingIds.has(wt.id)
                      );
                      return {
                        ...prev,
                        workoutTypes: [...existing, ...missingDefaults],
                      };
                    })
                  }
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold"
                >
                  {draft.coachingMode === 'adult'
                    ? 'Restore Default Run Types'
                    : 'Sync Defaults for Disciplines'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {draftWorkoutTypes.map((wt, idx) => {
                  const templateBadge: Record<WorkoutInputTemplate, string> = {
                    duration: 'Time / Miles',
                    wu_main_cd: 'WU + Main + CD',
                    reps_sets: 'Sets / Reps / %',
                    freeform: 'Freeform / Drill Notes',
                    recovery: 'Recovery / XT',
                    race: 'Meet / Race',
                    off: 'Off',
                  };
                  const isEditingWt = editingWorkoutTypeId === wt.id;
                  return (
                    <div
                      key={wt.id}
                      className={`rounded-xl border text-xs transition ${
                        isEditingWt ? 'sm:col-span-2 lg:col-span-3 p-3 space-y-2.5' : 'px-3 py-2'
                      } ${
                        wt.enabled
                          ? 'border-[var(--border-subtle)] bg-[var(--bg-input)]'
                          : 'border-[var(--border-subtle)]/60 bg-[var(--bg-surface)]/40 opacity-75'
                      } ${isEditingWt ? 'border-[var(--brand-accent)]' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={wt.enabled}
                            onChange={() => handleToggleWorkoutType(wt.id)}
                            aria-label={`Activate ${wt.label} workout type`}
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-[var(--text-primary)] truncate">
                              {wt.label}
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)] truncate">
                              {templateBadge[wt.template]}
                              {wt.defaultIntensityPct != null ? ` • ${wt.defaultIntensityPct}%` : ''}
                              {showMultiDisciplineControls &&
                                ` • ${wt.disciplines
                                  .map(
                                    (d) =>
                                      ALL_DISCIPLINES.find((m) => m.id === d)?.shortLabel ?? d
                                  )
                                  .join('/')}`}
                            </p>
                          </div>
                        </label>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingWorkoutTypeId((cur) => (cur === wt.id ? null : wt.id))
                            }
                            aria-label={isEditingWt ? `Finish editing ${wt.label}` : `Edit ${wt.label}`}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition ${
                              isEditingWt
                                ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--brand-accent)]'
                            }`}
                          >
                            {isEditingWt ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Done</span>
                              </>
                            ) : (
                              <>
                                <Edit3 className="w-3 h-3 text-[var(--brand-accent)]" />
                                <span>Edit</span>
                              </>
                            )}
                          </button>

                          {wt.isCustom && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomWorkoutType(wt.id)}
                              aria-label={`Delete custom workout ${wt.label}`}
                              className="p-1 rounded text-[var(--rose)] hover:bg-[var(--rose-soft)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditingWt && (
                        <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                            <label className="block space-y-1 sm:col-span-2">
                              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                Workout Name
                              </span>
                              <input
                                type="text"
                                value={wt.label}
                                onChange={(e) =>
                                  handleUpdateWorkoutType(wt.id, { label: e.target.value })
                                }
                                onBlur={(e) => {
                                  const cleaned = e.target.value.trim();
                                  if (cleaned && cleaned !== wt.label) {
                                    handleUpdateWorkoutType(wt.id, { label: cleaned });
                                  }
                                }}
                                aria-label={`Edit name for ${wt.label}`}
                                className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                              />
                            </label>

                            <label className="block space-y-1">
                              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                Planner Input Format
                              </span>
                              <select
                                value={wt.template}
                                onChange={(e) => {
                                  const nextTpl = e.target.value as WorkoutInputTemplate;
                                  handleUpdateWorkoutType(wt.id, {
                                    template: nextTpl,
                                    ...(nextTpl !== 'reps_sets'
                                      ? { defaultIntensityPct: undefined }
                                      : {}),
                                  });
                                }}
                                aria-label={`Edit format for ${wt.label}`}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                              >
                                <option value="duration">Time / Miles</option>
                                <option value="wu_main_cd">WU + Main + CD</option>
                                <option value="reps_sets">Sets / Reps / Dist + % Effort</option>
                                <option value="freeform">Freeform / Drill Notes</option>
                                <option value="recovery">Recovery / XT</option>
                                <option value="race">Meet / Race</option>
                                <option value="off">Off</option>
                              </select>
                            </label>

                            {wt.template === 'reps_sets' ? (
                              <label className="block space-y-1">
                                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                  Default % Effort
                                </span>
                                <input
                                  type="number"
                                  min={50}
                                  max={100}
                                  placeholder="e.g. 90"
                                  value={wt.defaultIntensityPct ?? ''}
                                  onChange={(e) => {
                                    const raw = e.target.value.trim();
                                    if (!raw) {
                                      handleUpdateWorkoutType(wt.id, {
                                        defaultIntensityPct: undefined,
                                      });
                                    } else {
                                      const n = Math.round(Number(raw));
                                      if (Number.isFinite(n)) {
                                        handleUpdateWorkoutType(wt.id, {
                                          defaultIntensityPct: Math.max(50, Math.min(100, n)),
                                        });
                                      }
                                    }
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs tabular-nums"
                                />
                              </label>
                            ) : (
                              <div className="flex items-center gap-1 sm:justify-end">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveWorkoutType(wt.id, -1)}
                                  title="Move up in dropdown"
                                  aria-label={`Move ${wt.label} up`}
                                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] disabled:opacity-35"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === draftWorkoutTypes.length - 1}
                                  onClick={() => handleMoveWorkoutType(wt.id, 1)}
                                  title="Move down in dropdown"
                                  aria-label={`Move ${wt.label} down`}
                                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] disabled:opacity-35"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {showMultiDisciplineControls ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                  Disciplines:
                                </span>
                                {ALL_DISCIPLINES.filter((d) =>
                                  draftDisciplines.includes(d.id)
                                ).map((d) => {
                                  const selected = wt.disciplines.includes(d.id);
                                  return (
                                    <button
                                      key={d.id}
                                      type="button"
                                      onClick={() =>
                                        handleToggleWorkoutTypeDiscipline(wt.id, d.id)
                                      }
                                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition ${
                                        selected
                                          ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                                          : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                                      }`}
                                    >
                                      {d.shortLabel}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <span />
                            )}

                            {wt.template === 'reps_sets' && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveWorkoutType(wt.id, -1)}
                                  title="Move up in dropdown"
                                  aria-label={`Move ${wt.label} up`}
                                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] disabled:opacity-35"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === draftWorkoutTypes.length - 1}
                                  onClick={() => handleMoveWorkoutType(wt.id, 1)}
                                  title="Move down in dropdown"
                                  aria-label={`Move ${wt.label} down`}
                                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] disabled:opacity-35"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add Custom Workout Type */}
              <div className="rounded-xl border border-dashed border-[var(--brand-accent)]/50 bg-[var(--bg-surface)]/50 p-3 space-y-2">
                <p className="text-xs font-bold text-[var(--text-primary)]">Add Custom Workout Type</p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Workout Name
                    </span>
                    <input
                      type="text"
                      value={newWorkoutLabel}
                      onChange={(e) => setNewWorkoutLabel(e.target.value)}
                      placeholder={
                        draft.coachingMode === 'adult'
                          ? 'e.g. Marathon Pace, Hills, Shakeout, Track Speed...'
                          : 'e.g. Wicket Runs, Curve Work, Split 200s...'
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Planner Input Format
                    </span>
                    <select
                      value={newWorkoutTemplate}
                      onChange={(e) =>
                        setNewWorkoutTemplate(e.target.value as WorkoutInputTemplate)
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-semibold"
                    >
                      <option value="reps_sets">Sets / Reps / Dist + % Effort</option>
                      <option value="freeform">Freeform / Drill Notes</option>
                      <option value="duration">Minutes / Miles Run</option>
                      <option value="wu_main_cd">WU + Main Block + CD</option>
                    </select>
                  </label>
                  <div className="flex items-end gap-2">
                    {newWorkoutTemplate === 'reps_sets' && (
                      <label className="block space-y-1 w-20">
                        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          Default %
                        </span>
                        <input
                          type="number"
                          min={50}
                          max={100}
                          value={newWorkoutIntensity}
                          onChange={(e) => setNewWorkoutIntensity(e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs text-center tabular-nums"
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={handleAddCustomWorkoutType}
                      disabled={!newWorkoutLabel.trim()}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-45"
                    >
                      <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                      Add
                    </button>
                  </div>
                </div>
                {showMultiDisciplineControls && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Disciplines (blank = All enabled):
                    </span>
                    {ALL_DISCIPLINES.filter((d) => draftDisciplines.includes(d.id)).map((d) => {
                      const active = newWorkoutDisciplines.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() =>
                            setNewWorkoutDisciplines((prev) =>
                              prev.includes(d.id)
                                ? prev.filter((x) => x !== d.id)
                                : [...prev, d.id]
                            )
                          }
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition ${
                            active
                              ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-[var(--brand-primary)]'
                              : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                          }`}
                        >
                          {d.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
        </div>

        {/* Training Subgroups by Discipline / Client Cohorts Manager */}
        <section
          className={`${sectionVisibilityClass(
            activeSettingsTab === 'training',
            'bands'
          )} rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[var(--brand-accent)]" />
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                  {draft.coachingMode === 'adult'
                    ? `Client Cohorts / Tags (${draft.trainingBands.length})`
                    : `Discipline Subgroups & Color Bands (${draft.trainingBands.length})`}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {draft.coachingMode === 'adult'
                    ? 'Color-coded tags used to organize, filter, and slice adult runners (workouts are programmed 1-on-1).'
                    : 'Color bands are nested under Distance by default. Drag and drop any subgroup handle to reorder or nest it under another discipline.'}
                </p>
              </div>
            </div>

            {draft.coachingMode === 'adult' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadAdultCohortPresets}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-xs font-semibold"
                >
                  Load Adult Cohort Presets
                </button>
                <button
                  type="button"
                  onClick={() => handleAddBandForDiscipline('distance')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold hover:opacity-95 transition"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  Add Cohort
                </button>
              </div>
            )}
          </div>

          {(() => {
            const clearDragState = () => {
              setDraggingBandId(null);
              setDragOverDiscipline(null);
              setDragOverBandTarget(null);
            };

            const handleDropBandOnDiscipline = (
              draggedId: string,
              targetDiscipline: DisciplineId,
              targetBandId?: string | null,
              position: 'before' | 'after' = 'before'
            ) => {
              if (!draggedId) return;
              setDraft((prev) => ({
                ...prev,
                trainingBands: moveBandToDiscipline(
                  prev.trainingBands,
                  draggedId,
                  targetDiscipline,
                  targetBandId,
                  position
                ),
              }));
              clearDragState();
            };

            const renderSubgroupRow = (
              band: TrainingBand,
              opts: {
                indexInList: number;
                totalInList: number;
                disciplineId?: DisciplineId;
                nested?: boolean;
                cascadeLeaderId: string | null;
                showDisciplineControls: boolean;
                disciplineScopeBands: TrainingBand[];
                onMove: (delta: -1 | 1) => void;
              }
            ) => {
              const pill = getBandPillProps(band.id, draft.trainingBands);
              const normalizedColor = normalizeHexColor(band.color, '#2563EB');
              const athleteCount = athleteCountsByBand[band.id] ?? 0;
              const isExpanded = expandedColorBandId === band.id;
              const isCascading = doesBandAutoCascade(band);
              const isLeader = opts.cascadeLeaderId === band.id;
              const isDragged = draggingBandId === band.id;
              const dropPos =
                dragOverBandTarget?.bandId === band.id ? dragOverBandTarget.position : null;
              const isDraggable = Boolean(opts.disciplineId);
              const easyCutdownVal = getBandCutdownMinutes(
                band.id,
                false,
                opts.disciplineScopeBands
              );
              const longCutdownVal = getBandCutdownMinutes(
                band.id,
                true,
                opts.disciplineScopeBands
              );
              const easyKey = `${band.id}:easy`;
              const longKey = `${band.id}:long`;
              const easyInputValue =
                editingCutdown[easyKey] !== undefined
                  ? editingCutdown[easyKey]
                  : String(easyCutdownVal);
              const longInputValue =
                editingCutdown[longKey] !== undefined
                  ? editingCutdown[longKey]
                  : String(longCutdownVal);

              return (
                <div
                  key={band.id}
                  draggable={isDraggable}
                  onDragStart={(e) => {
                    if (!isDraggable) return;
                    const tag = (e.target as HTMLElement | null)?.tagName;
                    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
                      e.preventDefault();
                      return;
                    }
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', band.id);
                    setDraggingBandId(band.id);
                  }}
                  onDragEnd={clearDragState}
                  onDragOver={(e) => {
                    if (!isDraggable || !opts.disciplineId || !draggingBandId || draggingBandId === band.id) {
                      return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pos: 'before' | 'after' =
                      e.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
                    setDragOverDiscipline(opts.disciplineId);
                    setDragOverBandTarget({ bandId: band.id, position: pos });
                  }}
                  onDrop={(e) => {
                    if (!isDraggable || !opts.disciplineId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const draggedId =
                      draggingBandId || e.dataTransfer.getData('text/plain');
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pos: 'before' | 'after' =
                      e.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
                    handleDropBandOnDiscipline(draggedId, opts.disciplineId, band.id, pos);
                  }}
                  className={`relative rounded-xl border bg-[var(--bg-input)] p-3 space-y-2.5 transition ${
                    opts.nested
                      ? "before:content-[''] before:hidden sm:before:block before:absolute before:-left-4 before:top-1/2 before:w-3 before:h-px before:bg-[var(--border-subtle)]"
                      : ''
                  } ${
                    isDragged
                      ? 'opacity-45 border-dashed border-[var(--brand-accent)]'
                      : dropPos === 'before'
                        ? 'border-[var(--border-subtle)] border-t-2 border-t-[var(--brand-accent)]'
                        : dropPos === 'after'
                          ? 'border-[var(--border-subtle)] border-b-2 border-b-[var(--brand-accent)]'
                          : 'border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2.5 lg:grid lg:grid-cols-[auto_auto_minmax(150px,1fr)_auto_auto_auto] lg:items-center lg:gap-3">
                    {/* Drag Handle & Reorder Up/Down */}
                    <div className="flex items-center gap-1 shrink-0">
                      {isDraggable && (
                        <span
                          title="Drag to reorder or nest under another discipline"
                          aria-label={`Drag ${band.name || band.id}`}
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-grab active:cursor-grabbing"
                        >
                          <GripVertical className="w-4 h-4" />
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={opts.indexInList === 0}
                        aria-label={`Move ${band.name || band.id} up`}
                        onClick={() => opts.onMove(-1)}
                        className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] disabled:opacity-35"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={opts.indexInList === opts.totalInList - 1}
                        aria-label={`Move ${band.name || band.id} down`}
                        onClick={() => opts.onMove(1)}
                        className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] disabled:opacity-35"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Color Picker & Quick Swatch Toggle */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="color"
                        aria-label={`${band.name || band.id} color picker`}
                        value={normalizedColor}
                        onChange={(e) =>
                          handleUpdateBand(band.id, { color: e.target.value.toUpperCase() })
                        }
                        className="h-9 w-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-0.5 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedColorBandId((cur) => (cur === band.id ? null : band.id))
                        }
                        className="px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-mono uppercase hover:border-[var(--brand-accent)]"
                      >
                        {normalizedColor}
                      </button>
                    </div>

                    {/* Editable Subgroup Name */}
                    <input
                      type="text"
                      aria-label={`${band.name || band.id} subgroup name`}
                      value={band.name}
                      onChange={(e) => handleUpdateBand(band.id, { name: e.target.value })}
                      placeholder="Subgroup name"
                      className="flex-1 min-w-[130px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm font-bold"
                    />

                    {/* Live Preview Pill */}
                    <span
                      style={pill.style}
                      className={`px-2.5 py-0.5 rounded-full border text-xs font-extrabold shrink-0 lg:ml-auto ${pill.className}`}
                    >
                      {band.name.trim() || band.id}
                    </span>

                    {/* Cut-Down & Discipline Controls */}
                    <div className="flex flex-wrap items-center gap-2">
                      {draft.coachingMode !== 'adult' && (
                        <>
                          {opts.showDisciplineControls && (
                            <select
                              aria-label={`${band.name || band.id} discipline`}
                              value={getBandDiscipline(band)}
                              onChange={(e) => {
                                const nextDisc = e.target.value as DisciplineId;
                                handleUpdateBand(band.id, {
                                  discipline: nextDisc,
                                  autoCascade:
                                    nextDisc === 'distance' || nextDisc === 'mid_distance',
                                });
                              }}
                              className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold"
                            >
                              {ALL_DISCIPLINES.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.shortLabel}
                                </option>
                              ))}
                            </select>
                          )}

                          <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isCascading}
                              onChange={(e) =>
                                handleUpdateBand(band.id, { autoCascade: e.target.checked })
                              }
                            />
                            <span>Step-down</span>
                          </label>

                          {!isCascading ? (
                            <span className="text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap">
                              Independent
                            </span>
                          ) : isLeader ? (
                            <span className="text-[11px] font-semibold text-[var(--text-muted)] whitespace-nowrap">
                              Leader (0m)
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <label className="inline-flex items-center gap-0.5 text-[var(--text-secondary)] font-semibold">
                                <span>Easy &minus;</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={90}
                                  step={1}
                                  aria-label={`${band.name || band.id} easy run cut-down minutes`}
                                  value={easyInputValue}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setEditingCutdown((prev) => ({ ...prev, [easyKey]: raw }));
                                    if (raw.trim() === '') return;
                                    const parsed = Number(raw);
                                    if (Number.isFinite(parsed)) {
                                      handleUpdateBand(band.id, {
                                        easyCutdownMin: Math.max(
                                          0,
                                          Math.min(120, Math.round(parsed))
                                        ),
                                      });
                                    }
                                  }}
                                  onBlur={() =>
                                    setEditingCutdown((prev) => {
                                      const { [easyKey]: _removed, ...rest } = prev;
                                      return rest;
                                    })
                                  }
                                  className="w-12 px-1 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] text-center text-xs font-bold tabular-nums"
                                />
                                <span>m</span>
                              </label>
                              <label className="inline-flex items-center gap-0.5 text-[var(--text-secondary)] font-semibold">
                                <span>Long &minus;</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={120}
                                  step={1}
                                  aria-label={`${band.name || band.id} long run cut-down minutes`}
                                  value={longInputValue}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setEditingCutdown((prev) => ({ ...prev, [longKey]: raw }));
                                    if (raw.trim() === '') return;
                                    const parsed = Number(raw);
                                    if (Number.isFinite(parsed)) {
                                      handleUpdateBand(band.id, {
                                        longCutdownMin: Math.max(
                                          0,
                                          Math.min(120, Math.round(parsed))
                                        ),
                                      });
                                    }
                                  }}
                                  onBlur={() =>
                                    setEditingCutdown((prev) => {
                                      const { [longKey]: _removed, ...rest } = prev;
                                      return rest;
                                    })
                                  }
                                  className="w-12 px-1 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] text-center text-xs font-bold tabular-nums"
                                />
                                <span>m</span>
                              </label>
                            </div>
                          )}
                        </>
                      )}

                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                        &bull; {athleteCount} {athleteCount === 1 ? 'athlete' : 'athletes'}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={draft.trainingBands.length <= 1}
                      aria-label={`Remove ${band.name || band.id} band`}
                      onClick={() => handleRemoveBandById(band.id)}
                      title={
                        draft.trainingBands.length <= 1
                          ? 'At least one training subgroup is required'
                          : `Remove ${band.name || band.id}`
                      }
                      className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--rose)] hover:bg-[var(--rose-soft)] disabled:opacity-35 shrink-0 ml-auto lg:ml-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[var(--border-subtle)]">
                      <span className="text-[11px] font-semibold text-[var(--text-muted)] mr-1">
                        Swatches:
                      </span>
                      {BAND_COLOR_SWATCHES.map((swatch) => (
                        <button
                          key={swatch.hex}
                          type="button"
                          title={swatch.name}
                          aria-label={`Set ${band.name || band.id} color to ${swatch.name}`}
                          onClick={() => handleUpdateBand(band.id, { color: swatch.hex })}
                          className={`h-6 w-6 rounded-full border transition ${
                            normalizedColor === swatch.hex.toUpperCase()
                              ? 'ring-2 ring-offset-1 ring-[var(--brand-accent)] border-white'
                              : 'border-black/20 hover:scale-110'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            };

            if (draft.coachingMode === 'adult') {
              return (
                <div className="space-y-2.5">
                  {draft.trainingBands.map((band, index) =>
                    renderSubgroupRow(band, {
                      indexInList: index,
                      totalInList: draft.trainingBands.length,
                      cascadeLeaderId: draft.trainingBands[0]?.id ?? null,
                      showDisciplineControls: false,
                      disciplineScopeBands: draft.trainingBands,
                      onMove: (delta) => handleMoveBandFlat(index, delta),
                    })
                  )}
                </div>
              );
            }

            const grouped = groupBandsByDiscipline(draft.trainingBands, draftDisciplines);
            return (
              <div className="space-y-4">
                {grouped.map(({ discipline, bands: discBands, isEnabled }) => {
                  const cascadingDiscBands = discBands.filter((b) => doesBandAutoCascade(b));
                  const cascadeLeaderId = cascadingDiscBands[0]?.id ?? null;
                  const stepInputs = stepInputsByDisc[discipline.id] ?? { easy: '', long: '' };
                  const defaultPresets = getDefaultSubgroupsForDiscipline(discipline.id);
                  const existingIdSet = new Set(
                    draft.trainingBands.map((b) => b.id.toLowerCase())
                  );
                  const existingNameSet = new Set(
                    draft.trainingBands.map((b) => b.name.trim().toLowerCase())
                  );
                  const hasMissingPresets = defaultPresets.some(
                    (p) =>
                      !existingIdSet.has(p.id.toLowerCase()) &&
                      !existingNameSet.has(p.name.trim().toLowerCase())
                  );

                  const isDropDisciplineActive =
                    draggingBandId !== null && dragOverDiscipline === discipline.id;

                  return (
                    <div
                      key={discipline.id}
                      onDragOver={(e) => {
                        if (!draggingBandId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDragOverDiscipline(discipline.id);
                        setDragOverBandTarget(null);
                      }}
                      onDragLeave={(e) => {
                        if (
                          !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                          dragOverDiscipline === discipline.id
                        ) {
                          setDragOverDiscipline(null);
                          setDragOverBandTarget(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const draggedId =
                          draggingBandId || e.dataTransfer.getData('text/plain');
                        handleDropBandOnDiscipline(draggedId, discipline.id);
                      }}
                      className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                        isDropDisciplineActive
                          ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]/35'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/45'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-primary)]">
                            {discipline.label}
                          </h4>
                          <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[10px] font-bold text-[var(--text-muted)] tabular-nums">
                            {discBands.length} {discBands.length === 1 ? 'subgroup' : 'subgroups'}
                          </span>
                          {!isEnabled && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] text-[10px] font-bold">
                              Discipline disabled (reassign or enable above)
                            </span>
                          )}
                          {isDropDisciplineActive && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-accent)] text-[10px] font-bold">
                              Drop to nest under {discipline.label}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {hasMissingPresets && (
                            <button
                              type="button"
                              onClick={() => handleAddDefaultsForDiscipline(discipline.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--brand-accent)] text-[11px] font-semibold"
                            >
                              + Load {discipline.shortLabel} Defaults
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleAddBandForDiscipline(discipline.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold hover:opacity-95 transition"
                          >
                            <Plus className="w-3 h-3 text-[var(--brand-accent)]" />
                            Add {discipline.shortLabel} Subgroup
                          </button>
                        </div>
                      </div>

                      <div
                        className={`ml-3 sm:ml-5 pl-3 sm:pl-4 border-l-2 space-y-2.5 transition-colors ${
                          isDropDisciplineActive
                            ? 'border-[var(--brand-accent)]'
                            : 'border-[var(--border-subtle)]'
                        }`}
                      >
                        {cascadingDiscBands.length > 1 && (
                          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)]/75 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="text-[11px] text-[var(--text-secondary)]">
                              <span className="font-bold text-[var(--text-primary)]">
                                Quick step ({discipline.shortLabel})
                              </span>{' '}
                              <span className="text-[var(--text-muted)]">
                                (uniform cut-downs down {discipline.shortLabel} step-down subgroups)
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <label className="inline-flex items-center gap-1 font-semibold text-[var(--text-secondary)]">
                                <span>Easy &minus;</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={60}
                                  step={1}
                                  aria-label={`${discipline.shortLabel} easy run step per band minutes`}
                                  placeholder={String(DEFAULT_EASY_CUTDOWN_MIN)}
                                  value={stepInputs.easy}
                                  onChange={(e) =>
                                    setStepInputsByDisc((prev) => ({
                                      ...prev,
                                      [discipline.id]: {
                                        easy: e.target.value,
                                        long: prev[discipline.id]?.long ?? '',
                                      },
                                    }))
                                  }
                                  className="w-14 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center font-bold tabular-nums"
                                />
                                <span>m</span>
                              </label>
                              <label className="inline-flex items-center gap-1 font-semibold text-[var(--text-secondary)]">
                                <span>Long &minus;</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={90}
                                  step={1}
                                  aria-label={`${discipline.shortLabel} long run step per band minutes`}
                                  placeholder={String(DEFAULT_LONG_CUTDOWN_MIN)}
                                  value={stepInputs.long}
                                  onChange={(e) =>
                                    setStepInputsByDisc((prev) => ({
                                      ...prev,
                                      [discipline.id]: {
                                        easy: prev[discipline.id]?.easy ?? '',
                                        long: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-14 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-center font-bold tabular-nums"
                                />
                                <span>m</span>
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  handleApplyUniformCutdownsForDiscipline(discipline.id)
                                }
                                className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-bold text-[var(--text-primary)] transition"
                              >
                                Apply Evenly
                              </button>
                            </div>
                          </div>
                        )}

                        {discBands.length === 0 ? (
                          <div
                            className={`rounded-xl border border-dashed px-3.5 py-3 text-xs italic transition-colors ${
                              isDropDisciplineActive
                                ? 'border-[var(--brand-accent)] bg-[var(--gold-soft)]/40 text-[var(--text-primary)] font-semibold not-italic'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-card)]/40 text-[var(--text-muted)]'
                            }`}
                          >
                            {isDropDisciplineActive ? (
                              <span>Drop subgroup here to nest under {discipline.label}</span>
                            ) : (
                              <span>
                                No subgroups nested under {discipline.label} yet. Drag a subgroup
                                here or click{' '}
                                <span className="font-semibold text-[var(--text-secondary)] not-italic">
                                  Add {discipline.shortLabel} Subgroup
                                </span>{' '}
                                above.
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {discBands.map((band, index) =>
                              renderSubgroupRow(band, {
                                indexInList: index,
                                totalInList: discBands.length,
                                disciplineId: discipline.id,
                                nested: true,
                                cascadeLeaderId,
                                showDisciplineControls:
                                  draftDisciplines.length > 1 || !isEnabled,
                                disciplineScopeBands: discBands,
                                onMove: (delta) =>
                                  handleMoveBandWithinDiscipline(band.id, delta),
                              })
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {removedBandsPendingReassign.length > 0 && (
            <div className="rounded-xl border border-[var(--amber)]/40 bg-[var(--amber-soft)] p-3 space-y-2">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Reassign Athletes From Removed Bands (applied on Save):
              </p>
              <div className="space-y-1.5">
                {removedBandsPendingReassign.map((item) => (
                  <div
                    key={item.fromId}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium">
                      Move <strong>{item.affectedCount}</strong>{' '}
                      {item.affectedCount === 1 ? 'athlete' : 'athletes'} from{' '}
                      <strong>{item.fromName}</strong> to:
                    </span>
                    <select
                      aria-label={`Reassign athletes from ${item.fromName}`}
                      value={item.toId}
                      onChange={(e) =>
                        handleChangeReassignmentTarget(item.fromId, e.target.value)
                      }
                      className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs font-bold"
                    >
                      {draft.trainingBands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name.trim() || b.id}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Local Weather & Practice Location Presets (Branding Tab) */}
        <section
          className={`${sectionVisibilityClass(
            activeSettingsTab === 'branding',
            'logistics'
          )} rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 lg:p-6 space-y-4 shadow-xs`}
        >
          <div className="flex items-center gap-2 lg:pb-3.5 lg:border-b lg:border-[var(--border-subtle)]">
            <MapPin className="w-5 h-5 text-[var(--brand-accent)]" />
            <div>
              <h2 className="text-sm lg:text-base font-bold uppercase lg:normal-case tracking-wide lg:tracking-normal">
                Local Forecast &amp; Practice Defaults
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Customize the city forecast shown on Schedule cards and your program’s practice presets.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">
              Forecast City or ZIP
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={weatherQuery}
                onChange={(e) => setWeatherQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleWeatherLookup();
                  }
                }}
                placeholder="Search city or ZIP (e.g. Boulder, CO or 46220)..."
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
              />
              <button
                type="button"
                disabled={weatherBusy || !weatherQuery.trim()}
                onClick={() => void handleWeatherLookup()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                {weatherBusy ? 'Looking up...' : 'Set Location'}
              </button>
              {draft.weatherLat != null && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      weatherLabel: '',
                      weatherLat: null,
                      weatherLon: null,
                    }))
                  }
                  className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-semibold"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Current forecast location:{' '}
              <strong>
                {draft.weatherLabel && draft.weatherLat != null
                  ? `${draft.weatherLabel} (${draft.weatherLat.toFixed(2)}, ${draft.weatherLon?.toFixed(2)})`
                  : 'None set (weather badge hidden)'}
              </strong>
            </p>
            {weatherError && <p className="text-xs text-[var(--rose)]">{weatherError}</p>}
          </div>

          {draft.coachingMode === 'high_school' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-subtle)]">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Practice Locations (comma-separated)
                </label>
                <textarea
                  rows={2}
                  value={(draft.practiceLocations ?? DEFAULT_PRACTICE_LOCATIONS).join(', ')}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      practiceLocations: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Practice Time Presets (comma-separated)
                </label>
                <textarea
                  rows={2}
                  value={(draft.practiceTimes ?? DEFAULT_PRACTICE_TIMES).join(', ')}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      practiceTimes: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs"
                />
              </div>
            </div>
          )}
        </section>
      </fieldset>
      )}

      {canEditTeamSettings && onSaveSeason && (
        <div className={sectionVisibilityClass(activeSettingsTab === 'branding', 'seasons')}>
          <SeasonManagerPanel
            seasons={seasons}
            coachingMode={draft.coachingMode}
            teamLevel={draft.teamLevel}
            onSaveSeason={onSaveSeason}
          />
        </div>
      )}

      {canEditTeamSettings && (
        <div className={sectionVisibilityClass(activeSettingsTab === 'billing', 'billing')}>
          <BillingSettingsPanel
            programId={settings.programId ?? 'cathedral'}
            programName={settings.teamName}
            coachingMode={settings.coachingMode}
            coachName={coachName}
            activeAthleteCount={athletes.filter((a) => a.isActive).length}
            subscription={subscription}
            isBillingReadOnly={isBillingReadOnly}
            canManageBilling={canEditTeamSettings}
            onBillingUpdated={onBillingUpdated}
            onNotice={onBillingNotice}
          />
        </div>
      )}

      {isAdmin && (
        <div className={sectionVisibilityClass(activeSettingsTab === 'admin', 'admin')}>
          <AdminProgramsPanel
            currentProgramId={settings.programId ?? null}
            currentUserId={currentUserId}
            onPreviewTenant={onPreviewTenant}
            previewLoadingProgramId={previewLoadingProgramId}
          />
        </div>
      )}
        </div>
      </div>

      {canEditTeamSettings && isDirty && (
        <div className="fixed bottom-[68px] lg:bottom-5 inset-x-0 lg:left-64 z-20 px-4 pointer-events-none">
          <div className="max-w-3xl mx-auto pointer-events-auto rounded-2xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-2 border-[var(--brand-accent)] px-4 py-2.5 shadow-xl flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold">Unsaved team settings</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(cloneSettings(settings));
                  setBandReassignments({});
                }}
                className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-extrabold"
              >
                <Save className="w-3.5 h-3.5" />
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
      {legalDoc && <LegalDocModal doc={legalDoc} onClose={() => setLegalDoc(null)} />}
    </div>
  );
}

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Ban,
  Calendar,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Cloud,
  CreditCard,
  Eye,
  Flag,
  Gauge,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Trophy,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { DEMO_PROGRAM_SETTINGS, buildDemoDataset } from './data/demoSeed';
import { LATEST_RELEASE } from './data/releases';
import { ALL_BUILT_IN_ROUTINES } from './data/routines';
import { resolveAdultWorkoutPrescription } from './engine/adultPlanner';
import {
  buildSeasonMilestoneEvents,
  buildSportDefaultTeamSettingsPatch,
  computeNextGoalRaceCountdown,
  estimatePrescribedMinutesAndMiles,
  resolveGroupPrescription,
} from './engine/schedule';
import { getBandDisplayName } from './lib/groupColors';
import {
  estimatePrescribedSprintMeters,
  extractAthleteSprintPrs,
} from './engine/sprintPaces';
import {
  applyAthletePaceOverrides,
  getVdotEntry,
  resolveAthleteVdot,
  sanitizeAthletePaceOverrides,
} from './engine/vdot';
import {
  canViewWorkoutDate,
  isProgramReadOnly,
  isRosterAtLimit,
  verifyCoachCheckoutSession,
} from './lib/billing';
import { applyServiceWorkerUpdate } from './lib/pwa';
import {
  captureInviteCodeFromWindow,
  clearPendingInviteCode,
} from './lib/invites';
import {
  clearLocalCacheAndQueue,
  loadCachedBundle,
  loadDemoIdentity,
  loadSeenReleaseVersion,
  loadSyncQueue,
  loadTeamSettings,
  loadTheme,
  loadUserWeatherOverride,
  saveCachedBundle,
  saveDemoIdentity,
  saveSeenReleaseVersion,
  saveSyncQueue,
  saveTeamSettings,
  saveTheme,
  saveUserWeatherOverride,
} from './lib/storage';
import {
  DEFAULT_TEAM_SETTINGS,
  applyPlatformBrandingToDom,
  applyTeamBrandingToDom,
  sanitizeTeamSettings,
} from './lib/teamSettings';
import {
  filterAthletesByDisciplines,
  filterBandsByDisciplines,
  getActiveWorkoutTypes,
  getAthleteDisciplines,
  getCoachDisciplines,
  getDefaultEventsForDisciplines,
  getDisciplineMeta,
  getEnabledDisciplines,
  mergeScopedWorkoutSave,
} from './lib/disciplines';
import { PLATFORM_NAME } from './lib/platform';
import {
  buildAllowedRoutineNameSet,
  buildRenamedRoutineMap,
  getEffectiveRoutines,
  reconcilePlanTemplateRoutines,
  reconcileWorkoutRoutines,
} from './lib/practiceFlow';
import {
  canParentRsvpForEvent,
  listParentLinksInCloud,
} from './lib/parentAccess';
import {
  countUnreadThreads,
  fetchMessagingBundle,
  isHeadCoachOrOwner,
  mapMessageRow,
  markThreadReadInCloud,
} from './lib/messaging';
import { getSupabaseClient, signOutSupabaseSession } from './lib/supabase';
import { isSupabaseConfigured } from './lib/supabaseConfig';
import {
  DEFAULT_GARMIN_STATUS,
  exchangeGarminCode,
  fetchGarminStatus,
  fetchRecentGarminRuns,
  getBrowserTimeZone,
  isGarminOAuthState,
  syncGarminWindowBatch,
  type GarminActivitySummary,
  type GarminStatus,
} from './lib/garminClient';
import { planTempoGarminWindowSync } from './lib/garminAutoSync';
import { closeExternalAuthBrowser } from './lib/nativePlatform';
import {
  approveRosterJoinRequestInCloud,
  deleteMyAccountInCloud,
  demoteCoachToAthleteInCloud,
  enqueueSyncOp,
  flushSyncQueue,
  formatSyncError,
  promoteAthleteToCoachInCloud,
  pullCloudDataset,
  rejectRosterJoinRequestInCloud,
  type SyncStatus,
} from './lib/sync';
import { pickDefaultBandForJoinRequest } from './lib/joinRequests';
import { fetchAdminProgramDataset } from './lib/admin';
import { getNotificationPermissionStatus,
  getVisiblePinnedAnnouncements,
  notifyForAnnouncement,
  requestNotificationPermission,
  type NotificationPermissionState,
} from './lib/announcements';
import {
  fetchApproxIpLocation,
  fetchProgramWeather,
  loadCachedWeather,
  resolveWeatherTarget,
} from './lib/weather';
import type {
  AnnouncementPriority,
  AnnouncementRead,
  AnyTrainingGroup,
  AppDataset,
  Athlete,
  Coach,
  CoachingMode,
  DisciplineId,
  EventRsvp,
  MessageRead,
  MessageThread,
  ParentAthleteLink,
  ParentInviteSummary,
  PlanTemplate,
  RaceResult,
  RosterJoinRequest,
  Routine,
  Season,
  TeamAnnouncement,
  TeamEvent,
  TeamInviteCode,
  TeamMessage,
  TeamSettings,
  ThemeMode,
  UserProfile,
  VdotPreferenceMode,
  WeatherForecastDay,
  WeatherLocationPreference,
  Workout,
  WorkoutLog,
} from './types/domain';
import { AuthView } from './components/AuthView';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { CoachViewAsBar, sortAthletesForViewAs } from './components/CoachViewAsBar';
import { RoutineDrawer } from './components/RoutineDrawer';
import { TeamLogo } from './components/TeamLogo';
import { WhatsNewModal } from './components/WhatsNewModal';
import { WorkoutLogModal } from './components/WorkoutLogModal';
import type { CoachSubtab } from './views/CoachView';
import type { SettingsSubtab } from './views/SettingsView';
import { EventsView } from './views/EventsView';
import { LogView } from './views/LogView';
import { PacesView } from './views/PacesView';
import { ProgressView } from './views/ProgressView';
import { ScheduleView } from './views/ScheduleView';

const CoachView = lazy(() =>
  import('./views/CoachView').then((m) => ({ default: m.CoachView }))
);
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const MessagesView = lazy(() =>
  import('./views/MessagesView').then((m) => ({ default: m.MessagesView }))
);
const WatchExportModal = lazy(() =>
  import('./components/WatchExportModal').then((m) => ({ default: m.WatchExportModal }))
);
const EventModal = lazy(() =>
  import('./components/EventModal').then((m) => ({ default: m.EventModal }))
);
const CalendarSubscribeModal = lazy(() =>
  import('./components/CalendarSubscribeModal').then((m) => ({
    default: m.CalendarSubscribeModal,
  }))
);

type TabId =
  | 'schedule'
  | 'paces'
  | 'progress'
  | 'meets'
  | 'log'
  | 'messages'
  | 'coach'
  | 'settings';

function normalizeAthleteForState(a: Athlete): Athlete {
  const validVdot =
    a.manualVdot != null && Number.isFinite(a.manualVdot)
      ? (() => {
          const rounded = Math.round(a.manualVdot);
          return rounded >= 30 && rounded <= 85 ? rounded : null;
        })()
      : null;
  const validGrad =
    a.gradYear != null && Number.isFinite(a.gradYear) ? Math.round(a.gradYear) : null;
  return {
    ...a,
    manualVdot: validVdot,
    gradYear: validGrad,
    ...(a.customPaceOverrides !== undefined
      ? { customPaceOverrides: sanitizeAthletePaceOverrides(a.customPaceOverrides) }
      : {}),
  };
}

function getTodayIsoIndianapolis(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Indiana/Indianapolis',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export default function App() {
  const initialCache = useMemo(() => loadCachedBundle(), []);
  const initialDemo = useMemo(() => loadDemoIdentity(), []);

  const [dataset, setDataset] = useState<AppDataset>(() => {
    const cached = initialCache?.dataset;
    if (!cached) return buildDemoDataset();
    if (!isSupabaseConfigured) {
      const hasAdultDemo = (cached.athletes ?? []).some(
        (a) => a.programId === 'demo-adult-coach'
      );
      if (!hasAdultDemo) return buildDemoDataset();
    }
    return {
      ...cached,
      planTemplates: cached.planTemplates ?? [],
      inviteCodes: cached.inviteCodes ?? [],
      announcements: cached.announcements ?? [],
      announcementReads: cached.announcementReads ?? [],
      events: (cached.events ?? []).map((e) => ({
        ...e,
        relayRosters: e.relayRosters ?? {},
      })),
    };
  });
  const [userProfile, setUserProfile] = useState<UserProfile | null>(
    () => initialCache?.userProfile ?? null
  );
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isSupabaseConfigured);
  const [profileLoaded, setProfileLoaded] = useState<boolean>(!isSupabaseConfigured);
  const [signingOut, setSigningOut] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [demoRole, setDemoRole] = useState<'athlete' | 'coach'>(initialDemo.role);
  const [demoAthleteId, setDemoAthleteId] = useState<string>(initialDemo.athleteId);
  const [demoProgramId, setDemoProgramId] = useState<string>(
    () => initialDemo.programId || 'cathedral'
  );
  const [hasEnteredDemo, setHasEnteredDemo] = useState<boolean>(false);
  const [liveDemoMode, setLiveDemoMode] = useState<boolean>(false);
  const [adminPreviewTarget, setAdminPreviewTarget] = useState<{
    programId: string;
    teamName: string;
    coachingMode: CoachingMode;
  } | null>(null);
  const [adminPreviewLoadingId, setAdminPreviewLoadingId] = useState<string | null>(null);
  const liveDemoModeRef = useRef<boolean>(false);
  const sandboxModeRef = useRef<boolean>(false);
  const realSnapshotRef = useRef<{
    dataset: AppDataset;
    userProfile: UserProfile | null;
    teamSettings: TeamSettings;
    activeTab: TabId;
    vdotMode: VdotPreferenceMode;
    customVdot: number | null;
  } | null>(null);
  const isSandboxedSession = liveDemoMode || Boolean(adminPreviewTarget);
  const isCloudSession = isSupabaseConfigured && !isSandboxedSession;

  const initialProgramId = isSupabaseConfigured
    ? (initialCache?.userProfile?.programId ?? 'cathedral')
    : (initialDemo.programId || 'cathedral');

  const initialIsCoach = isSupabaseConfigured
    ? initialCache?.userProfile?.role === 'coach' || initialCache?.userProfile?.role === 'admin'
    : initialDemo.role === 'coach';
  const [activeTab, setActiveTab] = useState<TabId>(() =>
    initialIsCoach ? 'coach' : 'schedule'
  );
  const appliedCoachDefaultRef = useRef<boolean>(initialIsCoach);
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [teamSettings, setTeamSettings] = useState<TeamSettings>(() => {
    const cachedSettings = initialCache?.dataset.teamSettings;
    if (cachedSettings && (cachedSettings.programId ?? 'cathedral') === initialProgramId) {
      return sanitizeTeamSettings(cachedSettings);
    }
    return loadTeamSettings(
      initialProgramId,
      !isSupabaseConfigured ? DEMO_PROGRAM_SETTINGS[initialProgramId] : undefined
    );
  });
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced'
  );
  const [pendingOpsCount, setPendingOpsCount] = useState<number>(() => loadSyncQueue().length);
  const [garminStatus, setGarminStatus] = useState<GarminStatus>(DEFAULT_GARMIN_STATUS);
  const [recentGarminRuns, setRecentGarminRuns] = useState<GarminActivitySummary[]>([]);
  const handledGarminStateRef = useRef<string | null>(null);
  const garminAutoSyncGuardRef = useRef<{
    sig: string;
    ts: number;
    inFlight: boolean;
    rateLimitedUntilMs: number;
  }>({ sig: '', ts: 0, inFlight: false, rateLimitedUntilMs: 0 });
  const [userWeatherOverride, setUserWeatherOverride] = useState<WeatherLocationPreference | null>(
    () => initialCache?.userProfile?.weatherOverride ?? loadUserWeatherOverride()
  );
  const [approxLocation, setApproxLocation] = useState<WeatherLocationPreference | null>(null);
  const resolvedWeather = useMemo(
    () => resolveWeatherTarget(userWeatherOverride, teamSettings, approxLocation),
    [userWeatherOverride, teamSettings, approxLocation]
  );
  const [weatherByDate, setWeatherByDate] = useState<Record<string, WeatherForecastDay>>(() =>
    loadCachedWeather(
      initialProgramId,
      resolvedWeather.location?.lat ?? teamSettings.weatherLat,
      resolvedWeather.location?.lon ?? teamSettings.weatherLon
    )
  );

  // VDOT display preference
  const [vdotMode, setVdotMode] = useState<VdotPreferenceMode>(
    () => initialCache?.userProfile?.preferredVdotMode ?? 'recent'
  );
  const [customVdot, setCustomVdot] = useState<number | null>(
    () => initialCache?.userProfile?.customVdot ?? null
  );
  const [coachViewAsAthleteId, setCoachViewAsAthleteId] = useState<string | null>(null);
  const [coachViewAllDisciplines, setCoachViewAllDisciplines] = useState(false);

  // Modals & notifications
  const [drawerRoutine, setDrawerRoutine] = useState<{
    routine: Routine;
    stridesOverride?: string;
  } | null>(null);
  const [logModalState, setLogModalState] = useState<{
    open: boolean;
    workout: Workout | null;
    existingLog: WorkoutLog | null;
  }>({ open: false, workout: null, existingLog: null });
  const [watchExportTarget, setWatchExportTarget] = useState<{
    workout: Workout;
    group: AnyTrainingGroup;
  } | null>(null);
  const [eventModalState, setEventModalState] = useState<{
    open: boolean;
    event: TeamEvent | null;
  }>({ open: false, event: null });
  const [calendarModalState, setCalendarModalState] = useState<{
    open: boolean;
    initialOnly: 'all' | 'events';
    initialChoice?: string | null;
  }>({ open: false, initialOnly: 'all', initialChoice: null });
  const [coachNavIntent, setCoachNavIntent] = useState<{
    subtab: CoachSubtab;
    weekNum?: number | null;
    openDate?: string;
    homeView?: 'feed' | 'announcements';
    nonce: number;
  } | null>(null);
  const [activeCoachSubtab, setActiveCoachSubtab] = useState<CoachSubtab>('home');
  const [athleteDisciplineFocus, setAthleteDisciplineFocus] = useState<
    'auto' | 'sprint' | 'distance'
  >('auto');
  const [showWhatsNew, setShowWhatsNew] = useState<boolean>(
    () => loadSeenReleaseVersion() !== LATEST_RELEASE.version
  );
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() =>
    captureInviteCodeFromWindow()
  );
  const [startCoachCheckoutFlow] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('start') === 'coach';
  });
  const [settingsInitialSubtab, setSettingsInitialSubtab] = useState<SettingsSubtab | undefined>(
    undefined
  );
  const [settingsNavNonce, setSettingsNavNonce] = useState<number>(0);
  const [activeSettingsArea, setActiveSettingsArea] = useState<'settings' | 'billing' | 'admin'>(
    'settings'
  );
  const verifiedCheckoutSessionRef = useRef<string | null>(null);
  const [notificationStatus, setNotificationStatus] = useState<NotificationPermissionState>(() =>
    getNotificationPermissionStatus()
  );
  const [parentLinks, setParentLinks] = useState<ParentAthleteLink[]>([]);
  const [parentInvites, setParentInvites] = useState<ParentInviteSummary[]>([]);
  const [parentLinksLoaded, setParentLinksLoaded] = useState<boolean>(false);
  const [selectedParentAthleteId, setSelectedParentAthleteId] = useState<string | null>(null);
  const [messageThreads, setMessageThreads] = useState<MessageThread[]>([]);
  const [teamMessages, setTeamMessages] = useState<TeamMessage[]>([]);
  const [messageReads, setMessageReads] = useState<MessageRead[]>([]);
  const [demoMessagingByProgram, setDemoMessagingByProgram] = useState<
    Record<string, { threads: MessageThread[]; messages: TeamMessage[]; reads: MessageRead[] }>
  >({});

  const todayIso = useMemo(() => getTodayIsoIndianapolis(), []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(null), 3200);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

  const activeProgramId = isCloudSession
    ? (userProfile?.programId ?? 'cathedral')
    : demoProgramId;

  useEffect(() => {
    if (
      userWeatherOverride ||
      (teamSettings.weatherLat != null && teamSettings.weatherLon != null) ||
      approxLocation
    ) {
      return;
    }
    let cancelled = false;
    fetchApproxIpLocation()
      .then((loc) => {
        if (!cancelled && loc) setApproxLocation(loc);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userWeatherOverride, teamSettings.weatherLat, teamSettings.weatherLon, approxLocation]);

  const weatherLat = resolvedWeather.location?.lat ?? null;
  const weatherLon = resolvedWeather.location?.lon ?? null;

  useEffect(() => {
    let cancelled = false;
    if (weatherLat == null || weatherLon == null) {
      setWeatherByDate({});
      return;
    }
    fetchProgramWeather(weatherLat, weatherLon, activeProgramId)
      .then((days) => {
        if (!cancelled) setWeatherByDate(days);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [weatherLat, weatherLon, activeProgramId]);

  useEffect(() => {
    const onSwUpdate = () => setSwUpdateReady(true);
    window.addEventListener('cdh:sw-update-available', onSwUpdate);
    return () => window.removeEventListener('cdh:sw-update-available', onSwUpdate);
  }, []);

  const loadedCloudUidRef = useRef<string | null>(null);
  const refreshPromiseRef = useRef<Promise<void> | null>(null);
  const refreshUidRef = useRef<string | null>(null);

  const refreshFromCloud = useCallback((uid: string) => {
    if (refreshPromiseRef.current && refreshUidRef.current === uid) {
      return refreshPromiseRef.current;
    }

    const task = (async () => {
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const {
          dataset: remoteData,
          userProfile: remoteProfile,
          syncError: flushErr,
        } = await pullCloudDataset(uid);
        if (sandboxModeRef.current) return;
        loadedCloudUidRef.current = uid;
        setDataset(remoteData);
        setUserProfile(remoteProfile);
        if (remoteData.teamSettings) {
          const cleanSettings = sanitizeTeamSettings({
            ...remoteData.teamSettings,
            programId: remoteProfile?.programId ?? remoteData.teamSettings.programId ?? 'cathedral',
          });
          setTeamSettings(cleanSettings);
          saveTeamSettings(cleanSettings);
        } else if (remoteProfile?.programId) {
          setTeamSettings(loadTeamSettings(remoteProfile.programId));
        }
        if (remoteProfile) {
          setVdotMode(remoteProfile.preferredVdotMode);
          setCustomVdot(remoteProfile.customVdot);
          if (remoteProfile.weatherOverride !== undefined) {
            setUserWeatherOverride(remoteProfile.weatherOverride ?? null);
            saveUserWeatherOverride(remoteProfile.weatherOverride ?? null);
          }
        }
        setPendingOpsCount(loadSyncQueue().length);
        setSyncError(flushErr);
        setSyncStatus(flushErr ? 'error' : navigator.onLine ? 'synced' : 'offline');
      } catch (err) {
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        setSyncError(formatSyncError(err, 'Unable to sync with cloud'));
      } finally {
        setProfileLoaded(true);
        if (refreshUidRef.current === uid) {
          refreshPromiseRef.current = null;
          refreshUidRef.current = null;
        }
      }
    })();

    refreshPromiseRef.current = task;
    refreshUidRef.current = uid;
    return task;
  }, []);

  // Supabase auth listener
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const sb = getSupabaseClient();
    if (!sb) return;

    sb.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setAuthReady(true);
      if (sandboxModeRef.current) return;
      if (data.session?.user) {
        if (loadedCloudUidRef.current !== data.session.user.id) {
          void refreshFromCloud(data.session.user.id);
        }
      } else {
        setProfileLoaded(true);
      }
    });

    const { data: sub } = sb.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession ?? null);
      setAuthReady(true);
      if (sandboxModeRef.current) return;
      if (!nextSession?.user) {
        loadedCloudUidRef.current = null;
        setUserProfile(null);
        setProfileLoaded(false);
        setSyncError(null);
        return;
      }
      if (event === 'TOKEN_REFRESHED') return;
      if (
        (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') &&
        loadedCloudUidRef.current === nextSession.user.id
      ) {
        return;
      }
      void refreshFromCloud(nextSession.user.id);
    });

    return () => sub.subscription.unsubscribe();
  }, [refreshFromCloud]);

  useEffect(() => {
    if (!isCloudSession || !session?.user || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const checkoutState = params.get('checkout');
    const sessionId = params.get('session_id');
    if (checkoutState !== 'success' || !sessionId) return;
    if (verifiedCheckoutSessionRef.current === sessionId) return;
    verifiedCheckoutSessionRef.current = sessionId;

    void verifyCoachCheckoutSession(sessionId)
      .then(async (res) => {
        const cleanUrl = `${window.location.origin}${window.location.pathname}`;
        window.history.replaceState({}, document.title, cleanUrl);
        loadedCloudUidRef.current = null;
        await refreshFromCloud(session.user.id);
        showToast(
          res.billingStatus === 'trialing'
            ? '14-day free trial activated! Welcome to TempoHQ.'
            : 'Head Coach subscription activated! Welcome to TempoHQ.'
        );
      })
      .catch((err) => {
        showToast(formatSyncError(err, 'Unable to verify Stripe checkout session'));
      });
  }, [session?.user, refreshFromCloud, showToast]);

  useEffect(() => {
    if (!isCloudSession || !session?.user?.id) {
      setGarminStatus(DEFAULT_GARMIN_STATUS);
      return;
    }
    let cancelled = false;
    void fetchGarminStatus().then((st) => {
      if (!cancelled) setGarminStatus(st);
    });
    return () => {
      cancelled = true;
    };
  }, [isCloudSession, session?.user?.id]);

  const handleGarminOAuthParams = useCallback(
    (
      detail: { code: string | null; state: string | null; error: string | null },
      cleanBrowserHistory: boolean
    ) => {
      const { code, state, error: oauthErr } = detail;
      if (!state || !isGarminOAuthState(state)) return;
      if (handledGarminStateRef.current === state) return;
      handledGarminStateRef.current = state;

      if (cleanBrowserHistory && typeof window !== 'undefined') {
        const cleanUrl = `${window.location.origin}${window.location.pathname}`;
        window.history.replaceState({}, document.title, cleanUrl);
      }
      void closeExternalAuthBrowser();
      setActiveTab('settings');

      if (oauthErr) {
        showToast(`Garmin Connect authorization canceled (${oauthErr}).`);
        return;
      }
      if (!code) return;

      void exchangeGarminCode(code, state)
        .then((next) => {
          setGarminStatus(next);
          showToast(
            'Garmin Connect linked! Your next 4 days of workouts auto-sync wirelessly.'
          );
        })
        .catch((err) => {
          showToast(formatSyncError(err, 'Unable to finish Garmin Connect link'));
        });
    },
    [showToast]
  );

  useEffect(() => {
    if (!isCloudSession || !session?.user || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const state = params.get('state');
    if (isGarminOAuthState(state)) {
      handleGarminOAuthParams(
        {
          code: params.get('code'),
          state,
          error: params.get('error'),
        },
        true
      );
    }

    const onNativeGarminOAuth = (event: Event) => {
      const custom = event as CustomEvent<{
        code: string | null;
        state: string | null;
        error: string | null;
      }>;
      if (custom.detail) {
        handleGarminOAuthParams(custom.detail, false);
      }
    };

    window.addEventListener('tempohq:garmin-oauth', onNativeGarminOAuth);
    return () => {
      window.removeEventListener('tempohq:garmin-oauth', onNativeGarminOAuth);
    };
  }, [isCloudSession, session?.user, handleGarminOAuthParams]);

  // Online / offline flush
  useEffect(() => {
    const handleOnline = async () => {
      if (!isCloudSession || !session?.user) {
        setSyncStatus('synced');
        return;
      }
      setSyncStatus('syncing');
      const res = await flushSyncQueue();
      setPendingOpsCount(res.remaining);
      setSyncError(res.error);
      setSyncStatus(res.error ? 'error' : 'synced');
    };
    const handleOffline = () => setSyncStatus('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [session]);

  const isAdmin = isCloudSession ? userProfile?.role === 'admin' : false;
  const isCoach = isCloudSession
    ? userProfile?.role === 'coach' || userProfile?.role === 'admin'
    : demoRole === 'coach';
  const isParent = isCloudSession ? userProfile?.role === 'parent' : false;

  const isPlatformShell =
    isCloudSession &&
    (!authReady ||
      !session ||
      !profileLoaded ||
      !userProfile ||
      (!userProfile.athleteId && !isCoach && !isParent) ||
      (isParent && parentLinksLoaded && parentLinks.length === 0));

  useEffect(() => {
    if (isPlatformShell) {
      applyPlatformBrandingToDom();
    } else {
      applyTeamBrandingToDom(teamSettings);
    }
  }, [isPlatformShell, teamSettings]);

  useEffect(() => {
    if (
      isCloudSession &&
      userProfile &&
      (userProfile.athleteId || isCoach || (isParent && parentLinks.length > 0)) &&
      pendingInviteCode
    ) {
      clearPendingInviteCode();
      setPendingInviteCode(null);
    }
  }, [userProfile, isCoach, isParent, parentLinks.length, pendingInviteCode]);

  useEffect(() => {
    if (isCoach && !appliedCoachDefaultRef.current) {
      appliedCoachDefaultRef.current = true;
      setActiveTab('coach');
    } else if (!isCoach && activeTab === 'coach') {
      setActiveTab('schedule');
    }
  }, [isCoach, activeTab]);
  const isAdultMode = teamSettings.coachingMode === 'adult';

  const programSeasons = useMemo(
    () => dataset.seasons.filter((s) => (s.programId ?? 'cathedral') === activeProgramId),
    [dataset.seasons, activeProgramId]
  );

  const programAthletes = useMemo(
    () => dataset.athletes.filter((a) => (a.programId ?? 'cathedral') === activeProgramId),
    [dataset.athletes, activeProgramId]
  );

  const programCoaches = useMemo(
    () => (dataset.coaches ?? []).filter((c) => (c.programId ?? 'cathedral') === activeProgramId),
    [dataset.coaches, activeProgramId]
  );

  const programMemberProfiles = useMemo(
    () =>
      (dataset.memberProfiles ?? []).filter(
        (m) => (m.programId ?? activeProgramId) === activeProgramId
      ),
    [dataset.memberProfiles, activeProgramId]
  );

  const allKnownRoutines = useMemo(
    () =>
      getEffectiveRoutines(dataset.routines, teamSettings, {
        includeHidden: true,
        includeAllBuiltIns: true,
      }),
    [dataset.routines, teamSettings]
  );

  const knownRoutineNames = useMemo(
    () => buildAllowedRoutineNameSet(allKnownRoutines),
    [allKnownRoutines]
  );

  const programSubscription = useMemo(
    () =>
      dataset.subscription && dataset.subscription.programId === activeProgramId
        ? dataset.subscription
        : null,
    [dataset.subscription, activeProgramId]
  );

  const isBillingReadOnly = !isAdmin && isProgramReadOnly(programSubscription);
  const activeProgramAthleteCount = useMemo(
    () => programAthletes.filter((a) => a.isActive).length,
    [programAthletes]
  );
  const rosterAtLimit =
    !isAdmin && isRosterAtLimit(activeProgramAthleteCount, programSubscription);
  const programAthleteLimit = isAdmin ? null : (programSubscription?.athleteLimit ?? null);

  const programWorkouts = useMemo(
    () =>
      dataset.workouts
        .filter((w) => (w.programId ?? 'cathedral') === activeProgramId)
        .filter((w) =>
          canViewWorkoutDate(w.workoutDate, todayIso, isAdmin ? null : programSubscription)
        )
        .map((w) => reconcileWorkoutRoutines(w, { allowedRoutineNames: knownRoutineNames }).workout),
    [dataset.workouts, activeProgramId, todayIso, isAdmin, programSubscription, knownRoutineNames]
  );

  const programResults = useMemo(
    () => dataset.results.filter((r) => (r.programId ?? 'cathedral') === activeProgramId),
    [dataset.results, activeProgramId]
  );

  const programLogs = useMemo(
    () => dataset.workoutLogs.filter((l) => (l.programId ?? 'cathedral') === activeProgramId),
    [dataset.workoutLogs, activeProgramId]
  );

  const programEvents = useMemo(
    () => dataset.events.filter((e) => (e.programId ?? 'cathedral') === activeProgramId),
    [dataset.events, activeProgramId]
  );

  const programTemplates = useMemo(
    () =>
      (dataset.planTemplates ?? [])
        .filter((t) => (t.programId ?? 'cathedral') === activeProgramId)
        .map(
          (t) =>
            reconcilePlanTemplateRoutines(t, { allowedRoutineNames: knownRoutineNames }).template
        ),
    [dataset.planTemplates, activeProgramId, knownRoutineNames]
  );

  const programInviteCodes = useMemo(
    () => (dataset.inviteCodes ?? []).filter((c) => (c.programId ?? 'cathedral') === activeProgramId),
    [dataset.inviteCodes, activeProgramId]
  );

  const programAnnouncements = useMemo(
    () => (dataset.announcements ?? []).filter((a) => (a.programId ?? 'cathedral') === activeProgramId),
    [dataset.announcements, activeProgramId]
  );

  const programAnnouncementReads = useMemo(
    () =>
      (dataset.announcementReads ?? []).filter(
        (r) => (r.programId ?? 'cathedral') === activeProgramId
      ),
    [dataset.announcementReads, activeProgramId]
  );
  const programJoinRequests = useMemo(
    () =>
      (dataset.joinRequests ?? []).filter(
        (r) => (r.programId ?? 'cathedral') === activeProgramId
      ),
    [dataset.joinRequests, activeProgramId]
  );
  const pendingJoinRequests = useMemo(
    () => programJoinRequests.filter((r) => r.status === 'pending'),
    [programJoinRequests]
  );

  const activeReadUserId = isCloudSession
    ? (userProfile?.userId ?? 'anon')
    : `demo-${demoRole}-${demoAthleteId}`;

  const activeSeason = useMemo(
    () => programSeasons.find((s) => s.isActive) ?? programSeasons[0] ?? null,
    [programSeasons]
  );

  const bandIds = useMemo(
    () => teamSettings.trainingBands.map((b) => b.id),
    [teamSettings.trainingBands]
  );

  const enabledDisciplines = useMemo(
    () => getEnabledDisciplines(teamSettings),
    [teamSettings]
  );

  const enabledEvents = useMemo(
    () =>
      teamSettings.enabledEvents && teamSettings.enabledEvents.length > 0
        ? teamSettings.enabledEvents
        : getDefaultEventsForDisciplines(enabledDisciplines),
    [teamSettings.enabledEvents, enabledDisciplines]
  );

  const activeWorkoutTypes = useMemo(
    () => getActiveWorkoutTypes(teamSettings),
    [teamSettings]
  );

  const currentCoachRecord = useMemo(() => {
    if (!isCloudSession || !userProfile) return null;
    const byId = userProfile.coachId
      ? programCoaches.find((c) => c.id === userProfile.coachId)
      : undefined;
    if (byId) return byId;
    const cleanEmail = (userProfile.email ?? '').trim().toLowerCase();
    return cleanEmail
      ? programCoaches.find((c) => (c.email ?? '').trim().toLowerCase() === cleanEmail) ?? null
      : null;
  }, [userProfile, programCoaches]);

  const assignedCoachDisciplines = useMemo(
    () => getCoachDisciplines(currentCoachRecord, enabledDisciplines),
    [currentCoachRecord, enabledDisciplines]
  );

  const isCoachDisciplineLocked = Boolean(currentCoachRecord?.disciplineLocked && !isAdmin);

  const activeCoachDisciplines = useMemo(
    () =>
      coachViewAllDisciplines && !isCoachDisciplineLocked
        ? enabledDisciplines
        : assignedCoachDisciplines,
    [coachViewAllDisciplines, isCoachDisciplineLocked, enabledDisciplines, assignedCoachDisciplines]
  );

  const scopedCoachBands = useMemo(
    () =>
      isAdultMode
        ? teamSettings.trainingBands
        : filterBandsByDisciplines(teamSettings.trainingBands, activeCoachDisciplines),
    [isAdultMode, teamSettings.trainingBands, activeCoachDisciplines]
  );

  const scopedCoachAthletes = useMemo(
    () =>
      isAdultMode
        ? programAthletes
        : filterAthletesByDisciplines(
            programAthletes,
            activeCoachDisciplines,
            teamSettings.trainingBands
          ),
    [isAdultMode, programAthletes, activeCoachDisciplines, teamSettings.trainingBands]
  );

  const effectiveRoutines = useMemo(
    () => getEffectiveRoutines(dataset.routines, teamSettings),
    [dataset.routines, teamSettings]
  );

  const scopedCoachAthleteIdSet = useMemo(
    () => new Set(scopedCoachAthletes.map((a) => a.id)),
    [scopedCoachAthletes]
  );

  const scopedCoachLogs = useMemo(
    () =>
      isAdultMode || scopedCoachAthleteIdSet.size === programAthletes.length
        ? programLogs
        : programLogs.filter((l) => scopedCoachAthleteIdSet.has(l.athleteId)),
    [isAdultMode, scopedCoachAthleteIdSet, programAthletes.length, programLogs]
  );

  const scopedCoachResults = useMemo(
    () =>
      isAdultMode || scopedCoachAthleteIdSet.size === programAthletes.length
        ? programResults
        : programResults.filter((r) => scopedCoachAthleteIdSet.has(r.athleteId)),
    [isAdultMode, scopedCoachAthleteIdSet, programAthletes.length, programResults]
  );

  const viewAsCandidates = useMemo(
    () => sortAthletesForViewAs(isCoach ? scopedCoachAthletes : programAthletes),
    [isCoach, scopedCoachAthletes, programAthletes]
  );

  const linkedParentAthletes = useMemo(() => {
    if (!isParent) return [];
    const ids = new Set(parentLinks.map((l) => l.athleteId));
    return programAthletes.filter((a) => ids.has(a.id));
  }, [isParent, parentLinks, programAthletes]);

  const currentAthlete: Athlete = useMemo(() => {
    const candidatePool = isCoach
      ? scopedCoachAthletes
      : isParent
        ? linkedParentAthletes
        : programAthletes;
    const targetId = isCoach
      ? coachViewAsAthleteId
      : isParent
        ? (selectedParentAthleteId ?? parentLinks[0]?.athleteId ?? null)
        : isCloudSession
          ? userProfile?.athleteId
          : demoAthleteId;
    const matched = targetId ? candidatePool.find((a) => a.id === targetId) : null;
    if (matched) return matched;
    if (isParent) {
      if (linkedParentAthletes[0]) return linkedParentAthletes[0];
    } else {
      if (viewAsCandidates[0]) return viewAsCandidates[0];
      if (programAthletes[0]) return programAthletes[0];
    }
    return {
      id: 'ATH-FALLBACK',
      programId: activeProgramId,
      firstName: 'Irish',
      lastName: 'Runner',
      displayName: userProfile?.displayName || 'Irish Runner',
      aliases: [],
      gradYear: null,
      gender: 'X',
      trainingGroup: bandIds[0] ?? 'Blue',
      postseasonGroup: null,
      manualVdot: null,
      isActive: true,
    };
  }, [
    isCoach,
    isParent,
    linkedParentAthletes,
    selectedParentAthleteId,
    parentLinks,
    coachViewAsAthleteId,
    userProfile,
    demoAthleteId,
    programAthletes,
    viewAsCandidates,
    scopedCoachAthletes,
    bandIds,
    activeProgramId,
  ]);

  const seasonWorkouts = useMemo(() => {
    if (!activeSeason) return programWorkouts;
    const filtered = programWorkouts.filter((w) => w.seasonId === activeSeason.id);
    return filtered.length > 0 ? filtered : programWorkouts;
  }, [programWorkouts, activeSeason]);

  const resolvedVdot = useMemo(
    () =>
      resolveAthleteVdot(currentAthlete, programResults, activeSeason?.id ?? null, {
        mode: vdotMode,
        customVdot,
      }),
    [currentAthlete, programResults, activeSeason, vdotMode, customVdot]
  );

  const activeVdotEntry = useMemo(() => {
    const base = getVdotEntry(resolvedVdot.effectiveVdot, dataset.vdotTable);
    return vdotMode === 'custom'
      ? base
      : applyAthletePaceOverrides(base, currentAthlete.customPaceOverrides);
  }, [
    resolvedVdot.effectiveVdot,
    dataset.vdotTable,
    vdotMode,
    currentAthlete.customPaceOverrides,
  ]);

  const visiblePinnedAnnouncements = useMemo(
    () =>
      getVisiblePinnedAnnouncements(programAnnouncements, programAnnouncementReads, {
        userId: activeReadUserId,
        athleteGroup: currentAthlete.trainingGroup,
        isCoach,
      }),
    [programAnnouncements, programAnnouncementReads, activeReadUserId, currentAthlete.trainingGroup, isCoach]
  );

  useEffect(() => {
    setAthleteDisciplineFocus('auto');
  }, [currentAthlete.id]);

  useEffect(() => {
    if (!isCloudSession || !session?.user?.id || !garminStatus.connected) {
      setRecentGarminRuns([]);
      return;
    }
    let cancelled = false;
    void fetchRecentGarminRuns(14)
      .then((runs) => {
        if (!cancelled) setRecentGarminRuns(runs);
      })
      .catch(() => {
        if (!cancelled) setRecentGarminRuns([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isCloudSession, session?.user?.id, garminStatus.connected]);

  useEffect(() => {
    if (
      !isCloudSession ||
      !session?.user?.id ||
      !garminStatus.connected ||
      !garminStatus.autoSync ||
      isParent ||
      isBillingReadOnly ||
      isSandboxedSession ||
      !profileLoaded ||
      !userProfile
    ) {
      return;
    }
    const guard = garminAutoSyncGuardRef.current;
    if (Date.now() < guard.rateLimitedUntilMs) return;

    // Multi-tenant safety: NEVER read coachViewAsAthleteId or viewAsCandidates[0].
    const linkedAthlete = userProfile.athleteId
      ? programAthletes.find((a) => a.id === userProfile.athleteId && a.isActive) ?? null
      : null;
    const targetGroup: AnyTrainingGroup | null = linkedAthlete
      ? (linkedAthlete.postseasonGroup || linkedAthlete.trainingGroup || bandIds[0] || 'Blue')
      : garminStatus.syncTrainingGroup || null;
    if (!targetGroup) return;

    const syncVdotNum = linkedAthlete
      ? resolveAthleteVdot(linkedAthlete, programResults, activeSeason?.id ?? null, {
          mode: userProfile.preferredVdotMode,
          customVdot: userProfile.customVdot,
        }).effectiveVdot
      : Math.max(30, Math.min(85, Math.round(userProfile.customVdot ?? 45)));
    const baseSyncVdot = getVdotEntry(syncVdotNum, dataset.vdotTable);
    const syncVdotEntry =
      linkedAthlete && userProfile.preferredVdotMode !== 'custom'
        ? applyAthletePaceOverrides(baseSyncVdot, linkedAthlete.customPaceOverrides)
        : baseSyncVdot;

    const plan = planTempoGarminWindowSync({
      workouts: programWorkouts,
      pushedWorkouts: garminStatus.pushedWorkouts,
      todayStr: todayIso,
      selectedGroup: targetGroup,
      athleteId: linkedAthlete?.id ?? null,
      vdotEntry: syncVdotEntry,
      trainingBands: teamSettings.trainingBands,
      teamName: teamSettings.teamName,
    });
    if (!plan.batchSignature) return;
    if (guard.inFlight) return;
    if (
      guard.sig === plan.batchSignature &&
      Date.now() - guard.ts < 10 * 60_000
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (guard.inFlight || Date.now() < guard.rateLimitedUntilMs) return;
      guard.inFlight = true;
      guard.sig = plan.batchSignature;
      guard.ts = Date.now();

      void syncGarminWindowBatch({
        items: plan.toPush,
        unschedules: plan.toUnschedule,
        timezone: getBrowserTimeZone(),
      })
        .then((res) => {
          if (res.rateLimited) {
            guard.rateLimitedUntilMs =
              Date.now() + Math.max(60, res.retryAfterSec ?? 1800) * 1000;
          }
          const unschedSet = new Set(res.unscheduledKeys ?? []);
          const updatedMap = new Map(
            (res.results ?? [])
              .filter((r) => Boolean(r.garminWorkoutId))
              .map((r) => [`${r.workoutId}::${r.trainingGroup}`, r])
          );
          if (unschedSet.size === 0 && updatedMap.size === 0) return;

          setGarminStatus((prev) => {
            const nextPushed = prev.pushedWorkouts.filter((p) => {
              const key = `${p.workoutId}::${p.trainingGroup}`;
              return !unschedSet.has(key) && !updatedMap.has(key);
            });
            for (const item of updatedMap.values()) {
              if (!item.garminWorkoutId) continue;
              nextPushed.push({
                workoutId: item.workoutId,
                trainingGroup: item.trainingGroup,
                scheduledDate: item.scheduledDate,
                garminWorkoutId: item.garminWorkoutId,
                garminScheduleId: item.garminScheduleId,
                garminSyncedHash: item.garminSyncedHash,
                updatedAt: new Date().toISOString(),
              });
            }
            return { ...prev, pushedWorkouts: nextPushed };
          });
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err ?? '');
          if (msg.includes('429') || msg.toLowerCase().includes('too many request')) {
            guard.rateLimitedUntilMs = Date.now() + 30 * 60_000;
          }
        })
        .finally(() => {
          guard.inFlight = false;
        });
    }, 2500);

    return () => window.clearTimeout(timer);
  }, [
    isCloudSession,
    session?.user?.id,
    garminStatus.connected,
    garminStatus.autoSync,
    garminStatus.syncTrainingGroup,
    garminStatus.pushedWorkouts,
    isParent,
    isBillingReadOnly,
    isSandboxedSession,
    profileLoaded,
    userProfile,
    programAthletes,
    programResults,
    programWorkouts,
    activeSeason?.id,
    dataset.vdotTable,
    teamSettings.trainingBands,
    teamSettings.teamName,
    bandIds,
    todayIso,
  ]);

  const handleEnableNotifications = useCallback(async () => {
    const next = await requestNotificationPermission();
    setNotificationStatus(next);
    if (next === 'granted') {
      showToast('Announcement alerts enabled!');
    } else if (next === 'denied') {
      showToast('Notifications blocked in browser settings');
    }
  }, [showToast]);

  useEffect(() => {
    if (!isCloudSession || !session?.user || !activeProgramId) return;
    const sb = getSupabaseClient();
    if (!sb) return;

    const channel = sb
      .channel(`announcements:${activeProgramId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'announcements',
          filter: `program_id=eq.${activeProgramId}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (!oldId) return;
            setDataset((prev) => ({
              ...prev,
              announcements: (prev.announcements ?? []).filter((a) => a.id !== oldId),
            }));
            return;
          }

          const row = payload.new as Record<string, unknown> | null;
          if (!row || typeof row.id !== 'string') return;
          const incoming: TeamAnnouncement = {
            id: row.id,
            programId: typeof row.program_id === 'string' ? row.program_id : activeProgramId,
            title: typeof row.title === 'string' ? row.title : '',
            body: typeof row.body === 'string' ? row.body : '',
            priority:
              (row.priority as AnnouncementPriority) === 'urgent' ? 'urgent' : 'normal',
            isPinned: Boolean(row.is_pinned),
            notifyAthletes: Boolean(row.notify_athletes),
            targetGroups: Array.isArray(row.target_groups)
              ? (row.target_groups as string[])
              : [],
            authorName: typeof row.author_name === 'string' ? row.author_name : 'Coach',
            expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
            createdBy: typeof row.created_by === 'string' ? row.created_by : null,
            createdAt:
              typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
            updatedAt:
              typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
          };
          setDataset((prev) => {
            const list = prev.announcements ?? [];
            const exists = list.some((a) => a.id === incoming.id);
            const nextList = exists
              ? list.map((a) => (a.id === incoming.id ? incoming : a))
              : [incoming, ...list];
            return { ...prev, announcements: nextList };
          });
          if (
            incoming.isPinned &&
            incoming.notifyAthletes &&
            incoming.createdBy !== userProfile?.userId
          ) {
            void notifyForAnnouncement(incoming, teamSettings.teamName);
          }
        }
      )
      .subscribe();

    return () => {
      void sb.removeChannel(channel);
    };
  }, [session?.user, activeProgramId, userProfile?.userId, teamSettings.teamName]);

  const loadParentLinks = useCallback(async () => {
    if (!isCloudSession || !session?.user) {
      setParentLinks([]);
      setParentInvites([]);
      setParentLinksLoaded(true);
      return;
    }
    try {
      const res = await listParentLinksInCloud();
      setParentLinks(res.links);
      setParentInvites(res.invites);
      setSelectedParentAthleteId((prev) =>
        prev && res.links.some((l) => l.athleteId === prev)
          ? prev
          : (res.links[0]?.athleteId ?? null)
      );
    } catch {
      // Keep prior state on transient error
    } finally {
      setParentLinksLoaded(true);
    }
  }, [isCloudSession, session?.user]);

  const loadMessagingBundle = useCallback(async () => {
    if (!isCloudSession || !session?.user || !activeProgramId) return;
    try {
      const bundle = await fetchMessagingBundle(activeProgramId);
      setMessageThreads(bundle.threads);
      setTeamMessages(bundle.messages);
      setMessageReads(bundle.reads);
    } catch {
      // Ignore transient messaging fetch errors
    }
  }, [isCloudSession, session?.user, activeProgramId]);

  useEffect(() => {
    if (!isCloudSession || !session?.user) {
      setParentLinks([]);
      setParentInvites([]);
      setParentLinksLoaded(true);
      setMessageThreads([]);
      setTeamMessages([]);
      setMessageReads([]);
      return;
    }
    setParentLinksLoaded(false);
    void loadParentLinks();
    void loadMessagingBundle();
  }, [
    isCloudSession,
    session?.user,
    activeProgramId,
    userProfile?.role,
    userProfile?.athleteId,
    loadParentLinks,
    loadMessagingBundle,
  ]);

  useEffect(() => {
    if (!isCloudSession || !session?.user || !activeProgramId) return;
    const sb = getSupabaseClient();
    if (!sb) return;

    const channel = sb
      .channel(`messaging:${activeProgramId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `program_id=eq.${activeProgramId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || typeof row.id !== 'string') return;
          const incoming = mapMessageRow(row);
          setTeamMessages((prev) => {
            const exists = prev.some((m) => m.id === incoming.id);
            return exists
              ? prev.map((m) => (m.id === incoming.id ? incoming : m))
              : [...prev, incoming];
          });
          setMessageThreads((prev) =>
            prev.map((t) =>
              t.id === incoming.threadId && incoming.createdAt > t.updatedAt
                ? { ...t, updatedAt: incoming.createdAt }
                : t
            )
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'message_threads',
          filter: `program_id=eq.${activeProgramId}`,
        },
        () => {
          void loadMessagingBundle();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'parent_athlete_links',
          filter: `program_id=eq.${activeProgramId}`,
        },
        () => {
          void loadParentLinks();
        }
      )
      .subscribe();

    return () => {
      void sb.removeChannel(channel);
    };
  }, [isCloudSession, session?.user, activeProgramId, loadMessagingBundle, loadParentLinks]);

  useEffect(() => {
    if (notificationStatus !== 'granted') return;
    for (const item of visiblePinnedAnnouncements) {
      if (
        !item.opened &&
        item.announcement.notifyAthletes &&
        item.announcement.createdBy !== userProfile?.userId
      ) {
        void notifyForAnnouncement(item.announcement, teamSettings.teamName);
      }
    }
  }, [visiblePinnedAnnouncements, notificationStatus, userProfile?.userId, teamSettings.teamName]);

  const handleSwitchDemoProgram = useCallback(
    (nextProgramId: string) => {
      setDemoProgramId(nextProgramId);
      setCoachViewAsAthleteId(null);
      const matchingAthletes = dataset.athletes.filter(
        (a) => (a.programId ?? 'cathedral') === nextProgramId
      );
      const nextAthleteId = matchingAthletes[0]?.id ?? '';
      if (nextAthleteId) {
        setDemoAthleteId(nextAthleteId);
      }
      if (sandboxModeRef.current) {
        setTeamSettings(
          sanitizeTeamSettings({
            ...(DEMO_PROGRAM_SETTINGS[nextProgramId] ?? DEMO_PROGRAM_SETTINGS.cathedral),
          })
        );
        return;
      }
      saveDemoIdentity({
        role: demoRole,
        athleteId: nextAthleteId || demoAthleteId,
        programId: nextProgramId,
      });
      setTeamSettings(loadTeamSettings(nextProgramId, DEMO_PROGRAM_SETTINGS[nextProgramId]));
    },
    [dataset.athletes, demoRole, demoAthleteId]
  );

  const persistLocalBundle = useCallback(
    (nextDataset: AppDataset, nextProfile: UserProfile | null = userProfile) => {
      if (sandboxModeRef.current) return;
      saveCachedBundle({
        dataset: nextDataset,
        userProfile: nextProfile,
        savedAt: new Date().toISOString(),
      });
    },
    [userProfile]
  );

  const enterLiveDemo = useCallback(
    (targetProgramId: string = 'cathedral', targetRole: 'coach' | 'athlete' = 'coach') => {
      if (!sandboxModeRef.current) {
        realSnapshotRef.current = {
          dataset,
          userProfile,
          teamSettings,
          activeTab,
          vdotMode,
          customVdot,
        };
      }
      const targetProgram = DEMO_PROGRAM_SETTINGS[targetProgramId]
        ? targetProgramId
        : 'cathedral';
      const freshDemo = buildDemoDataset();
      const firstAth = freshDemo.athletes.find(
        (a) => (a.programId ?? 'cathedral') === targetProgram
      );

      liveDemoModeRef.current = true;
      sandboxModeRef.current = true;
      setAdminPreviewTarget(null);
      setLiveDemoMode(true);
      setDataset(freshDemo);
      setDemoProgramId(targetProgram);
      setDemoRole(targetRole);
      setDemoAthleteId(firstAth?.id ?? '');
      setCoachViewAsAthleteId(null);
      setTeamSettings(
        sanitizeTeamSettings({
          ...(DEMO_PROGRAM_SETTINGS[targetProgram] ?? DEMO_PROGRAM_SETTINGS.cathedral),
        })
      );
      setHasEnteredDemo(true);
      setActiveTab(targetRole === 'coach' ? 'coach' : 'schedule');
      setSyncStatus('synced');
      showToast(
        targetProgram === 'demo-adult-coach'
          ? 'Summit Endurance (Adult Coaching) showcase loaded.'
          : 'Northridge Track & XC (High School) showcase loaded.'
      );
    },
    [dataset, userProfile, teamSettings, activeTab, vdotMode, customVdot, showToast]
  );

  const resetLiveDemo = useCallback(() => {
    const freshDemo = buildDemoDataset();
    const firstAth = freshDemo.athletes.find(
      (a) => (a.programId ?? 'cathedral') === demoProgramId
    );
    setDataset(freshDemo);
    setCoachViewAsAthleteId(null);
    setDemoAthleteId(firstAth?.id ?? '');
    setTeamSettings(
      sanitizeTeamSettings({
        ...(DEMO_PROGRAM_SETTINGS[demoProgramId] ?? DEMO_PROGRAM_SETTINGS.cathedral),
      })
    );
    showToast('Showcase demo reset to fresh sample data.');
  }, [demoProgramId, showToast]);

  const exitLiveDemo = useCallback(() => {
    liveDemoModeRef.current = false;
    sandboxModeRef.current = false;
    setLiveDemoMode(false);
    setAdminPreviewTarget(null);
    setCoachViewAsAthleteId(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('demo') || url.searchParams.has('role')) {
        url.searchParams.delete('demo');
        url.searchParams.delete('role');
        window.history.replaceState({}, document.title, url.toString());
      }
    }
    const snap = realSnapshotRef.current;
    realSnapshotRef.current = null;
    if (snap) {
      setDataset(snap.dataset);
      setUserProfile(snap.userProfile);
      setTeamSettings(snap.teamSettings);
      setActiveTab(snap.activeTab);
      setVdotMode(snap.vdotMode);
      setCustomVdot(snap.customVdot);
    }
    if (session?.user && (!snap?.userProfile || loadedCloudUidRef.current !== session.user.id)) {
      void refreshFromCloud(session.user.id);
    }
    showToast('Exited interactive demo.');
  }, [session?.user, refreshFromCloud, showToast]);

  const enterAdminPreview = useCallback(
    async (targetProgramId: string) => {
      setAdminPreviewLoadingId(targetProgramId);
      try {
        const { dataset: remoteTenantDataset, teamSettings: remoteTenantSettings } =
          await fetchAdminProgramDataset(
            targetProgramId,
            dataset.vdotTable,
            dataset.routines
          );
        if (!sandboxModeRef.current) {
          realSnapshotRef.current = {
            dataset,
            userProfile,
            teamSettings,
            activeTab,
            vdotMode,
            customVdot,
          };
        }
        const firstAth = remoteTenantDataset.athletes.find(
          (a) => (a.programId ?? targetProgramId) === targetProgramId
        );
        liveDemoModeRef.current = false;
        sandboxModeRef.current = true;
        setLiveDemoMode(false);
        setAdminPreviewTarget({
          programId: targetProgramId,
          teamName: remoteTenantSettings.teamName,
          coachingMode: remoteTenantSettings.coachingMode,
        });
        setDataset(remoteTenantDataset);
        setTeamSettings(remoteTenantSettings);
        setDemoProgramId(targetProgramId);
        setDemoRole('coach');
        setDemoAthleteId(firstAth?.id ?? '');
        setCoachViewAsAthleteId(null);
        setHasEnteredDemo(true);
        setActiveTab('coach');
        setSyncStatus('synced');
        showToast(
          `Previewing "${remoteTenantSettings.teamName}" (read-only admin sandbox).`
        );
      } catch (err) {
        showToast(formatSyncError(err, 'Unable to load tenant workspace preview'));
      } finally {
        setAdminPreviewLoadingId(null);
      }
    },
    [dataset, userProfile, teamSettings, activeTab, vdotMode, customVdot, showToast]
  );

  const exitAdminPreview = useCallback(() => {
    liveDemoModeRef.current = false;
    sandboxModeRef.current = false;
    setLiveDemoMode(false);
    setAdminPreviewTarget(null);
    setCoachViewAsAthleteId(null);
    const snap = realSnapshotRef.current;
    realSnapshotRef.current = null;
    if (snap) {
      setDataset(snap.dataset);
      setUserProfile(snap.userProfile);
      setTeamSettings(snap.teamSettings);
      setVdotMode(snap.vdotMode);
      setCustomVdot(snap.customVdot);
    }
    setSettingsInitialSubtab('admin');
    setSettingsNavNonce(Date.now());
    setActiveTab('settings');
    showToast('Returned to your workspace.');
  }, [showToast]);

  const handledDemoQueryRef = useRef(false);
  useEffect(() => {
    if (handledDemoQueryRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const demoParam = (params.get('demo') ?? '').trim().toLowerCase();
    if (!demoParam) return;
    handledDemoQueryRef.current = true;
    const targetProgram =
      demoParam === 'adult' || demoParam === 'summit' ? 'demo-adult-coach' : 'cathedral';
    const roleParam = (params.get('role') ?? '').trim().toLowerCase();
    const targetRole: 'coach' | 'athlete' =
      roleParam === 'athlete' || roleParam === 'runner' ? 'athlete' : 'coach';
    enterLiveDemo(targetProgram, targetRole);
  }, [enterLiveDemo]);

  const syncAfterQueue = useCallback(() => {
    void flushSyncQueue().then((res) => {
      setPendingOpsCount(res.remaining);
      setSyncError(res.error);
      setSyncStatus(res.error ? 'error' : navigator.onLine ? 'synced' : 'offline');
    });
  }, []);

  const guardBillingWritable = (): boolean => {
    if (isParent) {
      showToast('Parent accounts are view-only for training logs and schedules.');
      return false;
    }
    if (!isBillingReadOnly) return true;
    showToast(
      isCoach
        ? 'Workspace is paused in Read-Only mode. Resume billing in Settings → Billing & Plan.'
        : 'Team workspace is in off-season Read-Only mode. Edits are disabled.'
    );
    return false;
  };

  const guardRosterCapacity = (): boolean => {
    if (!rosterAtLimit) return true;
    showToast(
      `Active roster limit (${programAthleteLimit ?? ''}) reached. Upgrade in Settings → Billing & Plan.`
    );
    return false;
  };

  const handleSaveWorkoutLog = (savedLog: WorkoutLog) => {
    if (!guardBillingWritable()) return;
    const stampedLog: WorkoutLog = {
      ...savedLog,
      programId: savedLog.programId ?? activeProgramId,
    };
    const exists = dataset.workoutLogs.some((l) => l.id === stampedLog.id);
    const nextLogs = exists
      ? dataset.workoutLogs.map((l) => (l.id === stampedLog.id ? stampedLog : l))
      : [stampedLog, ...dataset.workoutLogs];

    const nextDataset: AppDataset = { ...dataset, workoutLogs: nextLogs };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    setLogModalState({ open: false, workout: null, existingLog: null });

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_workout_log', payload: stampedLog });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(exists ? 'Workout log updated' : 'Workout logged!');
  };

  const handleAcknowledgeInjuries = (logIds: string[]) => {
    if (!guardBillingWritable()) return;
    if (logIds.length === 0) return;
    const idSet = new Set(logIds);
    const nowIso = new Date().toISOString();
    const nextLogs = dataset.workoutLogs.map((l) =>
      idSet.has(l.id)
        ? {
            ...l,
            injuryAcknowledgedAt: nowIso,
            injuryAcknowledgedBy: userProfile?.userId ?? 'demo-coach',
          }
        : l
    );
    const nextDataset: AppDataset = { ...dataset, workoutLogs: nextLogs };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'acknowledge_injuries', payload: { logIds } });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Acknowledged ${logIds.length} alert${logIds.length === 1 ? '' : 's'}`);
  };

  const handleApplyWorkoutsBatch = (batch: Workout[], toastLabel?: string) => {
    if (!guardBillingWritable()) return;
    if (batch.length === 0) return;
    const stampedBatch = batch.map((w) => ({
      ...w,
      programId: w.programId ?? activeProgramId,
    }));
    const byDateOrId = new Map<string, Workout>();
    for (const w of dataset.workouts) byDateOrId.set(w.id, w);

    const scopedBandIds = scopedCoachBands.map((b) => b.id);
    const syncedPayloads: Workout[] = [];
    for (const w of stampedBatch) {
      const existingByDate = dataset.workouts.find(
        (cur) =>
          (cur.programId ?? 'cathedral') === (w.programId ?? 'cathedral') &&
          (cur.athleteId ?? null) === (w.athleteId ?? null) &&
          cur.seasonId === w.seasonId &&
          cur.workoutDate === w.workoutDate
      );
      const merged =
        isAdultMode || w.athleteId
          ? existingByDate
            ? { ...w, id: existingByDate.id }
            : w
          : mergeScopedWorkoutSave({
              existing: existingByDate,
              edited: existingByDate ? { ...w, id: existingByDate.id } : w,
              scopedBandIds,
              scopedDisciplines: activeCoachDisciplines,
              allBands: teamSettings.trainingBands,
            });

      if (existingByDate) {
        byDateOrId.delete(existingByDate.id);
        byDateOrId.set(existingByDate.id, merged);
      } else {
        byDateOrId.set(merged.id, merged);
      }
      syncedPayloads.push(merged);
    }
    const nextWorkouts = [...byDateOrId.values()].sort((a, b) =>
      a.workoutDate.localeCompare(b.workoutDate)
    );
    const nextDataset: AppDataset = { ...dataset, workouts: nextWorkouts };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user) {
      for (const opWorkout of syncedPayloads) {
        enqueueSyncOp({ type: 'upsert_workout', payload: opWorkout });
      }
      setPendingOpsCount(loadSyncQueue().length);
      syncAfterQueue();
    }

    showToast(
      toastLabel
        ? `Saved ${toastLabel} (${stampedBatch.length} workouts)`
        : `Applied ${stampedBatch.length} workouts from template`
    );
  };

  const handleSavePlanTemplate = (tpl: PlanTemplate) => {
    if (!guardBillingWritable()) return;
    const stampedTpl: PlanTemplate = {
      ...tpl,
      programId: tpl.programId ?? activeProgramId,
    };
    const existing = dataset.planTemplates ?? [];
    const exists = existing.some((t) => t.id === stampedTpl.id);
    const nextTemplates = exists
      ? existing.map((t) => (t.id === stampedTpl.id ? stampedTpl : t))
      : [stampedTpl, ...existing];
    const nextDataset: AppDataset = { ...dataset, planTemplates: nextTemplates };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({
        type: 'upsert_plan_template',
        payload: stampedTpl,
      });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Saved template "${stampedTpl.name}"`);
  };

  const handleSaveEvent = (savedEvent: TeamEvent) => {
    if (!guardBillingWritable()) return;
    const stampedEvent: TeamEvent = {
      ...savedEvent,
      programId: savedEvent.programId ?? activeProgramId,
    };
    const exists = dataset.events.some((e) => e.id === stampedEvent.id);
    const nextEvents = exists
      ? dataset.events.map((e) => (e.id === stampedEvent.id ? stampedEvent : e))
      : [...dataset.events, stampedEvent];
    nextEvents.sort((a, b) => a.eventDate.localeCompare(b.eventDate));

    const nextDataset: AppDataset = { ...dataset, events: nextEvents };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    setEventModalState({ open: false, event: null });

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_event', payload: stampedEvent });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(exists ? 'Race / Event updated' : 'Race / Event created');
  };

  const handleSaveEventRsvp = (rsvp: EventRsvp) => {
    if (isParent) {
      if (isBillingReadOnly) {
        showToast('Team workspace is in off-season Read-Only mode. Edits are disabled.');
        return;
      }
      const targetEvt = dataset.events.find((e) => e.id === rsvp.eventId);
      const isLinkedChild = parentLinks.some((l) => l.athleteId === rsvp.athleteId);
      if (!canParentRsvpForEvent(targetEvt) || !isLinkedChild) {
        showToast('Parent RSVPs are only enabled on parent-included events for linked athletes.');
        return;
      }
    } else if (!guardBillingWritable()) {
      return;
    }
    const exists = dataset.eventRsvps.some(
      (r) => r.eventId === rsvp.eventId && r.athleteId === rsvp.athleteId
    );
    const nextRsvps = exists
      ? dataset.eventRsvps.map((r) =>
          r.eventId === rsvp.eventId && r.athleteId === rsvp.athleteId ? rsvp : r
        )
      : [rsvp, ...dataset.eventRsvps];

    const nextDataset: AppDataset = { ...dataset, eventRsvps: nextRsvps };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_event_rsvp', payload: rsvp });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast('Meet RSVP saved!');
  };

  const handleSaveEventRsvpsBatch = (batch: EventRsvp[], message?: string) => {
    if (!guardBillingWritable()) return;
    if (batch.length === 0) return;
    const byKey = new Map<string, EventRsvp>();
    for (const r of dataset.eventRsvps) {
      byKey.set(`${r.eventId}::${r.athleteId}`, r);
    }
    for (const r of batch) {
      byKey.set(`${r.eventId}::${r.athleteId}`, r);
    }
    const nextDataset: AppDataset = { ...dataset, eventRsvps: Array.from(byKey.values()) };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user) {
      let queue = enqueueSyncOp({ type: 'upsert_event_rsvp', payload: batch[0] });
      for (let i = 1; i < batch.length; i += 1) {
        queue = enqueueSyncOp({ type: 'upsert_event_rsvp', payload: batch[i] });
      }
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(message ?? `Saved ${batch.length} meet registrations!`);
  };

  const handleSaveResultsBatch = (batch: RaceResult[]) => {
    if (!guardBillingWritable()) return;
    if (batch.length === 0) return;
    const stampedBatch = batch.map((r) => ({
      ...r,
      programId: r.programId ?? activeProgramId,
    }));
    const byId = new Map<string, RaceResult>();
    for (const r of dataset.results) byId.set(r.id, r);
    for (const r of stampedBatch) byId.set(r.id, r);

    const nextResults = [...byId.values()].sort((a, b) => b.raceDate.localeCompare(a.raceDate));
    const nextDataset: AppDataset = { ...dataset, results: nextResults };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_results_batch', payload: stampedBatch });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Saved ${stampedBatch.length} race result${stampedBatch.length === 1 ? '' : 's'}`);
  };

  const handleUpdateAthlete = (updated: Athlete) => {
    if (!guardBillingWritable()) return;
    const existingAthlete = dataset.athletes.find((a) => a.id === updated.id);
    if (existingAthlete && !existingAthlete.isActive && updated.isActive && !guardRosterCapacity()) {
      return;
    }
    const stamped = normalizeAthleteForState({
      ...updated,
      programId: updated.programId ?? activeProgramId,
    });
    setDataset((prev) => {
      const nextAthletes = prev.athletes.map((a) => (a.id === stamped.id ? stamped : a));
      const nextDataset: AppDataset = { ...prev, athletes: nextAthletes };
      persistLocalBundle(nextDataset);
      return nextDataset;
    });

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'update_athlete', payload: stamped });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Updated ${stamped.displayName}`);
  };

  const handleAddAthlete = (created: Athlete) => {
    if (!guardBillingWritable()) return;
    const isExisting = dataset.athletes.some((a) => a.id === created.id);
    if (!isExisting && created.isActive && !guardRosterCapacity()) return;
    const stamped = normalizeAthleteForState({
      ...created,
      programId: created.programId ?? activeProgramId,
    });
    setDataset((prev) => {
      const exists = prev.athletes.some((a) => a.id === stamped.id);
      const nextAthletes = exists
        ? prev.athletes.map((a) => (a.id === stamped.id ? stamped : a))
        : [...prev.athletes, stamped];
      const nextDataset: AppDataset = { ...prev, athletes: nextAthletes };
      persistLocalBundle(nextDataset);
      return nextDataset;
    });

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_athlete', payload: stamped });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Added ${stamped.displayName}`);
  };

  const handleBulkImportAthletes = ({
    created,
    updated,
  }: {
    created: Athlete[];
    updated: Athlete[];
  }) => {
    if (!guardBillingWritable()) return;
    if (created.length === 0 && updated.length === 0) return;

    const currentActive = dataset.athletes.filter(
      (a) => (a.programId ?? activeProgramId) === activeProgramId && a.isActive
    ).length;
    const netNewActive = created.filter((a) => a.isActive).length;
    if (programAthleteLimit != null && currentActive + netNewActive > programAthleteLimit) {
      showToast(
        `Active roster limit (${programAthleteLimit}) exceeded. Trim selections or upgrade in Settings → Billing & Plan.`
      );
      return;
    }

    const stampedCreated = created.map((a) =>
      normalizeAthleteForState({ ...a, programId: a.programId ?? activeProgramId })
    );
    const stampedUpdated = updated.map((a) =>
      normalizeAthleteForState({ ...a, programId: a.programId ?? activeProgramId })
    );
    const updatedMap = new Map(stampedUpdated.map((a) => [a.id, a]));

    setDataset((prev) => {
      const mergedExisting = prev.athletes.map((a) => updatedMap.get(a.id) ?? a);
      const existingIds = new Set(mergedExisting.map((a) => a.id));
      const uniqueCreated = stampedCreated.filter((a) => !existingIds.has(a.id));
      const nextDataset: AppDataset = {
        ...prev,
        athletes: [...mergedExisting, ...uniqueCreated],
      };
      persistLocalBundle(nextDataset);
      return nextDataset;
    });

    if (isCloudSession && session?.user) {
      let queue = loadSyncQueue();
      for (const a of stampedUpdated) {
        queue = enqueueSyncOp({ type: 'update_athlete', payload: a });
      }
      for (const a of stampedCreated) {
        queue = enqueueSyncOp({ type: 'upsert_athlete', payload: a });
      }
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    const parts: string[] = [];
    if (stampedCreated.length > 0) parts.push(`imported ${stampedCreated.length} new`);
    if (stampedUpdated.length > 0) parts.push(`updated/merged ${stampedUpdated.length}`);
    showToast(`Roster import: ${parts.join(', ')}`);
  };

  const handleDeleteAthlete = (athlete: Athlete) => {
    if (!guardBillingWritable()) return;
    setDataset((prev) => {
      const nextDataset: AppDataset = {
        ...prev,
        athletes: prev.athletes.filter((a) => a.id !== athlete.id),
        workouts: prev.workouts.filter((w) => w.athleteId !== athlete.id),
        workoutLogs: prev.workoutLogs.filter((l) => l.athleteId !== athlete.id),
        results: prev.results.filter((r) => r.athleteId !== athlete.id),
        eventRsvps: prev.eventRsvps.filter((r) => r.athleteId !== athlete.id),
      };
      persistLocalBundle(nextDataset);
      return nextDataset;
    });

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({
        type: 'delete_athlete',
        payload: { athleteId: athlete.id },
      });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Deleted ${athlete.displayName} from roster`);
  };

  const handleSaveCoach = (coach: Coach) => {
    if (!guardBillingWritable()) return;
    const stamped: Coach = {
      ...coach,
      programId: coach.programId ?? activeProgramId,
    };
    const exists = dataset.coaches.some((c) => c.id === stamped.id);
    const nextCoaches = exists
      ? dataset.coaches.map((c) => (c.id === stamped.id ? stamped : c))
      : [...dataset.coaches, stamped];
    const nextDataset: AppDataset = { ...dataset, coaches: nextCoaches };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user && isCoach) {
      const queue = enqueueSyncOp({ type: 'upsert_coach', payload: stamped });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(exists ? `Updated ${stamped.displayName}` : `Added coach ${stamped.displayName}`);
  };

  const handlePromoteAthleteToCoach = async (
    athlete: Athlete,
    roleTitle: string,
    email: string
  ) => {
    if (!guardBillingWritable()) return;
    const cleanRole = roleTitle.trim() || 'Coach';
    const cleanEmail = email.trim().toLowerCase();
    if (isCloudSession && session?.user) {
      try {
        const res = await promoteAthleteToCoachInCloud({
          athlete,
          roleTitle: cleanRole,
          email: cleanEmail,
          programId: activeProgramId,
        });
        await refreshFromCloud(session.user.id);
        showToast(
          res.upgradedUsers > 0
            ? `Moved ${athlete.displayName} to Coaching Staff and upgraded ${res.upgradedUsers} account`
            : `Moved ${athlete.displayName} to Coaching Staff`
        );
      } catch (err) {
        showToast(formatSyncError(err, 'Unable to promote athlete to coach'));
      }
      return;
    }

    const newCoach: Coach = {
      id: `COACH-${Date.now().toString(36).toUpperCase()}`,
      programId: activeProgramId,
      firstName: athlete.firstName,
      lastName: athlete.lastName,
      displayName: athlete.displayName,
      email: cleanEmail || athlete.email || `coach-${athlete.id.toLowerCase()}@local.coach`,
      roleTitle: cleanRole,
      isActive: true,
    };
    const nextDataset: AppDataset = {
      ...dataset,
      coaches: [...dataset.coaches, newCoach],
      athletes: dataset.athletes.map((a) =>
        a.id === athlete.id ? { ...a, isActive: false } : a
      ),
    };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    showToast(`Moved ${athlete.displayName} to Coaching Staff`);
  };

  const handleDemoteCoachToAthlete = async (coach: Coach) => {
    if (!guardBillingWritable()) return;
    if (!guardRosterCapacity()) return;
    const defaultGroup = bandIds[0] ?? 'Blue';
    if (isCloudSession && session?.user) {
      try {
        await demoteCoachToAthleteInCloud({
          coach,
          trainingGroup: defaultGroup,
          programId: activeProgramId,
        });
        await refreshFromCloud(session.user.id);
        showToast(`Moved ${coach.displayName} to ${isAdultMode ? 'Runner' : 'Athlete'} roster`);
      } catch (err) {
        showToast(formatSyncError(err, 'Unable to move coach to athlete roster'));
      }
      return;
    }

    const existingAth = dataset.athletes.find(
      (a) =>
        (a.programId ?? 'cathedral') === activeProgramId &&
        a.firstName.toLowerCase() === coach.firstName.toLowerCase() &&
        a.lastName.toLowerCase() === coach.lastName.toLowerCase()
    );
    const nextAthletes = existingAth
      ? dataset.athletes.map((a) =>
          a.id === existingAth.id ? { ...a, isActive: true } : a
        )
      : [
          ...dataset.athletes,
          {
            id: `ATH-${Date.now().toString(36).toUpperCase()}`,
            programId: activeProgramId,
            firstName: coach.firstName,
            lastName: coach.lastName,
            displayName: coach.displayName,
            aliases: [],
            gradYear: null,
            gender: 'X' as const,
            trainingGroup: defaultGroup,
            postseasonGroup: null,
            manualVdot: null,
            isActive: true,
            ...(coach.email ? { email: coach.email } : {}),
          },
        ];

    const nextDataset: AppDataset = {
      ...dataset,
      coaches: dataset.coaches.map((c) =>
        c.id === coach.id ? { ...c, isActive: false } : c
      ),
      athletes: nextAthletes,
    };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    showToast(`Moved ${coach.displayName} to ${isAdultMode ? 'Runner' : 'Athlete'} roster`);
  };

  const handleSaveInviteCode = (invite: TeamInviteCode) => {
    if (!guardBillingWritable()) return;
    const stamped: TeamInviteCode = {
      ...invite,
      programId: invite.programId ?? activeProgramId,
    };
    const existing = dataset.inviteCodes ?? [];
    const exists = existing.some((c) => c.code === stamped.code);
    const nextCodes = exists
      ? existing.map((c) => (c.code === stamped.code ? stamped : c))
      : [stamped, ...existing];
    const nextDataset: AppDataset = { ...dataset, inviteCodes: nextCodes };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_invite_code', payload: stamped });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Invite code ${stamped.code} updated`);
  };

  const handleApproveJoinRequest = async (
    req: RosterJoinRequest,
    opts: {
      trainingGroup: string;
      disciplines?: DisciplineId[];
      manualVdot?: number | null;
      linkExistingAthleteId?: string | null;
    }
  ) => {
    if (!guardBillingWritable()) return;
    if (!opts.linkExistingAthleteId && !guardRosterCapacity()) return;
    const resolvedDisciplines =
      opts.disciplines && opts.disciplines.length > 0
        ? opts.disciplines
        : req.disciplines.length > 0
          ? req.disciplines
          : (['distance'] as DisciplineId[]);
    const resolvedGroup =
      opts.trainingGroup ||
      pickDefaultBandForJoinRequest(resolvedDisciplines, teamSettings.trainingBands);

    if (isCloudSession && session?.user) {
      try {
        const res = await approveRosterJoinRequestInCloud({
          requestId: req.id,
          trainingGroup: resolvedGroup,
          disciplines: resolvedDisciplines,
          manualVdot: opts.manualVdot ?? null,
          linkExistingAthleteId: opts.linkExistingAthleteId ?? null,
        });
        await refreshFromCloud(session.user.id);
        showToast(`${res.displayName} added to roster`);
      } catch (err) {
        showToast(formatSyncError(err));
        throw err;
      }
      return;
    }

    const fullName = `${req.firstName} ${req.lastName}`.trim();
    const existingList = dataset.athletes;
    let nextAthletes = existingList;
    if (opts.linkExistingAthleteId) {
      nextAthletes = existingList.map((a) =>
        a.id === opts.linkExistingAthleteId
          ? {
              ...a,
              gradYear: req.gradYear ?? a.gradYear,
              gender: req.gender ?? a.gender,
              trainingGroup: resolvedGroup || a.trainingGroup,
              disciplines: resolvedDisciplines,
              manualVdot: opts.manualVdot ?? a.manualVdot,
              isActive: true,
            }
          : a
      );
    } else {
      const newAthlete: Athlete = {
        id: `ath-${Date.now().toString(36)}`,
        programId: req.programId || activeProgramId,
        firstName: req.firstName,
        lastName: req.lastName,
        displayName: fullName || req.email,
        aliases: [],
        gradYear: req.gradYear ?? null,
        gender: req.gender ?? 'X',
        trainingGroup: resolvedGroup,
        postseasonGroup: null,
        manualVdot: opts.manualVdot ?? null,
        isActive: true,
        email: req.email,
        disciplines: resolvedDisciplines,
      };
      nextAthletes = [...existingList, newAthlete];
    }

    const nextRequests = (dataset.joinRequests ?? []).map((r) =>
      r.id === req.id
        ? { ...r, status: 'approved' as const, reviewedAt: new Date().toISOString() }
        : r
    );
    const nextDataset: AppDataset = {
      ...dataset,
      athletes: nextAthletes,
      joinRequests: nextRequests,
    };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    showToast(`${fullName || req.email} added to roster`);
  };

  const handleRejectJoinRequest = async (req: RosterJoinRequest) => {
    if (!guardBillingWritable()) return;
    if (isCloudSession && session?.user) {
      try {
        await rejectRosterJoinRequestInCloud(req.id);
        await refreshFromCloud(session.user.id);
        showToast(`Declined join request from ${req.firstName} ${req.lastName}`.trim());
      } catch (err) {
        showToast(formatSyncError(err));
        throw err;
      }
      return;
    }

    const nextRequests = (dataset.joinRequests ?? []).map((r) =>
      r.id === req.id
        ? { ...r, status: 'rejected' as const, reviewedAt: new Date().toISOString() }
        : r
    );
    const nextDataset: AppDataset = { ...dataset, joinRequests: nextRequests };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    showToast(`Declined join request from ${req.firstName} ${req.lastName}`.trim());
  };

  const handleSaveAnnouncement = (saved: TeamAnnouncement) => {
    if (!guardBillingWritable()) return;
    const stamped: TeamAnnouncement = {
      ...saved,
      programId: saved.programId ?? activeProgramId,
      createdBy: saved.createdBy ?? userProfile?.userId ?? null,
    };
    const existing = dataset.announcements ?? [];
    const exists = existing.some((a) => a.id === stamped.id);
    const nextAnnouncements = exists
      ? existing.map((a) => (a.id === stamped.id ? stamped : a))
      : [stamped, ...existing];
    const nextDataset: AppDataset = { ...dataset, announcements: nextAnnouncements };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user && isCoach) {
      const queue = enqueueSyncOp({ type: 'upsert_announcement', payload: stamped });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(
      exists
        ? 'Announcement updated'
        : stamped.isPinned
          ? 'Announcement posted & pinned!'
          : 'Announcement saved'
    );
  };

  const handleDeleteAnnouncement = (announcementId: string) => {
    if (!guardBillingWritable()) return;
    const nextAnnouncements = (dataset.announcements ?? []).filter(
      (a) => a.id !== announcementId
    );
    const nextReads = (dataset.announcementReads ?? []).filter(
      (r) => r.announcementId !== announcementId
    );
    const nextDataset: AppDataset = {
      ...dataset,
      announcements: nextAnnouncements,
      announcementReads: nextReads,
    };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user && isCoach) {
      const queue = enqueueSyncOp({
        type: 'delete_announcement',
        payload: { announcementId },
      });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast('Announcement deleted');
  };

  const upsertAnnouncementRead = (announcementId: string, dismiss: boolean) => {
    const nowIso = new Date().toISOString();
    const existingReads = dataset.announcementReads ?? [];
    const prev = existingReads.find(
      (r) => r.announcementId === announcementId && r.userId === activeReadUserId
    );
    if (!dismiss && prev?.openedAt) return;

    const record: AnnouncementRead = {
      announcementId,
      userId: activeReadUserId,
      programId: activeProgramId,
      openedAt: prev?.openedAt ?? nowIso,
      dismissedAt: dismiss ? nowIso : (prev?.dismissedAt ?? null),
    };
    const nextReads = prev
      ? existingReads.map((r) =>
          r.announcementId === announcementId && r.userId === activeReadUserId ? record : r
        )
      : [...existingReads, record];

    const nextDataset: AppDataset = { ...dataset, announcementReads: nextReads };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_announcement_read', payload: record });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    if (dismiss) {
      showToast('Announcement cleared');
    }
  };

  const handleSaveTeamSettings = (
    nextSettings: TeamSettings,
    bandReassignments: Record<string, string>
  ) => {
    if (!guardBillingWritable()) return;
    const stamped: TeamSettings = {
      ...sanitizeTeamSettings({
        ...nextSettings,
        programId: activeProgramId,
      }),
      updatedAt: new Date().toISOString(),
    };

    const resolveTargetBand = (orig: string): string => {
      let target = orig;
      let guard = 0;
      while (bandReassignments[target] && guard < 10) {
        target = bandReassignments[target];
        guard++;
      }
      return target;
    };

    const reassignedAthletes: Athlete[] = [];
    const nextAthletes =
      Object.keys(bandReassignments).length > 0
        ? dataset.athletes.map((a) => {
            if ((a.programId ?? 'cathedral') !== activeProgramId) return a;
            const nextGroup = resolveTargetBand(a.trainingGroup);
            if (nextGroup !== a.trainingGroup) {
              const updated = { ...a, trainingGroup: nextGroup };
              reassignedAthletes.push(updated);
              return updated;
            }
            return a;
          })
        : dataset.athletes;

    const prevKnownRoutines = getEffectiveRoutines(dataset.routines, teamSettings, {
      includeHidden: true,
      includeAllBuiltIns: true,
    });
    const nextKnownRoutines = getEffectiveRoutines(dataset.routines, stamped, {
      includeHidden: true,
      includeAllBuiltIns: true,
    });
    const renamedRoutines = buildRenamedRoutineMap(
      prevKnownRoutines,
      nextKnownRoutines
    );
    const nextAllowedRoutineNames = buildAllowedRoutineNameSet(nextKnownRoutines);

    const cleanedWorkouts: Workout[] = [];
    const nextWorkouts = dataset.workouts.map((w) => {
      if ((w.programId ?? 'cathedral') !== activeProgramId) return w;
      const res = reconcileWorkoutRoutines(w, {
        allowedRoutineNames: nextAllowedRoutineNames,
        renamedRoutines,
      });
      if (res.changed) {
        cleanedWorkouts.push(res.workout);
      }
      return res.workout;
    });

    const cleanedTemplates: PlanTemplate[] = [];
    const nextTemplates = (dataset.planTemplates ?? []).map((t) => {
      if ((t.programId ?? 'cathedral') !== activeProgramId) return t;
      const res = reconcilePlanTemplateRoutines(t, {
        allowedRoutineNames: nextAllowedRoutineNames,
        renamedRoutines,
      });
      if (res.changed) {
        cleanedTemplates.push(res.template);
      }
      return res.template;
    });

    const nextDataset: AppDataset = {
      ...dataset,
      athletes: nextAthletes,
      workouts: nextWorkouts,
      planTemplates: nextTemplates,
      teamSettings: stamped,
    };

    setTeamSettings(stamped);
    if (!sandboxModeRef.current) {
      saveTeamSettings(stamped);
    }
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user && isCoach) {
      for (const ath of reassignedAthletes) {
        enqueueSyncOp({ type: 'update_athlete', payload: ath });
      }
      for (const w of cleanedWorkouts) {
        enqueueSyncOp({ type: 'upsert_workout', payload: w });
      }
      for (const tpl of cleanedTemplates) {
        enqueueSyncOp({ type: 'upsert_plan_template', payload: tpl });
      }
      const queue = enqueueSyncOp({ type: 'upsert_team_settings', payload: stamped });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    const summaryParts: string[] = [];
    if (reassignedAthletes.length > 0) {
      summaryParts.push(
        `${reassignedAthletes.length} ${isAdultMode ? 'runner' : 'athlete'}${reassignedAthletes.length === 1 ? '' : 's'} moved`
      );
    }
    if (cleanedWorkouts.length > 0) {
      summaryParts.push(
        `${cleanedWorkouts.length} workout${cleanedWorkouts.length === 1 ? '' : 's'} updated`
      );
    }
    if (cleanedTemplates.length > 0) {
      summaryParts.push(
        `${cleanedTemplates.length} template${cleanedTemplates.length === 1 ? '' : 's'} updated`
      );
    }

    showToast(
      summaryParts.length > 0
        ? `Settings saved (${summaryParts.join(', ')})`
        : 'Program settings saved'
    );
  };

  const handleChangeVdotMode = (mode: VdotPreferenceMode, nextCustom: number | null) => {
    setVdotMode(mode);
    setCustomVdot(nextCustom);
    if (isCloudSession && session?.user && userProfile) {
      const nextProfile: UserProfile = {
        ...userProfile,
        preferredVdotMode: mode,
        customVdot: nextCustom,
      };
      setUserProfile(nextProfile);
      persistLocalBundle(dataset, nextProfile);
      const queue = enqueueSyncOp({
        type: 'upsert_user_preferences',
        payload: {
          userId: userProfile.userId,
          theme,
          preferredVdotMode: mode,
          customVdot: nextCustom,
        },
      });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }
  };

  const handleSaveUserWeatherOverride = (next: WeatherLocationPreference | null) => {
    setUserWeatherOverride(next);
    if (!sandboxModeRef.current) {
      saveUserWeatherOverride(next);
    }
    if (isCloudSession && session?.user && userProfile) {
      const nextProfile: UserProfile = {
        ...userProfile,
        weatherOverride: next,
      };
      setUserProfile(nextProfile);
      persistLocalBundle(dataset, nextProfile);
      const queue = enqueueSyncOp({
        type: 'upsert_user_preferences',
        payload: {
          userId: userProfile.userId,
          theme,
          preferredVdotMode: vdotMode,
          customVdot: customVdot,
          weatherOverride: next,
        },
      });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }
    showToast(next ? `Weather location set to ${next.label}` : 'Using coach default weather');
  };

  const handleOpenRoutine = (routineName: string, stridesOverride?: string) => {
    const lower = routineName.toLowerCase();
    const match =
      effectiveRoutines.find((r) => r.name.toLowerCase() === lower) ??
      ALL_BUILT_IN_ROUTINES.find((r) => r.name.toLowerCase() === lower) ??
      effectiveRoutines[0];
    if (!match) return;
    setDrawerRoutine({ routine: match, stridesOverride });
  };

  const handleSaveCoachFeedback = (logId: string, coachFeedback: string) => {
    if (!guardBillingWritable()) return;
    const coachFeedbackAt = new Date().toISOString();
    const nextLogs = dataset.workoutLogs.map((l) =>
      l.id === logId ? { ...l, coachFeedback, coachFeedbackAt } : l
    );
    const nextDataset: AppDataset = { ...dataset, workoutLogs: nextLogs };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user && isCoach) {
      const queue = enqueueSyncOp({
        type: 'save_coach_feedback',
        payload: { logId, coachFeedback, coachFeedbackAt },
      });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(coachFeedback ? 'Coach note saved' : 'Coach note cleared');
  };

  const handleSaveSeason = (
    savedSeason: Season,
    options?: { applySportDefaults?: boolean; syncMilestoneEvents?: boolean }
  ) => {
    if (!guardBillingWritable()) return;
    const stamped: Season = {
      ...savedSeason,
      programId: savedSeason.programId ?? activeProgramId,
    };
    const exists = dataset.seasons.some((s) => s.id === stamped.id);
    const updatedOtherDeactivated = dataset.seasons.map((s) => {
      if ((s.programId ?? 'cathedral') !== activeProgramId) return s;
      if (s.id === stamped.id) return stamped;
      return stamped.isActive ? { ...s, isActive: false } : s;
    });
    const nextSeasons = exists ? updatedOtherDeactivated : [stamped, ...updatedOtherDeactivated];

    let nextTeamSettings = teamSettings;
    let appliedSportDefaults = false;
    if (!isAdultMode && options?.applySportDefaults) {
      const patch = buildSportDefaultTeamSettingsPatch(stamped.sport, teamSettings);
      nextTeamSettings = {
        ...sanitizeTeamSettings({
          ...teamSettings,
          ...patch,
          programId: activeProgramId,
        }),
        updatedAt: new Date().toISOString(),
      };
      appliedSportDefaults = true;
    }

    let syncedMilestoneEvents: TeamEvent[] = [];
    let nextEvents = dataset.events;
    if (!isAdultMode && options?.syncMilestoneEvents !== false) {
      syncedMilestoneEvents = buildSeasonMilestoneEvents(stamped, dataset.events, {
        teamLevel: nextTeamSettings.teamLevel,
        meetEventDefaults: nextTeamSettings.meetEventDefaults,
      }).map((evt) => ({
        ...evt,
        programId: evt.programId ?? activeProgramId,
      }));
      if (syncedMilestoneEvents.length > 0) {
        const milestoneById = new Map(syncedMilestoneEvents.map((e) => [e.id, e]));
        const updatedExisting = dataset.events.map((e) => milestoneById.get(e.id) ?? e);
        const existingIdSet = new Set(dataset.events.map((e) => e.id));
        const newlyAdded = syncedMilestoneEvents.filter((e) => !existingIdSet.has(e.id));
        nextEvents = [...updatedExisting, ...newlyAdded].sort((a, b) =>
          a.eventDate.localeCompare(b.eventDate)
        );
      }
    }

    const nextDataset: AppDataset = {
      ...dataset,
      seasons: nextSeasons,
      events: nextEvents,
      ...(appliedSportDefaults ? { teamSettings: nextTeamSettings } : {}),
    };
    if (appliedSportDefaults) {
      setTeamSettings(nextTeamSettings);
      if (!sandboxModeRef.current) {
        saveTeamSettings(nextTeamSettings);
      }
    }
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isCloudSession && session?.user && isCoach) {
      for (const s of nextSeasons) {
        if ((s.programId ?? 'cathedral') !== activeProgramId) continue;
        if (s.id === stamped.id || stamped.isActive) {
          enqueueSyncOp({ type: 'upsert_season', payload: s });
        }
      }
      if (appliedSportDefaults) {
        enqueueSyncOp({ type: 'upsert_team_settings', payload: nextTeamSettings });
      }
      for (const evt of syncedMilestoneEvents) {
        enqueueSyncOp({ type: 'upsert_event', payload: evt });
      }
      setPendingOpsCount(loadSyncQueue().length);
      syncAfterQueue();
    }

    const summaryExtras: string[] = [];
    if (appliedSportDefaults) {
      summaryExtras.push(`${stamped.sport} defaults applied`);
    }
    if (syncedMilestoneEvents.length > 0) {
      summaryExtras.push(
        `${syncedMilestoneEvents.length} calendar event${syncedMilestoneEvents.length === 1 ? '' : 's'} synced`
      );
    }
    showToast(
      summaryExtras.length > 0
        ? `Saved "${stamped.name}" (${summaryExtras.join(' • ')})`
        : `Saved season "${stamped.name}"`
    );
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      liveDemoModeRef.current = false;
      sandboxModeRef.current = false;
      realSnapshotRef.current = null;
      setLiveDemoMode(false);
      setAdminPreviewTarget(null);
      await signOutSupabaseSession(getSupabaseClient());
      clearPendingInviteCode();
      setPendingInviteCode(null);
      clearLocalCacheAndQueue();
      loadedCloudUidRef.current = null;
      setUserProfile(null);
      setSession(null);
      setProfileLoaded(true);
      setPendingOpsCount(0);
      setSyncError(null);
      setUserWeatherOverride(null);
      setApproxLocation(null);
      setCoachViewAsAthleteId(null);
      setParentLinks([]);
      setParentInvites([]);
      setParentLinksLoaded(false);
      setSelectedParentAthleteId(null);
      setMessageThreads([]);
      setTeamMessages([]);
      setMessageReads([]);
      setDataset(buildDemoDataset());
      setTeamSettings(sanitizeTeamSettings({ ...DEFAULT_TEAM_SETTINGS }));
      setHasEnteredDemo(false);
      appliedCoachDefaultRef.current = false;
      setActiveTab('schedule');
    } finally {
      setSigningOut(false);
    }
  };

  const handleDeleteMyAccount = async () => {
    await deleteMyAccountInCloud();
    await handleSignOut();
    showToast('Your account has been permanently deleted.');
  };

  const logModalPrefill = useMemo(() => {
    if (!logModalState.workout) {
      return { minutes: null, miles: null, totalMeters: null, highIntensityMeters: null };
    }
    const rx = isAdultMode
      ? resolveAdultWorkoutPrescription(logModalState.workout)
      : resolveGroupPrescription(
          logModalState.workout,
          currentAthlete.trainingGroup,
          false,
          teamSettings.trainingBands
        );
    const est = estimatePrescribedMinutesAndMiles(rx, activeVdotEntry);
    const sprintEst = estimatePrescribedSprintMeters(
      'structured' in rx ? rx : undefined,
      'workoutCategory' in rx && rx.workoutCategory
        ? rx.workoutCategory
        : logModalState.workout.workoutCategory
    );
    return {
      minutes: est.minutes,
      miles: est.miles,
      totalMeters: sprintEst.totalMeters > 0 ? sprintEst.totalMeters : null,
      highIntensityMeters:
        sprintEst.highIntensityMeters > 0 ? sprintEst.highIntensityMeters : null,
    };
  }, [logModalState.workout, isAdultMode, currentAthlete.trainingGroup, teamSettings.trainingBands, activeVdotEntry]);

  const currentAthleteDisciplines = useMemo(
    () => getAthleteDisciplines(currentAthlete, teamSettings.trainingBands),
    [currentAthlete, teamSettings.trainingBands]
  );
  const currentAthleteSprintPrs = useMemo(
    () => extractAthleteSprintPrs(programResults, currentAthlete.id),
    [programResults, currentAthlete.id]
  );
  const isCurrentAthleteSprintOnly =
    !isAdultMode &&
    currentAthleteDisciplines.length > 0 &&
    !currentAthleteDisciplines.includes('distance') &&
    !currentAthleteDisciplines.includes('mid_distance');

  const unackedCount = programLogs.filter(
    (l) => l.injuryFlag !== 'None' && !l.injuryAcknowledgedAt
  ).length;
  const coachAlertCount = unackedCount + pendingJoinRequests.length;
  const isCoachWorkspaceView =
    isCoach && (activeTab === 'coach' || activeTab === 'settings' || activeTab === 'messages');
  const isHeadCoachOwner = useMemo(
    () =>
      isHeadCoachOrOwner({
        isAdmin,
        currentUserId: userProfile?.userId ?? null,
        currentCoach: currentCoachRecord,
        coaches: programCoaches,
        subscription: programSubscription,
      }),
    [isAdmin, userProfile?.userId, currentCoachRecord, programCoaches, programSubscription]
  );

  const defaultDemoMessaging = useMemo(() => {
    const sampleThreadId = `demo-team-${activeProgramId}`;
    const sampleMsgAt = `${todayIso}T14:00:00.000Z`;
    const sampleThread: MessageThread = {
      id: sampleThreadId,
      programId: activeProgramId,
      threadType: 'team',
      targetGroup: null,
      athleteId: null,
      title: `${teamSettings.teamName} Channel`,
      allowAthleteReplies: true,
      createdBy: 'demo-coach',
      createdAt: sampleMsgAt,
      updatedAt: sampleMsgAt,
    };
    const sampleMessage: TeamMessage = {
      id: `demo-msg-${activeProgramId}`,
      threadId: sampleThreadId,
      programId: activeProgramId,
      senderUserId: 'demo-coach',
      senderRole: 'coach',
      senderName: 'Coach Demo',
      body: 'Welcome to FERPA-safe Team Messaging. Parents automatically have read-only visibility on all team, group, and coach threads.',
      flaggedBy: null,
      flagReason: '',
      flaggedAt: null,
      flagResolvedAt: null,
      flagResolvedBy: null,
      retractedAt: null,
      retractedBy: null,
      createdAt: sampleMsgAt,
    };
    return { threads: [sampleThread], messages: [sampleMessage], reads: [] as MessageRead[] };
  }, [activeProgramId, teamSettings.teamName, todayIso]);

  const demoMessaging = demoMessagingByProgram[activeProgramId] ?? defaultDemoMessaging;
  const effectiveThreads = isCloudSession ? messageThreads : demoMessaging.threads;
  const effectiveMessages = isCloudSession ? teamMessages : demoMessaging.messages;
  const effectiveReads = isCloudSession ? messageReads : demoMessaging.reads;
  const effectiveMessagingEnabled = Boolean(teamSettings.messagingEnabled);
  const showMessagesTab = isCoach || effectiveMessagingEnabled || effectiveThreads.length > 0;
  const unreadMessagesCount = useMemo(
    () =>
      countUnreadThreads(
        effectiveThreads,
        effectiveMessages,
        effectiveReads,
        userProfile?.userId ?? (isCoach ? 'demo-coach' : currentAthlete.id)
      ),
    [
      effectiveThreads,
      effectiveMessages,
      effectiveReads,
      userProfile?.userId,
      isCoach,
      currentAthlete.id,
    ]
  );
  const athleteGoalRaceCountdown = useMemo(
    () =>
      isAdultMode
        ? computeNextGoalRaceCountdown(programEvents, currentAthlete.id, todayIso)
        : null,
    [isAdultMode, programEvents, currentAthlete.id, todayIso]
  );
  const currentGroupLabel = useMemo(
    () => getBandDisplayName(currentAthlete.trainingGroup, teamSettings.trainingBands),
    [currentAthlete.trainingGroup, teamSettings.trainingBands]
  );
  const athleteMetricBadge = isCurrentAthleteSprintOnly
    ? currentAthleteSprintPrs.primaryPr
      ? `${currentAthleteSprintPrs.primaryPr.distance} ${currentAthleteSprintPrs.primaryPr.formattedTime}`
      : 'Sprint / Hurdles'
    : `VDOT ${activeVdotEntry.vdot}`;

  // Loading gate only while checking Supabase session
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-sm font-semibold text-[var(--text-secondary)]">
        Loading {PLATFORM_NAME}...
      </div>
    );
  }

  // Auth gate (Supabase configured) or Demo selector on first visit
  if (isCloudSession && !session) {
    return (
      <AuthView
        mode="sign_in"
        athletes={programAthletes}
        userProfile={null}
        teamSettings={teamSettings}
        initialInviteCode={pendingInviteCode}
        initialStartCoach={startCoachCheckoutFlow}
        onClearInviteCode={() => {
          clearPendingInviteCode();
          setPendingInviteCode(null);
        }}
        onClaimSuccess={async () => {}}
        onSelectDemoMode={(role, athleteId, programId) => {
          enterLiveDemo(programId ?? 'cathedral', role);
          if (athleteId) setDemoAthleteId(athleteId);
        }}
        onEnterLiveDemo={enterLiveDemo}
      />
    );
  }

  if (isCloudSession && session && !profileLoaded && !userProfile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-sm font-semibold text-[var(--text-secondary)]">
        Loading your {PLATFORM_NAME} profile...
      </div>
    );
  }

  if (isCloudSession && session && profileLoaded && !userProfile && syncError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-canvas)]">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-xl space-y-4">
          <h2 className="text-base font-bold text-[var(--rose)]">
            Unable to Load Profile
          </h2>
          <p className="text-xs text-[var(--text-secondary)] bg-[var(--rose-soft)] p-3 rounded-xl">
            {syncError}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void refreshFromCloud(session.user.id)}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-semibold"
            >
              Retry Sync
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="py-2.5 px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-semibold"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    isCloudSession &&
    session &&
    profileLoaded &&
    !isAdmin &&
    (userProfile?.isSuspended || teamSettings.isSuspended)
  ) {
    const isAccountSuspended = Boolean(userProfile?.isSuspended);
    const reason = isAccountSuspended
      ? userProfile?.suspendedReason
      : teamSettings.suspendedReason;
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-canvas)]">
        <div className="w-full max-w-md rounded-2xl border border-[var(--rose)]/40 bg-[var(--bg-card)] p-6 shadow-xl space-y-4">
          <div className="flex items-center gap-2.5 text-[var(--rose)]">
            <Ban className="w-5 h-5 shrink-0" />
            <h2 className="text-base font-extrabold">
              {isAccountSuspended ? 'Account Suspended' : 'Workspace Suspended'}
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {isAccountSuspended
              ? `Access for ${userProfile?.email ?? 'this account'} has been paused by the ${PLATFORM_NAME} administrator.`
              : `Access to the ${teamSettings.teamName} workspace has been paused by the ${PLATFORM_NAME} administrator.`}
          </p>
          {reason && (
            <p className="text-xs font-semibold text-[var(--rose)] bg-[var(--rose-soft)] p-3 rounded-xl">
              Reason: {reason}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void refreshFromCloud(session.user.id)}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-sm font-semibold"
            >
              Refresh Status
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="py-2.5 px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-semibold"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isCloudSession && session && profileLoaded && isParent && !parentLinksLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-sm font-semibold text-[var(--text-secondary)]">
        Loading Parent Access...
      </div>
    );
  }

  if (
    isCloudSession &&
    session &&
    profileLoaded &&
    (!userProfile ||
      (!userProfile.athleteId && !isCoach && !(isParent && parentLinks.length > 0)))
  ) {
    return (
      <AuthView
        mode="claim_profile"
        athletes={programAthletes}
        userProfile={userProfile}
        teamSettings={teamSettings}
        initialInviteCode={pendingInviteCode}
        initialStartCoach={startCoachCheckoutFlow}
        onClearInviteCode={() => {
          clearPendingInviteCode();
          setPendingInviteCode(null);
        }}
        onClaimSuccess={async () => {
          clearPendingInviteCode();
          setPendingInviteCode(null);
          saveSyncQueue([]);
          setPendingOpsCount(0);
          setSyncError(null);
          loadedCloudUidRef.current = null;
          await refreshFromCloud(session.user.id);
        }}
        onSelectDemoMode={(role, athleteId, programId) => {
          enterLiveDemo(programId ?? 'cathedral', role);
          if (athleteId) setDemoAthleteId(athleteId);
        }}
        onEnterLiveDemo={enterLiveDemo}
        onSignOut={handleSignOut}
        onDeleteAccount={
          isCloudSession && userProfile?.role !== 'admin' ? handleDeleteMyAccount : undefined
        }
      />
    );
  }

  if (!isSupabaseConfigured && !liveDemoMode && !hasEnteredDemo && !initialCache) {
    return (
      <AuthView
        mode="demo_only"
        athletes={programAthletes}
        userProfile={null}
        teamSettings={teamSettings}
        demoProgramId={demoProgramId}
        demoWorkspaces={[
          {
            programId: 'cathedral',
            label: 'Northridge Track & XC',
            badge: 'High School Team',
          },
          {
            programId: 'demo-adult-coach',
            label: 'Summit Endurance',
            badge: 'Adult 1-on-1 Coaching',
          },
        ]}
        onSwitchDemoProgram={handleSwitchDemoProgram}
        onClaimSuccess={async () => {}}
        onSelectDemoMode={(role, athleteId, programId) => {
          const targetProgram = programId ?? demoProgramId;
          setDemoRole(role);
          setDemoAthleteId(athleteId);
          setDemoProgramId(targetProgram);
          saveDemoIdentity({ role, athleteId, programId: targetProgram });
          setTeamSettings(
            loadTeamSettings(targetProgram, DEMO_PROGRAM_SETTINGS[targetProgram])
          );
          setHasEnteredDemo(true);
          if (role === 'coach') setActiveTab('coach');
        }}
      />
    );
  }

  const showCoachSidebarScope =
    isCoachWorkspaceView &&
    !isAdultMode &&
    (enabledDisciplines.length > 1 || enabledDisciplines.some((d) => d !== 'distance'));

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-24 lg:pb-8 lg:pl-64 print:pl-0">
      {/* Desktop Left Sidebar: Coach Studio vs Athlete / Runner Studio */}
      {isCoachWorkspaceView ? (
        <aside
          aria-label="Coach Studio Navigation"
          className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 z-30 border-r border-[var(--border-subtle)] bg-[var(--bg-card)]/95 backdrop-blur-md justify-between print-hide"
        >
          <div className="flex flex-col min-h-0 flex-1">
            {/* Top Brand Block */}
            <div className="bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)] px-4 py-3.5 space-y-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <TeamLogo settings={teamSettings} size="sm" />
                <div className="min-w-0">
                  <div className="text-sm font-extrabold tracking-tight truncate leading-tight">
                    {teamSettings.teamName}
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--brand-accent)] mt-0.5">
                    {isAdultMode ? 'Adult Coach Studio' : 'Coach Studio'}
                  </div>
                </div>
              </div>
              {activeSeason?.name && (
                <div className="inline-flex max-w-full items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 text-[11px] font-semibold truncate">
                  <CalendarRange className="w-3 h-3 text-[var(--brand-accent)] shrink-0" />
                  <span className="truncate">{activeSeason.name}</span>
                </div>
              )}
            </div>

            {/* Navigation Groups */}
            <div className="p-3 space-y-5 flex-1 overflow-y-auto">
              <nav aria-label="Coaching pillars" className="space-y-1">
                <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Coaching
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveCoachSubtab('home');
                    setActiveTab('coach');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition ${
                    activeTab === 'coach' && activeCoachSubtab === 'home'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <LayoutDashboard className="w-4 h-4 shrink-0" />
                    <span className="truncate">Home</span>
                  </span>
                  {unackedCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--rose)] text-white tabular-nums shrink-0">
                      {unackedCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveCoachSubtab('plan');
                    setActiveTab('coach');
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition ${
                    activeTab === 'coach' && activeCoachSubtab === 'plan'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                  }`}
                >
                  <CalendarRange className="w-4 h-4 shrink-0" />
                  <span className="truncate">Plan</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveCoachSubtab('team');
                    setActiveTab('coach');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition ${
                    activeTab === 'coach' && activeCoachSubtab === 'team'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Users className="w-4 h-4 shrink-0" />
                    <span className="truncate">Team</span>
                  </span>
                  {pendingJoinRequests.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--brand-primary)] text-[var(--brand-on-primary)] tabular-nums shrink-0">
                      {pendingJoinRequests.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveCoachSubtab('compete');
                    setActiveTab('coach');
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition ${
                    activeTab === 'coach' && activeCoachSubtab === 'compete'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                  }`}
                >
                  <Trophy className="w-4 h-4 shrink-0" />
                  <span className="truncate">Compete</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('messages')}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition ${
                    activeTab === 'messages'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <MessageSquare className="w-4 h-4 shrink-0" />
                    <span className="truncate">Messages</span>
                  </span>
                  {unreadMessagesCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--rose)] text-white tabular-nums shrink-0">
                      {unreadMessagesCount}
                    </span>
                  )}
                </button>
              </nav>

              <nav aria-label="Program settings" className="space-y-1">
                <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Program
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialSubtab('branding');
                    setSettingsNavNonce(Date.now());
                    setActiveTab('settings');
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition ${
                    activeTab === 'settings' && activeSettingsArea === 'settings'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                  }`}
                >
                  <SettingsIcon className="w-4 h-4 shrink-0" />
                  <span className="truncate">Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialSubtab('billing');
                    setSettingsNavNonce(Date.now());
                    setActiveTab('settings');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition ${
                    activeTab === 'settings' && activeSettingsArea === 'billing'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <CreditCard className="w-4 h-4 shrink-0" />
                    <span className="truncate">Billing &amp; Plan</span>
                  </span>
                  {programSubscription && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase shrink-0 ${
                        programSubscription.status === 'active'
                          ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                          : programSubscription.status === 'grace' ||
                              programSubscription.status === 'paused'
                            ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                            : 'bg-[var(--rose-soft)] text-[var(--rose)]'
                      }`}
                    >
                      {programSubscription.status === 'grace'
                        ? 'Past Due'
                        : programSubscription.status}
                    </span>
                  )}
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsInitialSubtab('admin');
                      setSettingsNavNonce(Date.now());
                      setActiveTab('settings');
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition ${
                      activeTab === 'settings' && activeSettingsArea === 'admin'
                        ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span className="truncate">Platform Admin</span>
                  </button>
                )}
              </nav>

              {showCoachSidebarScope && (
                <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Discipline Scope
                  </div>
                  <div className="px-2">
                    {isCoachDisciplineLocked ? (
                      <div className="px-2.5 py-1.5 rounded-xl bg-[var(--gold-soft)] border border-[var(--brand-accent)]/40 text-[11px] font-bold text-[var(--text-primary)] truncate">
                        {assignedCoachDisciplines
                          .map((d) => getDisciplineMeta(d).shortLabel)
                          .join(' + ')}
                      </div>
                    ) : (
                      <select
                        aria-label="Sidebar coach discipline scope"
                        value={coachViewAllDisciplines ? 'all' : 'mine'}
                        onChange={(e) => setCoachViewAllDisciplines(e.target.value === 'all')}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)] text-[11px] font-bold text-[var(--text-primary)]"
                      >
                        <option value="mine">
                          My Scope:{' '}
                          {assignedCoachDisciplines
                            .map((d) => getDisciplineMeta(d).shortLabel)
                            .join(' + ')}
                        </option>
                        <option value="all">
                          All Team ({enabledDisciplines.length} groups)
                        </option>
                      </select>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Utility Rail */}
          <div className="border-t border-[var(--border-subtle)] p-3 space-y-2">
            <button
              type="button"
              onClick={() => setActiveTab('schedule')}
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-accent)] text-xs font-semibold flex items-center gap-2 text-[var(--text-primary)] transition"
            >
              <Eye className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
              <span className="truncate">
                View as {isAdultMode ? 'Runner' : 'Athlete'}
              </span>
            </button>

            {!isCloudSession && (
              <button
                type="button"
                onClick={() => {
                  const nextRole = demoRole === 'coach' ? 'athlete' : 'coach';
                  setDemoRole(nextRole);
                  if (!sandboxModeRef.current) {
                    saveDemoIdentity({
                      role: nextRole,
                      athleteId: demoAthleteId,
                      programId: demoProgramId,
                    });
                  }
                  setActiveTab(nextRole === 'athlete' ? 'schedule' : 'coach');
                }}
                className="w-full h-8 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold text-[var(--text-secondary)] truncate transition"
              >
                Switch to Demo {isAdultMode ? 'Runner' : 'Athlete'}
              </button>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (isCloudSession && session?.user) {
                    void refreshFromCloud(session.user.id);
                  } else {
                    setSettingsInitialSubtab('account');
                    setSettingsNavNonce(Date.now());
                    setActiveTab('settings');
                  }
                }}
                className="flex-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px] font-medium text-[var(--text-secondary)] flex items-center gap-1.5 truncate hover:border-[var(--brand-accent)] transition"
              >
                {!isCloudSession ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    <span className="truncate">Demo Mode</span>
                  </>
                ) : syncStatus === 'offline' ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                    <span className="truncate">Offline</span>
                  </>
                ) : syncStatus === 'syncing' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-[var(--brand-accent)] animate-spin shrink-0" />
                    <span className="truncate">Syncing...</span>
                  </>
                ) : syncStatus === 'error' ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--rose)] shrink-0" />
                    <span className="truncate text-[var(--rose)]">Sync Error</span>
                  </>
                ) : (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-[var(--emerald)] shrink-0" />
                    <span className="truncate">
                      {pendingOpsCount > 0 ? `${pendingOpsCount} pending` : 'Synced'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                aria-label="Toggle light or dark theme"
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] flex items-center justify-center text-[var(--text-secondary)] shrink-0 transition"
              >
                {theme === 'dark' ? (
                  <Sun className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                ) : (
                  <Moon className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {Boolean(session?.user) && (
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="w-full h-8 px-3 rounded-lg border border-[var(--rose)]/30 bg-[var(--rose-soft)]/60 hover:bg-[var(--rose-soft)] text-[11px] font-bold text-[var(--rose)] flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowWhatsNew(true)}
              className="w-full text-center text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] pt-0.5 transition"
            >
              {PLATFORM_NAME} &bull; v{LATEST_RELEASE.version}
            </button>
          </div>
        </aside>
      ) : (
        <aside
          aria-label={isAdultMode ? 'Runner Studio Navigation' : 'Athlete Navigation'}
          className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 z-30 border-r border-[var(--border-subtle)] bg-[var(--bg-card)]/95 backdrop-blur-md justify-between print-hide"
        >
          <div className="flex flex-col min-h-0 flex-1">
            {/* Top Brand & Runner Block */}
            <div className="bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)] px-4 py-3.5 space-y-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <TeamLogo settings={teamSettings} size="sm" />
                <div className="min-w-0">
                  <div className="text-sm font-extrabold tracking-tight truncate leading-tight">
                    {currentAthlete.displayName}
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--brand-accent)] mt-0.5 truncate">
                    {isAdultMode ? 'Runner Studio' : teamSettings.teamName}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-[var(--brand-accent)] text-[var(--brand-on-accent)] tabular-nums">
                  {athleteMetricBadge}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/12 truncate max-w-[130px]">
                  {currentGroupLabel}
                  {isAdultMode ? '' : ' Group'}
                </span>
              </div>
            </div>

            {/* Navigation & Goal Race Card */}
            <div className="p-3 space-y-4 flex-1 overflow-y-auto">
              {isAdultMode && athleteGoalRaceCountdown ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('meets')}
                  className="w-full text-left rounded-xl border border-[var(--brand-accent)]/40 bg-[var(--gold-soft)] p-3 space-y-1 hover:border-[var(--brand-accent)] transition"
                >
                  <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">
                    <span className="flex items-center gap-1">
                      <Flag className="w-3 h-3 text-[var(--brand-accent)]" />
                      Goal Race
                    </span>
                    <span className="tabular-nums">
                      {athleteGoalRaceCountdown.weeksUntil === 0
                        ? 'Race Week!'
                        : `${athleteGoalRaceCountdown.weeksUntil}w out`}
                    </span>
                  </div>
                  <div className="text-xs font-bold truncate text-[var(--text-primary)]">
                    {athleteGoalRaceCountdown.event.title}
                  </div>
                  <div className="text-[10px] text-[var(--text-secondary)] truncate tabular-nums">
                    {athleteGoalRaceCountdown.event.eventDate}
                    {athleteGoalRaceCountdown.event.goalTime
                      ? ` • Goal ${athleteGoalRaceCountdown.event.goalTime}`
                      : ''}
                  </div>
                </button>
              ) : (
                activeSeason?.name && (
                  <div className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] flex items-center gap-2 text-[11px] font-semibold text-[var(--text-secondary)]">
                    <CalendarRange className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    <span className="truncate">{activeSeason.name}</span>
                  </div>
                )
              )}

              <nav aria-label="Athlete training sections" className="space-y-1">
                <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Training
                </div>
                {(
                  [
                    { id: 'schedule' as const, label: 'Schedule', icon: Calendar, badge: 0 },
                    { id: 'paces' as const, label: 'Paces', icon: Gauge, badge: 0 },
                    { id: 'progress' as const, label: 'Progress', icon: TrendingUp, badge: 0 },
                    {
                      id: 'meets' as const,
                      label: isAdultMode ? 'Goal Races' : 'Meets & Relays',
                      icon: Flag,
                      badge: 0,
                    },
                    { id: 'log' as const, label: 'Training Log', icon: ClipboardList, badge: 0 },
                    ...(showMessagesTab
                      ? [
                          {
                            id: 'messages' as const,
                            label: 'Messages',
                            icon: MessageSquare,
                            badge: unreadMessagesCount,
                          },
                        ]
                      : []),
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition ${
                        active
                          ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--rose)] text-white tabular-nums shrink-0">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <nav aria-label="Athlete app settings" className="space-y-1">
                <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  App
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialSubtab('account');
                    setSettingsNavNonce(Date.now());
                    setActiveTab('settings');
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition ${
                    activeTab === 'settings'
                      ? 'bg-[var(--gold-soft)] text-[var(--brand-primary)] dark:text-[var(--brand-accent)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-semibold'
                  }`}
                >
                  <SettingsIcon className="w-4 h-4 shrink-0" />
                  <span className="truncate">Settings</span>
                </button>
              </nav>
            </div>
          </div>

          {/* Bottom Utility Rail */}
          <div className="border-t border-[var(--border-subtle)] p-3 space-y-2">
            {!isParent && (
              <button
                type="button"
                onClick={() =>
                  setLogModalState({ open: true, workout: null, existingLog: null })
                }
                className="w-full h-9 px-3 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs hover:opacity-95 transition"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                <span>{isAdultMode ? 'Log Run' : 'Log Workout'}</span>
              </button>
            )}

            {isCoach && (
              <button
                type="button"
                onClick={() => setActiveTab('coach')}
                className="w-full h-9 px-3 rounded-xl bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-extrabold flex items-center justify-between gap-2 transition"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Coach Studio</span>
                </span>
                {coachAlertCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--rose)] text-white tabular-nums shrink-0">
                    {coachAlertCount}
                  </span>
                )}
              </button>
            )}

            {!isCloudSession && (
              <button
                type="button"
                onClick={() => {
                  const nextRole = demoRole === 'coach' ? 'athlete' : 'coach';
                  setDemoRole(nextRole);
                  if (!sandboxModeRef.current) {
                    saveDemoIdentity({
                      role: nextRole,
                      athleteId: demoAthleteId,
                      programId: demoProgramId,
                    });
                  }
                  setActiveTab(nextRole === 'athlete' ? 'schedule' : 'coach');
                }}
                className="w-full h-8 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] text-[11px] font-semibold text-[var(--text-secondary)] truncate transition"
              >
                Switch to Demo Coach
              </button>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (isCloudSession && session?.user) {
                    void refreshFromCloud(session.user.id);
                  } else {
                    setSettingsInitialSubtab('account');
                    setSettingsNavNonce(Date.now());
                    setActiveTab('settings');
                  }
                }}
                className="flex-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[11px] font-medium text-[var(--text-secondary)] flex items-center gap-1.5 truncate hover:border-[var(--brand-accent)] transition"
              >
                {!isCloudSession ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                    <span className="truncate">Demo Mode</span>
                  </>
                ) : syncStatus === 'offline' ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                    <span className="truncate">Offline</span>
                  </>
                ) : syncStatus === 'syncing' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-[var(--brand-accent)] animate-spin shrink-0" />
                    <span className="truncate">Syncing...</span>
                  </>
                ) : syncStatus === 'error' ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--rose)] shrink-0" />
                    <span className="truncate text-[var(--rose)]">Sync Error</span>
                  </>
                ) : (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-[var(--emerald)] shrink-0" />
                    <span className="truncate">
                      {pendingOpsCount > 0 ? `${pendingOpsCount} pending` : 'Synced'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                aria-label="Toggle light or dark theme"
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--brand-accent)] flex items-center justify-center text-[var(--text-secondary)] shrink-0 transition"
              >
                {theme === 'dark' ? (
                  <Sun className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                ) : (
                  <Moon className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {Boolean(session?.user) && (
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="w-full h-8 px-3 rounded-lg border border-[var(--rose)]/30 bg-[var(--rose-soft)]/60 hover:bg-[var(--rose-soft)] text-[11px] font-bold text-[var(--rose)] flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowWhatsNew(true)}
              className="w-full text-center text-[10px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] pt-0.5 transition"
            >
              {PLATFORM_NAME} &bull; v{LATEST_RELEASE.version}
            </button>
          </div>
        </aside>
      )}

      {/* Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-[var(--brand-primary)] text-[var(--brand-on-primary)] border-b-2 border-[var(--brand-accent)] safe-top">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <TeamLogo settings={teamSettings} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold truncate">
                  {isCoachWorkspaceView ? teamSettings.teamName : currentAthlete.displayName}
                </h1>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--brand-accent)] text-[var(--brand-on-accent)] shrink-0">
                  {isCoach ? 'Coach' : athleteMetricBadge}
                </span>
              </div>
              <p className="text-[11px] opacity-80 truncate">
                {activeSeason?.name ?? teamSettings.teamName} •{' '}
                {isCloudSession
                  ? syncStatus === 'offline'
                    ? 'Offline Mode'
                    : syncStatus === 'error'
                      ? `Sync error (${pendingOpsCount} pending)`
                      : pendingOpsCount > 0
                        ? `${pendingOpsCount} pending sync`
                        : 'Cloud Synced'
                  : adminPreviewTarget
                    ? 'Admin Preview (Sandbox)'
                    : 'Demo Mode (Fictional Data)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isCoach &&
              (isCoachWorkspaceView ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('schedule')}
                  title="Preview athlete tabs"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold transition"
                >
                  <Eye className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  <span className="hidden sm:inline">View Athlete</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('coach')}
                  className="relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-bold transition"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Coach Hub</span>
                  {coachAlertCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[var(--rose)] text-white tabular-nums">
                      {coachAlertCount}
                    </span>
                  )}
                </button>
              ))}

            {!isCloudSession && (
              <button
                type="button"
                onClick={() => {
                  const nextRole = demoRole === 'coach' ? 'athlete' : 'coach';
                  setDemoRole(nextRole);
                  if (!sandboxModeRef.current) {
                    saveDemoIdentity({
                      role: nextRole,
                      athleteId: demoAthleteId,
                      programId: demoProgramId,
                    });
                  }
                  if (nextRole === 'athlete' && activeTab === 'coach') {
                    setActiveTab('schedule');
                  } else if (nextRole === 'coach') {
                    setActiveTab('coach');
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold"
              >
                {demoRole === 'coach' ? (isAdultMode ? 'Runner' : 'Athlete') : 'Coach'}
              </button>
            )}

            {syncStatus === 'offline' && <WifiOff className="w-4 h-4 text-[var(--brand-accent)]" />}

            {isCloudSession && session?.user && (
              <button
                type="button"
                onClick={() => void refreshFromCloud(session.user.id)}
                aria-label="Sync with cloud"
                title="Sync with cloud"
                className="p-2 rounded-lg hover:bg-white/10"
              >
                <RefreshCw className={`w-4 h-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab((cur) => (cur === 'settings' ? (isCoach ? 'coach' : 'schedule') : 'settings'))}
              aria-label="Settings"
              title="Team & App Settings"
              className={`p-2 rounded-lg transition ${
                activeTab === 'settings'
                  ? 'bg-[var(--brand-accent)] text-[var(--brand-on-accent)]'
                  : 'hover:bg-white/10'
              }`}
            >
              <SettingsIcon className="w-4 h-4" />
            </button>

            {Boolean(session?.user) && (
              <button
                type="button"
                disabled={signingOut}
                onClick={() => {
                  if (window.confirm('Sign out of TempoHQ?')) {
                    void handleSignOut();
                  }
                }}
                aria-label="Sign Out"
                title="Sign Out"
                className="p-2 rounded-lg hover:bg-white/10 transition disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-8 py-4 lg:py-6 space-y-4 lg:space-y-5">
        {adminPreviewTarget && (
          <div className="rounded-2xl border-2 border-[var(--brand-accent)] bg-[var(--gold-soft)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
            <div className="flex items-center gap-2 min-w-0">
              <Eye className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
              <div className="text-xs min-w-0">
                <span className="font-extrabold text-[var(--text-primary)]">
                  Admin Tenant Preview: {adminPreviewTarget.teamName}
                </span>
                <span className="hidden sm:inline text-[var(--text-secondary)]">
                  {' '}
                  &mdash; Read-only sandbox ({adminPreviewTarget.programId}; edits never save to their cloud DB)
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-0.5 gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setDemoRole('coach');
                    setCoachViewAsAthleteId(null);
                    setActiveTab('coach');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    demoRole === 'coach'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Coach View
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDemoRole('athlete');
                    setCoachViewAsAthleteId(null);
                    if (activeTab === 'coach') setActiveTab('schedule');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    demoRole === 'athlete'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {isAdultMode ? 'Runner View' : 'Athlete View'}
                </button>
              </div>

              <button
                type="button"
                disabled={adminPreviewLoadingId === adminPreviewTarget.programId}
                onClick={() => void enterAdminPreview(adminPreviewTarget.programId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-accent)] disabled:opacity-50 transition"
                title="Reload tenant snapshot from Supabase"
              >
                <RefreshCw
                  className={`w-3 h-3 ${
                    adminPreviewLoadingId === adminPreviewTarget.programId ? 'animate-spin' : ''
                  }`}
                />
                Reload
              </button>

              <button
                type="button"
                onClick={exitAdminPreview}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold hover:opacity-95 transition"
              >
                <X className="w-3 h-3" />
                Return to My Workspace
              </button>
            </div>
          </div>
        )}

        {liveDemoMode && !adminPreviewTarget && (
          <div className="rounded-2xl border border-[var(--brand-accent)]/50 bg-[var(--gold-soft)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
              <div className="text-xs min-w-0">
                <span className="font-extrabold text-[var(--text-primary)]">
                  Interactive Showcase Demo
                </span>
                <span className="hidden sm:inline text-[var(--text-secondary)]">
                  {' '}
                  &mdash; 100% fictional sandbox data (zero cloud or account changes saved)
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-0.5 gap-0.5">
                <button
                  type="button"
                  onClick={() => handleSwitchDemoProgram('cathedral')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    demoProgramId === 'cathedral'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  High School
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchDemoProgram('demo-adult-coach')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    demoProgramId === 'demo-adult-coach'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Adult Coaching
                </button>
              </div>

              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-0.5 gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setDemoRole('coach');
                    setCoachViewAsAthleteId(null);
                    setActiveTab('coach');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    demoRole === 'coach'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Coach
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDemoRole('athlete');
                    setCoachViewAsAthleteId(null);
                    if (activeTab === 'coach') setActiveTab('schedule');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    demoRole === 'athlete'
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {isAdultMode ? 'Runner' : 'Athlete'}
                </button>
              </div>

              <button
                type="button"
                onClick={resetLiveDemo}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-accent)] transition"
                title="Reset sample data to fresh defaults"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>

              <button
                type="button"
                onClick={exitLiveDemo}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-[11px] font-bold hover:opacity-95 transition"
              >
                <X className="w-3 h-3" />
                Exit Demo
              </button>
            </div>
          </div>
        )}

        {swUpdateReady && (
          <div className="rounded-xl bg-[var(--brand-primary)] text-[var(--brand-on-primary)] px-4 py-3 flex items-center justify-between gap-2 shadow-md">
            <span className="text-xs font-medium">A new version of {PLATFORM_NAME} is ready.</span>
            <button
              type="button"
              onClick={() => void applyServiceWorkerUpdate()}
              className="px-3 py-1 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-bold"
            >
              Update Now
            </button>
          </div>
        )}

        {isBillingReadOnly && (
          <div className="rounded-xl border border-[var(--amber)]/45 bg-[var(--amber-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <Lock className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
              <div className="text-xs min-w-0">
                <p className="font-bold text-[var(--text-primary)]">
                  {programSubscription?.status === 'paused'
                    ? 'Off-Season Pause Active (Read-Only)'
                    : 'Program Subscription Expired (Read-Only)'}
                </p>
                <p className="text-[var(--text-secondary)]">
                  Past logs, meets, and workouts through today remain readable. Future training
                  plan dates are locked and edits are disabled until billing is resumed.
                </p>
              </div>
            </div>
            {isCoach && (
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSubtab('billing');
                  setActiveTab('settings');
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold shrink-0"
              >
                Resume in Billing
              </button>
            )}
          </div>
        )}

        {!isBillingReadOnly && programSubscription?.status === 'grace' && isCoach && (
          <div className="rounded-xl border border-[var(--amber)]/45 bg-[var(--amber-soft)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs">
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0" />
              <span>
                Head Coach subscription payment is past due. Update your card to avoid off-season
                read-only lock.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSettingsInitialSubtab('billing');
                setSettingsNavNonce(Date.now());
                setActiveTab('settings');
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-bold shrink-0"
            >
              Update Billing
            </button>
          </div>
        )}

        {isCloudSession && userProfile && syncError && (
          <div className="rounded-xl border border-[var(--rose)]/40 bg-[var(--rose-soft)] text-[var(--rose)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="text-xs min-w-0">
                <p className="font-bold">
                  Some changes haven&apos;t synced to the cloud yet
                  {pendingOpsCount > 0 ? ` (${pendingOpsCount} pending)` : ''}.
                </p>
                <p className="opacity-90 break-words">{syncError}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  setSyncStatus('syncing');
                  const res = await flushSyncQueue();
                  setPendingOpsCount(res.remaining);
                  setSyncError(res.error);
                  setSyncStatus(res.error ? 'error' : navigator.onLine ? 'synced' : 'offline');
                  if (!res.error) showToast('Cloud sync caught up!');
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--rose)] text-white text-xs font-bold"
              >
                Retry Sync
              </button>
              <button
                type="button"
                onClick={() => {
                  if (
                    !window.confirm(
                      'Discard unsynced local changes and reload the latest cloud data?'
                    )
                  ) {
                    return;
                  }
                  saveSyncQueue([]);
                  setPendingOpsCount(0);
                  setSyncError(null);
                  if (session?.user) {
                    void refreshFromCloud(session.user.id);
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-[var(--rose)]/40 bg-[var(--bg-card)] text-[var(--rose)] text-xs font-semibold"
              >
                Discard Pending
              </button>
            </div>
          </div>
        )}

        {activeTab !== 'coach' && (
          <AnnouncementBanner
            items={visiblePinnedAnnouncements}
            trainingBands={teamSettings.trainingBands}
            isCoach={isCoach}
            notificationStatus={notificationStatus}
            onOpen={(id) => upsertAnnouncementRead(id, false)}
            onDismiss={(id) => upsertAnnouncementRead(id, true)}
            onEnableNotifications={() => void handleEnableNotifications()}
            onManageAnnouncements={() => {
              setActiveCoachSubtab('home');
              setCoachNavIntent({ subtab: 'home', homeView: 'announcements', nonce: Date.now() });
              setActiveTab('coach');
            }}
          />
        )}

        {isParent && activeTab !== 'coach' && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
              <Eye className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
              <span>Parent View-Only Mode</span>
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                &bull; Viewing {currentAthlete.displayName}
              </span>
            </div>
            {linkedParentAthletes.length > 1 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="parent-child-switcher"
                  className="text-[11px] font-semibold text-[var(--text-muted)]"
                >
                  Student:
                </label>
                <select
                  id="parent-child-switcher"
                  value={currentAthlete.id}
                  onChange={(e) => setSelectedParentAthleteId(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs font-bold text-[var(--text-primary)]"
                >
                  {linkedParentAthletes.map((child) => (
                    <option key={child.id} value={child.id}>
                      {child.displayName} (
                      {getBandDisplayName(child.trainingGroup, teamSettings.trainingBands)})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {isCoach &&
          activeTab !== 'coach' &&
          activeTab !== 'settings' &&
          viewAsCandidates.length > 0 && (
            <CoachViewAsBar
              athletes={viewAsCandidates}
              selectedAthlete={currentAthlete}
              activeVdot={activeVdotEntry.vdot}
              badgeText={athleteMetricBadge}
              trainingBands={teamSettings.trainingBands}
              coachingMode={teamSettings.coachingMode}
              onSelectAthlete={setCoachViewAsAthleteId}
              onBackToCoach={() => setActiveTab('coach')}
            />
          )}

        {activeTab === 'schedule' && (
          <ScheduleView
            key={currentAthlete.id}
            season={activeSeason}
            athlete={currentAthlete}
            workouts={isAdultMode ? programWorkouts : seasonWorkouts}
            workoutLogs={programLogs}
            routines={effectiveRoutines}
            vdotEntry={activeVdotEntry}
            vdotTable={dataset.vdotTable}
            weatherByDate={weatherByDate}
            todayIso={todayIso}
            events={programEvents}
            results={programResults}
            trainingBands={teamSettings.trainingBands}
            coachingMode={teamSettings.coachingMode}
            weatherLocationLabel={resolvedWeather.location?.label ?? ''}
            isCoach={isCoach}
            readOnly={isParent}
            garminPushedWorkouts={garminStatus.pushedWorkouts}
            onOpenWeekPlanner={(weekNum, openDate) => {
              setActiveCoachSubtab('plan');
              setCoachNavIntent({ subtab: 'plan', weekNum, openDate, nonce: Date.now() });
              setActiveTab('coach');
            }}
            onOpenRoutine={handleOpenRoutine}
            onOpenLogModal={(workout, existingLog) =>
              setLogModalState({ open: true, workout, existingLog })
            }
            onOpenWatchExport={(workout, group) =>
              setWatchExportTarget({ workout, group })
            }
            onOpenCalendarSubscribe={(initialOnly = 'all') =>
              setCalendarModalState({ open: true, initialOnly })
            }
          />
        )}

        {activeTab === 'paces' && (
          <PacesView
            resolvedVdot={resolvedVdot}
            vdotTable={dataset.vdotTable}
            vdotMode={vdotMode}
            customVdot={customVdot}
            coachingMode={teamSettings.coachingMode}
            athlete={currentAthlete}
            results={programResults}
            trainingBands={teamSettings.trainingBands}
            focusMode={athleteDisciplineFocus}
            isCoach={isCoach}
            readOnly={isParent}
            onUpdateAthlete={isCoach ? handleUpdateAthlete : undefined}
            onChangeFocusMode={setAthleteDisciplineFocus}
            onChangeVdotMode={handleChangeVdotMode}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressView
            athlete={currentAthlete}
            activeSeason={activeSeason}
            results={programResults}
            workoutLogs={programLogs}
            todayIso={todayIso}
            coachingMode={teamSettings.coachingMode}
            trainingBands={teamSettings.trainingBands}
            enabledEvents={enabledEvents}
            focusMode={athleteDisciplineFocus}
            onChangeFocusMode={setAthleteDisciplineFocus}
          />
        )}

        {activeTab === 'meets' && (
          <EventsView
            athlete={currentAthlete}
            athletes={programAthletes}
            events={programEvents}
            eventRsvps={dataset.eventRsvps}
            isCoach={isCoach}
            isParent={isParent}
            todayIso={todayIso}
            trainingBands={teamSettings.trainingBands}
            coachingMode={teamSettings.coachingMode}
            teamName={teamSettings.teamName}
            showDesktopHeader={true}
            onSaveRsvp={handleSaveEventRsvp}
            onOpenNewEvent={() => setEventModalState({ open: true, event: null })}
            onEditEvent={(evt) => setEventModalState({ open: true, event: evt })}
            onOpenCalendarSubscribe={(initialOnly = 'events') =>
              setCalendarModalState({ open: true, initialOnly })
            }
          />
        )}

        {activeTab === 'log' && (
          <LogView
            athlete={currentAthlete}
            workoutLogs={programLogs}
            todayIso={todayIso}
            coachingMode={teamSettings.coachingMode}
            trainingBands={teamSettings.trainingBands}
            readOnly={isParent}
            onLogAdHoc={() =>
              setLogModalState({ open: true, workout: null, existingLog: null })
            }
            onEditLog={(existingLog) =>
              setLogModalState({ open: true, workout: null, existingLog })
            }
          />
        )}

        {activeTab === 'messages' && (
          <Suspense
            fallback={
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Loading Messages...
              </div>
            }
          >
            <MessagesView
              programId={activeProgramId}
              currentUserId={userProfile?.userId ?? null}
              userRole={
                isCloudSession
                  ? (userProfile?.role ?? (isCoach ? 'coach' : 'athlete'))
                  : isCoach
                    ? 'coach'
                    : 'athlete'
              }
              isCoach={isCoach}
              isParent={isParent}
              isHeadCoachOrOwner={isHeadCoachOwner}
              messagingEnabled={effectiveMessagingEnabled}
              currentAthlete={isCoach ? null : currentAthlete}
              athletes={programAthletes}
              trainingBands={teamSettings.trainingBands}
              threads={effectiveThreads}
              messages={effectiveMessages}
              reads={effectiveReads}
              isCloudSession={isCloudSession}
              onRefreshMessages={loadMessagingBundle}
              onToggleMessagingEnabled={(enabled) =>
                handleSaveTeamSettings({ ...teamSettings, messagingEnabled: enabled }, {})
              }
              onMarkThreadRead={(threadId) => {
                const readerId =
                  userProfile?.userId ?? (isCoach ? 'demo-coach' : currentAthlete.id);
                const nowIso = new Date().toISOString();
                if (isCloudSession && session?.user) {
                  setMessageReads((prev) => {
                    const idx = prev.findIndex(
                      (r) => r.threadId === threadId && r.userId === session.user.id
                    );
                    const nextRead: MessageRead = {
                      threadId,
                      userId: session.user.id,
                      lastReadAt: nowIso,
                    };
                    return idx >= 0
                      ? prev.map((r, i) => (i === idx ? nextRead : r))
                      : [...prev, nextRead];
                  });
                  void markThreadReadInCloud(threadId, activeProgramId, session.user.id);
                } else {
                  setDemoMessagingByProgram((prev) => {
                    const base = prev[activeProgramId] ?? demoMessaging;
                    const nextReads = base.reads.some(
                      (r) => r.threadId === threadId && r.userId === readerId
                    )
                      ? base.reads.map((r) =>
                          r.threadId === threadId && r.userId === readerId
                            ? { ...r, lastReadAt: nowIso }
                            : r
                        )
                      : [
                          ...base.reads,
                          {
                            threadId,
                            userId: readerId,
                            lastReadAt: nowIso,
                          },
                        ];
                    return { ...prev, [activeProgramId]: { ...base, reads: nextReads } };
                  });
                }
              }}
              onNotify={showToast}
              onDemoUpdate={(patch) => {
                setDemoMessagingByProgram((prev) => {
                  const base = prev[activeProgramId] ?? demoMessaging;
                  return {
                    ...prev,
                    [activeProgramId]: {
                      threads: patch.threads ?? base.threads,
                      messages: patch.messages ?? base.messages,
                      reads: base.reads,
                    },
                  };
                });
              }}
            />
          </Suspense>
        )}

        {activeTab === 'coach' && isCoach && (
          <Suspense
            fallback={
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Loading Coach Command...
              </div>
            }
          >
            <CoachView
              season={activeSeason}
              seasons={programSeasons}
              athletes={scopedCoachAthletes}
              allAthletes={programAthletes}
              coaches={programCoaches}
              currentCoach={currentCoachRecord}
              memberProfiles={programMemberProfiles}
              currentUserId={userProfile?.userId ?? null}
              workouts={seasonWorkouts}
              allWorkouts={programWorkouts}
              routines={effectiveRoutines}
              results={scopedCoachResults}
              workoutLogs={scopedCoachLogs}
              events={programEvents}
              vdotTable={dataset.vdotTable}
              planTemplates={programTemplates}
              inviteCodes={programInviteCodes}
              activeSeasonId={activeSeason?.id ?? null}
              todayIso={todayIso}
              trainingBands={scopedCoachBands}
              allTrainingBands={teamSettings.trainingBands}
              enabledDisciplines={enabledDisciplines}
              enabledEvents={enabledEvents}
              meetEventDefaults={teamSettings.meetEventDefaults}
              workoutTypes={activeWorkoutTypes}
              defaultVolumeUnit={teamSettings.defaultVolumeUnit ?? 'min'}
              scopedDisciplines={activeCoachDisciplines}
              coachScopeControl={{
                assignedDisciplines: assignedCoachDisciplines,
                showAll: coachViewAllDisciplines,
                isLocked: isCoachDisciplineLocked,
                onToggleShowAll: setCoachViewAllDisciplines,
              }}
              coachingMode={teamSettings.coachingMode}
              teamLevel={teamSettings.teamLevel}
              teamName={teamSettings.teamName}
              coachDisplayName={userProfile?.displayName || 'Coach'}
              announcements={programAnnouncements}
              announcementReads={programAnnouncementReads}
              practiceLocations={teamSettings.practiceLocations}
              practiceTimes={teamSettings.practiceTimes}
              isAdmin={isAdmin}
              athleteLimit={programAthleteLimit}
              isBillingReadOnly={isBillingReadOnly}
              currentAthlete={currentAthlete}
              eventRsvps={dataset.eventRsvps}
              activeSubtab={activeCoachSubtab}
              onChangeSubtab={setActiveCoachSubtab}
              initialSubtab={coachNavIntent?.subtab}
              initialPlannerWeek={coachNavIntent?.weekNum}
              initialPlannerDate={coachNavIntent?.openDate ?? null}
              initialHomeView={coachNavIntent?.homeView}
              navNonce={coachNavIntent?.nonce}
              onAcknowledgeInjuries={handleAcknowledgeInjuries}
              onSaveCoachFeedback={handleSaveCoachFeedback}
              onSaveTemplate={handleSavePlanTemplate}
              onSaveWeekBatch={handleApplyWorkoutsBatch}
              onSaveResults={handleSaveResultsBatch}
              onSaveRsvp={handleSaveEventRsvp}
              onSaveRsvpsBatch={handleSaveEventRsvpsBatch}
              onOpenNewEvent={() => setEventModalState({ open: true, event: null })}
              onEditEvent={(evt) => setEventModalState({ open: true, event: evt })}
              onOpenCalendarSubscribe={(initialOnly = 'all', initialChoice?: string) =>
                setCalendarModalState({ open: true, initialOnly, initialChoice: initialChoice ?? null })
              }
              onUpdateAthlete={handleUpdateAthlete}
              onAddAthlete={handleAddAthlete}
              onImportAthletes={handleBulkImportAthletes}
              onDeleteAthlete={handleDeleteAthlete}
              onSaveCoach={handleSaveCoach}
              onPromoteAthleteToCoach={handlePromoteAthleteToCoach}
              onDemoteCoachToAthlete={handleDemoteCoachToAthlete}
              onSaveInviteCode={handleSaveInviteCode}
              joinRequests={programJoinRequests}
              onApproveJoinRequest={handleApproveJoinRequest}
              onRejectJoinRequest={handleRejectJoinRequest}
              onSaveAnnouncement={handleSaveAnnouncement}
              onDeleteAnnouncement={handleDeleteAnnouncement}
            />
          </Suspense>
        )}

        {activeTab === 'settings' && (
          <Suspense
            fallback={
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Loading Settings...
              </div>
            }
          >
            <SettingsView
              settings={teamSettings}
              theme={theme}
              athletes={programAthletes}
              seasons={programSeasons}
              baseRoutines={dataset.routines}
              canEditTeamSettings={!isCloudSession || isCoach}
              isAdmin={isAdmin}
              userRole={
                isCloudSession
                  ? (userProfile?.role ?? (isCoach ? 'coach' : 'athlete'))
                  : isCoach
                    ? 'coach'
                    : 'athlete'
              }
              isParent={isParent}
              parentLinks={parentLinks}
              parentInvites={parentInvites}
              onRefreshParentLinks={loadParentLinks}
              onParentLinkNotice={showToast}
              currentUserId={userProfile?.userId ?? null}
              coachName={currentCoachRecord?.displayName || userProfile?.displayName || 'Head Coach'}
              subscription={programSubscription}
              isBillingReadOnly={isBillingReadOnly}
              initialSubtab={settingsInitialSubtab}
              navNonce={settingsNavNonce}
              onActiveAreaChange={setActiveSettingsArea}
              onBillingUpdated={async () => {
                if (session?.user) {
                  loadedCloudUidRef.current = null;
                  await refreshFromCloud(session.user.id);
                }
              }}
              onBillingNotice={showToast}
              userWeatherOverride={userWeatherOverride}
              activeWeatherLabel={resolvedWeather.location?.label ?? ''}
              activeWeatherSource={resolvedWeather.source}
              notificationStatus={notificationStatus}
              onEnableNotifications={() => void handleEnableNotifications()}
              demoProgramId={!isCloudSession && !adminPreviewTarget ? demoProgramId : undefined}
              onSwitchDemoProgram={!isCloudSession && !adminPreviewTarget ? handleSwitchDemoProgram : undefined}
              liveDemoMode={liveDemoMode}
              onEnterLiveDemo={enterLiveDemo}
              onExitLiveDemo={liveDemoMode ? exitLiveDemo : undefined}
              onPreviewTenant={isAdmin ? enterAdminPreview : undefined}
              previewLoadingProgramId={adminPreviewLoadingId}
              onChangeTheme={setTheme}
              onSaveUserWeatherOverride={handleSaveUserWeatherOverride}
              onSaveSettings={handleSaveTeamSettings}
              onSaveSeason={handleSaveSeason}
              onOpenWhatsNew={() => setShowWhatsNew(true)}
              onOpenCalendarSubscribe={(initialOnly = 'all') =>
                setCalendarModalState({ open: true, initialOnly, initialChoice: null })
              }
              onSignOut={session?.user ? () => void handleSignOut() : undefined}
              onDeleteAccount={
                Boolean(session?.user) && userProfile?.role !== 'admin'
                  ? handleDeleteMyAccount
                  : undefined
              }
              isSignedIn={Boolean(session?.user)}
              userEmail={userProfile?.email ?? ''}
              garminStatus={garminStatus}
              onGarminStatusChange={setGarminStatus}
              hasPersonalAthleteProfile={Boolean(userProfile?.athleteId)}
            />
          </Suspense>
        )}

        <footer className="pt-2 pb-1 text-center text-[11px] text-[var(--text-muted)]">
          Powered by{' '}
          <span className="font-semibold text-[var(--text-secondary)]">{PLATFORM_NAME}</span>{' '}
          &bull;{' '}
          <button
            type="button"
            onClick={() => setShowWhatsNew(true)}
            className="underline hover:text-[var(--text-primary)]"
          >
            v{LATEST_RELEASE.version}
          </button>
        </footer>
      </main>

      {/* Bottom Tab Navigation (Role-Aware: Coach Workspace vs Athlete View) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] safe-bottom">
        {isCoachWorkspaceView ? (
          <div className="max-w-5xl mx-auto px-1 sm:px-2 py-1.5 grid grid-cols-6 sm:flex sm:justify-center sm:gap-4">
            <button
              type="button"
              onClick={() => {
                setActiveCoachSubtab('home');
                setActiveTab('coach');
              }}
              className={`relative flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                activeTab === 'coach' && activeCoachSubtab === 'home'
                  ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <ShieldAlert className="w-4 h-4" />
              <span>Home</span>
              {unackedCount > 0 && (
                <span className="px-1.5 rounded-full text-[9px] font-bold bg-[var(--rose)] text-white tabular-nums">
                  {unackedCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveCoachSubtab('plan');
                setActiveTab('coach');
              }}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                activeTab === 'coach' && activeCoachSubtab === 'plan'
                  ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <CalendarRange className="w-4 h-4" />
              <span>Plan</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveCoachSubtab('team');
                setActiveTab('coach');
              }}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                activeTab === 'coach' && activeCoachSubtab === 'team'
                  ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Team</span>
              {pendingJoinRequests.length > 0 && (
                <span className="px-1.5 rounded-full text-[9px] font-bold bg-[var(--brand-primary)] text-white tabular-nums">
                  {pendingJoinRequests.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveCoachSubtab('compete');
                setActiveTab('coach');
              }}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                activeTab === 'coach' && activeCoachSubtab === 'compete'
                  ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <Trophy className="w-4 h-4" />
              <span>Compete</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('messages')}
              className={`relative flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                activeTab === 'messages'
                  ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Messages</span>
              {unreadMessagesCount > 0 && (
                <span className="px-1.5 rounded-full text-[9px] font-bold bg-[var(--rose)] text-white tabular-nums">
                  {unreadMessagesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                activeTab === 'settings'
                  ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <SettingsIcon className="w-4 h-4" />
              <span>Settings</span>
            </button>
          </div>
        ) : (
        <div
          className={`max-w-5xl mx-auto px-1 sm:px-2 py-1.5 grid ${
            showMessagesTab ? 'grid-cols-6' : 'grid-cols-5'
          } sm:flex sm:justify-center sm:gap-4`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
              activeTab === 'schedule'
                ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Schedule</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('paces')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
              activeTab === 'paces'
                ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <Gauge className="w-4 h-4" />
            <span>Paces</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('progress')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
              activeTab === 'progress'
                ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>Progress</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('meets')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
              activeTab === 'meets'
                ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <Flag className="w-4 h-4" />
            <span>{isAdultMode ? 'Races' : 'Meets'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('log')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
              activeTab === 'log'
                ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>Log</span>
          </button>

          {showMessagesTab && (
            <button
              type="button"
              onClick={() => setActiveTab('messages')}
              className={`relative flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
                activeTab === 'messages'
                  ? 'text-[var(--brand-primary)] dark:text-[var(--brand-accent)] bg-[var(--gold-soft)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Messages</span>
              {unreadMessagesCount > 0 && (
                <span className="px-1.5 rounded-full text-[9px] font-bold bg-[var(--rose)] text-white tabular-nums">
                  {unreadMessagesCount}
                </span>
              )}
            </button>
          )}
        </div>
        )}
      </nav>

      {/* Modals & Drawers */}
      {eventModalState.open && (isCoach || isAdultMode) && (
        <Suspense fallback={null}>
          <EventModal
            open={eventModalState.open}
            seasonId={activeSeason?.id ?? 'season-2027-track'}
            initialEvent={eventModalState.event}
            athletes={programAthletes}
            defaultDate={todayIso}
            coachingMode={teamSettings.coachingMode}
            enabledEvents={enabledEvents}
            meetEventDefaults={teamSettings.meetEventDefaults}
            activeSeasonSport={activeSeason?.sport}
            currentAthleteId={currentAthlete.id}
            isCoach={isCoach}
            onClose={() => setEventModalState({ open: false, event: null })}
            onSave={handleSaveEvent}
          />
        </Suspense>
      )}
      {watchExportTarget && (
        <Suspense fallback={null}>
          <WatchExportModal
            workout={watchExportTarget.workout}
            selectedGroup={watchExportTarget.group}
            vdotEntry={activeVdotEntry}
            trainingBands={teamSettings.trainingBands}
            teamName={teamSettings.teamName}
            canConnectFoundry={Boolean(
              isCloudSession &&
                session?.user &&
                (teamSettings.showFoundryLink !== false || isCoach)
            )}
            isCloudSignedIn={Boolean(isCloudSession && session?.user)}
            garminStatus={garminStatus}
            onGarminStatusChange={setGarminStatus}
            onOpenGarminSettings={() => {
              setWatchExportTarget(null);
              setActiveTab('settings');
            }}
            onClose={() => setWatchExportTarget(null)}
          />
        </Suspense>
      )}
      {calendarModalState.open && (
        <Suspense fallback={null}>
          <CalendarSubscribeModal
            open={calendarModalState.open}
            teamName={teamSettings.teamName}
            teamShortName={teamSettings.teamShortName}
            seasonName={activeSeason?.name}
            seasonSport={activeSeason?.sport ?? null}
            coachingMode={teamSettings.coachingMode}
            trainingBands={teamSettings.trainingBands}
            athlete={currentAthlete}
            athletes={programAthletes}
            workouts={isAdultMode ? programWorkouts : seasonWorkouts}
            events={programEvents}
            isCoach={isCoach}
            isParent={isParent}
            isCloudSession={isCloudSession}
            initialOnly={calendarModalState.initialOnly}
            initialChoice={calendarModalState.initialChoice}
            onNotify={showToast}
            onClose={() => setCalendarModalState((prev) => ({ ...prev, open: false }))}
          />
        </Suspense>
      )}
      <RoutineDrawer
        routine={drawerRoutine?.routine ?? null}
        stridesOverride={drawerRoutine?.stridesOverride}
        onClose={() => setDrawerRoutine(null)}
      />

      <WorkoutLogModal
        open={logModalState.open}
        athlete={currentAthlete}
        seasonId={activeSeason?.id ?? 'season-2027-track'}
        workout={logModalState.workout}
        defaultDate={todayIso}
        existingLog={logModalState.existingLog}
        prefillMinutes={logModalPrefill.minutes}
        prefillMiles={logModalPrefill.miles}
        prefillMeters={logModalPrefill.totalMeters}
        prefillHighIntensityMeters={logModalPrefill.highIntensityMeters}
        isSprintAthlete={
          !isAdultMode &&
          currentAthleteDisciplines.some((d) => d === 'sprints' || d === 'hurdles')
        }
        availableRoutines={effectiveRoutines.map((r) => r.name)}
        coachingMode={teamSettings.coachingMode}
        recentGarminRuns={recentGarminRuns}
        onClose={() => setLogModalState({ open: false, workout: null, existingLog: null })}
        onSave={handleSaveWorkoutLog}
      />

      <WhatsNewModal
        release={showWhatsNew ? LATEST_RELEASE : null}
        onClose={() => {
          saveSeenReleaseVersion(LATEST_RELEASE.version);
          setShowWhatsNew(false);
        }}
      />

      {/* Toast Confirmation */}
      {toastMsg && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 lg:left-[calc(50%+8rem)] -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-on-primary)] text-xs font-semibold shadow-lg flex items-center gap-2 border border-[var(--brand-accent)]">
          <CheckCircle2 className="w-4 h-4 text-[var(--brand-accent)]" />
          {toastMsg}
        </div>
      )}
    </div>
  );
}

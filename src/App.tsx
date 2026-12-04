import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Award,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Flag,
  Gauge,
  LogOut,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import { buildDemoDataset } from './data/demoSeed';
import { LATEST_RELEASE } from './data/releases';
import { estimatePrescribedMinutesAndMiles, resolveGroupPrescription } from './engine/schedule';
import { getVdotEntry, resolveAthleteVdot } from './engine/vdot';
import { applyServiceWorkerUpdate } from './lib/pwa';
import {
  loadCachedBundle,
  loadDemoIdentity,
  loadSeenReleaseVersion,
  loadSyncQueue,
  loadTheme,
  saveCachedBundle,
  saveDemoIdentity,
  saveSeenReleaseVersion,
  saveTheme,
} from './lib/storage';
import { getSupabaseClient } from './lib/supabase';
import { isSupabaseConfigured } from './lib/supabaseConfig';
import {
  enqueueSyncOp,
  flushSyncQueue,
  pullCloudDataset,
  type SyncStatus,
} from './lib/sync';
import { fetchCathedralWeather, loadCachedWeather } from './lib/weather';
import type {
  AnyTrainingGroup,
  AppDataset,
  Athlete,
  EventRsvp,
  PlanTemplate,
  RaceResult,
  Routine,
  TeamEvent,
  TeamInviteCode,
  ThemeMode,
  UserProfile,
  VdotPreferenceMode,
  WeatherForecastDay,
  Workout,
  WorkoutLog,
} from './types/domain';
import { AuthView } from './components/AuthView';
import { RoutineDrawer } from './components/RoutineDrawer';
import { WhatsNewModal } from './components/WhatsNewModal';
import { WorkoutLogModal } from './components/WorkoutLogModal';
import { CoachView, type CoachSubtab } from './views/CoachView';
import { EventsView } from './views/EventsView';
import { LogView } from './views/LogView';
import { PacesView } from './views/PacesView';
import { ProgressView } from './views/ProgressView';
import { ScheduleView } from './views/ScheduleView';

const WatchExportModal = lazy(() =>
  import('./components/WatchExportModal').then((m) => ({ default: m.WatchExportModal }))
);
const WorkoutEditorModal = lazy(() =>
  import('./components/WorkoutEditorModal').then((m) => ({ default: m.WorkoutEditorModal }))
);
const EventModal = lazy(() =>
  import('./components/EventModal').then((m) => ({ default: m.EventModal }))
);

type TabId = 'schedule' | 'paces' | 'progress' | 'meets' | 'log' | 'coach';

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const obj = err as { message?: unknown; code?: unknown; details?: unknown };
    const msg = typeof obj.message === 'string' && obj.message.trim() ? obj.message.trim() : '';
    const code = typeof obj.code === 'string' && obj.code.trim() ? `[${obj.code.trim()}] ` : '';
    if (msg) return `${code}${msg}`;
  }
  return fallback;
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
    return {
      ...cached,
      planTemplates: cached.planTemplates ?? [],
      inviteCodes: cached.inviteCodes ?? [],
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
  const [syncError, setSyncError] = useState<string | null>(null);
  const [demoRole, setDemoRole] = useState<'athlete' | 'coach'>(initialDemo.role);
  const [demoAthleteId, setDemoAthleteId] = useState<string>(initialDemo.athleteId);
  const [hasEnteredDemo, setHasEnteredDemo] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<TabId>('schedule');
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced'
  );
  const [pendingOpsCount, setPendingOpsCount] = useState<number>(() => loadSyncQueue().length);
  const [weatherByDate, setWeatherByDate] = useState<Record<string, WeatherForecastDay>>(() =>
    loadCachedWeather()
  );

  // VDOT display preference
  const [vdotMode, setVdotMode] = useState<VdotPreferenceMode>(
    () => initialCache?.userProfile?.preferredVdotMode ?? 'recent'
  );
  const [customVdot, setCustomVdot] = useState<number | null>(
    () => initialCache?.userProfile?.customVdot ?? null
  );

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
  const [workoutEditorState, setWorkoutEditorState] = useState<{
    open: boolean;
    workout: Workout | null;
  }>({ open: false, workout: null });
  const [eventModalState, setEventModalState] = useState<{
    open: boolean;
    event: TeamEvent | null;
  }>({ open: false, event: null });
  const [coachNavIntent, setCoachNavIntent] = useState<{
    subtab: CoachSubtab;
    weekNum?: number | null;
    nonce: number;
  } | null>(null);
  const [showWhatsNew, setShowWhatsNew] = useState<boolean>(
    () => loadSeenReleaseVersion() !== LATEST_RELEASE.version
  );
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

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

  useEffect(() => {
    fetchCathedralWeather().then(setWeatherByDate).catch(() => {});
  }, []);

  useEffect(() => {
    const onSwUpdate = () => setSwUpdateReady(true);
    window.addEventListener('cdh:sw-update-available', onSwUpdate);
    return () => window.removeEventListener('cdh:sw-update-available', onSwUpdate);
  }, []);

  const refreshFromCloud = useCallback(async (uid: string) => {
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const { dataset: remoteData, userProfile: remoteProfile } = await pullCloudDataset(uid);
      setDataset(remoteData);
      setUserProfile(remoteProfile);
      if (remoteProfile) {
        setVdotMode(remoteProfile.preferredVdotMode);
        setCustomVdot(remoteProfile.customVdot);
      }
      setPendingOpsCount(loadSyncQueue().length);
      setSyncStatus(navigator.onLine ? 'synced' : 'offline');
    } catch (err) {
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
      setSyncError(extractErrorMessage(err, 'Unable to sync with Cathedral cloud'));
    } finally {
      setProfileLoaded(true);
    }
  }, []);

  // Supabase auth listener
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const sb = getSupabaseClient();
    if (!sb) return;

    sb.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setAuthReady(true);
      if (data.session?.user) {
        void refreshFromCloud(data.session.user.id);
      } else {
        setProfileLoaded(true);
      }
    });

    const { data: sub } = sb.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
      setAuthReady(true);
      if (nextSession?.user) {
        void refreshFromCloud(nextSession.user.id);
      } else {
        setUserProfile(null);
        setProfileLoaded(false);
        setSyncError(null);
      }
    });

    return () => sub.subscription.unsubscribe();
  }, [refreshFromCloud]);

  // Online / offline flush
  useEffect(() => {
    const handleOnline = async () => {
      if (!isSupabaseConfigured || !session?.user) {
        setSyncStatus('synced');
        return;
      }
      setSyncStatus('syncing');
      const res = await flushSyncQueue();
      setPendingOpsCount(res.remaining);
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

  const activeSeason = useMemo(
    () => dataset.seasons.find((s) => s.isActive) ?? dataset.seasons[0] ?? null,
    [dataset.seasons]
  );

  const isCoach = isSupabaseConfigured
    ? userProfile?.role === 'coach' || userProfile?.role === 'admin'
    : demoRole === 'coach';

  const currentAthlete: Athlete = useMemo(() => {
    const targetId = isSupabaseConfigured ? userProfile?.athleteId : demoAthleteId;
    const matched = targetId ? dataset.athletes.find((a) => a.id === targetId) : null;
    if (matched) return matched;
    if (dataset.athletes[0]) return dataset.athletes[0];
    return {
      id: 'ATH-FALLBACK',
      firstName: 'Irish',
      lastName: 'Runner',
      displayName: userProfile?.displayName || 'Irish Runner',
      aliases: [],
      gradYear: null,
      gender: 'X',
      trainingGroup: 'Blue',
      postseasonGroup: null,
      manualVdot: null,
      isActive: true,
    };
  }, [dataset.athletes, userProfile, demoAthleteId]);

  const seasonWorkouts = useMemo(() => {
    if (!activeSeason) return dataset.workouts;
    const filtered = dataset.workouts.filter((w) => w.seasonId === activeSeason.id);
    return filtered.length > 0 ? filtered : dataset.workouts;
  }, [dataset.workouts, activeSeason]);

  const resolvedVdot = useMemo(
    () =>
      resolveAthleteVdot(currentAthlete, dataset.results, activeSeason?.id ?? null, {
        mode: vdotMode,
        customVdot,
      }),
    [currentAthlete, dataset.results, activeSeason, vdotMode, customVdot]
  );

  const activeVdotEntry = useMemo(
    () => getVdotEntry(resolvedVdot.effectiveVdot, dataset.vdotTable),
    [resolvedVdot.effectiveVdot, dataset.vdotTable]
  );

  const persistLocalBundle = useCallback(
    (nextDataset: AppDataset, nextProfile: UserProfile | null = userProfile) => {
      saveCachedBundle({
        dataset: nextDataset,
        userProfile: nextProfile,
        savedAt: new Date().toISOString(),
      });
    },
    [userProfile]
  );

  const handleSaveWorkoutLog = (savedLog: WorkoutLog) => {
    const exists = dataset.workoutLogs.some((l) => l.id === savedLog.id);
    const nextLogs = exists
      ? dataset.workoutLogs.map((l) => (l.id === savedLog.id ? savedLog : l))
      : [savedLog, ...dataset.workoutLogs];

    const nextDataset: AppDataset = { ...dataset, workoutLogs: nextLogs };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    setLogModalState({ open: false, workout: null, existingLog: null });

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_workout_log', payload: savedLog });
      setPendingOpsCount(queue.length);
      void flushSyncQueue().then((res) => {
        setPendingOpsCount(res.remaining);
        setSyncStatus(res.error ? 'error' : navigator.onLine ? 'synced' : 'offline');
      });
    }

    showToast(exists ? 'Workout log updated' : 'Workout logged!');
  };

  const handleAcknowledgeInjuries = (logIds: string[]) => {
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

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({ type: 'acknowledge_injuries', payload: { logIds } });
      setPendingOpsCount(queue.length);
      void flushSyncQueue().then((res) => setPendingOpsCount(res.remaining));
    }

    showToast(`Acknowledged ${logIds.length} alert${logIds.length === 1 ? '' : 's'}`);
  };

  const syncAfterQueue = () => {
    void flushSyncQueue().then((res) => {
      setPendingOpsCount(res.remaining);
      setSyncStatus(res.error ? 'error' : navigator.onLine ? 'synced' : 'offline');
    });
  };

  const handleSaveWorkout = (saved: Workout) => {
    const exists = dataset.workouts.some((w) => w.id === saved.id);
    const nextWorkouts = exists
      ? dataset.workouts.map((w) => (w.id === saved.id ? saved : w))
      : [...dataset.workouts, saved];
    nextWorkouts.sort((a, b) => a.workoutDate.localeCompare(b.workoutDate));

    const nextDataset: AppDataset = { ...dataset, workouts: nextWorkouts };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    setWorkoutEditorState({ open: false, workout: null });

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_workout', payload: saved });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(exists ? 'Workout updated' : 'Workout created');
  };

  const handleApplyWorkoutsBatch = (batch: Workout[], toastLabel?: string) => {
    if (batch.length === 0) return;
    const byDateOrId = new Map<string, Workout>();
    for (const w of dataset.workouts) byDateOrId.set(w.id, w);
    for (const w of batch) {
      const existingByDate = dataset.workouts.find(
        (cur) => cur.seasonId === w.seasonId && cur.workoutDate === w.workoutDate
      );
      if (existingByDate) {
        byDateOrId.delete(existingByDate.id);
        byDateOrId.set(existingByDate.id, { ...w, id: existingByDate.id });
      } else {
        byDateOrId.set(w.id, w);
      }
    }
    const nextWorkouts = [...byDateOrId.values()].sort((a, b) =>
      a.workoutDate.localeCompare(b.workoutDate)
    );
    const nextDataset: AppDataset = { ...dataset, workouts: nextWorkouts };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isSupabaseConfigured && session?.user) {
      for (const w of batch) {
        const existingByDate = dataset.workouts.find(
          (cur) => cur.seasonId === w.seasonId && cur.workoutDate === w.workoutDate
        );
        const opWorkout = existingByDate ? { ...w, id: existingByDate.id } : w;
        enqueueSyncOp({ type: 'upsert_workout', payload: opWorkout });
      }
      setPendingOpsCount(loadSyncQueue().length);
      syncAfterQueue();
    }

    showToast(
      toastLabel
        ? `Saved ${toastLabel} (${batch.length} workouts)`
        : `Applied ${batch.length} workouts from template`
    );
  };

  const handleSavePlanTemplate = (tpl: PlanTemplate) => {
    const existing = dataset.planTemplates ?? [];
    const exists = existing.some((t) => t.id === tpl.id);
    const nextTemplates = exists
      ? existing.map((t) => (t.id === tpl.id ? tpl : t))
      : [tpl, ...existing];
    const nextDataset: AppDataset = { ...dataset, planTemplates: nextTemplates };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({
        type: 'upsert_plan_template',
        payload: tpl,
      });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Saved template "${tpl.name}"`);
  };

  const handleSaveEvent = (savedEvent: TeamEvent) => {
    const exists = dataset.events.some((e) => e.id === savedEvent.id);
    const nextEvents = exists
      ? dataset.events.map((e) => (e.id === savedEvent.id ? savedEvent : e))
      : [...dataset.events, savedEvent];
    nextEvents.sort((a, b) => a.eventDate.localeCompare(b.eventDate));

    const nextDataset: AppDataset = { ...dataset, events: nextEvents };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);
    setEventModalState({ open: false, event: null });

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_event', payload: savedEvent });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(exists ? 'Event updated' : 'Event created');
  };

  const handleSaveEventRsvp = (rsvp: EventRsvp) => {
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

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_event_rsvp', payload: rsvp });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast('Meet RSVP saved!');
  };

  const handleSaveResultsBatch = (batch: RaceResult[]) => {
    if (batch.length === 0) return;
    const byId = new Map<string, RaceResult>();
    for (const r of dataset.results) byId.set(r.id, r);
    for (const r of batch) byId.set(r.id, r);

    const nextResults = [...byId.values()].sort((a, b) => b.raceDate.localeCompare(a.raceDate));
    const nextDataset: AppDataset = { ...dataset, results: nextResults };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_results_batch', payload: batch });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Saved ${batch.length} race result${batch.length === 1 ? '' : 's'}`);
  };

  const handleUpdateAthlete = (updated: Athlete) => {
    const nextAthletes = dataset.athletes.map((a) => (a.id === updated.id ? updated : a));
    const nextDataset: AppDataset = { ...dataset, athletes: nextAthletes };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({ type: 'update_athlete', payload: updated });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Updated ${updated.displayName}`);
  };

  const handleSaveInviteCode = (invite: TeamInviteCode) => {
    const existing = dataset.inviteCodes ?? [];
    const exists = existing.some((c) => c.code === invite.code);
    const nextCodes = exists
      ? existing.map((c) => (c.code === invite.code ? invite : c))
      : [invite, ...existing];
    const nextDataset: AppDataset = { ...dataset, inviteCodes: nextCodes };
    setDataset(nextDataset);
    persistLocalBundle(nextDataset);

    if (isSupabaseConfigured && session?.user) {
      const queue = enqueueSyncOp({ type: 'upsert_invite_code', payload: invite });
      setPendingOpsCount(queue.length);
      syncAfterQueue();
    }

    showToast(`Invite code ${invite.code} updated`);
  };

  const handleChangeVdotMode = (mode: VdotPreferenceMode, nextCustom: number | null) => {
    setVdotMode(mode);
    setCustomVdot(nextCustom);
    if (isSupabaseConfigured && session?.user && userProfile) {
      const nextProfile: UserProfile = {
        ...userProfile,
        preferredVdotMode: mode,
        customVdot: nextCustom,
      };
      setUserProfile(nextProfile);
      persistLocalBundle(dataset, nextProfile);
      enqueueSyncOp({
        type: 'upsert_user_preferences',
        payload: {
          userId: userProfile.userId,
          theme,
          preferredVdotMode: mode,
          customVdot: nextCustom,
        },
      });
      void flushSyncQueue().then((res) => setPendingOpsCount(res.remaining));
    }
  };

  const handleOpenRoutine = (routineName: string, stridesOverride?: string) => {
    const match =
      dataset.routines.find((r) => r.name.toLowerCase() === routineName.toLowerCase()) ??
      dataset.routines[0];
    if (!match) return;
    setDrawerRoutine({ routine: match, stridesOverride });
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.auth.signOut();
    }
    setHasEnteredDemo(false);
  };

  // Loading gate only while checking Supabase session
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-sm font-semibold text-[var(--text-secondary)]">
        Loading Cathedral Distance Hub...
      </div>
    );
  }

  // Auth gate (Supabase configured) or Demo selector on first visit
  if (isSupabaseConfigured && !session) {
    return (
      <AuthView
        mode="sign_in"
        athletes={dataset.athletes}
        userProfile={null}
        onClaimSuccess={async () => {}}
        onSelectDemoMode={() => {}}
      />
    );
  }

  if (isSupabaseConfigured && session && !profileLoaded && !userProfile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-sm font-semibold text-[var(--text-secondary)]">
        Loading your Cathedral profile...
      </div>
    );
  }

  if (isSupabaseConfigured && session && profileLoaded && !userProfile && syncError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-canvas)]">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-xl space-y-4">
          <h2 className="text-base font-bold text-[var(--rose)]">
            Unable to Load Cathedral Profile
          </h2>
          <p className="text-xs text-[var(--text-secondary)] bg-[var(--rose-soft)] p-3 rounded-xl">
            {syncError}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void refreshFromCloud(session.user.id)}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#0B1D3A] text-white text-sm font-semibold"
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
    isSupabaseConfigured &&
    session &&
    profileLoaded &&
    (!userProfile || (!userProfile.athleteId && !isCoach))
  ) {
    return (
      <AuthView
        mode="claim_profile"
        athletes={dataset.athletes}
        userProfile={userProfile}
        onClaimSuccess={async () => {
          await refreshFromCloud(session.user.id);
        }}
        onSelectDemoMode={() => {}}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!isSupabaseConfigured && !hasEnteredDemo && !initialCache) {
    return (
      <AuthView
        mode="demo_only"
        athletes={dataset.athletes}
        userProfile={null}
        onClaimSuccess={async () => {}}
        onSelectDemoMode={(role, athleteId) => {
          setDemoRole(role);
          setDemoAthleteId(athleteId);
          saveDemoIdentity({ role, athleteId });
          setHasEnteredDemo(true);
          if (role === 'coach') setActiveTab('coach');
        }}
      />
    );
  }

  const logModalPrefill = logModalState.workout
    ? estimatePrescribedMinutesAndMiles(
        resolveGroupPrescription(logModalState.workout, currentAthlete.trainingGroup),
        activeVdotEntry
      )
    : { minutes: null, miles: null };

  const unackedCount = dataset.workoutLogs.filter(
    (l) => l.injuryFlag !== 'None' && !l.injuryAcknowledgedAt
  ).length;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-24">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-[#0B1D3A] text-white border-b-2 border-[#C8A951] safe-top">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-[#C8A951]/20 border border-[#C8A951] flex items-center justify-center shrink-0">
              <Award className="w-5 h-5 text-[#C8A951]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold truncate">
                  {isCoach ? 'Coach Command' : currentAthlete.displayName}
                </h1>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#C8A951] text-[#0B1D3A] shrink-0">
                  {isCoach ? 'Coach' : `VDOT ${activeVdotEntry.vdot}`}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                {activeSeason?.name ?? 'Cathedral XC/Track'} •{' '}
                {isSupabaseConfigured
                  ? syncStatus === 'offline'
                    ? 'Offline Mode'
                    : pendingOpsCount > 0
                      ? `${pendingOpsCount} pending sync`
                      : 'Cloud Synced'
                  : 'Demo Mode (Fictional Data)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isCoach && (
              <button
                type="button"
                onClick={() => setActiveTab('coach')}
                className={`relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                  activeTab === 'coach'
                    ? 'bg-[#C8A951] text-[#0B1D3A]'
                    : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Coach</span>
                {unackedCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[var(--rose)] text-white tabular-nums">
                    {unackedCount}
                  </span>
                )}
              </button>
            )}

            {!isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => {
                  const nextRole = demoRole === 'coach' ? 'athlete' : 'coach';
                  setDemoRole(nextRole);
                  saveDemoIdentity({ role: nextRole, athleteId: demoAthleteId });
                  if (nextRole === 'athlete' && activeTab === 'coach') {
                    setActiveTab('schedule');
                  } else if (nextRole === 'coach') {
                    setActiveTab('coach');
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold"
              >
                {demoRole === 'coach' ? 'Athlete' : 'Coach'}
              </button>
            )}

            {syncStatus === 'offline' && <WifiOff className="w-4 h-4 text-[#C8A951]" />}

            {isSupabaseConfigured && session?.user && (
              <button
                type="button"
                onClick={() => void refreshFromCloud(session.user.id)}
                aria-label="Sync with cloud"
                className="p-2 rounded-lg hover:bg-white/10"
              >
                <RefreshCw className={`w-4 h-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label="Toggle light/dark theme"
              className="p-2 rounded-lg hover:bg-white/10"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowWhatsNew(true)}
              aria-label="What's new"
              className="p-2 rounded-lg hover:bg-white/10"
            >
              <Sparkles className="w-4 h-4 text-[#C8A951]" />
            </button>

            {isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                aria-label="Sign out"
                className="p-2 rounded-lg hover:bg-white/10"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 w-full ${
          activeTab === 'coach' ? 'max-w-7xl' : 'max-w-5xl'
        } mx-auto px-4 py-4 space-y-4`}
      >
        {swUpdateReady && (
          <div className="rounded-xl bg-[#0B1D3A] text-white px-4 py-3 flex items-center justify-between gap-2 shadow-md">
            <span className="text-xs font-medium">A new version of Cathedral Distance Hub is ready.</span>
            <button
              type="button"
              onClick={() => void applyServiceWorkerUpdate()}
              className="px-3 py-1 rounded-lg bg-[#C8A951] text-[#0B1D3A] text-xs font-bold"
            >
              Update Now
            </button>
          </div>
        )}

        {activeTab === 'schedule' && (
          <ScheduleView
            season={activeSeason}
            athlete={currentAthlete}
            workouts={seasonWorkouts}
            workoutLogs={dataset.workoutLogs}
            routines={dataset.routines}
            vdotEntry={activeVdotEntry}
            weatherByDate={weatherByDate}
            todayIso={todayIso}
            isCoach={isCoach}
            onAddWorkout={() => setWorkoutEditorState({ open: true, workout: null })}
            onEditWorkout={(w) => setWorkoutEditorState({ open: true, workout: w })}
            onOpenWeekPlanner={(weekNum) => {
              setCoachNavIntent({ subtab: 'templates', weekNum, nonce: Date.now() });
              setActiveTab('coach');
            }}
            onOpenRoutine={handleOpenRoutine}
            onOpenLogModal={(workout, existingLog) =>
              setLogModalState({ open: true, workout, existingLog })
            }
            onOpenWatchExport={(workout, group) =>
              setWatchExportTarget({ workout, group })
            }
          />
        )}

        {activeTab === 'paces' && (
          <PacesView
            resolvedVdot={resolvedVdot}
            vdotTable={dataset.vdotTable}
            vdotMode={vdotMode}
            customVdot={customVdot}
            onChangeVdotMode={handleChangeVdotMode}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressView
            athlete={currentAthlete}
            activeSeason={activeSeason}
            results={dataset.results}
            workoutLogs={dataset.workoutLogs}
            todayIso={todayIso}
          />
        )}

        {activeTab === 'meets' && (
          <EventsView
            athlete={currentAthlete}
            athletes={dataset.athletes}
            events={dataset.events}
            eventRsvps={dataset.eventRsvps}
            isCoach={isCoach}
            onSaveRsvp={handleSaveEventRsvp}
            onOpenNewEvent={() => setEventModalState({ open: true, event: null })}
            onEditEvent={(evt) => setEventModalState({ open: true, event: evt })}
          />
        )}

        {activeTab === 'log' && (
          <LogView
            athlete={currentAthlete}
            workoutLogs={dataset.workoutLogs}
            todayIso={todayIso}
            onLogAdHoc={() =>
              setLogModalState({ open: true, workout: null, existingLog: null })
            }
            onEditLog={(existingLog) =>
              setLogModalState({ open: true, workout: null, existingLog })
            }
          />
        )}

        {activeTab === 'coach' && isCoach && (
          <CoachView
            season={activeSeason}
            seasons={dataset.seasons}
            athletes={dataset.athletes}
            workouts={seasonWorkouts}
            allWorkouts={dataset.workouts}
            routines={dataset.routines}
            results={dataset.results}
            workoutLogs={dataset.workoutLogs}
            events={dataset.events}
            vdotTable={dataset.vdotTable}
            planTemplates={dataset.planTemplates ?? []}
            inviteCodes={dataset.inviteCodes ?? []}
            activeSeasonId={activeSeason?.id ?? null}
            todayIso={todayIso}
            initialSubtab={coachNavIntent?.subtab}
            initialPlannerWeek={coachNavIntent?.weekNum}
            navNonce={coachNavIntent?.nonce}
            onAcknowledgeInjuries={handleAcknowledgeInjuries}
            onSaveTemplate={handleSavePlanTemplate}
            onSaveWeekBatch={handleApplyWorkoutsBatch}
            onSaveResults={handleSaveResultsBatch}
            onUpdateAthlete={handleUpdateAthlete}
            onSaveInviteCode={handleSaveInviteCode}
          />
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] safe-bottom">
        <div className="max-w-5xl mx-auto px-1 sm:px-2 py-1.5 grid grid-cols-5 sm:flex sm:justify-center sm:gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
              activeTab === 'schedule'
                ? 'text-[#0B1D3A] dark:text-[#C8A951] bg-[var(--gold-soft)]'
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
                ? 'text-[#0B1D3A] dark:text-[#C8A951] bg-[var(--gold-soft)]'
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
                ? 'text-[#0B1D3A] dark:text-[#C8A951] bg-[var(--gold-soft)]'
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
                ? 'text-[#0B1D3A] dark:text-[#C8A951] bg-[var(--gold-soft)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <Flag className="w-4 h-4" />
            <span>Meets</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('log')}
            className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-1.5 px-2 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition ${
              activeTab === 'log'
                ? 'text-[#0B1D3A] dark:text-[#C8A951] bg-[var(--gold-soft)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>Log</span>
          </button>
        </div>
      </nav>

      {/* Modals & Drawers */}
      {workoutEditorState.open && isCoach && (
        <Suspense fallback={null}>
          <WorkoutEditorModal
            open={workoutEditorState.open}
            season={activeSeason}
            seasonId={activeSeason?.id ?? 'season-2027-track'}
            initialWorkout={workoutEditorState.workout}
            existingWorkouts={seasonWorkouts}
            routines={dataset.routines}
            defaultDate={todayIso}
            defaultWeekNum={seasonWorkouts[seasonWorkouts.length - 1]?.weekNum ?? 1}
            onClose={() => setWorkoutEditorState({ open: false, workout: null })}
            onSave={handleSaveWorkout}
          />
        </Suspense>
      )}

      {eventModalState.open && isCoach && (
        <Suspense fallback={null}>
          <EventModal
            open={eventModalState.open}
            seasonId={activeSeason?.id ?? 'season-2027-track'}
            initialEvent={eventModalState.event}
            athletes={dataset.athletes}
            defaultDate={todayIso}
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
            onClose={() => setWatchExportTarget(null)}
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
        availableRoutines={dataset.routines.map((r) => r.name)}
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
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[#0B1D3A] text-white text-xs font-semibold shadow-lg flex items-center gap-2 border border-[#C8A951]">
          <CheckCircle2 className="w-4 h-4 text-[#C8A951]" />
          {toastMsg}
        </div>
      )}
    </div>
  );
}

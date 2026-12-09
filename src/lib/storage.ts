import type {
  AnnouncementRead,
  AppDataset,
  Athlete,
  Coach,
  EventRsvp,
  PlanTemplate,
  RaceResult,
  Season,
  TeamAnnouncement,
  TeamEvent,
  TeamInviteCode,
  TeamSettings,
  ThemeMode,
  UserProfile,
  VdotPreferenceMode,
  WeatherLocationPreference,
  Workout,
  WorkoutLog,
} from '../types/domain';
import { sanitizeTeamSettings } from './teamSettings';
import { sanitizeWeatherLocation } from './weather';

const CACHE_KEY = 'cdh_cache_v1';
const SYNC_QUEUE_KEY = 'cdh_sync_queue_v1';
const LAST_SYNC_KEY = 'cdh_last_sync_v1';
const THEME_KEY = 'cdh_theme';
const SEEN_RELEASE_KEY = 'cdh_seen_release';
const DEMO_IDENTITY_KEY = 'cdh_demo_identity_v1';
const TEAM_SETTINGS_KEY = 'cdh_team_settings_v1';
const WEATHER_OVERRIDE_KEY = 'cdh_user_weather_override_v1';

export type SyncOp =
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_workout_log';
      payload: WorkoutLog;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'delete_workout_log';
      payload: { logId: string };
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_user_preferences';
      payload: {
        userId: string;
        theme: ThemeMode;
        preferredVdotMode: VdotPreferenceMode;
        customVdot: number | null;
        weatherOverride?: WeatherLocationPreference | null;
      };
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'acknowledge_injuries';
      payload: { logIds: string[] };
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_workout';
      payload: Workout;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_event';
      payload: TeamEvent;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_event_rsvp';
      payload: EventRsvp;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_results_batch';
      payload: RaceResult[];
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'update_athlete';
      payload: Athlete;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_athlete';
      payload: Athlete;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'delete_athlete';
      payload: { athleteId: string };
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_plan_template';
      payload: PlanTemplate;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_invite_code';
      payload: TeamInviteCode;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_team_settings';
      payload: TeamSettings;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_season';
      payload: Season;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'save_coach_feedback';
      payload: {
        logId: string;
        coachFeedback: string;
        coachFeedbackAt: string;
      };
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_announcement';
      payload: TeamAnnouncement;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'delete_announcement';
      payload: { announcementId: string };
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_announcement_read';
      payload: AnnouncementRead;
    }
  | {
      id: string;
      enqueuedAt: string;
      type: 'upsert_coach';
      payload: Coach;
    };

export interface CachedBundle {
  dataset: AppDataset;
  userProfile: UserProfile | null;
  savedAt: string;
}

export interface DemoIdentity {
  role: 'athlete' | 'coach';
  athleteId: string;
  programId?: string;
}

function getStorage(): Storage | null {
  return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
    ? globalThis.localStorage
    : null;
}

export function loadCachedBundle(): CachedBundle | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedBundle;
  } catch {
    return null;
  }
}

export function saveCachedBundle(bundle: CachedBundle): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(CACHE_KEY, JSON.stringify(bundle));
  } catch {
    // ignore quota errors cleanly
  }
}

export function loadSyncQueue(): SyncOp[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SyncOp[]) : [];
  } catch {
    return [];
  }
}

export function saveSyncQueue(queue: SyncOp[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore quota errors
  }
}

export function saveLastSyncedAt(iso: string): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(LAST_SYNC_KEY, iso);
}

export function clearLocalCacheAndQueue(): void {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(CACHE_KEY);
  storage.removeItem(SYNC_QUEUE_KEY);
  storage.removeItem(LAST_SYNC_KEY);
  storage.removeItem(WEATHER_OVERRIDE_KEY);
}

export function loadUserWeatherOverride(): WeatherLocationPreference | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(WEATHER_OVERRIDE_KEY);
    if (!raw) return null;
    return sanitizeWeatherLocation(JSON.parse(raw) as Partial<WeatherLocationPreference>);
  } catch {
    return null;
  }
}

export function saveUserWeatherOverride(
  override: WeatherLocationPreference | null
): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const clean = sanitizeWeatherLocation(override);
    if (clean) {
      storage.setItem(WEATHER_OVERRIDE_KEY, JSON.stringify(clean));
    } else {
      storage.removeItem(WEATHER_OVERRIDE_KEY);
    }
  } catch {
    // ignore quota errors
  }
}

export function loadTheme(): ThemeMode {
  const storage = getStorage();
  if (!storage) return 'light';
  const raw = storage.getItem(THEME_KEY);
  return raw === 'dark' ? 'dark' : 'light';
}

export function saveTheme(theme: ThemeMode): void {
  const storage = getStorage();
  if (storage) storage.setItem(THEME_KEY, theme);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
}

export function loadSeenReleaseVersion(): string | null {
  const storage = getStorage();
  if (!storage) return null;
  return storage.getItem(SEEN_RELEASE_KEY);
}

export function saveSeenReleaseVersion(version: string): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(SEEN_RELEASE_KEY, version);
}

export function loadDemoIdentity(): DemoIdentity {
  const storage = getStorage();
  if (!storage) return { role: 'athlete', athleteId: 'ATH-DEMO-01', programId: 'cathedral' };
  try {
    const raw = storage.getItem(DEMO_IDENTITY_KEY);
    if (!raw) return { role: 'athlete', athleteId: 'ATH-DEMO-01', programId: 'cathedral' };
    const parsed = JSON.parse(raw) as Partial<DemoIdentity>;
    return {
      role: parsed.role === 'coach' ? 'coach' : 'athlete',
      athleteId: parsed.athleteId || 'ATH-DEMO-01',
      programId: parsed.programId || 'cathedral',
    };
  } catch {
    return { role: 'athlete', athleteId: 'ATH-DEMO-01', programId: 'cathedral' };
  }
}

export function saveDemoIdentity(identity: DemoIdentity): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(DEMO_IDENTITY_KEY, JSON.stringify(identity));
}

export function loadTeamSettings(
  programId = 'cathedral',
  fallback?: Partial<TeamSettings>
): TeamSettings {
  const storage = getStorage();
  if (!storage) return sanitizeTeamSettings({ ...fallback, programId });
  try {
    const scopedRaw = storage.getItem(`${TEAM_SETTINGS_KEY}:${programId}`);
    const raw = scopedRaw ?? (programId === 'cathedral' ? storage.getItem(TEAM_SETTINGS_KEY) : null);
    if (!raw) return sanitizeTeamSettings({ ...fallback, programId });
    return sanitizeTeamSettings({
      ...(JSON.parse(raw) as Partial<TeamSettings>),
      programId,
    });
  } catch {
    return sanitizeTeamSettings({ ...fallback, programId });
  }
}

export function saveTeamSettings(settings: TeamSettings): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const clean = sanitizeTeamSettings(settings);
    const key = `${TEAM_SETTINGS_KEY}:${clean.programId ?? 'cathedral'}`;
    storage.setItem(key, JSON.stringify(clean));
    if ((clean.programId ?? 'cathedral') === 'cathedral') {
      storage.setItem(TEAM_SETTINGS_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore quota errors
  }
}

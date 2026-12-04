-- Cathedral Distance Hub — Initial Relational Schema
-- Target: Dedicated Cathedral Work Supabase Project (bgross@gocathedral.com)

CREATE SCHEMA IF NOT EXISTS private;

-- Helper trigger to keep updated_at current on mutable tables
CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. Seasons
CREATE TABLE IF NOT EXISTS public.seasons (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  sport text NOT NULL CHECK (sport IN ('XC', 'Track')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  state_meet_date date,
  preseason_start date,
  in_season_start date,
  comp_start_date date,
  postseason_start date,
  finish_date date,
  calendar_ids jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Coaches
CREATE TABLE IF NOT EXISTS public.coaches (
  id text PRIMARY KEY,
  first_name text NOT NULL,
  last_name text NOT NULL,
  display_name text NOT NULL,
  email text NOT NULL UNIQUE,
  role_title text NOT NULL DEFAULT 'Coach',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS coaches_email_lower_idx
  ON public.coaches (lower(email));

-- 3. Athletes (athletic roster fields only; FERPA PII is isolated in athlete_contacts)
CREATE TABLE IF NOT EXISTS public.athletes (
  id text PRIMARY KEY,
  first_name text NOT NULL,
  last_name text NOT NULL,
  display_name text NOT NULL,
  aliases text[] NOT NULL DEFAULT '{}'::text[],
  grad_year integer,
  gender text NOT NULL CHECK (gender IN ('F', 'M', 'X')),
  training_group text NOT NULL DEFAULT 'Blue'
    CHECK (training_group IN ('Blue', 'Red', 'Gold', 'Green', 'Orange')),
  postseason_group text CHECK (postseason_group IS NULL OR postseason_group IN ('Varsity', 'JV', 'Alt')),
  manual_vdot integer CHECK (manual_vdot IS NULL OR (manual_vdot BETWEEN 30 AND 85)),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS athletes_group_active_idx
  ON public.athletes (is_active, training_group, last_name);

-- 4. Athlete Contacts & Private Metadata (strictly Coach + Self readable)
CREATE TABLE IF NOT EXISTS public.athlete_contacts (
  athlete_id text PRIMARY KEY REFERENCES public.athletes(id) ON DELETE CASCADE,
  email text,
  student_phone text,
  parent_emails text,
  physical_cleared boolean NOT NULL DEFAULT false,
  watch_device_brand text,
  strava_athlete_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS athlete_contacts_email_lower_idx
  ON public.athlete_contacts (lower(email))
  WHERE email IS NOT NULL AND btrim(email) <> '';

-- 5. User Profiles (1:1 with auth.users; role & links guarded from self-escalation)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'athlete' CHECK (role IN ('athlete', 'coach', 'admin')),
  athlete_id text REFERENCES public.athletes(id) ON DELETE SET NULL,
  coach_id text REFERENCES public.coaches(id) ON DELETE SET NULL,
  display_name text NOT NULL DEFAULT '',
  theme text NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
  preferred_vdot_mode text NOT NULL DEFAULT 'recent'
    CHECK (preferred_vdot_mode IN ('recent', 'season_best', 'custom')),
  custom_vdot integer CHECK (custom_vdot IS NULL OR (custom_vdot BETWEEN 30 AND 85)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_profiles_athlete_idx ON public.user_profiles (athlete_id);
CREATE INDEX IF NOT EXISTS user_profiles_coach_idx ON public.user_profiles (coach_id);

-- 6. Team Invite Codes (for onboarding students/coaches without public roster claim leaks)
CREATE TABLE IF NOT EXISTS public.team_invite_codes (
  code text PRIMARY KEY,
  target_role text NOT NULL DEFAULT 'athlete' CHECK (target_role IN ('athlete', 'coach')),
  season_id text REFERENCES public.seasons(id) ON DELETE SET NULL,
  max_uses integer,
  uses_count integer NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. VDOT Table (30..85 lookup)
CREATE TABLE IF NOT EXISTS public.vdot_table (
  vdot integer PRIMARY KEY CHECK (vdot BETWEEN 30 AND 85),
  easy_low_sec integer NOT NULL,
  easy_high_sec integer NOT NULL,
  tempo_low_sec integer NOT NULL,
  tempo_25_sec integer NOT NULL,
  tempo_30_sec integer NOT NULL,
  tempo_45_sec integer NOT NULL,
  tempo_high_sec integer NOT NULL,
  pace_5k_mile_sec integer NOT NULL,
  pace_5k_1k_sec integer NOT NULL,
  vvo2_mile_sec integer NOT NULL,
  vvo2_1k_sec integer NOT NULL,
  pace_3200m_sec integer NOT NULL,
  pace_1600m_sec integer NOT NULL,
  pace_800m_sec integer NOT NULL,
  race_5k_sec integer NOT NULL,
  race_3200m_sec integer NOT NULL,
  race_1600m_sec integer NOT NULL,
  race_800m_sec integer NOT NULL
);

-- 8. Routines (Alpha Easy, Alpha Hard, CORE, HIPS, Barefoot, Strides)
CREATE TABLE IF NOT EXISTS public.routines (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  category text NOT NULL,
  description text NOT NULL DEFAULT '',
  exercises jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Workouts (Unified Calendar Schedule)
CREATE TABLE IF NOT EXISTS public.workouts (
  id text PRIMARY KEY,
  workout_date date NOT NULL,
  season_id text NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  week_num integer NOT NULL CHECK (week_num >= 1),
  phase text NOT NULL DEFAULT 'In Season',
  practice_time text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  is_oyo boolean NOT NULL DEFAULT false,
  workout_category text NOT NULL DEFAULT 'Easy / Base Run',
  primary_pace_zone text NOT NULL DEFAULT 'Easy',
  rep_distance_m integer,
  group_prescriptions jsonb NOT NULL DEFAULT '{}'::jsonb,
  structured_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  strides_rx text NOT NULL DEFAULT '',
  routines text[] NOT NULL DEFAULT '{}'::text[],
  custom_athlete_paces jsonb NOT NULL DEFAULT '{}'::jsonb,
  coach_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS workouts_season_date_uidx
  ON public.workouts (season_id, workout_date);

CREATE INDEX IF NOT EXISTS workouts_season_week_date_idx
  ON public.workouts (season_id, week_num, workout_date);

-- 10. Results (Multi-season Race & Time Trial History)
CREATE TABLE IF NOT EXISTS public.results (
  id text PRIMARY KEY,
  race_date date NOT NULL,
  season_id text NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  meet_name text NOT NULL,
  distance text NOT NULL,
  athlete_id text NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
  formatted_time text NOT NULL,
  time_seconds numeric(10, 2) NOT NULL CHECK (time_seconds > 0),
  calculated_vdot integer NOT NULL CHECK (calculated_vdot BETWEEN 30 AND 85),
  team_place integer,
  is_pr boolean NOT NULL DEFAULT false,
  is_sb boolean NOT NULL DEFAULT false,
  count_for_vdot boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS results_athlete_date_idx
  ON public.results (athlete_id, race_date DESC);

CREATE INDEX IF NOT EXISTS results_season_date_idx
  ON public.results (season_id, race_date DESC);

-- 11. Workout Logs (Athlete Accountability & Injury Watchlist)
CREATE TABLE IF NOT EXISTS public.workout_logs (
  id text PRIMARY KEY,
  log_date date NOT NULL,
  season_id text NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  workout_id text REFERENCES public.workouts(id) ON DELETE SET NULL,
  athlete_id text NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
  training_group text NOT NULL DEFAULT 'Blue',
  completion_status text NOT NULL DEFAULT 'Completed'
    CHECK (completion_status IN ('Completed', 'OYO Completed', 'Modified', 'Cross-Train', 'Rest/Injured', 'Missed')),
  actual_minutes numeric(6, 2),
  actual_miles numeric(6, 2),
  rpe integer CHECK (rpe IS NULL OR (rpe BETWEEN 1 AND 10)),
  feel_rating integer CHECK (feel_rating IS NULL OR (feel_rating BETWEEN 1 AND 5)),
  splits_hit text NOT NULL DEFAULT '',
  routines_completed text[] NOT NULL DEFAULT '{}'::text[],
  injury_flag text NOT NULL DEFAULT 'None'
    CHECK (injury_flag IN ('None', 'Tightness', 'Pain - Need Trainer')),
  injury_body_parts text[] NOT NULL DEFAULT '{}'::text[],
  injury_acknowledged_at timestamptz,
  injury_acknowledged_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'strava', 'garmin', 'intervals')),
  external_activity_id text,
  check_in_pending boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workout_logs_athlete_date_idx
  ON public.workout_logs (athlete_id, log_date DESC);

CREATE INDEX IF NOT EXISTS workout_logs_season_date_idx
  ON public.workout_logs (season_id, log_date DESC);

CREATE INDEX IF NOT EXISTS workout_logs_unacked_injury_idx
  ON public.workout_logs (log_date DESC)
  WHERE injury_flag <> 'None' AND injury_acknowledged_at IS NULL;

-- 12. Team Events & Meets
CREATE TABLE IF NOT EXISTS public.events (
  id text PRIMARY KEY,
  season_id text NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  event_date date NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('Meet', 'Team Event')),
  title text NOT NULL,
  location text NOT NULL DEFAULT '',
  bus_time text NOT NULL DEFAULT '',
  race_schedule text NOT NULL DEFAULT '',
  is_indoor boolean NOT NULL DEFAULT false,
  events_offered text[] NOT NULL DEFAULT '{}'::text[],
  relay_rosters jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS events_season_date_idx
  ON public.events (season_id, event_date);

-- 13. Event RSVPs & Meet Registrations
CREATE TABLE IF NOT EXISTS public.event_rsvps (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  athlete_id text NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
  rsvp_status text NOT NULL DEFAULT 'Pending',
  transport_mode text NOT NULL DEFAULT '',
  registered_events text[] NOT NULL DEFAULT '{}'::text[],
  guest_count integer NOT NULL DEFAULT 0 CHECK (guest_count >= 0),
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, athlete_id)
);

CREATE INDEX IF NOT EXISTS event_rsvps_athlete_idx ON public.event_rsvps (athlete_id);

-- 14. Multi-Week Plan Templates
CREATE TABLE IF NOT EXISTS public.plan_templates (
  id text PRIMARY KEY,
  name text NOT NULL,
  sport text NOT NULL CHECK (sport IN ('XC', 'Track')),
  duration_weeks integer NOT NULL CHECK (duration_weeks BETWEEN 1 AND 24),
  days jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Updated-at triggers
DROP TRIGGER IF EXISTS trg_seasons_updated_at ON public.seasons;
CREATE TRIGGER trg_seasons_updated_at BEFORE UPDATE ON public.seasons
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_coaches_updated_at ON public.coaches;
CREATE TRIGGER trg_coaches_updated_at BEFORE UPDATE ON public.coaches
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_athletes_updated_at ON public.athletes;
CREATE TRIGGER trg_athletes_updated_at BEFORE UPDATE ON public.athletes
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_athlete_contacts_updated_at ON public.athlete_contacts;
CREATE TRIGGER trg_athlete_contacts_updated_at BEFORE UPDATE ON public.athlete_contacts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_routines_updated_at ON public.routines;
CREATE TRIGGER trg_routines_updated_at BEFORE UPDATE ON public.routines
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_workouts_updated_at ON public.workouts;
CREATE TRIGGER trg_workouts_updated_at BEFORE UPDATE ON public.workouts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_results_updated_at ON public.results;
CREATE TRIGGER trg_results_updated_at BEFORE UPDATE ON public.results
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_workout_logs_updated_at ON public.workout_logs;
CREATE TRIGGER trg_workout_logs_updated_at BEFORE UPDATE ON public.workout_logs
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_events_updated_at ON public.events;
CREATE TRIGGER trg_events_updated_at BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_event_rsvps_updated_at ON public.event_rsvps;
CREATE TRIGGER trg_event_rsvps_updated_at BEFORE UPDATE ON public.event_rsvps
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_plan_templates_updated_at ON public.plan_templates;
CREATE TRIGGER trg_plan_templates_updated_at BEFORE UPDATE ON public.plan_templates
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

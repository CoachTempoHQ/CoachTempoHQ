-- TempoHQ v1.43.0: Garmin Connect OAuth 2.0 PKCE + Training API v2 + Activity/Deregistration Webhook

CREATE TABLE IF NOT EXISTS public.garmin_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  garmin_user_id text NOT NULL DEFAULT '',
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  expires_at bigint NOT NULL,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_garmin_connections_updated_at ON public.garmin_connections;
CREATE TRIGGER trg_garmin_connections_updated_at
  BEFORE UPDATE ON public.garmin_connections
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_garmin_connections_garmin_user_id
  ON public.garmin_connections (garmin_user_id)
  WHERE garmin_user_id <> '';

REVOKE ALL ON TABLE public.garmin_connections FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.garmin_connections TO authenticated;

ALTER TABLE public.garmin_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "garmin_connections_select_own" ON public.garmin_connections;
CREATE POLICY "garmin_connections_select_own"
  ON public.garmin_connections
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_connections_insert_own" ON public.garmin_connections;
CREATE POLICY "garmin_connections_insert_own"
  ON public.garmin_connections
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_connections_update_own" ON public.garmin_connections;
CREATE POLICY "garmin_connections_update_own"
  ON public.garmin_connections
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_connections_delete_own" ON public.garmin_connections;
CREATE POLICY "garmin_connections_delete_own"
  ON public.garmin_connections
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.garmin_oauth_states (
  state text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_verifier text NOT NULL,
  redirect_uri text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_garmin_oauth_states_user_id
  ON public.garmin_oauth_states (user_id);

REVOKE ALL ON TABLE public.garmin_oauth_states FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.garmin_oauth_states TO authenticated;

ALTER TABLE public.garmin_oauth_states ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "garmin_oauth_states_select_own" ON public.garmin_oauth_states;
CREATE POLICY "garmin_oauth_states_select_own"
  ON public.garmin_oauth_states
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_oauth_states_insert_own" ON public.garmin_oauth_states;
CREATE POLICY "garmin_oauth_states_insert_own"
  ON public.garmin_oauth_states
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_oauth_states_delete_own" ON public.garmin_oauth_states;
CREATE POLICY "garmin_oauth_states_delete_own"
  ON public.garmin_oauth_states
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.garmin_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  garmin_activity_id text NOT NULL,
  activity_type text NOT NULL DEFAULT 'RUNNING',
  name text NOT NULL DEFAULT '',
  start_time_sec bigint NOT NULL,
  duration_sec integer NOT NULL DEFAULT 0,
  distance_meters numeric NOT NULL DEFAULT 0,
  average_hr integer,
  max_hr integer,
  elevation_gain_meters numeric,
  raw_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, garmin_activity_id)
);

CREATE INDEX IF NOT EXISTS idx_garmin_activities_user_start
  ON public.garmin_activities (user_id, start_time_sec DESC);

REVOKE ALL ON TABLE public.garmin_activities FROM PUBLIC, anon;
GRANT SELECT, DELETE ON TABLE public.garmin_activities TO authenticated;

ALTER TABLE public.garmin_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "garmin_activities_select_own" ON public.garmin_activities;
CREATE POLICY "garmin_activities_select_own"
  ON public.garmin_activities
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_activities_delete_own" ON public.garmin_activities;
CREATE POLICY "garmin_activities_delete_own"
  ON public.garmin_activities
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.garmin_pushed_workouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workout_id text NOT NULL,
  training_group text NOT NULL DEFAULT 'Individual',
  scheduled_date text NOT NULL,
  garmin_workout_id text NOT NULL,
  garmin_schedule_id text,
  pushed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, workout_id, training_group)
);

DROP TRIGGER IF EXISTS trg_garmin_pushed_workouts_updated_at ON public.garmin_pushed_workouts;
CREATE TRIGGER trg_garmin_pushed_workouts_updated_at
  BEFORE UPDATE ON public.garmin_pushed_workouts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_garmin_pushed_workouts_user_date
  ON public.garmin_pushed_workouts (user_id, scheduled_date DESC);

REVOKE ALL ON TABLE public.garmin_pushed_workouts FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.garmin_pushed_workouts TO authenticated;

ALTER TABLE public.garmin_pushed_workouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "garmin_pushed_workouts_select_own" ON public.garmin_pushed_workouts;
CREATE POLICY "garmin_pushed_workouts_select_own"
  ON public.garmin_pushed_workouts
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_pushed_workouts_insert_own" ON public.garmin_pushed_workouts;
CREATE POLICY "garmin_pushed_workouts_insert_own"
  ON public.garmin_pushed_workouts
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_pushed_workouts_update_own" ON public.garmin_pushed_workouts;
CREATE POLICY "garmin_pushed_workouts_update_own"
  ON public.garmin_pushed_workouts
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "garmin_pushed_workouts_delete_own" ON public.garmin_pushed_workouts;
CREATE POLICY "garmin_pushed_workouts_delete_own"
  ON public.garmin_pushed_workouts
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

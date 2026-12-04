-- Cathedral Distance Hub — RLS Policies, Auth Linking & Coach RPCs
-- Strictly adheres to Supabase RLS best practices & student FERPA isolation.

CREATE SCHEMA IF NOT EXISTS private;

-- Helper: true when the calling authenticated user is an active coach or admin
CREATE OR REPLACE FUNCTION private.is_coach()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.user_id = (SELECT auth.uid())
      AND up.role IN ('coach', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION private.is_coach() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_coach() TO authenticated;

-- Helper: returns the calling user's linked athlete_id (NULL if unlinked or coach-only)
CREATE OR REPLACE FUNCTION private.current_athlete_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT up.athlete_id
  FROM public.user_profiles up
  WHERE up.user_id = (SELECT auth.uid())
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.current_athlete_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_athlete_id() TO authenticated;

-- Auth signup hook: auto-link by verified email in coaches or athlete_contacts
CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(COALESCE(NEW.email, ''));
  v_coach_id text;
  v_coach_name text;
  v_athlete_id text;
  v_athlete_name text;
  v_role text := 'athlete';
  v_display_name text := '';
BEGIN
  SELECT c.id, c.display_name
    INTO v_coach_id, v_coach_name
  FROM public.coaches c
  WHERE lower(c.email) = v_email AND c.is_active = true
  LIMIT 1;

  IF v_coach_id IS NOT NULL THEN
    v_role := 'coach';
    v_display_name := v_coach_name;
  ELSE
    SELECT a.id, a.display_name
      INTO v_athlete_id, v_athlete_name
    FROM public.athlete_contacts ac
    JOIN public.athletes a ON a.id = ac.athlete_id
    WHERE lower(ac.email) = v_email AND a.is_active = true
    LIMIT 1;

    IF v_athlete_id IS NOT NULL THEN
      v_display_name := v_athlete_name;
    ELSE
      v_display_name := split_part(COALESCE(NEW.email, 'Athlete'), '@', 1);
    END IF;
  END IF;

  INSERT INTO public.user_profiles (user_id, email, role, athlete_id, coach_id, display_name)
  VALUES (NEW.id, v_email, v_role, v_athlete_id, v_coach_id, v_display_name)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.handle_new_user();

-- Guard user_profiles against self-privilege escalation (athletes cannot change role/athlete_id/coach_id/email)
CREATE OR REPLACE FUNCTION private.guard_user_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.is_coach() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.athlete_id IS DISTINCT FROM OLD.athlete_id
       OR NEW.coach_id IS DISTINCT FROM OLD.coach_id
       OR NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Only coaches may modify account roles or roster links';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_user_profile_update ON public.user_profiles;
CREATE TRIGGER trg_guard_user_profile_update
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION private.guard_user_profile_update();

-- RPC: Claim an athlete roster entry or coach profile using an active team invite code
CREATE OR REPLACE FUNCTION public.claim_athlete_profile(
  p_invite_code text,
  p_athlete_id text DEFAULT NULL
)
RETURNS public.user_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_invite public.team_invite_codes%ROWTYPE;
  v_profile public.user_profiles%ROWTYPE;
  v_athlete_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_invite
  FROM public.team_invite_codes tic
  WHERE upper(tic.code) = upper(btrim(COALESCE(p_invite_code, '')))
    AND tic.is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or inactive invite code';
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at < now() THEN
    RAISE EXCEPTION 'Invite code has expired';
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.uses_count >= v_invite.max_uses THEN
    RAISE EXCEPTION 'Invite code usage limit reached';
  END IF;

  IF v_invite.target_role = 'athlete' THEN
    IF p_athlete_id IS NULL OR btrim(p_athlete_id) = '' THEN
      RAISE EXCEPTION 'Athlete selection is required';
    END IF;

    SELECT a.display_name INTO v_athlete_name
    FROM public.athletes a
    WHERE a.id = p_athlete_id AND a.is_active = true;

    IF v_athlete_name IS NULL THEN
      RAISE EXCEPTION 'Selected athlete was not found on active roster';
    END IF;

    UPDATE public.user_profiles
    SET role = 'athlete',
        athlete_id = p_athlete_id,
        display_name = COALESCE(NULLIF(display_name, ''), v_athlete_name),
        updated_at = now()
    WHERE user_id = v_uid
    RETURNING * INTO v_profile;
  ELSE
    UPDATE public.user_profiles
    SET role = 'coach',
        updated_at = now()
    WHERE user_id = v_uid
    RETURNING * INTO v_profile;
  END IF;

  UPDATE public.team_invite_codes
  SET uses_count = uses_count + 1
  WHERE code = v_invite.code;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_athlete_profile(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_athlete_profile(text, text) TO authenticated;

-- RPC: Coach-only atomic bulk acknowledgement for Injury & Soreness Watchlist
CREATE OR REPLACE FUNCTION public.acknowledge_injury_alerts(p_log_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT private.is_coach() THEN
    RAISE EXCEPTION 'Coach privileges required';
  END IF;

  UPDATE public.workout_logs wl
  SET injury_acknowledged_at = now(),
      injury_acknowledged_by = v_uid,
      updated_at = now()
  WHERE wl.id = ANY(COALESCE(p_log_ids, '{}'::text[]))
    AND wl.injury_flag <> 'None'
    AND wl.injury_acknowledged_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.acknowledge_injury_alerts(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.acknowledge_injury_alerts(text[]) TO authenticated;

-- =====================================================================
-- Enable Row Level Security on EVERY public table
-- =====================================================================
ALTER TABLE public.seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coaches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.athletes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.athlete_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_invite_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vdot_table ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_templates ENABLE ROW LEVEL SECURITY;

-- 1. seasons: readable by authenticated team members, managed by coaches
DROP POLICY IF EXISTS seasons_select_auth ON public.seasons;
CREATE POLICY seasons_select_auth ON public.seasons
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS seasons_coach_insert ON public.seasons;
CREATE POLICY seasons_coach_insert ON public.seasons
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
DROP POLICY IF EXISTS seasons_coach_update ON public.seasons;
CREATE POLICY seasons_coach_update ON public.seasons
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));
DROP POLICY IF EXISTS seasons_coach_delete ON public.seasons;
CREATE POLICY seasons_coach_delete ON public.seasons
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- 2. coaches: readable by authenticated users, managed by coaches
DROP POLICY IF EXISTS coaches_select_auth ON public.coaches;
CREATE POLICY coaches_select_auth ON public.coaches
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS coaches_coach_insert ON public.coaches;
CREATE POLICY coaches_coach_insert ON public.coaches
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
DROP POLICY IF EXISTS coaches_coach_update ON public.coaches;
CREATE POLICY coaches_coach_update ON public.coaches
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));
DROP POLICY IF EXISTS coaches_coach_delete ON public.coaches;
CREATE POLICY coaches_coach_delete ON public.coaches
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- 3. athletes: non-PII athletic roster readable by authenticated users, managed by coaches
DROP POLICY IF EXISTS athletes_select_auth ON public.athletes;
CREATE POLICY athletes_select_auth ON public.athletes
  FOR SELECT TO authenticated
  USING (is_active = true OR id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS athletes_coach_insert ON public.athletes;
CREATE POLICY athletes_coach_insert ON public.athletes
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
DROP POLICY IF EXISTS athletes_coach_update ON public.athletes;
CREATE POLICY athletes_coach_update ON public.athletes
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));
DROP POLICY IF EXISTS athletes_coach_delete ON public.athletes;
CREATE POLICY athletes_coach_delete ON public.athletes
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- 4. athlete_contacts (FERPA PII): strictly Coach + Self
DROP POLICY IF EXISTS athlete_contacts_select_self_or_coach ON public.athlete_contacts;
CREATE POLICY athlete_contacts_select_self_or_coach ON public.athlete_contacts
  FOR SELECT TO authenticated
  USING (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS athlete_contacts_coach_insert ON public.athlete_contacts;
CREATE POLICY athlete_contacts_coach_insert ON public.athlete_contacts
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
DROP POLICY IF EXISTS athlete_contacts_update_self_or_coach ON public.athlete_contacts;
CREATE POLICY athlete_contacts_update_self_or_coach ON public.athlete_contacts
  FOR UPDATE TO authenticated
  USING (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  WITH CHECK (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS athlete_contacts_coach_delete ON public.athlete_contacts;
CREATE POLICY athlete_contacts_coach_delete ON public.athlete_contacts
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- 5. user_profiles: Own + Coaches
DROP POLICY IF EXISTS user_profiles_select_self_or_coach ON public.user_profiles;
CREATE POLICY user_profiles_select_self_or_coach ON public.user_profiles
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS user_profiles_insert_self ON public.user_profiles;
CREATE POLICY user_profiles_insert_self ON public.user_profiles
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND role = 'athlete' AND coach_id IS NULL);
DROP POLICY IF EXISTS user_profiles_update_self_or_coach ON public.user_profiles;
CREATE POLICY user_profiles_update_self_or_coach ON public.user_profiles
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_coach()))
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT private.is_coach()));

-- 6. team_invite_codes: Coaches only (athletes redeem through claim_athlete_profile RPC)
DROP POLICY IF EXISTS team_invite_codes_coach_all ON public.team_invite_codes;
CREATE POLICY team_invite_codes_coach_all ON public.team_invite_codes
  FOR ALL TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));

-- 7. vdot_table: readable by authenticated users, managed by coaches
DROP POLICY IF EXISTS vdot_table_select_auth ON public.vdot_table;
CREATE POLICY vdot_table_select_auth ON public.vdot_table
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS vdot_table_coach_write ON public.vdot_table;
CREATE POLICY vdot_table_coach_write ON public.vdot_table
  FOR ALL TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));

-- 8. routines: readable by authenticated users, managed by coaches
DROP POLICY IF EXISTS routines_select_auth ON public.routines;
CREATE POLICY routines_select_auth ON public.routines
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS routines_coach_write ON public.routines;
CREATE POLICY routines_coach_write ON public.routines
  FOR ALL TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));

-- 9. workouts: readable by authenticated users, managed by coaches
DROP POLICY IF EXISTS workouts_select_auth ON public.workouts;
CREATE POLICY workouts_select_auth ON public.workouts
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS workouts_coach_write ON public.workouts;
CREATE POLICY workouts_coach_write ON public.workouts
  FOR ALL TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));

-- 10. results: readable by authenticated users, managed by coaches
DROP POLICY IF EXISTS results_select_auth ON public.results;
CREATE POLICY results_select_auth ON public.results
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS results_coach_write ON public.results;
CREATE POLICY results_coach_write ON public.results
  FOR ALL TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));

-- 11. workout_logs: strictly Own athlete + Coaches
DROP POLICY IF EXISTS workout_logs_select_self_or_coach ON public.workout_logs;
CREATE POLICY workout_logs_select_self_or_coach ON public.workout_logs
  FOR SELECT TO authenticated
  USING (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS workout_logs_insert_self_or_coach ON public.workout_logs;
CREATE POLICY workout_logs_insert_self_or_coach ON public.workout_logs
  FOR INSERT TO authenticated
  WITH CHECK (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS workout_logs_update_self_or_coach ON public.workout_logs;
CREATE POLICY workout_logs_update_self_or_coach ON public.workout_logs
  FOR UPDATE TO authenticated
  USING (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  WITH CHECK (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS workout_logs_delete_self_or_coach ON public.workout_logs;
CREATE POLICY workout_logs_delete_self_or_coach ON public.workout_logs
  FOR DELETE TO authenticated
  USING (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));

-- 12. events: readable by authenticated users, managed by coaches
DROP POLICY IF EXISTS events_select_auth ON public.events;
CREATE POLICY events_select_auth ON public.events
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS events_coach_write ON public.events;
CREATE POLICY events_coach_write ON public.events
  FOR ALL TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));

-- 13. event_rsvps: Own athlete + Coaches
DROP POLICY IF EXISTS event_rsvps_select_self_or_coach ON public.event_rsvps;
CREATE POLICY event_rsvps_select_self_or_coach ON public.event_rsvps
  FOR SELECT TO authenticated
  USING (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS event_rsvps_insert_self_or_coach ON public.event_rsvps;
CREATE POLICY event_rsvps_insert_self_or_coach ON public.event_rsvps
  FOR INSERT TO authenticated
  WITH CHECK (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS event_rsvps_update_self_or_coach ON public.event_rsvps;
CREATE POLICY event_rsvps_update_self_or_coach ON public.event_rsvps
  FOR UPDATE TO authenticated
  USING (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  WITH CHECK (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));
DROP POLICY IF EXISTS event_rsvps_delete_self_or_coach ON public.event_rsvps;
CREATE POLICY event_rsvps_delete_self_or_coach ON public.event_rsvps
  FOR DELETE TO authenticated
  USING (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()));

-- 14. plan_templates: Coaches only
DROP POLICY IF EXISTS plan_templates_coach_all ON public.plan_templates;
CREATE POLICY plan_templates_coach_all ON public.plan_templates
  FOR ALL TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));

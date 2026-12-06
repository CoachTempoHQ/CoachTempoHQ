-- Multi-Tenant Program Isolation (`program_id`), Team Settings (branding, logo, bands, coaching_mode),
-- Adult 1-on-1 Workouts (`workouts.athlete_id`), Adult Goal Races (`events` fields + athlete RLS),
-- and Admin-issued External Coach / Program Owner onboarding RPCs.

-- 1. Team Settings & Program Registry (parent table for all coach-fenced workspaces)
CREATE TABLE IF NOT EXISTS public.team_settings (
  program_id text PRIMARY KEY,
  coaching_mode text NOT NULL DEFAULT 'high_school' CHECK (coaching_mode IN ('high_school', 'adult')),
  team_name text NOT NULL DEFAULT 'Cathedral Distance Hub',
  team_subtitle text NOT NULL DEFAULT 'Irish Cross Country & Distance Track',
  primary_color text NOT NULL DEFAULT '#0B1D3A',
  accent_color text NOT NULL DEFAULT '#C8A951',
  logo_type text NOT NULL DEFAULT 'icon' CHECK (logo_type IN ('icon', 'image')),
  logo_icon text NOT NULL DEFAULT 'Award',
  logo_data_url text,
  training_bands jsonb NOT NULL DEFAULT '[
    {"id":"Blue","name":"Blue","color":"#2563EB"},
    {"id":"Red","name":"Red","color":"#DC2626"},
    {"id":"Gold","name":"Gold","color":"#C8A951"},
    {"id":"Green","name":"Green","color":"#059669"},
    {"id":"Orange","name":"Orange","color":"#F97316"}
  ]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.team_settings (program_id)
VALUES ('cathedral')
ON CONFLICT (program_id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_team_settings_updated_at ON public.team_settings;
CREATE TRIGGER trg_team_settings_updated_at
  BEFORE UPDATE ON public.team_settings
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

ALTER TABLE public.team_settings ENABLE ROW LEVEL SECURITY;

-- 2. Add program_id FK + B-tree indexes across all tenant-scoped tables
ALTER TABLE public.coaches
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS coaches_program_idx ON public.coaches (program_id);

ALTER TABLE public.seasons
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS seasons_program_idx ON public.seasons (program_id);

ALTER TABLE public.athletes
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS athletes_program_idx ON public.athletes (program_id);

ALTER TABLE public.athletes
  DROP CONSTRAINT IF EXISTS athletes_training_group_check;

ALTER TABLE public.team_invite_codes
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS team_invite_codes_program_idx ON public.team_invite_codes (program_id);

ALTER TABLE public.team_invite_codes
  DROP CONSTRAINT IF EXISTS team_invite_codes_target_role_check;
ALTER TABLE public.team_invite_codes
  ADD CONSTRAINT team_invite_codes_target_role_check
    CHECK (target_role IN ('athlete', 'coach', 'program_owner'));

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS program_id text
    REFERENCES public.team_settings(program_id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS user_profiles_program_idx ON public.user_profiles (program_id);

UPDATE public.user_profiles
SET program_id = 'cathedral'
WHERE program_id IS NULL
  AND (athlete_id IS NOT NULL OR coach_id IS NOT NULL OR role IN ('coach', 'admin'));

ALTER TABLE public.workouts
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS athlete_id text
    REFERENCES public.athletes(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS workouts_program_date_idx ON public.workouts (program_id, workout_date);
CREATE INDEX IF NOT EXISTS workouts_athlete_date_idx ON public.workouts (athlete_id, workout_date);

ALTER TABLE public.workouts
  DROP CONSTRAINT IF EXISTS workouts_season_id_workout_date_key;

DROP INDEX IF EXISTS workouts_team_season_date_uniq;
CREATE UNIQUE INDEX IF NOT EXISTS workouts_team_season_date_uniq
  ON public.workouts (program_id, season_id, workout_date)
  WHERE athlete_id IS NULL;

DROP INDEX IF EXISTS workouts_athlete_date_uniq;
CREATE UNIQUE INDEX IF NOT EXISTS workouts_athlete_date_uniq
  ON public.workouts (program_id, athlete_id, workout_date)
  WHERE athlete_id IS NOT NULL;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS results_program_idx ON public.results (program_id, race_date DESC);

ALTER TABLE public.workout_logs
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS workout_logs_program_idx ON public.workout_logs (program_id, log_date DESC);

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS athlete_id text REFERENCES public.athletes(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS race_distance text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS goal_time text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS events_program_date_idx ON public.events (program_id, event_date);

ALTER TABLE public.plan_templates
  ADD COLUMN IF NOT EXISTS program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS plan_templates_program_idx ON public.plan_templates (program_id);

-- 3. Security Helpers in private schema
CREATE OR REPLACE FUNCTION private.current_program_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT up.program_id
  FROM public.user_profiles up
  WHERE up.user_id = (SELECT auth.uid())
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.current_program_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_program_id() TO authenticated;

CREATE OR REPLACE FUNCTION private.is_admin()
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
      AND up.role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;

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
  v_coach_program text;
  v_athlete_id text;
  v_athlete_name text;
  v_athlete_program text;
  v_program_id text := NULL;
  v_role text := 'athlete';
  v_display_name text := '';
BEGIN
  SELECT c.id, c.display_name, c.program_id
    INTO v_coach_id, v_coach_name, v_coach_program
  FROM public.coaches c
  WHERE lower(c.email) = v_email AND c.is_active = true
  LIMIT 1;

  IF v_coach_id IS NOT NULL THEN
    v_role := 'coach';
    v_display_name := v_coach_name;
    v_program_id := v_coach_program;
  ELSE
    SELECT a.id, a.display_name, a.program_id
      INTO v_athlete_id, v_athlete_name, v_athlete_program
    FROM public.athlete_contacts ac
    JOIN public.athletes a ON a.id = ac.athlete_id
    WHERE lower(ac.email) = v_email AND a.is_active = true
    LIMIT 1;

    IF v_athlete_id IS NOT NULL THEN
      v_display_name := v_athlete_name;
      v_program_id := v_athlete_program;
    ELSE
      v_display_name := split_part(COALESCE(NEW.email, 'Athlete'), '@', 1);
    END IF;
  END IF;

  INSERT INTO public.user_profiles (user_id, email, role, program_id, athlete_id, coach_id, display_name)
  VALUES (NEW.id, v_email, v_role, v_program_id, v_athlete_id, v_coach_id, v_display_name)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_user_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.is_coach() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.program_id IS DISTINCT FROM OLD.program_id
       OR NEW.athlete_id IS DISTINCT FROM OLD.athlete_id
       OR NEW.coach_id IS DISTINCT FROM OLD.coach_id
       OR NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Only coaches may modify account roles, workspaces, or roster links';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 4. Multi-Tenant Invite Preview & Onboarding RPCs
CREATE OR REPLACE FUNCTION public.preview_invite_code(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_invite public.team_invite_codes%ROWTYPE;
  v_settings public.team_settings%ROWTYPE;
  v_athletes jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_invite
  FROM public.team_invite_codes tic
  WHERE upper(tic.code) = upper(btrim(COALESCE(p_invite_code, '')))
    AND tic.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or inactive invite code';
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at < now() THEN
    RAISE EXCEPTION 'Invite code has expired';
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.uses_count >= v_invite.max_uses THEN
    RAISE EXCEPTION 'Invite code usage limit reached';
  END IF;

  IF v_invite.target_role = 'program_owner' THEN
    RETURN jsonb_build_object(
      'valid', true,
      'targetRole', 'program_owner',
      'programId', NULL,
      'teamName', NULL,
      'teamSubtitle', NULL,
      'primaryColor', '#0B1D3A',
      'accentColor', '#C8A951',
      'coachingMode', 'high_school',
      'athletes', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.team_settings ts
  WHERE ts.program_id = v_invite.program_id;

  IF v_invite.target_role = 'athlete' THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'displayName', a.display_name,
          'trainingGroup', a.training_group,
          'gradYear', a.grad_year
        )
        ORDER BY a.last_name, a.first_name
      ),
      '[]'::jsonb
    )
    INTO v_athletes
    FROM public.athletes a
    WHERE a.program_id = v_invite.program_id
      AND a.is_active = true;
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'targetRole', v_invite.target_role,
    'programId', v_invite.program_id,
    'teamName', COALESCE(v_settings.team_name, 'Coaching Program'),
    'teamSubtitle', COALESCE(v_settings.team_subtitle, ''),
    'primaryColor', COALESCE(v_settings.primary_color, '#0B1D3A'),
    'accentColor', COALESCE(v_settings.accent_color, '#C8A951'),
    'coachingMode', COALESCE(v_settings.coaching_mode, 'high_school'),
    'athletes', v_athletes
  );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_invite_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_invite_code(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_athlete_profile(
  p_invite_code text,
  p_athlete_id text DEFAULT NULL,
  p_program_name text DEFAULT NULL,
  p_coaching_mode text DEFAULT 'high_school',
  p_coach_name text DEFAULT NULL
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
  v_new_program_id text;
  v_new_coach_id text;
  v_new_season_id text;
  v_clean_mode text;
  v_clean_program text;
  v_clean_coach text;
  v_bands jsonb;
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

  IF v_invite.target_role = 'program_owner' THEN
    v_clean_mode := CASE WHEN p_coaching_mode = 'adult' THEN 'adult' ELSE 'high_school' END;
    v_clean_program := COALESCE(NULLIF(btrim(p_program_name), ''), 'My Coaching Workspace');
    v_clean_coach := COALESCE(NULLIF(btrim(p_coach_name), ''), 'Head Coach');
    v_new_program_id := 'PRG-' || replace(gen_random_uuid()::text, '-', '');
    v_new_coach_id := 'COACH-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    v_new_season_id := 'SEA-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);

    IF v_clean_mode = 'adult' THEN
      v_bands := '[
        {"id":"Marathon","name":"Marathon","color":"#2563EB"},
        {"id":"HalfMarathon","name":"Half Marathon","color":"#7C3AED"},
        {"id":"TenKFiveK","name":"10K / 5K","color":"#059669"},
        {"id":"BaseFitness","name":"Base / Fitness","color":"#F97316"}
      ]'::jsonb;
    ELSE
      v_bands := '[
        {"id":"Blue","name":"Blue","color":"#2563EB"},
        {"id":"Red","name":"Red","color":"#DC2626"},
        {"id":"Gold","name":"Gold","color":"#C8A951"},
        {"id":"Green","name":"Green","color":"#059669"},
        {"id":"Orange","name":"Orange","color":"#F97316"}
      ]'::jsonb;
    END IF;

    INSERT INTO public.team_settings (
      program_id, coaching_mode, team_name, team_subtitle, training_bands
    ) VALUES (
      v_new_program_id,
      v_clean_mode,
      v_clean_program,
      CASE WHEN v_clean_mode = 'adult' THEN 'Private Distance Coaching' ELSE 'Cross Country & Distance Track' END,
      v_bands
    );

    INSERT INTO public.seasons (
      id, program_id, name, sport, start_date, end_date, is_active
    ) VALUES (
      v_new_season_id,
      v_new_program_id,
      to_char(CURRENT_DATE, 'YYYY') || ' Training Year',
      'XC',
      CURRENT_DATE,
      (CURRENT_DATE + interval '365 days')::date,
      true
    );

    INSERT INTO public.coaches (
      id, program_id, first_name, last_name, display_name, email, role_title, is_active
    )
    SELECT
      v_new_coach_id,
      v_new_program_id,
      split_part(v_clean_coach, ' ', 1),
      COALESCE(NULLIF(btrim(substring(v_clean_coach from position(' ' in v_clean_coach) + 1)), ''), 'Coach'),
      v_clean_coach,
      up.email,
      CASE WHEN v_clean_mode = 'adult' THEN 'Private Coach' ELSE 'Head Coach' END,
      true
    FROM public.user_profiles up
    WHERE up.user_id = v_uid;

    UPDATE public.user_profiles
    SET role = 'coach',
        program_id = v_new_program_id,
        coach_id = v_new_coach_id,
        athlete_id = NULL,
        display_name = v_clean_coach,
        updated_at = now()
    WHERE user_id = v_uid
    RETURNING * INTO v_profile;

  ELSIF v_invite.target_role = 'athlete' THEN
    IF p_athlete_id IS NULL OR btrim(p_athlete_id) = '' THEN
      RAISE EXCEPTION 'Athlete selection is required';
    END IF;

    SELECT a.display_name INTO v_athlete_name
    FROM public.athletes a
    WHERE a.id = p_athlete_id
      AND a.program_id = v_invite.program_id
      AND a.is_active = true;

    IF v_athlete_name IS NULL THEN
      RAISE EXCEPTION 'Selected athlete was not found on this coach roster';
    END IF;

    UPDATE public.user_profiles
    SET role = 'athlete',
        program_id = v_invite.program_id,
        athlete_id = p_athlete_id,
        coach_id = NULL,
        display_name = COALESCE(NULLIF(display_name, ''), v_athlete_name),
        updated_at = now()
    WHERE user_id = v_uid
    RETURNING * INTO v_profile;

  ELSE
    UPDATE public.user_profiles
    SET role = 'coach',
        program_id = v_invite.program_id,
        athlete_id = NULL,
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

REVOKE ALL ON FUNCTION public.claim_athlete_profile(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_athlete_profile(text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.acknowledge_injury_alerts(p_log_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pid text := private.current_program_id();
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT private.is_coach() OR v_pid IS NULL THEN
    RAISE EXCEPTION 'Coach privileges required';
  END IF;

  UPDATE public.workout_logs wl
  SET injury_acknowledged_at = now(),
      injury_acknowledged_by = v_uid,
      updated_at = now()
  WHERE wl.id = ANY(COALESCE(p_log_ids, '{}'::text[]))
    AND wl.program_id = v_pid
    AND wl.injury_flag <> 'None'
    AND wl.injury_acknowledged_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- 5. Strict Tenant-Fenced RLS Policies (split SELECT/INSERT/UPDATE/DELETE, no overlapping FOR ALL)

-- team_settings
DROP POLICY IF EXISTS team_settings_read_authenticated ON public.team_settings;
DROP POLICY IF EXISTS team_settings_read_program ON public.team_settings;
CREATE POLICY team_settings_read_program ON public.team_settings
  FOR SELECT TO authenticated
  USING (program_id = (SELECT private.current_program_id()));

DROP POLICY IF EXISTS team_settings_coach_insert ON public.team_settings;
CREATE POLICY team_settings_coach_insert ON public.team_settings
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

DROP POLICY IF EXISTS team_settings_coach_update ON public.team_settings;
CREATE POLICY team_settings_coach_update ON public.team_settings
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

GRANT SELECT, INSERT, UPDATE ON public.team_settings TO authenticated, service_role;

-- seasons
DROP POLICY IF EXISTS seasons_select_auth ON public.seasons;
DROP POLICY IF EXISTS seasons_coach_insert ON public.seasons;
DROP POLICY IF EXISTS seasons_coach_update ON public.seasons;
DROP POLICY IF EXISTS seasons_coach_delete ON public.seasons;
DROP POLICY IF EXISTS seasons_select_program ON public.seasons;
CREATE POLICY seasons_select_program ON public.seasons
  FOR SELECT TO authenticated
  USING (program_id = (SELECT private.current_program_id()));
CREATE POLICY seasons_coach_insert ON public.seasons
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY seasons_coach_update ON public.seasons
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY seasons_coach_delete ON public.seasons
  FOR DELETE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

-- coaches
DROP POLICY IF EXISTS coaches_select_auth ON public.coaches;
DROP POLICY IF EXISTS coaches_coach_insert ON public.coaches;
DROP POLICY IF EXISTS coaches_coach_update ON public.coaches;
DROP POLICY IF EXISTS coaches_coach_delete ON public.coaches;
DROP POLICY IF EXISTS coaches_select_program ON public.coaches;
CREATE POLICY coaches_select_program ON public.coaches
  FOR SELECT TO authenticated
  USING (program_id = (SELECT private.current_program_id()));
CREATE POLICY coaches_coach_insert ON public.coaches
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY coaches_coach_update ON public.coaches
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY coaches_coach_delete ON public.coaches
  FOR DELETE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

-- athletes
DROP POLICY IF EXISTS athletes_select_auth ON public.athletes;
DROP POLICY IF EXISTS athletes_coach_insert ON public.athletes;
DROP POLICY IF EXISTS athletes_coach_update ON public.athletes;
DROP POLICY IF EXISTS athletes_coach_delete ON public.athletes;
DROP POLICY IF EXISTS athletes_select_program ON public.athletes;
CREATE POLICY athletes_select_program ON public.athletes
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (is_active = true OR id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
CREATE POLICY athletes_coach_insert ON public.athletes
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY athletes_coach_update ON public.athletes
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY athletes_coach_delete ON public.athletes
  FOR DELETE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

-- athlete_contacts
DROP POLICY IF EXISTS athlete_contacts_select_self_or_coach ON public.athlete_contacts;
DROP POLICY IF EXISTS athlete_contacts_coach_insert ON public.athlete_contacts;
DROP POLICY IF EXISTS athlete_contacts_update_self_or_coach ON public.athlete_contacts;
DROP POLICY IF EXISTS athlete_contacts_coach_delete ON public.athlete_contacts;
DROP POLICY IF EXISTS athlete_contacts_select_program ON public.athlete_contacts;
CREATE POLICY athlete_contacts_select_program ON public.athlete_contacts
  FOR SELECT TO authenticated
  USING (
    athlete_id = (SELECT private.current_athlete_id())
    OR (
      (SELECT private.is_coach())
      AND EXISTS (
        SELECT 1 FROM public.athletes a
        WHERE a.id = athlete_contacts.athlete_id
          AND a.program_id = (SELECT private.current_program_id())
      )
    )
  );
CREATE POLICY athlete_contacts_coach_insert ON public.athlete_contacts
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_coach())
    AND EXISTS (
      SELECT 1 FROM public.athletes a
      WHERE a.id = athlete_contacts.athlete_id
        AND a.program_id = (SELECT private.current_program_id())
    )
  );
DROP POLICY IF EXISTS athlete_contacts_update_program ON public.athlete_contacts;
CREATE POLICY athlete_contacts_update_program ON public.athlete_contacts
  FOR UPDATE TO authenticated
  USING (
    athlete_id = (SELECT private.current_athlete_id())
    OR (
      (SELECT private.is_coach())
      AND EXISTS (
        SELECT 1 FROM public.athletes a
        WHERE a.id = athlete_contacts.athlete_id
          AND a.program_id = (SELECT private.current_program_id())
      )
    )
  )
  WITH CHECK (
    athlete_id = (SELECT private.current_athlete_id())
    OR (
      (SELECT private.is_coach())
      AND EXISTS (
        SELECT 1 FROM public.athletes a
        WHERE a.id = athlete_contacts.athlete_id
          AND a.program_id = (SELECT private.current_program_id())
      )
    )
  );
CREATE POLICY athlete_contacts_coach_delete ON public.athlete_contacts
  FOR DELETE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND EXISTS (
      SELECT 1 FROM public.athletes a
      WHERE a.id = athlete_contacts.athlete_id
        AND a.program_id = (SELECT private.current_program_id())
    )
  );

-- user_profiles
DROP POLICY IF EXISTS user_profiles_select_self_or_coach ON public.user_profiles;
DROP POLICY IF EXISTS user_profiles_update_self_or_coach ON public.user_profiles;
DROP POLICY IF EXISTS user_profiles_select_self_or_program_coach ON public.user_profiles;
CREATE POLICY user_profiles_select_self_or_program_coach ON public.user_profiles
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  );
DROP POLICY IF EXISTS user_profiles_update_self_or_program_coach ON public.user_profiles;
CREATE POLICY user_profiles_update_self_or_program_coach ON public.user_profiles
  FOR UPDATE TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  );

-- team_invite_codes (program coaches manage athlete/coach codes in their own workspace; admins can also issue program_owner codes)
DROP POLICY IF EXISTS team_invite_codes_coach_all ON public.team_invite_codes;
DROP POLICY IF EXISTS team_invite_codes_select_program ON public.team_invite_codes;
CREATE POLICY team_invite_codes_select_program ON public.team_invite_codes
  FOR SELECT TO authenticated
  USING (
    (SELECT private.is_admin())
    OR ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  );
DROP POLICY IF EXISTS team_invite_codes_insert_program ON public.team_invite_codes;
CREATE POLICY team_invite_codes_insert_program ON public.team_invite_codes
  FOR INSERT TO authenticated
  WITH CHECK (
    (target_role IN ('athlete', 'coach') AND (SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
    OR (target_role = 'program_owner' AND (SELECT private.is_admin()))
  );
DROP POLICY IF EXISTS team_invite_codes_update_program ON public.team_invite_codes;
CREATE POLICY team_invite_codes_update_program ON public.team_invite_codes
  FOR UPDATE TO authenticated
  USING (
    (target_role IN ('athlete', 'coach') AND (SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
    OR (target_role = 'program_owner' AND (SELECT private.is_admin()))
  )
  WITH CHECK (
    (target_role IN ('athlete', 'coach') AND (SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
    OR (target_role = 'program_owner' AND (SELECT private.is_admin()))
  );
DROP POLICY IF EXISTS team_invite_codes_delete_program ON public.team_invite_codes;
CREATE POLICY team_invite_codes_delete_program ON public.team_invite_codes
  FOR DELETE TO authenticated
  USING (
    (target_role IN ('athlete', 'coach') AND (SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
    OR (target_role = 'program_owner' AND (SELECT private.is_admin()))
  );

-- workouts
DROP POLICY IF EXISTS workouts_select_auth ON public.workouts;
DROP POLICY IF EXISTS workouts_coach_write ON public.workouts;
DROP POLICY IF EXISTS workouts_coach_insert ON public.workouts;
DROP POLICY IF EXISTS workouts_coach_update ON public.workouts;
DROP POLICY IF EXISTS workouts_coach_delete ON public.workouts;
DROP POLICY IF EXISTS workouts_select_program ON public.workouts;
CREATE POLICY workouts_select_program ON public.workouts
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (athlete_id IS NULL OR athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
CREATE POLICY workouts_coach_insert ON public.workouts
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY workouts_coach_update ON public.workouts
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY workouts_coach_delete ON public.workouts
  FOR DELETE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

-- results
DROP POLICY IF EXISTS results_select_auth ON public.results;
DROP POLICY IF EXISTS results_coach_write ON public.results;
DROP POLICY IF EXISTS results_coach_insert ON public.results;
DROP POLICY IF EXISTS results_coach_update ON public.results;
DROP POLICY IF EXISTS results_coach_delete ON public.results;
DROP POLICY IF EXISTS results_select_program ON public.results;
CREATE POLICY results_select_program ON public.results
  FOR SELECT TO authenticated
  USING (program_id = (SELECT private.current_program_id()));
CREATE POLICY results_coach_insert ON public.results
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY results_coach_update ON public.results
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
CREATE POLICY results_coach_delete ON public.results
  FOR DELETE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

-- workout_logs
DROP POLICY IF EXISTS workout_logs_select_self_or_coach ON public.workout_logs;
DROP POLICY IF EXISTS workout_logs_insert_self_or_coach ON public.workout_logs;
DROP POLICY IF EXISTS workout_logs_update_self_or_coach ON public.workout_logs;
DROP POLICY IF EXISTS workout_logs_delete_self_or_coach ON public.workout_logs;
DROP POLICY IF EXISTS workout_logs_select_program ON public.workout_logs;
CREATE POLICY workout_logs_select_program ON public.workout_logs
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
DROP POLICY IF EXISTS workout_logs_insert_program ON public.workout_logs;
CREATE POLICY workout_logs_insert_program ON public.workout_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
DROP POLICY IF EXISTS workout_logs_update_program ON public.workout_logs;
CREATE POLICY workout_logs_update_program ON public.workout_logs
  FOR UPDATE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  )
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
DROP POLICY IF EXISTS workout_logs_delete_program ON public.workout_logs;
CREATE POLICY workout_logs_delete_program ON public.workout_logs
  FOR DELETE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );

-- events
DROP POLICY IF EXISTS events_select_auth ON public.events;
DROP POLICY IF EXISTS events_coach_write ON public.events;
DROP POLICY IF EXISTS events_coach_insert ON public.events;
DROP POLICY IF EXISTS events_coach_update ON public.events;
DROP POLICY IF EXISTS events_coach_delete ON public.events;
DROP POLICY IF EXISTS events_athlete_own_goal_insert ON public.events;
DROP POLICY IF EXISTS events_athlete_own_goal_update ON public.events;
DROP POLICY IF EXISTS events_select_program ON public.events;
CREATE POLICY events_select_program ON public.events
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (athlete_id IS NULL OR athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
DROP POLICY IF EXISTS events_insert_program ON public.events;
CREATE POLICY events_insert_program ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
  );
DROP POLICY IF EXISTS events_update_program ON public.events;
CREATE POLICY events_update_program ON public.events
  FOR UPDATE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
  )
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
  );
CREATE POLICY events_coach_delete ON public.events
  FOR DELETE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

-- event_rsvps
DROP POLICY IF EXISTS event_rsvps_select_self_or_coach ON public.event_rsvps;
DROP POLICY IF EXISTS event_rsvps_insert_self_or_coach ON public.event_rsvps;
DROP POLICY IF EXISTS event_rsvps_update_self_or_coach ON public.event_rsvps;
DROP POLICY IF EXISTS event_rsvps_delete_self_or_coach ON public.event_rsvps;
DROP POLICY IF EXISTS event_rsvps_select_program ON public.event_rsvps;
CREATE POLICY event_rsvps_select_program ON public.event_rsvps
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
DROP POLICY IF EXISTS event_rsvps_insert_program ON public.event_rsvps;
CREATE POLICY event_rsvps_insert_program ON public.event_rsvps
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
DROP POLICY IF EXISTS event_rsvps_update_program ON public.event_rsvps;
CREATE POLICY event_rsvps_update_program ON public.event_rsvps
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );
DROP POLICY IF EXISTS event_rsvps_delete_program ON public.event_rsvps;
CREATE POLICY event_rsvps_delete_program ON public.event_rsvps
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (athlete_id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );

-- plan_templates
DROP POLICY IF EXISTS plan_templates_coach_all ON public.plan_templates;
DROP POLICY IF EXISTS plan_templates_select_program ON public.plan_templates;
CREATE POLICY plan_templates_select_program ON public.plan_templates
  FOR SELECT TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
DROP POLICY IF EXISTS plan_templates_insert_program ON public.plan_templates;
CREATE POLICY plan_templates_insert_program ON public.plan_templates
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
DROP POLICY IF EXISTS plan_templates_update_program ON public.plan_templates;
CREATE POLICY plan_templates_update_program ON public.plan_templates
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));
DROP POLICY IF EXISTS plan_templates_delete_program ON public.plan_templates;
CREATE POLICY plan_templates_delete_program ON public.plan_templates
  FOR DELETE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

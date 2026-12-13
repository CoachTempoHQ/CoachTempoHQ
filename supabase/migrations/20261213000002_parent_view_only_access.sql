-- Parent View-Only Accounts & Multi-Child Links (FERPA-isolated)
-- 1. Extend user_profiles.role & team_invite_codes.target_role to include 'parent'.
-- 2. Add public.parent_athlete_links join table supporting multi-sibling families on one parent login.
-- 3. Tighten RLS policies so parents can ONLY read data for their linked athlete(s) and ONLY
--    submit/update event_rsvps on events marked include_parents = true & rsvp_enabled = true.
-- 4. Add student/coach invite RPCs, additional-child linking RPC, list/revoke RPCs, and update preview/claim RPCs.

ALTER TABLE public.user_profiles
  DROP CONSTRAINT IF EXISTS user_profiles_role_check;

ALTER TABLE public.user_profiles
  ADD CONSTRAINT user_profiles_role_check
  CHECK (role IN ('athlete', 'parent', 'coach', 'admin'));

ALTER TABLE public.team_invite_codes
  DROP CONSTRAINT IF EXISTS team_invite_codes_target_role_check;

ALTER TABLE public.team_invite_codes
  ADD CONSTRAINT team_invite_codes_target_role_check
  CHECK (target_role IN ('athlete', 'parent', 'coach', 'program_owner'));

CREATE TABLE IF NOT EXISTS public.parent_athlete_links (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  program_id text NOT NULL
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  parent_user_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE CASCADE,
  athlete_id text NOT NULL
    REFERENCES public.athletes(id) ON DELETE CASCADE,
  relationship text NOT NULL DEFAULT 'Parent / Guardian',
  invited_by_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (parent_user_id, athlete_id)
);

CREATE INDEX IF NOT EXISTS parent_athlete_links_parent_active_idx
  ON public.parent_athlete_links (parent_user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS parent_athlete_links_athlete_active_idx
  ON public.parent_athlete_links (athlete_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS parent_athlete_links_program_idx
  ON public.parent_athlete_links (program_id);

ALTER TABLE public.parent_athlete_links ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.parent_athlete_links TO authenticated, service_role;

-- Helpers (SECURITY DEFINER, pinned search_path)
CREATE OR REPLACE FUNCTION private.is_parent()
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
      AND up.role = 'parent'
  );
$$;

CREATE OR REPLACE FUNCTION private.is_linked_parent_of(p_athlete_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.parent_athlete_links pal
    WHERE pal.parent_user_id = (SELECT auth.uid())
      AND pal.athlete_id = p_athlete_id
      AND pal.program_id = (SELECT private.current_program_id())
      AND pal.revoked_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION private.is_program_head_coach_or_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    LEFT JOIN public.coaches c ON c.id = up.coach_id
    LEFT JOIN public.program_subscriptions ps ON ps.program_id = up.program_id
    WHERE up.user_id = (SELECT auth.uid())
      AND (
        up.role = 'admin'
        OR (
          up.role = 'coach'
          AND up.program_id = (SELECT private.current_program_id())
          AND (
            ps.owner_user_id = up.user_id
            OR COALESCE(c.role_title, '') ~* '\y(head|private|director|owner)\y'
            OR (
              SELECT count(*)
              FROM public.coaches c2
              WHERE c2.program_id = up.program_id
                AND c2.is_active = true
            ) <= 1
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION private.is_parent() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_linked_parent_of(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_program_head_coach_or_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_parent() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_linked_parent_of(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_program_head_coach_or_owner() TO authenticated;

-- parent_athlete_links RLS
DROP POLICY IF EXISTS parent_athlete_links_select ON public.parent_athlete_links;
CREATE POLICY parent_athlete_links_select ON public.parent_athlete_links
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND revoked_at IS NULL
    AND (
      parent_user_id = (SELECT auth.uid())
      OR athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
  );

-- Update athletes_select_program: parents ONLY see their linked child(ren)
DROP POLICY IF EXISTS athletes_select_program ON public.athletes;
CREATE POLICY athletes_select_program ON public.athletes
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      CASE
        WHEN (SELECT private.is_parent()) THEN (SELECT private.is_linked_parent_of(id))
        ELSE (
          is_active = true
          OR id = (SELECT private.current_athlete_id())
          OR (SELECT private.is_coach())
        )
      END
    )
  );

-- Update results_select_program: parents ONLY see results for their linked child(ren)
DROP POLICY IF EXISTS results_select_program ON public.results;
CREATE POLICY results_select_program ON public.results
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      CASE
        WHEN (SELECT private.is_parent()) THEN (SELECT private.is_linked_parent_of(athlete_id))
        ELSE true
      END
    )
  );

-- Update workout_logs policies: parents see ONLY linked child logs and can NEVER write logs
DROP POLICY IF EXISTS workout_logs_select_program ON public.workout_logs;
CREATE POLICY workout_logs_select_program ON public.workout_logs
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_linked_parent_of(athlete_id))
      OR (SELECT private.is_coach())
    )
  );

DROP POLICY IF EXISTS workout_logs_insert_program ON public.workout_logs;
CREATE POLICY workout_logs_insert_program ON public.workout_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND NOT (SELECT private.is_parent())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (SELECT private.program_has_active_billing(workout_logs.program_id))
  );

DROP POLICY IF EXISTS workout_logs_update_program ON public.workout_logs;
CREATE POLICY workout_logs_update_program ON public.workout_logs
  FOR UPDATE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND NOT (SELECT private.is_parent())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (SELECT private.program_has_active_billing(workout_logs.program_id))
  )
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND NOT (SELECT private.is_parent())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (SELECT private.program_has_active_billing(workout_logs.program_id))
  );

DROP POLICY IF EXISTS workout_logs_delete_program ON public.workout_logs;
CREATE POLICY workout_logs_delete_program ON public.workout_logs
  FOR DELETE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND NOT (SELECT private.is_parent())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (SELECT private.program_has_active_billing(workout_logs.program_id))
  );

-- Update workouts_select_program so parents can read team workouts + any 1-on-1 workouts for linked child
DROP POLICY IF EXISTS workouts_select_program ON public.workouts;
CREATE POLICY workouts_select_program ON public.workouts
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      athlete_id IS NULL
      OR athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_linked_parent_of(athlete_id))
      OR (SELECT private.is_coach())
    )
    AND (
      (SELECT private.program_has_active_billing(workouts.program_id))
      OR workout_date <= ((CURRENT_TIMESTAMP AT TIME ZONE 'America/Indiana/Indianapolis'))::date
    )
  );

-- Update events policies: parents can read team events + linked child events, never insert/update/delete events
DROP POLICY IF EXISTS events_select_program ON public.events;
CREATE POLICY events_select_program ON public.events
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      athlete_id IS NULL
      OR athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_linked_parent_of(athlete_id))
      OR (SELECT private.is_coach())
    )
  );

DROP POLICY IF EXISTS events_insert_program ON public.events;
CREATE POLICY events_insert_program ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND NOT (SELECT private.is_parent())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
    AND (SELECT private.program_has_active_billing(events.program_id))
  );

DROP POLICY IF EXISTS events_update_program ON public.events;
CREATE POLICY events_update_program ON public.events
  FOR UPDATE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND NOT (SELECT private.is_parent())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
    AND (SELECT private.program_has_active_billing(events.program_id))
  )
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND NOT (SELECT private.is_parent())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
    AND (SELECT private.program_has_active_billing(events.program_id))
  );

-- Update event_rsvps policies: parents can read their linked child's RSVPs & write ONLY when event.include_parents AND rsvp_enabled
DROP POLICY IF EXISTS event_rsvps_select_program ON public.event_rsvps;
CREATE POLICY event_rsvps_select_program ON public.event_rsvps
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_linked_parent_of(athlete_id))
      OR (SELECT private.is_coach())
    )
  );

DROP POLICY IF EXISTS event_rsvps_insert_program ON public.event_rsvps;
CREATE POLICY event_rsvps_insert_program ON public.event_rsvps
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (
      (SELECT private.is_coach())
      OR (
        NOT (SELECT private.is_parent())
        AND athlete_id = (SELECT private.current_athlete_id())
      )
      OR (
        (SELECT private.is_parent())
        AND (SELECT private.is_linked_parent_of(athlete_id))
        AND EXISTS (
          SELECT 1
          FROM public.events ev
          WHERE ev.id = event_rsvps.event_id
            AND ev.program_id = (SELECT private.current_program_id())
            AND ev.include_parents = true
            AND COALESCE(ev.rsvp_enabled, true) = true
        )
      )
    )
  );

DROP POLICY IF EXISTS event_rsvps_update_program ON public.event_rsvps;
CREATE POLICY event_rsvps_update_program ON public.event_rsvps
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (
      (SELECT private.is_coach())
      OR (
        NOT (SELECT private.is_parent())
        AND athlete_id = (SELECT private.current_athlete_id())
      )
      OR (
        (SELECT private.is_parent())
        AND (SELECT private.is_linked_parent_of(athlete_id))
        AND EXISTS (
          SELECT 1
          FROM public.events ev
          WHERE ev.id = event_rsvps.event_id
            AND ev.program_id = (SELECT private.current_program_id())
            AND ev.include_parents = true
            AND COALESCE(ev.rsvp_enabled, true) = true
        )
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND (
      (SELECT private.is_coach())
      OR (
        NOT (SELECT private.is_parent())
        AND athlete_id = (SELECT private.current_athlete_id())
      )
      OR (
        (SELECT private.is_parent())
        AND (SELECT private.is_linked_parent_of(athlete_id))
        AND EXISTS (
          SELECT 1
          FROM public.events ev
          WHERE ev.id = event_rsvps.event_id
            AND ev.program_id = (SELECT private.current_program_id())
            AND ev.include_parents = true
            AND COALESCE(ev.rsvp_enabled, true) = true
        )
      )
    )
  );

DROP POLICY IF EXISTS event_rsvps_delete_program ON public.event_rsvps;
CREATE POLICY event_rsvps_delete_program ON public.event_rsvps
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.events ev
      WHERE ev.id = event_rsvps.event_id
        AND ev.program_id = (SELECT private.current_program_id())
    )
    AND NOT (SELECT private.is_parent())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
  );

-- RPC: Athlete (for self) or Coach (for any roster athlete) creates a single-use 7-day parent invite code
CREATE OR REPLACE FUNCTION public.create_parent_invite_code(
  p_athlete_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text;
  v_role text;
  v_self_athlete_id text;
  v_target_athlete_id text;
  v_athlete_name text;
  v_active_unused integer := 0;
  v_code text;
  v_expires_at timestamptz := now() + interval '7 days';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT up.role, up.athlete_id
    INTO v_role, v_self_athlete_id
  FROM public.user_profiles up
  WHERE up.user_id = v_uid;

  v_program_id := private.current_program_id();
  IF v_program_id IS NULL THEN
    RAISE EXCEPTION 'Workspace access is unavailable or suspended';
  END IF;

  IF v_role = 'parent' THEN
    RAISE EXCEPTION 'Parent accounts cannot generate invite codes';
  ELSIF v_role IN ('coach', 'admin') THEN
    v_target_athlete_id := NULLIF(btrim(COALESCE(p_athlete_id, '')), '');
    IF v_target_athlete_id IS NULL THEN
      RAISE EXCEPTION 'Athlete ID is required';
    END IF;
  ELSE
    IF v_self_athlete_id IS NULL THEN
      RAISE EXCEPTION 'Only linked student-athletes or coaches can invite a parent';
    END IF;
    v_target_athlete_id := v_self_athlete_id;
  END IF;

  SELECT a.display_name INTO v_athlete_name
  FROM public.athletes a
  WHERE a.id = v_target_athlete_id
    AND a.program_id = v_program_id
    AND a.is_active = true;

  IF v_athlete_name IS NULL THEN
    RAISE EXCEPTION 'Active athlete record not found in this program';
  END IF;

  -- Expire stale parent invites cleanly
  UPDATE public.team_invite_codes
  SET is_active = false
  WHERE program_id = v_program_id
    AND target_role = 'parent'
    AND target_athlete_id = v_target_athlete_id
    AND is_active = true
    AND expires_at IS NOT NULL
    AND expires_at < now();

  SELECT count(*) INTO v_active_unused
  FROM public.team_invite_codes
  WHERE program_id = v_program_id
    AND target_role = 'parent'
    AND target_athlete_id = v_target_athlete_id
    AND is_active = true
    AND (max_uses IS NULL OR uses_count < max_uses);

  IF v_active_unused >= 5 THEN
    RAISE EXCEPTION 'Maximum of 5 active unused parent invite codes per athlete reached';
  END IF;

  v_code := 'PAR-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.team_invite_codes (
    code, program_id, target_role, target_athlete_id, season_id, max_uses, uses_count, expires_at, is_active, created_by
  ) VALUES (
    v_code, v_program_id, 'parent', v_target_athlete_id, NULL, 1, 0, v_expires_at, true, v_uid
  );

  RETURN jsonb_build_object(
    'code', v_code,
    'athleteId', v_target_athlete_id,
    'athleteName', v_athlete_name,
    'expiresAt', v_expires_at
  );
END;
$$;

-- Update preview_invite_code to support target_role = 'parent' safely (single linked student only)
CREATE OR REPLACE FUNCTION public.preview_invite_code(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_user_suspended boolean := false;
  v_invite public.team_invite_codes%ROWTYPE;
  v_settings public.team_settings%ROWTYPE;
  v_athletes jsonb := '[]'::jsonb;
  v_roster_private boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT COALESCE(up.is_suspended, false) INTO v_user_suspended
  FROM public.user_profiles up
  WHERE up.user_id = v_uid;

  IF v_user_suspended THEN
    RAISE EXCEPTION 'Your account has been suspended';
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
      'rosterPrivate', false,
      'autoLinkAthleteId', NULL,
      'athletes', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.team_settings ts
  WHERE ts.program_id = v_invite.program_id;

  IF COALESCE(v_settings.is_suspended, false) THEN
    RAISE EXCEPTION 'This program workspace is currently suspended';
  END IF;

  IF v_invite.target_role = 'parent' THEN
    v_roster_private := true;
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'displayName', a.display_name,
          'trainingGroup', a.training_group,
          'gradYear', a.grad_year
        )
      ),
      '[]'::jsonb
    )
    INTO v_athletes
    FROM public.athletes a
    WHERE a.id = v_invite.target_athlete_id
      AND a.program_id = v_invite.program_id
      AND a.is_active = true;
  ELSIF v_invite.target_role = 'athlete' THEN
    IF v_invite.target_athlete_id IS NOT NULL THEN
      v_roster_private := true;
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', a.id,
            'displayName', a.display_name,
            'trainingGroup', a.training_group,
            'gradYear', a.grad_year
          )
        ),
        '[]'::jsonb
      )
      INTO v_athletes
      FROM public.athletes a
      WHERE a.id = v_invite.target_athlete_id
        AND a.program_id = v_invite.program_id
        AND a.is_active = true;
    ELSIF COALESCE(v_settings.coaching_mode, 'high_school') = 'adult' THEN
      v_roster_private := true;
      v_athletes := '[]'::jsonb;
    ELSE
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
    'rosterPrivate', v_roster_private,
    'autoLinkAthleteId', v_invite.target_athlete_id,
    'athletes', v_athletes
  );
END;
$$;

-- Update claim_athlete_profile to redeem 'parent' invite codes cleanly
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
  v_user_suspended boolean := false;
  v_program_suspended boolean := false;
  v_existing_profile public.user_profiles%ROWTYPE;
  v_invite public.team_invite_codes%ROWTYPE;
  v_profile public.user_profiles%ROWTYPE;
  v_athlete_name text;
  v_target_athlete_id text;
  v_new_program_id text;
  v_new_coach_id text;
  v_new_season_id text;
  v_clean_mode text;
  v_clean_program text;
  v_clean_coach text;
  v_clean_parent_name text;
  v_user_email text;
  v_existing_coach_id text;
  v_bands jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_existing_profile
  FROM public.user_profiles up
  WHERE up.user_id = v_uid;

  IF COALESCE(v_existing_profile.is_suspended, false) THEN
    RAISE EXCEPTION 'Your account has been suspended';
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

  IF v_invite.target_role <> 'program_owner' THEN
    SELECT COALESCE(ts.is_suspended, false) INTO v_program_suspended
    FROM public.team_settings ts
    WHERE ts.program_id = v_invite.program_id;

    IF v_program_suspended THEN
      RAISE EXCEPTION 'This program workspace is currently suspended';
    END IF;
  END IF;

  PERFORM pg_catalog.set_config('app.bypass_profile_guard', 'true', true);

  IF v_invite.target_role = 'program_owner' THEN
    v_clean_mode := CASE WHEN p_coaching_mode = 'adult' THEN 'adult' ELSE 'high_school' END;
    v_clean_program := COALESCE(NULLIF(btrim(p_program_name), ''), 'My Coaching Workspace');
    v_clean_coach := COALESCE(NULLIF(btrim(p_coach_name), ''), 'Head Coach');
    v_new_program_id := 'PRG-' || replace(pg_catalog.gen_random_uuid()::text, '-', '');
    v_new_coach_id := 'COACH-' || substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
    v_new_season_id := 'SEA-' || substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);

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
      program_id, coaching_mode, team_name, team_subtitle, training_bands, weather_label, weather_lat, weather_lon
    ) VALUES (
      v_new_program_id,
      v_clean_mode,
      v_clean_program,
      CASE WHEN v_clean_mode = 'adult' THEN 'Private Distance Coaching' ELSE 'Cross Country & Distance Track' END,
      v_bands,
      '',
      NULL,
      NULL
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

    SELECT lower(btrim(up.email)) INTO v_user_email
    FROM public.user_profiles up
    WHERE up.user_id = v_uid;

    IF v_user_email IS NOT NULL AND v_user_email <> '' THEN
      SELECT c.id INTO v_existing_coach_id
      FROM public.coaches c
      WHERE lower(c.email) = v_user_email
      LIMIT 1;
    END IF;

    IF v_existing_coach_id IS NOT NULL THEN
      v_new_coach_id := v_existing_coach_id;
      UPDATE public.coaches
      SET program_id = v_new_program_id,
          display_name = v_clean_coach,
          role_title = CASE WHEN v_clean_mode = 'adult' THEN 'Private Coach' ELSE 'Head Coach' END,
          is_active = true,
          updated_at = now()
      WHERE id = v_existing_coach_id;
    ELSE
      INSERT INTO public.coaches (
        id, program_id, first_name, last_name, display_name, email, role_title, is_active
      ) VALUES (
        v_new_coach_id,
        v_new_program_id,
        split_part(v_clean_coach, ' ', 1),
        COALESCE(NULLIF(btrim(substring(v_clean_coach from position(' ' in v_clean_coach) + 1)), ''), 'Coach'),
        v_clean_coach,
        COALESCE(NULLIF(v_user_email, ''), v_new_coach_id || '@local.coach'),
        CASE WHEN v_clean_mode = 'adult' THEN 'Private Coach' ELSE 'Head Coach' END,
        true
      );
    END IF;

    UPDATE public.user_profiles
    SET role = 'coach',
        program_id = v_new_program_id,
        coach_id = v_new_coach_id,
        athlete_id = NULL,
        display_name = v_clean_coach,
        updated_at = now()
    WHERE user_id = v_uid
    RETURNING * INTO v_profile;

  ELSIF v_invite.target_role = 'parent' THEN
    IF v_existing_profile.role IN ('coach', 'admin') THEN
      RAISE EXCEPTION 'Coach accounts cannot be converted to parent view-only accounts; please sign in with a separate parent email.';
    END IF;
    IF v_existing_profile.role = 'athlete' AND v_existing_profile.athlete_id IS NOT NULL THEN
      RAISE EXCEPTION 'Student-athlete accounts cannot be converted to parent accounts; please ask your parent to sign in with their own email.';
    END IF;
    IF v_existing_profile.role = 'parent'
       AND v_existing_profile.program_id IS NOT NULL
       AND v_existing_profile.program_id <> v_invite.program_id THEN
      RAISE EXCEPTION 'This parent account is already linked to another program.';
    END IF;

    v_target_athlete_id := v_invite.target_athlete_id;
    IF v_target_athlete_id IS NULL THEN
      RAISE EXCEPTION 'Parent invite code is missing a target athlete link';
    END IF;

    SELECT a.display_name INTO v_athlete_name
    FROM public.athletes a
    WHERE a.id = v_target_athlete_id
      AND a.program_id = v_invite.program_id
      AND a.is_active = true;

    IF v_athlete_name IS NULL THEN
      RAISE EXCEPTION 'Linked student-athlete was not found on active roster';
    END IF;

    v_clean_parent_name := NULLIF(btrim(COALESCE(p_coach_name, '')), '');

    INSERT INTO public.parent_athlete_links (
      program_id, parent_user_id, athlete_id, relationship, invited_by_user_id, revoked_at
    ) VALUES (
      v_invite.program_id, v_uid, v_target_athlete_id, 'Parent / Guardian', v_invite.created_by, NULL
    )
    ON CONFLICT (parent_user_id, athlete_id) DO UPDATE SET
      program_id = EXCLUDED.program_id,
      invited_by_user_id = COALESCE(EXCLUDED.invited_by_user_id, public.parent_athlete_links.invited_by_user_id),
      revoked_at = NULL;

    UPDATE public.user_profiles
    SET role = 'parent',
        program_id = v_invite.program_id,
        athlete_id = NULL,
        coach_id = NULL,
        display_name = COALESCE(v_clean_parent_name, NULLIF(display_name, ''), split_part(email, '@', 1)),
        updated_at = now()
    WHERE user_id = v_uid
    RETURNING * INTO v_profile;

  ELSIF v_invite.target_role = 'athlete' THEN
    v_target_athlete_id := COALESCE(v_invite.target_athlete_id, NULLIF(btrim(p_athlete_id), ''));
    IF v_target_athlete_id IS NULL THEN
      RAISE EXCEPTION 'Athlete selection or personal invite code is required';
    END IF;

    SELECT a.display_name INTO v_athlete_name
    FROM public.athletes a
    WHERE a.id = v_target_athlete_id
      AND a.program_id = v_invite.program_id
      AND a.is_active = true;

    IF v_athlete_name IS NULL THEN
      RAISE EXCEPTION 'Selected athlete was not found on this coach roster';
    END IF;

    UPDATE public.user_profiles
    SET role = 'athlete',
        program_id = v_invite.program_id,
        athlete_id = v_target_athlete_id,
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

-- RPC: Already signed-in parent links an additional sibling via that student's invite code
CREATE OR REPLACE FUNCTION public.link_additional_child_by_code(
  p_invite_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_profile public.user_profiles%ROWTYPE;
  v_invite public.team_invite_codes%ROWTYPE;
  v_athlete public.athletes%ROWTYPE;
  v_link_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_profile
  FROM public.user_profiles up
  WHERE up.user_id = v_uid;

  IF v_profile.role <> 'parent' THEN
    RAISE EXCEPTION 'Only parent view-only accounts can link additional children';
  END IF;

  IF COALESCE(v_profile.is_suspended, false) THEN
    RAISE EXCEPTION 'Your account has been suspended';
  END IF;

  SELECT * INTO v_invite
  FROM public.team_invite_codes tic
  WHERE upper(tic.code) = upper(btrim(COALESCE(p_invite_code, '')))
    AND tic.is_active = true
    AND tic.target_role = 'parent'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or inactive parent invite code';
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at < now() THEN
    RAISE EXCEPTION 'Invite code has expired';
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.uses_count >= v_invite.max_uses THEN
    RAISE EXCEPTION 'Invite code has already been used';
  END IF;

  IF v_profile.program_id IS NOT NULL AND v_profile.program_id <> v_invite.program_id THEN
    RAISE EXCEPTION 'This invite code belongs to a different program workspace';
  END IF;

  SELECT * INTO v_athlete
  FROM public.athletes a
  WHERE a.id = v_invite.target_athlete_id
    AND a.program_id = v_invite.program_id
    AND a.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Linked student-athlete was not found on active roster';
  END IF;

  INSERT INTO public.parent_athlete_links (
    program_id, parent_user_id, athlete_id, relationship, invited_by_user_id, revoked_at
  ) VALUES (
    v_invite.program_id, v_uid, v_athlete.id, 'Parent / Guardian', v_invite.created_by, NULL
  )
  ON CONFLICT (parent_user_id, athlete_id) DO UPDATE SET
    revoked_at = NULL,
    invited_by_user_id = COALESCE(EXCLUDED.invited_by_user_id, public.parent_athlete_links.invited_by_user_id)
  RETURNING id INTO v_link_id;

  UPDATE public.team_invite_codes
  SET uses_count = uses_count + 1
  WHERE code = v_invite.code;

  RETURN jsonb_build_object(
    'linkId', v_link_id,
    'athleteId', v_athlete.id,
    'athleteName', v_athlete.display_name,
    'trainingGroup', v_athlete.training_group,
    'gradYear', v_athlete.grad_year
  );
END;
$$;

-- RPC: Lists active parent-athlete links + active unused parent invite codes (role-scoped)
CREATE OR REPLACE FUNCTION public.list_my_parent_links()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text;
  v_role text;
  v_self_athlete_id text;
  v_links jsonb := '[]'::jsonb;
  v_codes jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT up.role, up.athlete_id
    INTO v_role, v_self_athlete_id
  FROM public.user_profiles up
  WHERE up.user_id = v_uid;

  v_program_id := private.current_program_id();
  IF v_program_id IS NULL THEN
    RETURN jsonb_build_object('links', '[]'::jsonb, 'invites', '[]'::jsonb);
  END IF;

  IF v_role = 'parent' THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', pal.id,
          'programId', pal.program_id,
          'parentUserId', pal.parent_user_id,
          'athleteId', pal.athlete_id,
          'athleteName', a.display_name,
          'trainingGroup', a.training_group,
          'gradYear', a.grad_year,
          'relationship', pal.relationship,
          'createdAt', pal.created_at
        )
        ORDER BY a.last_name, a.first_name
      ),
      '[]'::jsonb
    )
    INTO v_links
    FROM public.parent_athlete_links pal
    JOIN public.athletes a ON a.id = pal.athlete_id
    WHERE pal.parent_user_id = v_uid
      AND pal.program_id = v_program_id
      AND pal.revoked_at IS NULL
      AND a.is_active = true;

  ELSIF v_role IN ('coach', 'admin') THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', pal.id,
          'programId', pal.program_id,
          'parentUserId', pal.parent_user_id,
          'parentName', COALESCE(NULLIF(up.display_name, ''), split_part(up.email, '@', 1)),
          'parentEmail', up.email,
          'athleteId', pal.athlete_id,
          'athleteName', a.display_name,
          'trainingGroup', a.training_group,
          'gradYear', a.grad_year,
          'relationship', pal.relationship,
          'createdAt', pal.created_at
        )
        ORDER BY a.last_name, a.first_name, pal.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_links
    FROM public.parent_athlete_links pal
    JOIN public.athletes a ON a.id = pal.athlete_id
    JOIN public.user_profiles up ON up.user_id = pal.parent_user_id
    WHERE pal.program_id = v_program_id
      AND pal.revoked_at IS NULL;

  ELSIF v_self_athlete_id IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', pal.id,
          'programId', pal.program_id,
          'parentUserId', pal.parent_user_id,
          'parentName', COALESCE(NULLIF(up.display_name, ''), split_part(up.email, '@', 1)),
          'parentEmail', up.email,
          'athleteId', pal.athlete_id,
          'athleteName', a.display_name,
          'relationship', pal.relationship,
          'createdAt', pal.created_at
        )
        ORDER BY pal.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_links
    FROM public.parent_athlete_links pal
    JOIN public.athletes a ON a.id = pal.athlete_id
    JOIN public.user_profiles up ON up.user_id = pal.parent_user_id
    WHERE pal.athlete_id = v_self_athlete_id
      AND pal.program_id = v_program_id
      AND pal.revoked_at IS NULL;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'code', tic.code,
          'athleteId', tic.target_athlete_id,
          'expiresAt', tic.expires_at
        )
        ORDER BY tic.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_codes
    FROM public.team_invite_codes tic
    WHERE tic.program_id = v_program_id
      AND tic.target_role = 'parent'
      AND tic.target_athlete_id = v_self_athlete_id
      AND tic.is_active = true
      AND (tic.expires_at IS NULL OR tic.expires_at > now())
      AND (tic.max_uses IS NULL OR tic.uses_count < tic.max_uses);
  END IF;

  RETURN jsonb_build_object('links', v_links, 'invites', v_codes);
END;
$$;

-- RPC: Revoke a parent-athlete link (allowed for program coaches OR the linked student-athlete)
CREATE OR REPLACE FUNCTION public.revoke_parent_link(p_link_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text;
  v_self_athlete_id text;
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_program_id := private.current_program_id();
  v_self_athlete_id := private.current_athlete_id();

  IF v_program_id IS NULL THEN
    RAISE EXCEPTION 'Workspace access denied';
  END IF;

  IF private.is_coach() THEN
    UPDATE public.parent_athlete_links
    SET revoked_at = now()
    WHERE id = p_link_id
      AND program_id = v_program_id
      AND revoked_at IS NULL;
  ELSIF v_self_athlete_id IS NOT NULL AND NOT private.is_parent() THEN
    UPDATE public.parent_athlete_links
    SET revoked_at = now()
    WHERE id = p_link_id
      AND program_id = v_program_id
      AND athlete_id = v_self_athlete_id
      AND revoked_at IS NULL;
  ELSE
    RAISE EXCEPTION 'Only coaches or the linked athlete may revoke parent access';
  END IF;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.create_parent_invite_code(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.link_additional_child_by_code(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_my_parent_links() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_parent_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_parent_invite_code(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_additional_child_by_code(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_parent_links() TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_parent_link(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

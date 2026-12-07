-- Super-Admin Tenant Monitor, Account/Workspace Suspension & Deletion Controls
-- Idempotent migration: safe to run repeatedly on live database.

-- 1. Add suspension metadata to team_settings (workspaces) and user_profiles (accounts)
ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS is_suspended boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz,
  ADD COLUMN IF NOT EXISTS suspended_reason text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS team_settings_suspended_idx
  ON public.team_settings (is_suspended)
  WHERE is_suspended = true;

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS is_suspended boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz,
  ADD COLUMN IF NOT EXISTS suspended_reason text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS user_profiles_suspended_idx
  ON public.user_profiles (is_suspended)
  WHERE is_suspended = true;

-- 2. Enforce suspension at the RLS security helper layer
CREATE OR REPLACE FUNCTION private.raw_user_program_id()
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

REVOKE ALL ON FUNCTION private.raw_user_program_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.raw_user_program_id() TO authenticated;

-- Locked-out users/workspaces receive NULL for current_program_id(), blocking all tenant-scoped tables,
-- while admins retain full access.
CREATE OR REPLACE FUNCTION private.current_program_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN up.role = 'admin' THEN up.program_id
    WHEN COALESCE(up.is_suspended, false) = false
     AND COALESCE(ts.is_suspended, false) = false
    THEN up.program_id
    ELSE NULL
  END
  FROM public.user_profiles up
  LEFT JOIN public.team_settings ts ON ts.program_id = up.program_id
  WHERE up.user_id = (SELECT auth.uid())
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.current_program_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_program_id() TO authenticated;

-- Allow suspended workspaces to read their own team_settings row so the UI displays the suspension reason cleanly
DROP POLICY IF EXISTS team_settings_read_program ON public.team_settings;
CREATE POLICY team_settings_read_program ON public.team_settings
  FOR SELECT TO authenticated
  USING (program_id = (SELECT private.raw_user_program_id()));

-- Guard user_profiles against self-unsuspension or role/workspace tampering
CREATE OR REPLACE FUNCTION private.guard_user_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.current_setting('app.bypass_profile_guard', true) = 'true' THEN
    RETURN NEW;
  END IF;

  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.is_admin() THEN
    IF NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
       OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
       OR NEW.suspended_reason IS DISTINCT FROM OLD.suspended_reason THEN
      RAISE EXCEPTION 'Only platform admins may modify account suspension status';
    END IF;
  END IF;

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

-- 3. Reject invite previews & claims when caller account or target workspace is suspended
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

  IF v_invite.target_role = 'athlete' THEN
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
  v_user_suspended boolean := false;
  v_program_suspended boolean := false;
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
  v_user_email text;
  v_existing_coach_id text;
  v_bands jsonb;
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

REVOKE ALL ON FUNCTION public.claim_athlete_profile(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_athlete_profile(text, text, text, text, text) TO authenticated;

-- 4. Super-Admin Listing, Deep Tenant Inspection, Suspension & Deletion RPCs
CREATE OR REPLACE FUNCTION public.admin_list_programs()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb := '[]'::jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'programId', ts.program_id,
        'teamName', ts.team_name,
        'teamSubtitle', ts.team_subtitle,
        'coachingMode', ts.coaching_mode,
        'primaryColor', ts.primary_color,
        'accentColor', ts.accent_color,
        'weatherLabel', ts.weather_label,
        'isSuspended', ts.is_suspended,
        'suspendedAt', ts.suspended_at,
        'suspendedReason', ts.suspended_reason,
        'coachCount', (SELECT count(*) FROM public.coaches c WHERE c.program_id = ts.program_id AND c.is_active = true),
        'athleteCount', (SELECT count(*) FROM public.athletes a WHERE a.program_id = ts.program_id AND a.is_active = true),
        'userCount', (SELECT count(*) FROM public.user_profiles up WHERE up.program_id = ts.program_id),
        'workoutCount', (SELECT count(*) FROM public.workouts w WHERE w.program_id = ts.program_id),
        'logCount', (SELECT count(*) FROM public.workout_logs wl WHERE wl.program_id = ts.program_id),
        'inviteCount', (SELECT count(*) FROM public.team_invite_codes tic WHERE tic.program_id = ts.program_id AND tic.is_active = true),
        'lastActivityAt', GREATEST(
          ts.updated_at,
          (SELECT max(w.updated_at) FROM public.workouts w WHERE w.program_id = ts.program_id),
          (SELECT max(wl.updated_at) FROM public.workout_logs wl WHERE wl.program_id = ts.program_id),
          (SELECT max(up.updated_at) FROM public.user_profiles up WHERE up.program_id = ts.program_id)
        ),
        'updatedAt', ts.updated_at
      )
      ORDER BY ts.is_suspended ASC, ts.updated_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.team_settings ts;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_programs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_programs() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_program_details(p_program_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_settings public.team_settings%ROWTYPE;
  v_accounts jsonb := '[]'::jsonb;
  v_coaches jsonb := '[]'::jsonb;
  v_seasons jsonb := '[]'::jsonb;
  v_invites jsonb := '[]'::jsonb;
  v_recent_workouts jsonb := '[]'::jsonb;
  v_recent_logs jsonb := '[]'::jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  SELECT * INTO v_settings
  FROM public.team_settings ts
  WHERE ts.program_id = p_program_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Program workspace not found';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'userId', up.user_id,
        'email', up.email,
        'displayName', up.display_name,
        'role', up.role,
        'athleteId', up.athlete_id,
        'coachId', up.coach_id,
        'isSuspended', up.is_suspended,
        'suspendedAt', up.suspended_at,
        'suspendedReason', up.suspended_reason,
        'createdAt', up.created_at,
        'updatedAt', up.updated_at,
        'lastSignInAt', au.last_sign_in_at
      )
      ORDER BY
        CASE up.role WHEN 'admin' THEN 0 WHEN 'coach' THEN 1 ELSE 2 END,
        lower(COALESCE(NULLIF(up.display_name, ''), up.email))
    ),
    '[]'::jsonb
  )
  INTO v_accounts
  FROM public.user_profiles up
  LEFT JOIN auth.users au ON au.id = up.user_id
  WHERE up.program_id = p_program_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'displayName', c.display_name,
        'email', c.email,
        'roleTitle', c.role_title,
        'isActive', c.is_active
      )
      ORDER BY c.is_active DESC, lower(c.display_name)
    ),
    '[]'::jsonb
  )
  INTO v_coaches
  FROM public.coaches c
  WHERE c.program_id = p_program_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'sport', s.sport,
        'startDate', s.start_date,
        'endDate', s.end_date,
        'isActive', s.is_active
      )
      ORDER BY s.is_active DESC, s.start_date DESC
    ),
    '[]'::jsonb
  )
  INTO v_seasons
  FROM public.seasons s
  WHERE s.program_id = p_program_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'code', tic.code,
        'targetRole', tic.target_role,
        'usesCount', tic.uses_count,
        'maxUses', tic.max_uses,
        'isActive', tic.is_active,
        'createdAt', tic.created_at
      )
      ORDER BY tic.is_active DESC, tic.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_invites
  FROM public.team_invite_codes tic
  WHERE tic.program_id = p_program_id;

  SELECT COALESCE(
    jsonb_agg(row_data ORDER BY workout_date DESC),
    '[]'::jsonb
  )
  INTO v_recent_workouts
  FROM (
    SELECT
      w.workout_date,
      jsonb_build_object(
        'id', w.id,
        'workoutDate', w.workout_date,
        'workoutCategory', w.workout_category,
        'phase', w.phase,
        'location', w.location,
        'updatedAt', w.updated_at
      ) AS row_data
    FROM public.workouts w
    WHERE w.program_id = p_program_id
    ORDER BY w.workout_date DESC, w.updated_at DESC
    LIMIT 8
  ) sub_w;

  SELECT COALESCE(
    jsonb_agg(row_data ORDER BY log_date DESC, updated_at DESC),
    '[]'::jsonb
  )
  INTO v_recent_logs
  FROM (
    SELECT
      wl.log_date,
      wl.updated_at,
      jsonb_build_object(
        'id', wl.id,
        'logDate', wl.log_date,
        'completionStatus', wl.completion_status,
        'injuryFlag', wl.injury_flag,
        'actualMiles', wl.actual_miles,
        'updatedAt', wl.updated_at
      ) AS row_data
    FROM public.workout_logs wl
    WHERE wl.program_id = p_program_id
    ORDER BY wl.log_date DESC, wl.updated_at DESC
    LIMIT 8
  ) sub_wl;

  RETURN jsonb_build_object(
    'program', jsonb_build_object(
      'programId', v_settings.program_id,
      'teamName', v_settings.team_name,
      'teamSubtitle', v_settings.team_subtitle,
      'coachingMode', v_settings.coaching_mode,
      'primaryColor', v_settings.primary_color,
      'accentColor', v_settings.accent_color,
      'weatherLabel', v_settings.weather_label,
      'isSuspended', v_settings.is_suspended,
      'suspendedAt', v_settings.suspended_at,
      'suspendedReason', v_settings.suspended_reason,
      'trainingBands', v_settings.training_bands,
      'updatedAt', v_settings.updated_at
    ),
    'stats', jsonb_build_object(
      'coachCount', (SELECT count(*) FROM public.coaches c WHERE c.program_id = p_program_id AND c.is_active = true),
      'activeAthleteCount', (SELECT count(*) FROM public.athletes a WHERE a.program_id = p_program_id AND a.is_active = true),
      'inactiveAthleteCount', (SELECT count(*) FROM public.athletes a WHERE a.program_id = p_program_id AND a.is_active = false),
      'userCount', (SELECT count(*) FROM public.user_profiles up WHERE up.program_id = p_program_id),
      'seasonCount', (SELECT count(*) FROM public.seasons s WHERE s.program_id = p_program_id),
      'workoutCount', (SELECT count(*) FROM public.workouts w WHERE w.program_id = p_program_id),
      'logCount', (SELECT count(*) FROM public.workout_logs wl WHERE wl.program_id = p_program_id),
      'resultCount', (SELECT count(*) FROM public.results r WHERE r.program_id = p_program_id),
      'eventCount', (SELECT count(*) FROM public.events ev WHERE ev.program_id = p_program_id),
      'activeInviteCount', (SELECT count(*) FROM public.team_invite_codes tic WHERE tic.program_id = p_program_id AND tic.is_active = true)
    ),
    'accounts', v_accounts,
    'coaches', v_coaches,
    'seasons', v_seasons,
    'inviteCodes', v_invites,
    'recentWorkouts', v_recent_workouts,
    'recentLogs', v_recent_logs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_program_details(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_program_details(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_program_suspension(
  p_program_id text,
  p_suspended boolean,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_program text;
  v_row public.team_settings%ROWTYPE;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  SELECT up.program_id INTO v_admin_program
  FROM public.user_profiles up
  WHERE up.user_id = (SELECT auth.uid());

  IF p_program_id = 'cathedral' OR (v_admin_program IS NOT NULL AND p_program_id = v_admin_program) THEN
    RAISE EXCEPTION 'Cannot suspend the primary platform workspace';
  END IF;

  UPDATE public.team_settings
  SET is_suspended = p_suspended,
      suspended_at = CASE WHEN p_suspended THEN now() ELSE NULL END,
      suspended_reason = CASE WHEN p_suspended THEN btrim(COALESCE(p_reason, '')) ELSE '' END,
      updated_at = now()
  WHERE program_id = p_program_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Program workspace not found';
  END IF;

  RETURN jsonb_build_object(
    'programId', v_row.program_id,
    'isSuspended', v_row.is_suspended,
    'suspendedAt', v_row.suspended_at,
    'suspendedReason', v_row.suspended_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_program_suspension(text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_program_suspension(text, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_program(
  p_program_id text,
  p_delete_users boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_admin_program text;
  v_member_ids uuid[] := '{}'::uuid[];
  v_affected integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  SELECT up.program_id INTO v_admin_program
  FROM public.user_profiles up
  WHERE up.user_id = v_uid;

  IF p_program_id = 'cathedral' OR (v_admin_program IS NOT NULL AND p_program_id = v_admin_program) THEN
    RAISE EXCEPTION 'Cannot delete the primary platform workspace';
  END IF;

  PERFORM pg_catalog.set_config('app.bypass_profile_guard', 'true', true);

  SELECT COALESCE(array_agg(up.user_id), '{}'::uuid[]) INTO v_member_ids
  FROM public.user_profiles up
  WHERE up.program_id = p_program_id
    AND up.role <> 'admin'
    AND up.user_id <> v_uid;

  v_affected := COALESCE(array_length(v_member_ids, 1), 0);

  IF v_affected > 0 THEN
    IF p_delete_users THEN
      BEGIN
        DELETE FROM auth.users WHERE id = ANY(v_member_ids);
      EXCEPTION WHEN insufficient_privilege THEN
        DELETE FROM public.user_profiles WHERE user_id = ANY(v_member_ids);
      END;
    ELSE
      UPDATE public.user_profiles
      SET role = 'athlete',
          program_id = NULL,
          athlete_id = NULL,
          coach_id = NULL,
          updated_at = now()
      WHERE user_id = ANY(v_member_ids);
    END IF;
  END IF;

  DELETE FROM public.team_settings
  WHERE program_id = p_program_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Program workspace not found';
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'programId', p_program_id,
    'affectedUsers', v_affected
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_program(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_program(text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_user_suspension(
  p_user_id uuid,
  p_suspended boolean,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_target public.user_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  IF p_user_id = v_uid THEN
    RAISE EXCEPTION 'Cannot suspend your own account';
  END IF;

  SELECT * INTO v_target
  FROM public.user_profiles up
  WHERE up.user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User account not found';
  END IF;

  IF v_target.role = 'admin' THEN
    RAISE EXCEPTION 'Cannot suspend a platform admin account';
  END IF;

  PERFORM pg_catalog.set_config('app.bypass_profile_guard', 'true', true);

  UPDATE public.user_profiles
  SET is_suspended = p_suspended,
      suspended_at = CASE WHEN p_suspended THEN now() ELSE NULL END,
      suspended_reason = CASE WHEN p_suspended THEN btrim(COALESCE(p_reason, '')) ELSE '' END,
      updated_at = now()
  WHERE user_id = p_user_id
  RETURNING * INTO v_target;

  RETURN jsonb_build_object(
    'userId', v_target.user_id,
    'isSuspended', v_target.is_suspended,
    'suspendedAt', v_target.suspended_at,
    'suspendedReason', v_target.suspended_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user_suspension(uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_user_suspension(uuid, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_user_account(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_target public.user_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  IF p_user_id = v_uid THEN
    RAISE EXCEPTION 'Cannot delete your own account';
  END IF;

  SELECT * INTO v_target
  FROM public.user_profiles up
  WHERE up.user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User account not found';
  END IF;

  IF v_target.role = 'admin' THEN
    RAISE EXCEPTION 'Cannot delete a platform admin account';
  END IF;

  PERFORM pg_catalog.set_config('app.bypass_profile_guard', 'true', true);

  IF v_target.coach_id IS NOT NULL THEN
    UPDATE public.coaches
    SET is_active = false,
        updated_at = now()
    WHERE id = v_target.coach_id;
  END IF;

  BEGIN
    DELETE FROM auth.users WHERE id = p_user_id;
  EXCEPTION WHEN insufficient_privilege THEN
    DELETE FROM public.user_profiles WHERE user_id = p_user_id;
  END;

  RETURN jsonb_build_object(
    'deleted', true,
    'userId', p_user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user_account(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_user_account(uuid) TO authenticated;

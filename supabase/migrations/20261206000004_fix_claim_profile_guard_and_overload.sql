-- Fix onboarding RPC failure for new athletes and new external coaches:
-- 1. Drop legacy 2-arg claim_athlete_profile(text, text) overload so PostgREST resolves cleanly.
-- 2. Allow SECURITY DEFINER claim_athlete_profile() to update user_profiles via a transaction-local GUC
--    (app.bypass_profile_guard = 'true'), since new users start with role = 'athlete' and would
--    otherwise be blocked by private.guard_user_profile_update().
-- 3. Handle existing coach email gracefully and qualify pg_catalog.gen_random_uuid().

DROP FUNCTION IF EXISTS public.claim_athlete_profile(text, text);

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

  -- Transaction-local bypass so claiming an athlete profile or creating a coach program succeeds
  -- even while the caller's pre-claim user_profiles.role is still 'athlete'.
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

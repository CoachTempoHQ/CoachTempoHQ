-- Coach Roster Role Conversion RPCs (Athlete -> Coach promotion and Coach -> Athlete conversion)
-- Idempotent migration: safe to run repeatedly on live database.

CREATE OR REPLACE FUNCTION public.promote_athlete_to_coach(
  p_athlete_id text,
  p_role_title text DEFAULT 'Coach',
  p_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pid text := private.current_program_id();
  v_athlete public.athletes%ROWTYPE;
  v_clean_role text := COALESCE(NULLIF(btrim(p_role_title), ''), 'Coach');
  v_resolved_email text;
  v_existing_coach public.coaches%ROWTYPE;
  v_coach_id text;
  v_upgraded integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT private.is_coach() OR v_pid IS NULL THEN
    RAISE EXCEPTION 'Coach privileges required';
  END IF;

  SELECT * INTO v_athlete
  FROM public.athletes a
  WHERE a.id = p_athlete_id
    AND a.program_id = v_pid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Roster entry not found in your program workspace';
  END IF;

  v_resolved_email := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');

  IF v_resolved_email IS NULL THEN
    SELECT NULLIF(lower(btrim(ac.email)), '') INTO v_resolved_email
    FROM public.athlete_contacts ac
    WHERE ac.athlete_id = p_athlete_id
    LIMIT 1;
  END IF;

  IF v_resolved_email IS NULL THEN
    SELECT NULLIF(lower(btrim(up.email)), '') INTO v_resolved_email
    FROM public.user_profiles up
    WHERE up.athlete_id = p_athlete_id
      AND up.program_id = v_pid
    LIMIT 1;
  END IF;

  IF v_resolved_email IS NULL THEN
    v_resolved_email := 'coach-' || lower(regexp_replace(p_athlete_id, '[^a-zA-Z0-9_-]', '', 'g')) || '@local.coach';
  END IF;

  SELECT * INTO v_existing_coach
  FROM public.coaches c
  WHERE lower(c.email) = v_resolved_email
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_coach.program_id <> v_pid THEN
      RAISE EXCEPTION 'A coach with this email already exists in another workspace';
    END IF;
    v_coach_id := v_existing_coach.id;
    UPDATE public.coaches
    SET first_name = v_athlete.first_name,
        last_name = v_athlete.last_name,
        display_name = v_athlete.display_name,
        role_title = v_clean_role,
        is_active = true,
        updated_at = now()
    WHERE id = v_coach_id;
  ELSE
    v_coach_id := 'COACH-' || substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
    INSERT INTO public.coaches (
      id, program_id, first_name, last_name, display_name, email, role_title, is_active
    ) VALUES (
      v_coach_id,
      v_pid,
      v_athlete.first_name,
      v_athlete.last_name,
      v_athlete.display_name,
      v_resolved_email,
      v_clean_role,
      true
    );
  END IF;

  UPDATE public.athletes
  SET is_active = false,
      updated_at = now()
  WHERE id = p_athlete_id
    AND program_id = v_pid;

  PERFORM pg_catalog.set_config('app.bypass_profile_guard', 'true', true);

  UPDATE public.user_profiles
  SET role = 'coach',
      coach_id = v_coach_id,
      athlete_id = NULL,
      display_name = COALESCE(NULLIF(btrim(display_name), ''), v_athlete.display_name),
      updated_at = now()
  WHERE program_id = v_pid
    AND role <> 'admin'
    AND (
      athlete_id = p_athlete_id
      OR (v_resolved_email NOT LIKE '%@local.coach' AND lower(email) = v_resolved_email)
    );

  GET DIAGNOSTICS v_upgraded = ROW_COUNT;

  RETURN jsonb_build_object(
    'coachId', v_coach_id,
    'athleteId', p_athlete_id,
    'upgradedUsers', v_upgraded
  );
END;
$$;

REVOKE ALL ON FUNCTION public.promote_athlete_to_coach(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promote_athlete_to_coach(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.demote_coach_to_athlete(
  p_coach_id text,
  p_training_group text DEFAULT 'Blue'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pid text := private.current_program_id();
  v_coach public.coaches%ROWTYPE;
  v_has_protected_user boolean := false;
  v_clean_group text := COALESCE(NULLIF(btrim(p_training_group), ''), 'Blue');
  v_athlete_id text;
  v_clean_email text;
BEGIN
  IF v_uid IS NULL OR NOT private.is_coach() OR v_pid IS NULL THEN
    RAISE EXCEPTION 'Coach privileges required';
  END IF;

  SELECT * INTO v_coach
  FROM public.coaches c
  WHERE c.id = p_coach_id
    AND c.program_id = v_pid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Coach record not found in your program workspace';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.coach_id = p_coach_id
      AND (up.user_id = v_uid OR up.role = 'admin')
  ) INTO v_has_protected_user;

  IF v_has_protected_user THEN
    RAISE EXCEPTION 'Cannot demote your own account or an admin account';
  END IF;

  UPDATE public.coaches
  SET is_active = false,
      updated_at = now()
  WHERE id = p_coach_id
    AND program_id = v_pid;

  v_clean_email := NULLIF(lower(btrim(COALESCE(v_coach.email, ''))), '');

  IF v_clean_email IS NOT NULL AND v_clean_email NOT LIKE '%@local.coach' THEN
    SELECT a.id INTO v_athlete_id
    FROM public.athlete_contacts ac
    JOIN public.athletes a ON a.id = ac.athlete_id
    WHERE lower(ac.email) = v_clean_email
      AND a.program_id = v_pid
    LIMIT 1;
  END IF;

  IF v_athlete_id IS NULL THEN
    SELECT a.id INTO v_athlete_id
    FROM public.athletes a
    WHERE a.program_id = v_pid
      AND lower(a.first_name) = lower(v_coach.first_name)
      AND lower(a.last_name) = lower(v_coach.last_name)
    LIMIT 1;
  END IF;

  IF v_athlete_id IS NOT NULL THEN
    UPDATE public.athletes
    SET is_active = true,
        updated_at = now()
    WHERE id = v_athlete_id
      AND program_id = v_pid;
  ELSE
    v_athlete_id := 'ATH-' || substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12);
    INSERT INTO public.athletes (
      id, program_id, first_name, last_name, display_name, aliases, grad_year, gender, training_group, postseason_group, manual_vdot, is_active
    ) VALUES (
      v_athlete_id,
      v_pid,
      v_coach.first_name,
      v_coach.last_name,
      v_coach.display_name,
      '{}'::text[],
      NULL,
      'X',
      v_clean_group,
      NULL,
      NULL,
      true
    );

    IF v_clean_email IS NOT NULL AND v_clean_email NOT LIKE '%@local.coach' THEN
      INSERT INTO public.athlete_contacts (athlete_id, email)
      VALUES (v_athlete_id, v_clean_email)
      ON CONFLICT (athlete_id) DO UPDATE SET email = EXCLUDED.email, updated_at = now();
    END IF;
  END IF;

  PERFORM pg_catalog.set_config('app.bypass_profile_guard', 'true', true);

  UPDATE public.user_profiles
  SET role = 'athlete',
      athlete_id = v_athlete_id,
      coach_id = NULL,
      updated_at = now()
  WHERE program_id = v_pid
    AND role <> 'admin'
    AND user_id <> v_uid
    AND (
      coach_id = p_coach_id
      OR (v_clean_email IS NOT NULL AND v_clean_email NOT LIKE '%@local.coach' AND lower(email) = v_clean_email)
    );

  RETURN jsonb_build_object(
    'coachId', p_coach_id,
    'athleteId', v_athlete_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.demote_coach_to_athlete(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.demote_coach_to_athlete(text, text) TO authenticated;

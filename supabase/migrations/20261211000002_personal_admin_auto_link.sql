-- Auto-link personal platform owner email (bgross19@gmail.com) as admin + Cathedral coach
-- alongside bgross@gocathedral.com, keeping existing coaches & athlete_contacts matching intact.
-- Idempotent migration: safe to run repeatedly.

CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(NEW.email, '')));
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
  IF v_email = 'bgross19@gmail.com' THEN
    v_role := 'admin';
    v_program_id := 'cathedral';
    v_coach_id := 'COACH-BGROSS';
    v_display_name := 'Brian Gross';
  ELSE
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
  END IF;

  INSERT INTO public.user_profiles (user_id, email, role, program_id, athlete_id, coach_id, display_name)
  VALUES (NEW.id, v_email, v_role, v_program_id, v_athlete_id, v_coach_id, v_display_name)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  PERFORM pg_catalog.set_config('app.bypass_profile_guard', 'true', true);

  UPDATE public.user_profiles
  SET role = 'admin',
      program_id = 'cathedral',
      coach_id = 'COACH-BGROSS',
      athlete_id = NULL,
      display_name = COALESCE(NULLIF(btrim(display_name), ''), 'Brian Gross'),
      updated_at = now()
  WHERE lower(btrim(email)) = 'bgross19@gmail.com';
END $$;

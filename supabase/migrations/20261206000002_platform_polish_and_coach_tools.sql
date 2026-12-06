-- Platform Polish & Multi-Coach Operational Upgrades:
-- 1. Program-scoped Weather coordinates & customizable HS Practice Presets
-- 2. Single-runner Invite Codes (`target_athlete_id`) + Adult private roster guard
-- 3. Two-way Coach Feedback on Workout Logs
-- 4. Per-program Season uniqueness + Super-Admin program overview RPC

-- 1. Extend team_settings with per-program weather & practice presets
ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS weather_label text NOT NULL DEFAULT 'Indianapolis, IN',
  ADD COLUMN IF NOT EXISTS weather_lat double precision DEFAULT 39.8528,
  ADD COLUMN IF NOT EXISTS weather_lon double precision DEFAULT -86.0853,
  ADD COLUMN IF NOT EXISTS practice_locations jsonb,
  ADD COLUMN IF NOT EXISTS practice_times jsonb;

-- 2. Scope season names per program rather than globally unique
ALTER TABLE public.seasons
  DROP CONSTRAINT IF EXISTS seasons_name_key;
DROP INDEX IF EXISTS seasons_program_name_uniq;
CREATE UNIQUE INDEX IF NOT EXISTS seasons_program_name_uniq
  ON public.seasons (program_id, name);

-- 3. Targeted single-runner invite codes (for private / adult 1-on-1 clients)
ALTER TABLE public.team_invite_codes
  ADD COLUMN IF NOT EXISTS target_athlete_id text
    REFERENCES public.athletes(id) ON DELETE CASCADE;

-- 4. Coach feedback loop on workout logs
ALTER TABLE public.workout_logs
  ADD COLUMN IF NOT EXISTS coach_feedback text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS coach_feedback_at timestamptz;

-- 5. Update preview_invite_code for private adult rosters & single-athlete invites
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
  v_roster_private boolean := false;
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
      'rosterPrivate', false,
      'autoLinkAthleteId', NULL,
      'athletes', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.team_settings ts
  WHERE ts.program_id = v_invite.program_id;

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
      -- Privacy guard: general invite codes on private/adult programs never leak client rosters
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

-- 6. Enforce target_athlete_id during claim_athlete_profile when present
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

-- 7. Platform Super-Admin Program Summary RPC (counts only, zero athlete PII)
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
        'coachingMode', ts.coaching_mode,
        'coachCount', (SELECT count(*) FROM public.coaches c WHERE c.program_id = ts.program_id AND c.is_active = true),
        'athleteCount', (SELECT count(*) FROM public.athletes a WHERE a.program_id = ts.program_id AND a.is_active = true),
        'workoutCount', (SELECT count(*) FROM public.workouts w WHERE w.program_id = ts.program_id),
        'updatedAt', ts.updated_at
      )
      ORDER BY ts.updated_at DESC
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

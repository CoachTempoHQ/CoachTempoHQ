-- Program-level Required Student Email Domain policy:
-- 1. Add team_settings.require_student_email_domain (boolean, default false) and GIN index on allowed_join_domains.
-- 2. Enable require_student_email_domain = true on Cathedral ('cathedral' / @gocathedral.com).
-- 3. Add private.normalize_email_domains() helper and pre-sign-in public.get_invite_signin_hint().
-- 4. Update preview_invite_code(), claim_athlete_profile(), check_domain_join_eligibility(), and submit_roster_join_request()
--    to enforce student email domain requirements while keeping parents, coaches, personal 1-to-1 invites, and existing linked accounts exempt.

-- 1. Schema, index, and Cathedral default
ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS require_student_email_domain boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_team_settings_allowed_join_domains
  ON public.team_settings USING gin (allowed_join_domains);

UPDATE public.team_settings
SET allowed_join_domains = CASE
      WHEN COALESCE(array_length(allowed_join_domains, 1), 0) = 0 THEN ARRAY['gocathedral.com']::text[]
      WHEN NOT ('gocathedral.com' = ANY(allowed_join_domains)) THEN array_append(allowed_join_domains, 'gocathedral.com')
      ELSE allowed_join_domains
    END,
    require_student_email_domain = true
WHERE program_id = 'cathedral';

-- 2. Domain normalization helper
CREATE OR REPLACE FUNCTION private.normalize_email_domains(p_domains text[])
RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_raw text;
  v_clean text;
  v_out text[] := ARRAY[]::text[];
BEGIN
  IF p_domains IS NULL THEN
    RETURN v_out;
  END IF;

  FOREACH v_raw IN ARRAY p_domains LOOP
    v_clean := btrim(lower(COALESCE(v_raw, '')));
    IF position('@' IN v_clean) > 0 THEN
      v_clean := btrim(split_part(v_clean, '@', 2));
    END IF;
    v_clean := regexp_replace(v_clean, '^@+', '');
    IF v_clean ~ '^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$' THEN
      IF NOT (v_clean = ANY(v_out)) THEN
        v_out := array_append(v_out, v_clean);
      END IF;
    END IF;
  END LOOP;

  RETURN v_out;
END;
$$;

-- 3. Pre-sign-in non-PII invite hint RPC (callable before sign-in so Google/email flows show required school domain upfront)
CREATE OR REPLACE FUNCTION public.get_invite_signin_hint(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invite public.team_invite_codes%ROWTYPE;
  v_settings public.team_settings%ROWTYPE;
  v_require_domain boolean := false;
BEGIN
  SELECT * INTO v_invite
  FROM public.team_invite_codes tic
  WHERE upper(tic.code) = upper(btrim(COALESCE(p_invite_code, '')))
    AND tic.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at < now() THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.uses_count >= v_invite.max_uses THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  IF v_invite.target_role = 'program_owner' THEN
    RETURN jsonb_build_object(
      'valid', true,
      'targetRole', 'program_owner',
      'teamName', NULL,
      'isPersonalInvite', false,
      'requireStudentEmailDomain', false,
      'allowedJoinDomains', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.team_settings ts
  WHERE ts.program_id = v_invite.program_id;

  IF COALESCE(v_settings.is_suspended, false) THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  v_require_domain :=
    v_invite.target_role = 'athlete'
    AND v_invite.target_athlete_id IS NULL
    AND COALESCE(v_settings.coaching_mode, 'high_school') <> 'adult'
    AND COALESCE(v_settings.require_student_email_domain, false) = true
    AND COALESCE(array_length(v_settings.allowed_join_domains, 1), 0) > 0;

  RETURN jsonb_build_object(
    'valid', true,
    'targetRole', v_invite.target_role,
    'teamName', COALESCE(v_settings.team_name, 'Coaching Program'),
    'isPersonalInvite', (v_invite.target_athlete_id IS NOT NULL),
    'requireStudentEmailDomain', v_require_domain,
    'allowedJoinDomains', CASE
      WHEN v_require_domain THEN to_jsonb(COALESCE(v_settings.allowed_join_domains, ARRAY[]::text[]))
      ELSE '[]'::jsonb
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_invite_signin_hint(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_signin_hint(text) TO anon, authenticated;

-- 4. Update preview_invite_code to surface student domain requirement + hide roster when mismatched (FERPA)
CREATE OR REPLACE FUNCTION public.preview_invite_code(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_user_suspended boolean := false;
  v_user_email text := '';
  v_user_domain text := '';
  v_invite public.team_invite_codes%ROWTYPE;
  v_settings public.team_settings%ROWTYPE;
  v_athletes jsonb := '[]'::jsonb;
  v_roster_private boolean := false;
  v_require_domain boolean := false;
  v_domain_mismatch boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT COALESCE(up.is_suspended, false), lower(btrim(COALESCE(up.email, '')))
    INTO v_user_suspended, v_user_email
  FROM public.user_profiles up
  WHERE up.user_id = v_uid;

  IF v_user_suspended THEN
    RAISE EXCEPTION 'Your account has been suspended';
  END IF;

  IF COALESCE(v_user_email, '') = '' THEN
    SELECT lower(btrim(COALESCE(u.email, '')))
      INTO v_user_email
    FROM auth.users u
    WHERE u.id = v_uid
    LIMIT 1;
  END IF;

  v_user_domain := btrim(split_part(COALESCE(v_user_email, ''), '@', 2));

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
      'requireStudentEmailDomain', false,
      'allowedJoinDomains', '[]'::jsonb,
      'domainMismatch', false,
      'userEmail', v_user_email,
      'athletes', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.team_settings ts
  WHERE ts.program_id = v_invite.program_id;

  IF COALESCE(v_settings.is_suspended, false) THEN
    RAISE EXCEPTION 'This program workspace is currently suspended';
  END IF;

  v_require_domain :=
    v_invite.target_role = 'athlete'
    AND v_invite.target_athlete_id IS NULL
    AND COALESCE(v_settings.coaching_mode, 'high_school') <> 'adult'
    AND COALESCE(v_settings.require_student_email_domain, false) = true
    AND COALESCE(array_length(v_settings.allowed_join_domains, 1), 0) > 0;

  v_domain_mismatch :=
    v_require_domain
    AND (v_user_domain = '' OR NOT (v_user_domain = ANY(v_settings.allowed_join_domains)));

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
    ELSIF v_domain_mismatch THEN
      -- Protect roster privacy until the student signs in with a matching school email domain
      v_athletes := '[]'::jsonb;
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
    'requireStudentEmailDomain', v_require_domain,
    'allowedJoinDomains', CASE
      WHEN v_require_domain THEN to_jsonb(COALESCE(v_settings.allowed_join_domains, ARRAY[]::text[]))
      ELSE '[]'::jsonb
    END,
    'domainMismatch', v_domain_mismatch,
    'userEmail', v_user_email,
    'athletes', v_athletes
  );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_invite_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_invite_code(text) TO authenticated;

-- 5. Update claim_athlete_profile (preserve 5-arg signature) to enforce student email domain
--    on team-wide athlete invites (keeping parents, coaches, and personal 1-to-1 invites exempt).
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
  v_program_suspended boolean := false;
  v_existing_profile public.user_profiles%ROWTYPE;
  v_invite public.team_invite_codes%ROWTYPE;
  v_settings public.team_settings%ROWTYPE;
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
  v_user_domain text;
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
    SELECT * INTO v_settings
    FROM public.team_settings ts
    WHERE ts.program_id = v_invite.program_id;

    v_program_suspended := COALESCE(v_settings.is_suspended, false);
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
    -- Enforce student email domain on team-wide invites (personal 1-to-1 invites target_athlete_id IS NOT NULL remain exempt)
    IF v_invite.target_athlete_id IS NULL
       AND COALESCE(v_settings.coaching_mode, 'high_school') <> 'adult'
       AND COALESCE(v_settings.require_student_email_domain, false) = true
       AND COALESCE(array_length(v_settings.allowed_join_domains, 1), 0) > 0 THEN
      v_user_email := lower(btrim(COALESCE(v_existing_profile.email, '')));
      IF v_user_email = '' THEN
        SELECT lower(btrim(COALESCE(u.email, ''))) INTO v_user_email
        FROM auth.users u WHERE u.id = v_uid;
      END IF;
      v_user_domain := btrim(split_part(COALESCE(v_user_email, ''), '@', 2));
      IF v_user_domain = '' OR NOT (v_user_domain = ANY(v_settings.allowed_join_domains)) THEN
        RAISE EXCEPTION '% requires student accounts to use an @% email address (or ask your coach for a personal invite).',
          COALESCE(v_settings.team_name, 'This program'),
          array_to_string(v_settings.allowed_join_domains, ' or @');
      END IF;
    END IF;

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

-- 5b. Dedicated coach RPC to save student email domain policy (used right after creating a Program via setup code)
CREATE OR REPLACE FUNCTION public.set_program_student_email_domain(
  p_allowed_join_domains text[],
  p_require_student_email_domain boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text;
  v_clean_domains text[];
  v_mode text;
  v_saved_domains text[];
  v_saved_require boolean;
BEGIN
  IF v_uid IS NULL OR NOT private.is_coach() THEN
    RAISE EXCEPTION 'Coach privileges required';
  END IF;

  v_program_id := private.current_program_id();
  IF v_program_id IS NULL OR btrim(v_program_id) = '' THEN
    RAISE EXCEPTION 'No linked coaching program found';
  END IF;

  v_clean_domains := private.normalize_email_domains(p_allowed_join_domains);

  SELECT COALESCE(ts.coaching_mode, 'high_school')
    INTO v_mode
  FROM public.team_settings ts
  WHERE ts.program_id = v_program_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Program settings not found';
  END IF;

  UPDATE public.team_settings
  SET allowed_join_domains = CASE
        WHEN v_mode = 'adult' THEN ARRAY[]::text[]
        ELSE v_clean_domains
      END,
      require_student_email_domain = CASE
        WHEN v_mode = 'adult' THEN false
        ELSE (COALESCE(array_length(v_clean_domains, 1), 0) > 0 AND COALESCE(p_require_student_email_domain, true))
      END,
      updated_at = now()
  WHERE program_id = v_program_id
  RETURNING allowed_join_domains, require_student_email_domain
    INTO v_saved_domains, v_saved_require;

  RETURN jsonb_build_object(
    'allowedJoinDomains', to_jsonb(COALESCE(v_saved_domains, ARRAY[]::text[])),
    'requireStudentEmailDomain', COALESCE(v_saved_require, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_program_student_email_domain(text[], boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_program_student_email_domain(text[], boolean) TO authenticated;

-- 6. Update check_domain_join_eligibility() so unique Program matches auto-enable Request to Join,
--    while multi-program district domains safely prompt for the team invite code.
CREATE OR REPLACE FUNCTION public.check_domain_join_eligibility()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text := '';
  v_domain text := '';
  v_match_count integer := 0;
  v_matched_program_id text := NULL;
  v_settings public.team_settings%ROWTYPE;
  v_req public.roster_join_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('eligible', false);
  END IF;

  SELECT lower(btrim(COALESCE(up.email, '')))
    INTO v_email
  FROM public.user_profiles up
  WHERE up.user_id = v_uid
  LIMIT 1;

  IF v_email = '' THEN
    SELECT lower(btrim(COALESCE(u.email, '')))
      INTO v_email
    FROM auth.users u
    WHERE u.id = v_uid
    LIMIT 1;
  END IF;

  v_domain := btrim(split_part(COALESCE(v_email, ''), '@', 2));

  IF v_domain <> '' THEN
    SELECT count(*), min(ts.program_id)
      INTO v_match_count, v_matched_program_id
    FROM public.team_settings ts
    WHERE (
      v_domain = ANY(ts.allowed_join_domains)
      OR (v_domain = 'gocathedral.com' AND ts.program_id = 'cathedral')
    )
      AND COALESCE(ts.is_suspended, false) = false
      AND COALESCE(ts.coaching_mode, 'high_school') = 'high_school';

    IF v_match_count = 1 AND v_matched_program_id IS NOT NULL THEN
      SELECT *
        INTO v_settings
      FROM public.team_settings ts
      WHERE ts.program_id = v_matched_program_id
      LIMIT 1;
    END IF;
  END IF;

  IF v_settings.program_id IS NOT NULL THEN
    SELECT *
      INTO v_req
    FROM public.roster_join_requests r
    WHERE r.user_id = v_uid
      AND r.program_id = v_settings.program_id
    ORDER BY
      CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END,
      r.created_at DESC
    LIMIT 1;

    RETURN jsonb_build_object(
      'eligible', true,
      'multipleProgramsForDomain', false,
      'domain', v_domain,
      'programId', v_settings.program_id,
      'teamName', COALESCE(v_settings.team_name, 'Cathedral Distance Hub'),
      'teamSubtitle', COALESCE(v_settings.team_subtitle, ''),
      'coachingMode', COALESCE(v_settings.coaching_mode, 'high_school'),
      'enabledDisciplines', COALESCE(v_settings.enabled_disciplines, '["distance"]'::jsonb),
      'existingRequest', CASE
        WHEN v_req.id IS NULL THEN NULL
        ELSE jsonb_build_object(
          'id', v_req.id,
          'programId', v_req.program_id,
          'userId', v_req.user_id,
          'email', v_req.email,
          'firstName', v_req.first_name,
          'lastName', v_req.last_name,
          'gradYear', v_req.grad_year,
          'gender', v_req.gender,
          'disciplines', to_jsonb(v_req.disciplines),
          'notes', v_req.notes,
          'status', v_req.status,
          'linkedAthleteId', v_req.linked_athlete_id,
          'createdAt', v_req.created_at,
          'updatedAt', v_req.updated_at
        )
      END
    );
  END IF;

  -- Fallback: return any prior join request row (e.g. submitted via team invite code or shared district domain)
  SELECT r.*
    INTO v_req
  FROM public.roster_join_requests r
  WHERE r.user_id = v_uid
  ORDER BY
    CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END,
    r.created_at DESC
  LIMIT 1;

  IF v_req.id IS NOT NULL THEN
    SELECT *
      INTO v_settings
    FROM public.team_settings ts
    WHERE ts.program_id = v_req.program_id;
  END IF;

  RETURN jsonb_build_object(
    'eligible', false,
    'multipleProgramsForDomain', (v_match_count > 1),
    'domain', v_domain,
    'programId', v_settings.program_id,
    'teamName', v_settings.team_name,
    'teamSubtitle', v_settings.team_subtitle,
    'coachingMode', COALESCE(v_settings.coaching_mode, 'high_school'),
    'enabledDisciplines', COALESCE(v_settings.enabled_disciplines, '["distance"]'::jsonb),
    'existingRequest', CASE
      WHEN v_req.id IS NULL THEN NULL
      ELSE jsonb_build_object(
        'id', v_req.id,
        'programId', v_req.program_id,
        'userId', v_req.user_id,
        'email', v_req.email,
        'firstName', v_req.first_name,
        'lastName', v_req.last_name,
        'gradYear', v_req.grad_year,
        'gender', v_req.gender,
        'disciplines', to_jsonb(v_req.disciplines),
        'notes', v_req.notes,
        'status', v_req.status,
        'linkedAthleteId', v_req.linked_athlete_id,
        'createdAt', v_req.created_at,
        'updatedAt', v_req.updated_at
      )
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_domain_join_eligibility() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_domain_join_eligibility() TO authenticated;

-- 7. Update submit_roster_join_request() to resolve invite code first, handle multi-program domains,
--    and enforce require_student_email_domain on join requests.
CREATE OR REPLACE FUNCTION public.submit_roster_join_request(
  p_first_name text,
  p_last_name text,
  p_grad_year integer DEFAULT NULL,
  p_gender text DEFAULT 'X',
  p_disciplines text[] DEFAULT ARRAY['distance']::text[],
  p_notes text DEFAULT '',
  p_invite_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_profile public.user_profiles%ROWTYPE;
  v_email text := '';
  v_domain text := '';
  v_match_count integer := 0;
  v_matched_program_id text := NULL;
  v_settings public.team_settings%ROWTYPE;
  v_invite public.team_invite_codes%ROWTYPE;
  v_clean_code text := upper(btrim(COALESCE(p_invite_code, '')));
  v_first text := btrim(COALESCE(p_first_name, ''));
  v_last text := btrim(COALESCE(p_last_name, ''));
  v_gender text := upper(btrim(COALESCE(p_gender, 'X')));
  v_disciplines text[];
  v_notes text := left(btrim(COALESCE(p_notes, '')), 500);
  v_req public.roster_join_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_profile FROM public.user_profiles up WHERE up.user_id = v_uid;
  IF v_profile.athlete_id IS NOT NULL OR v_profile.role IN ('coach', 'admin') THEN
    RAISE EXCEPTION 'Your account is already linked to a team roster';
  END IF;

  v_email := lower(btrim(COALESCE(v_profile.email, '')));
  IF v_email = '' THEN
    SELECT lower(btrim(COALESCE(u.email, ''))) INTO v_email FROM auth.users u WHERE u.id = v_uid;
  END IF;

  v_domain := btrim(split_part(v_email, '@', 2));

  -- If a team invite code was provided, resolve its target program first
  IF v_clean_code <> '' THEN
    SELECT *
      INTO v_invite
    FROM public.team_invite_codes tic
    WHERE upper(tic.code) = v_clean_code
      AND tic.is_active = true
      AND tic.target_role = 'athlete'
      AND tic.target_athlete_id IS NULL
      AND (tic.expires_at IS NULL OR tic.expires_at >= now())
      AND (tic.max_uses IS NULL OR tic.uses_count < tic.max_uses)
    LIMIT 1;

    IF v_invite.code IS NOT NULL THEN
      SELECT *
        INTO v_settings
      FROM public.team_settings ts
      WHERE ts.program_id = v_invite.program_id
        AND COALESCE(ts.is_suspended, false) = false
        AND COALESCE(ts.coaching_mode, 'high_school') = 'high_school'
      LIMIT 1;
    END IF;
  END IF;

  -- Otherwise resolve uniquely by school email domain
  IF v_settings.program_id IS NULL AND v_domain <> '' AND v_clean_code = '' THEN
    SELECT count(*), min(ts.program_id)
      INTO v_match_count, v_matched_program_id
    FROM public.team_settings ts
    WHERE (
      v_domain = ANY(ts.allowed_join_domains)
      OR (v_domain = 'gocathedral.com' AND ts.program_id = 'cathedral')
    )
      AND COALESCE(ts.is_suspended, false) = false
      AND COALESCE(ts.coaching_mode, 'high_school') = 'high_school';

    IF v_match_count > 1 THEN
      RAISE EXCEPTION 'Multiple schools share the @% email domain — please enter your team invite code to request to join', v_domain;
    ELSIF v_match_count = 1 AND v_matched_program_id IS NOT NULL THEN
      SELECT *
        INTO v_settings
      FROM public.team_settings ts
      WHERE ts.program_id = v_matched_program_id
      LIMIT 1;
    END IF;
  END IF;

  IF v_settings.program_id IS NULL THEN
    RAISE EXCEPTION 'Sign in with your verified school email or enter a valid team invite code to request to join';
  END IF;

  IF COALESCE(v_settings.require_student_email_domain, false) = true
     AND COALESCE(array_length(v_settings.allowed_join_domains, 1), 0) > 0
     AND (v_domain = '' OR NOT (v_domain = ANY(v_settings.allowed_join_domains))) THEN
    RAISE EXCEPTION '% requires student accounts to use an @% email address (or ask your coach for a personal invite).',
      COALESCE(v_settings.team_name, 'This program'),
      array_to_string(v_settings.allowed_join_domains, ' or @');
  END IF;

  IF v_first = '' OR v_last = '' THEN
    RAISE EXCEPTION 'First and last name are required';
  END IF;

  IF v_gender NOT IN ('F', 'M', 'X') THEN
    v_gender := 'X';
  END IF;

  IF p_grad_year IS NOT NULL AND (p_grad_year < 2020 OR p_grad_year > 2040) THEN
    RAISE EXCEPTION 'Graduation year must be between 2020 and 2040';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT d), ARRAY['distance']::text[])
    INTO v_disciplines
  FROM unnest(COALESCE(p_disciplines, ARRAY['distance']::text[])) AS d
  WHERE d IN ('distance', 'mid_distance', 'sprints', 'hurdles');

  IF COALESCE(array_length(v_disciplines, 1), 0) = 0 THEN
    v_disciplines := ARRAY['distance']::text[];
  END IF;

  SELECT *
    INTO v_req
  FROM public.roster_join_requests r
  WHERE r.user_id = v_uid
    AND r.program_id = v_settings.program_id
    AND r.status = 'pending'
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.roster_join_requests
    SET first_name = v_first,
        last_name = v_last,
        grad_year = p_grad_year,
        gender = v_gender,
        disciplines = v_disciplines,
        notes = v_notes,
        updated_at = now()
    WHERE id = v_req.id
    RETURNING * INTO v_req;
  ELSE
    INSERT INTO public.roster_join_requests (
      program_id, user_id, email, first_name, last_name, grad_year, gender, disciplines, notes, status
    ) VALUES (
      v_settings.program_id, v_uid, v_email, v_first, v_last, p_grad_year, v_gender, v_disciplines, v_notes, 'pending'
    )
    RETURNING * INTO v_req;
  END IF;

  RETURN jsonb_build_object(
    'id', v_req.id,
    'programId', v_req.program_id,
    'userId', v_req.user_id,
    'email', v_req.email,
    'firstName', v_req.first_name,
    'lastName', v_req.last_name,
    'gradYear', v_req.grad_year,
    'gender', v_req.gender,
    'disciplines', to_jsonb(v_req.disciplines),
    'notes', v_req.notes,
    'status', v_req.status,
    'linkedAthleteId', v_req.linked_athlete_id,
    'createdAt', v_req.created_at,
    'updatedAt', v_req.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_roster_join_request(text, text, integer, text, text[], text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_roster_join_request(text, text, integer, text, text[], text, text) TO authenticated;

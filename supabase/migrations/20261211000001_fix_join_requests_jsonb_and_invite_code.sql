-- Fix jsonb vs text[] type mismatches in domain eligibility & approval RPCs,
-- and allow Request to Join via either verified school email domain OR valid athlete invite code.
-- Fully idempotent: safe to run whether or not 20261210000002 was applied previously.

-- 1. Ensure schema, table, indexes, and RLS exist cleanly
ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS allowed_join_domains text[] NOT NULL DEFAULT ARRAY[]::text[];

UPDATE public.team_settings
SET allowed_join_domains = ARRAY['gocathedral.com']::text[]
WHERE program_id = 'cathedral'
  AND COALESCE(array_length(allowed_join_domains, 1), 0) = 0;

CREATE TABLE IF NOT EXISTS public.roster_join_requests (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  program_id text NOT NULL REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  grad_year integer CHECK (grad_year IS NULL OR (grad_year >= 2020 AND grad_year <= 2040)),
  gender text NOT NULL DEFAULT 'X' CHECK (gender IN ('F', 'M', 'X')),
  disciplines text[] NOT NULL DEFAULT ARRAY['distance']::text[],
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  linked_athlete_id text REFERENCES public.athletes(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_roster_join_requests_updated_at ON public.roster_join_requests;
CREATE TRIGGER trg_roster_join_requests_updated_at
  BEFORE UPDATE ON public.roster_join_requests
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE UNIQUE INDEX IF NOT EXISTS roster_join_requests_one_pending_per_user_idx
  ON public.roster_join_requests (user_id, program_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS roster_join_requests_program_status_idx
  ON public.roster_join_requests (program_id, status, created_at DESC);

ALTER TABLE public.roster_join_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.roster_join_requests FROM PUBLIC;
GRANT SELECT ON public.roster_join_requests TO authenticated;

DROP POLICY IF EXISTS roster_join_requests_select_self_or_coach ON public.roster_join_requests;
CREATE POLICY roster_join_requests_select_self_or_coach ON public.roster_join_requests
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (
      (SELECT private.is_coach())
      AND (
        program_id = (SELECT private.current_program_id())
        OR (SELECT private.is_admin())
      )
    )
  );

-- 2. Fix COALESCE(enabled_disciplines, jsonb) type mismatch in check_domain_join_eligibility()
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
    SELECT *
      INTO v_settings
    FROM public.team_settings ts
    WHERE v_domain = ANY(ts.allowed_join_domains)
       OR (v_domain = 'gocathedral.com' AND ts.program_id = 'cathedral')
    ORDER BY CASE WHEN ts.program_id = 'cathedral' THEN 0 ELSE 1 END
    LIMIT 1;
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

  -- Fallback: if the user previously submitted a request via team invite code, still return it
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

-- 3. Drop 6-arg overload so PostgREST resolves cleanly, then create 7-arg submit_roster_join_request
-- accepting either verified school email domain OR valid high-school athlete invite code.
DROP FUNCTION IF EXISTS public.submit_roster_join_request(text, text, integer, text, text[], text);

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
  IF v_domain <> '' THEN
    SELECT *
      INTO v_settings
    FROM public.team_settings ts
    WHERE v_domain = ANY(ts.allowed_join_domains)
       OR (v_domain = 'gocathedral.com' AND ts.program_id = 'cathedral')
    ORDER BY CASE WHEN ts.program_id = 'cathedral' THEN 0 ELSE 1 END
    LIMIT 1;
  END IF;

  IF v_settings.program_id IS NULL AND v_clean_code <> '' THEN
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

  IF v_settings.program_id IS NULL THEN
    RAISE EXCEPTION 'Sign in with your verified school email or enter a valid team invite code to request to join';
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

-- 4. Fix to_jsonb(v_disciplines), duplicate contact safety, and profile upsert in approve_roster_join_request()
CREATE OR REPLACE FUNCTION public.approve_roster_join_request(
  p_request_id uuid,
  p_training_group text DEFAULT NULL,
  p_disciplines text[] DEFAULT NULL,
  p_manual_vdot integer DEFAULT NULL,
  p_link_existing_athlete_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_req public.roster_join_requests%ROWTYPE;
  v_athlete_id text;
  v_display_name text;
  v_group text;
  v_disciplines text[];
  v_vdot integer;
BEGIN
  IF v_uid IS NULL OR NOT private.is_coach() THEN
    RAISE EXCEPTION 'Coach privileges required';
  END IF;

  SELECT *
    INTO v_req
  FROM public.roster_join_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Join request not found';
  END IF;

  IF NOT private.is_admin() AND v_req.program_id IS DISTINCT FROM private.current_program_id() THEN
    RAISE EXCEPTION 'Access denied for this program';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This join request has already been reviewed';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT d), ARRAY['distance']::text[])
    INTO v_disciplines
  FROM unnest(COALESCE(p_disciplines, v_req.disciplines, ARRAY['distance']::text[])) AS d
  WHERE d IN ('distance', 'mid_distance', 'sprints', 'hurdles');

  IF COALESCE(array_length(v_disciplines, 1), 0) = 0 THEN
    v_disciplines := ARRAY['distance']::text[];
  END IF;

  v_vdot := CASE
    WHEN p_manual_vdot IS NOT NULL AND p_manual_vdot >= 30 AND p_manual_vdot <= 85 THEN p_manual_vdot
    ELSE NULL
  END;

  IF NULLIF(btrim(COALESCE(p_link_existing_athlete_id, '')), '') IS NOT NULL THEN
    SELECT a.id, a.display_name
      INTO v_athlete_id, v_display_name
    FROM public.athletes a
    WHERE a.id = btrim(p_link_existing_athlete_id)
      AND a.program_id = v_req.program_id;

    IF v_athlete_id IS NULL THEN
      RAISE EXCEPTION 'Target existing athlete not found in this program';
    END IF;

    UPDATE public.athletes
    SET is_active = true,
        grad_year = COALESCE(grad_year, v_req.grad_year),
        gender = CASE WHEN gender = 'X' AND v_req.gender IN ('F', 'M') THEN v_req.gender ELSE gender END,
        training_group = COALESCE(NULLIF(btrim(COALESCE(p_training_group, '')), ''), training_group),
        disciplines = COALESCE(disciplines, to_jsonb(v_disciplines)),
        updated_at = now()
    WHERE id = v_athlete_id;
  ELSE
    v_athlete_id := 'ATH-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 10));
    v_display_name := btrim(v_req.first_name || ' ' || v_req.last_name);
    v_group := COALESCE(NULLIF(btrim(COALESCE(p_training_group, '')), ''), 'Orange');

    INSERT INTO public.athletes (
      id, program_id, first_name, last_name, display_name, aliases,
      grad_year, gender, training_group, postseason_group, manual_vdot, is_active, disciplines
    ) VALUES (
      v_athlete_id,
      v_req.program_id,
      v_req.first_name,
      v_req.last_name,
      v_display_name,
      '{}'::text[],
      v_req.grad_year,
      v_req.gender,
      v_group,
      NULL,
      v_vdot,
      true,
      to_jsonb(v_disciplines)
    );
  END IF;

  IF NULLIF(btrim(COALESCE(v_req.email, '')), '') IS NOT NULL THEN
    UPDATE public.athlete_contacts
    SET email = NULL
    WHERE lower(email) = lower(btrim(v_req.email))
      AND athlete_id <> v_athlete_id;

    INSERT INTO public.athlete_contacts (athlete_id, email)
    VALUES (v_athlete_id, lower(btrim(v_req.email)))
    ON CONFLICT (athlete_id) DO UPDATE SET
      email = EXCLUDED.email;
  END IF;

  PERFORM pg_catalog.set_config('app.bypass_profile_guard', 'true', true);

  INSERT INTO public.user_profiles (user_id, email, role, program_id, athlete_id, coach_id, display_name)
  VALUES (
    v_req.user_id,
    lower(btrim(COALESCE(v_req.email, ''))),
    'athlete',
    v_req.program_id,
    v_athlete_id,
    NULL,
    v_display_name
  )
  ON CONFLICT (user_id) DO UPDATE SET
    role = 'athlete',
    program_id = v_req.program_id,
    athlete_id = v_athlete_id,
    coach_id = NULL,
    display_name = COALESCE(NULLIF(public.user_profiles.display_name, ''), EXCLUDED.display_name),
    updated_at = now();

  UPDATE public.roster_join_requests
  SET status = 'approved',
      reviewed_by = v_uid,
      reviewed_at = now(),
      linked_athlete_id = v_athlete_id,
      updated_at = now()
  WHERE id = v_req.id;

  RETURN jsonb_build_object(
    'requestId', v_req.id,
    'athleteId', v_athlete_id,
    'displayName', v_display_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_roster_join_request(uuid, text, text[], integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_roster_join_request(uuid, text, text[], integer, text) TO authenticated;

-- 5. Keep coach decline RPC idempotent
CREATE OR REPLACE FUNCTION public.reject_roster_join_request(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_req public.roster_join_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT private.is_coach() THEN
    RAISE EXCEPTION 'Coach privileges required';
  END IF;

  SELECT *
    INTO v_req
  FROM public.roster_join_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Join request not found';
  END IF;

  IF NOT private.is_admin() AND v_req.program_id IS DISTINCT FROM private.current_program_id() THEN
    RAISE EXCEPTION 'Access denied for this program';
  END IF;

  UPDATE public.roster_join_requests
  SET status = 'rejected',
      reviewed_by = v_uid,
      reviewed_at = now(),
      updated_at = now()
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  RETURN jsonb_build_object('requestId', v_req.id, 'status', v_req.status);
END;
$$;

REVOKE ALL ON FUNCTION public.reject_roster_join_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_roster_join_request(uuid) TO authenticated;

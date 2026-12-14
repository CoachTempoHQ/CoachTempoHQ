-- Allow coach calendar feed tokens to scope to a specific discipline (e.g. 'discipline:distance')

CREATE OR REPLACE FUNCTION public.get_or_create_calendar_feed_token(
  p_scope text,
  p_athlete_id text DEFAULT NULL,
  p_training_group text DEFAULT NULL,
  p_rotate boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile RECORD;
  v_scope text := lower(trim(coalesce(p_scope, '')));
  v_athlete_id text := NULLIF(trim(coalesce(p_athlete_id, '')), '');
  v_group text := NULLIF(trim(coalesce(p_training_group, '')), '');
  v_athlete_group text;
  v_existing RECORD;
  v_new_token text;
  v_inserted RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT user_id, role, program_id, athlete_id, is_suspended
  INTO v_profile
  FROM public.user_profiles
  WHERE user_id = v_uid;

  IF NOT FOUND OR v_profile.program_id IS NULL THEN
    RAISE EXCEPTION 'User profile not linked to a program';
  END IF;

  IF coalesce(v_profile.is_suspended, false) THEN
    RAISE EXCEPTION 'Account is suspended';
  END IF;

  IF v_scope NOT IN ('athlete', 'group', 'coach') THEN
    RAISE EXCEPTION 'Invalid calendar scope: %', p_scope;
  END IF;

  IF v_scope = 'coach' THEN
    IF NOT private.is_coach() THEN
      RAISE EXCEPTION 'Only coaches can create Coach Master calendar feeds';
    END IF;
    v_athlete_id := NULL;
    IF v_group IS NOT NULL AND v_group !~ '^discipline:(distance|mid_distance|sprints|hurdles)$' THEN
      v_group := NULL;
    END IF;
  ELSIF v_scope = 'athlete' THEN
    IF v_profile.role IN ('coach', 'admin') THEN
      IF v_athlete_id IS NULL THEN
        RAISE EXCEPTION 'Athlete ID is required';
      END IF;
      SELECT a.training_group INTO v_athlete_group
      FROM public.athletes a
      WHERE a.id = v_athlete_id AND a.program_id = v_profile.program_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Athlete not found in program';
      END IF;
      v_group := coalesce(v_group, v_athlete_group);
    ELSIF v_profile.role = 'parent' THEN
      IF v_athlete_id IS NULL OR NOT private.is_linked_parent_of(v_athlete_id) THEN
        RAISE EXCEPTION 'Parent is not linked to that student-athlete';
      END IF;
      SELECT a.training_group INTO v_athlete_group
      FROM public.athletes a
      WHERE a.id = v_athlete_id AND a.program_id = v_profile.program_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Athlete not found in program';
      END IF;
      v_group := coalesce(v_group, v_athlete_group);
    ELSE
      IF v_profile.athlete_id IS NULL THEN
        RAISE EXCEPTION 'User is not linked to an athlete profile';
      END IF;
      IF v_athlete_id IS NOT NULL AND v_athlete_id <> v_profile.athlete_id THEN
        RAISE EXCEPTION 'Athletes can only subscribe to their own calendar';
      END IF;
      v_athlete_id := v_profile.athlete_id;
      SELECT a.training_group INTO v_athlete_group
      FROM public.athletes a
      WHERE a.id = v_athlete_id AND a.program_id = v_profile.program_id;
      v_group := coalesce(v_group, v_athlete_group);
    END IF;
  ELSE
    -- 'group' scope
    IF v_group IS NULL THEN
      RAISE EXCEPTION 'Training group is required';
    END IF;
    IF v_profile.role = 'parent' THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.parent_athlete_links pal
        JOIN public.athletes a ON a.id = pal.athlete_id
        WHERE pal.parent_user_id = v_uid
          AND pal.program_id = v_profile.program_id
          AND pal.revoked_at IS NULL
          AND a.training_group = v_group
      ) THEN
        RAISE EXCEPTION 'Parents can only subscribe to their linked student''s group';
      END IF;
    END IF;
    v_athlete_id := NULL;
  END IF;

  IF coalesce(p_rotate, false) THEN
    UPDATE public.calendar_feed_tokens
    SET revoked_at = now()
    WHERE user_id = v_uid
      AND program_id = v_profile.program_id
      AND scope = v_scope
      AND revoked_at IS NULL
      AND athlete_id IS NOT DISTINCT FROM v_athlete_id
      AND training_group IS NOT DISTINCT FROM v_group;
  ELSE
    SELECT id, token, scope, athlete_id, training_group, created_at, last_accessed_at
    INTO v_existing
    FROM public.calendar_feed_tokens
    WHERE user_id = v_uid
      AND program_id = v_profile.program_id
      AND scope = v_scope
      AND revoked_at IS NULL
      AND athlete_id IS NOT DISTINCT FROM v_athlete_id
      AND training_group IS NOT DISTINCT FROM v_group
    ORDER BY created_at DESC
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'id', v_existing.id,
        'token', v_existing.token,
        'scope', v_existing.scope,
        'athleteId', v_existing.athlete_id,
        'trainingGroup', v_existing.training_group,
        'createdAt', v_existing.created_at,
        'lastAccessedAt', v_existing.last_accessed_at
      );
    END IF;
  END IF;

  v_new_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  INSERT INTO public.calendar_feed_tokens (
    program_id,
    user_id,
    token,
    scope,
    athlete_id,
    training_group
  )
  VALUES (
    v_profile.program_id,
    v_uid,
    v_new_token,
    v_scope,
    v_athlete_id,
    v_group
  )
  RETURNING id, token, scope, athlete_id, training_group, created_at, last_accessed_at
  INTO v_inserted;

  RETURN jsonb_build_object(
    'id', v_inserted.id,
    'token', v_inserted.token,
    'scope', v_inserted.scope,
    'athleteId', v_inserted.athlete_id,
    'trainingGroup', v_inserted.training_group,
    'createdAt', v_inserted.created_at,
    'lastAccessedAt', v_inserted.last_accessed_at
  );
END;
$$;

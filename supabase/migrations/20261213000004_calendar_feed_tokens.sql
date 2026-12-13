-- Live Calendar Feed Tokens (Apple Calendar webcal:// & Google Calendar .ics subscriptions)

CREATE TABLE IF NOT EXISTS public.calendar_feed_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id text NOT NULL REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  scope text NOT NULL CHECK (scope IN ('athlete', 'group', 'coach')),
  athlete_id text NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
  training_group text NULL,
  revoked_at timestamptz NULL,
  last_accessed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS calendar_feed_tokens_user_active_idx
  ON public.calendar_feed_tokens (user_id, program_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS calendar_feed_tokens_program_idx
  ON public.calendar_feed_tokens (program_id);

CREATE INDEX IF NOT EXISTS calendar_feed_tokens_athlete_idx
  ON public.calendar_feed_tokens (athlete_id)
  WHERE athlete_id IS NOT NULL;

DROP TRIGGER IF EXISTS calendar_feed_tokens_updated_at ON public.calendar_feed_tokens;
CREATE TRIGGER calendar_feed_tokens_updated_at
  BEFORE UPDATE ON public.calendar_feed_tokens
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

ALTER TABLE public.calendar_feed_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calendar_feed_tokens_select_own ON public.calendar_feed_tokens;
CREATE POLICY calendar_feed_tokens_select_own
  ON public.calendar_feed_tokens
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS calendar_feed_tokens_update_own ON public.calendar_feed_tokens;
CREATE POLICY calendar_feed_tokens_update_own
  ON public.calendar_feed_tokens
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.calendar_feed_tokens FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON TABLE public.calendar_feed_tokens TO authenticated;
GRANT ALL ON TABLE public.calendar_feed_tokens TO service_role;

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
    v_group := NULL;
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

CREATE OR REPLACE FUNCTION public.revoke_calendar_feed_token(p_token_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rows int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.calendar_feed_tokens
  SET revoked_at = now()
  WHERE id = p_token_id
    AND user_id = v_uid
    AND revoked_at IS NULL;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_calendar_feed_token(text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_create_calendar_feed_token(text, text, text, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.revoke_calendar_feed_token(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_calendar_feed_token(uuid) TO authenticated;

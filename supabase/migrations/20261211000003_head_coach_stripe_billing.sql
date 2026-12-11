-- Head Coach Stripe Billing (`program_subscriptions`), Grandfathering (`cathedral`, `TM Distance`),
-- Read-Only + No-Look-Ahead RLS Enforcement (`paused` / `expired`), and Roster Size Caps.
-- Idempotent migration: safe to run repeatedly.

-- 1. Subscriptions table (1:1 per team workspace)
CREATE TABLE IF NOT EXISTS public.program_subscriptions (
  program_id text PRIMARY KEY REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  plan_tier text NOT NULL DEFAULT 'hs_standard'
    CHECK (plan_tier IN ('hs_standard', 'hs_program', 'adult_starter', 'adult_pro')),
  billing_interval text NOT NULL DEFAULT 'annual'
    CHECK (billing_interval IN ('monthly', 'seasonal', 'annual', 'comped')),
  billing_status text NOT NULL DEFAULT 'active'
    CHECK (billing_status IN ('trialing', 'active', 'grace', 'paused', 'expired', 'comped')),
  athlete_limit integer CHECK (athlete_limit IS NULL OR athlete_limit > 0),
  promo_code text,
  stripe_customer_id text,
  stripe_subscription_id text UNIQUE,
  stripe_price_id text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  paused_at timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_program_subscriptions_updated_at ON public.program_subscriptions;
CREATE TRIGGER trg_program_subscriptions_updated_at
  BEFORE UPDATE ON public.program_subscriptions
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE INDEX IF NOT EXISTS program_subscriptions_customer_idx
  ON public.program_subscriptions (stripe_customer_id);
CREATE INDEX IF NOT EXISTS program_subscriptions_owner_idx
  ON public.program_subscriptions (owner_user_id);
CREATE INDEX IF NOT EXISTS program_subscriptions_status_idx
  ON public.program_subscriptions (billing_status);

ALTER TABLE public.program_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.program_subscriptions FROM PUBLIC;
GRANT SELECT ON public.program_subscriptions TO authenticated;

DROP POLICY IF EXISTS program_subscriptions_select_program ON public.program_subscriptions;
CREATE POLICY program_subscriptions_select_program ON public.program_subscriptions
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    OR (SELECT private.is_admin())
  );

-- 2. Grandfather existing programs cleanly
INSERT INTO public.program_subscriptions (
  program_id, plan_tier, billing_interval, billing_status, athlete_limit
) VALUES (
  'cathedral', 'hs_program', 'comped', 'comped', NULL
)
ON CONFLICT (program_id) DO NOTHING;

INSERT INTO public.program_subscriptions (
  program_id, plan_tier, billing_interval, billing_status, athlete_limit
)
SELECT
  ts.program_id,
  CASE WHEN ts.coaching_mode = 'adult' THEN 'adult_pro' ELSE 'hs_program' END,
  'comped',
  'comped',
  NULL
FROM public.team_settings ts
WHERE ts.program_id = 'PRG-1407c3a56c534c0c8bb5ab80b7884d6a'
ON CONFLICT (program_id) DO NOTHING;

-- 3. Security helpers for billing lock and roster size enforcement
CREATE OR REPLACE FUNCTION private.program_has_active_billing(p_program_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT ps.billing_status IN ('trialing', 'active', 'grace', 'comped')
      FROM public.program_subscriptions ps
      WHERE ps.program_id = p_program_id
      LIMIT 1
    ),
    true
  );
$$;

REVOKE ALL ON FUNCTION private.program_has_active_billing(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.program_has_active_billing(text) TO authenticated;

CREATE OR REPLACE FUNCTION private.program_within_athlete_limit(p_program_id text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer;
  v_active_count integer;
BEGIN
  SELECT ps.athlete_limit
    INTO v_limit
  FROM public.program_subscriptions ps
  WHERE ps.program_id = p_program_id;

  IF NOT FOUND OR v_limit IS NULL THEN
    RETURN true;
  END IF;

  SELECT count(*)::integer
    INTO v_active_count
  FROM public.athletes a
  WHERE a.program_id = p_program_id
    AND a.is_active = true;

  RETURN v_active_count < v_limit;
END;
$$;

REVOKE ALL ON FUNCTION private.program_within_athlete_limit(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.program_within_athlete_limit(text) TO authenticated;

-- 4. Update RLS policies: Read-Only + No Looking Forward when subscription is paused or expired

-- Workouts: hide future workouts (workout_date > local today) AND block mutations when paused/expired
DROP POLICY IF EXISTS workouts_select_program ON public.workouts;
CREATE POLICY workouts_select_program ON public.workouts
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      athlete_id IS NULL
      OR athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (
      (SELECT private.program_has_active_billing(program_id))
      OR workout_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Indiana/Indianapolis')::date
    )
  );

DROP POLICY IF EXISTS workouts_coach_insert ON public.workouts;
CREATE POLICY workouts_coach_insert ON public.workouts
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
  );

DROP POLICY IF EXISTS workouts_coach_update ON public.workouts;
CREATE POLICY workouts_coach_update ON public.workouts
  FOR UPDATE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
  )
  WITH CHECK (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
  );

DROP POLICY IF EXISTS workouts_coach_delete ON public.workouts;
CREATE POLICY workouts_coach_delete ON public.workouts
  FOR DELETE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
  );

-- Workout Logs: history stays readable, mutations locked when paused/expired
DROP POLICY IF EXISTS workout_logs_insert_program ON public.workout_logs;
CREATE POLICY workout_logs_insert_program ON public.workout_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (SELECT private.program_has_active_billing(program_id))
  );

DROP POLICY IF EXISTS workout_logs_update_program ON public.workout_logs;
CREATE POLICY workout_logs_update_program ON public.workout_logs
  FOR UPDATE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (SELECT private.program_has_active_billing(program_id))
  )
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (SELECT private.program_has_active_billing(program_id))
  );

DROP POLICY IF EXISTS workout_logs_delete_program ON public.workout_logs;
CREATE POLICY workout_logs_delete_program ON public.workout_logs
  FOR DELETE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      athlete_id = (SELECT private.current_athlete_id())
      OR (SELECT private.is_coach())
    )
    AND (SELECT private.program_has_active_billing(program_id))
  );

-- Events: history stays readable, mutations locked when paused/expired
DROP POLICY IF EXISTS events_insert_program ON public.events;
CREATE POLICY events_insert_program ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
    AND (SELECT private.program_has_active_billing(program_id))
  );

DROP POLICY IF EXISTS events_update_program ON public.events;
CREATE POLICY events_update_program ON public.events
  FOR UPDATE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
    AND (SELECT private.program_has_active_billing(program_id))
  )
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND (
      (SELECT private.is_coach())
      OR (athlete_id IS NOT NULL AND athlete_id = (SELECT private.current_athlete_id()))
    )
    AND (SELECT private.program_has_active_billing(program_id))
  );

DROP POLICY IF EXISTS events_coach_delete ON public.events;
CREATE POLICY events_coach_delete ON public.events
  FOR DELETE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
  );

-- Athletes: enforce both active billing AND tier roster cap on INSERT; lock edits when paused/expired
DROP POLICY IF EXISTS athletes_coach_insert ON public.athletes;
CREATE POLICY athletes_coach_insert ON public.athletes
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
    AND (SELECT private.program_within_athlete_limit(program_id))
  );

DROP POLICY IF EXISTS athletes_coach_update ON public.athletes;
CREATE POLICY athletes_coach_update ON public.athletes
  FOR UPDATE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
  )
  WITH CHECK (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
  );

DROP POLICY IF EXISTS athletes_coach_delete ON public.athletes;
CREATE POLICY athletes_coach_delete ON public.athletes
  FOR DELETE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.program_has_active_billing(program_id))
  );

-- 5. Enforce billing + roster cap inside approve_roster_join_request()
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

  IF NOT private.program_has_active_billing(v_req.program_id) THEN
    RAISE EXCEPTION 'Subscription is paused or expired — resume billing in Settings to approve join requests';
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
    IF NOT private.program_within_athlete_limit(v_req.program_id) THEN
      RAISE EXCEPTION 'Roster limit reached for your current plan — upgrade to Unlimited in Settings → Billing';
    END IF;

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

-- 6. Admin billing override RPC (lets platform admin comp/uncomp any workspace)
CREATE OR REPLACE FUNCTION public.admin_set_program_billing(
  p_program_id text,
  p_billing_status text,
  p_plan_tier text DEFAULT NULL,
  p_athlete_limit integer DEFAULT NULL
)
RETURNS public.program_subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_row public.program_subscriptions%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Platform admin privileges required';
  END IF;

  INSERT INTO public.program_subscriptions (
    program_id,
    plan_tier,
    billing_interval,
    billing_status,
    athlete_limit
  ) VALUES (
    p_program_id,
    COALESCE(p_plan_tier, 'hs_program'),
    CASE WHEN p_billing_status = 'comped' THEN 'comped' ELSE 'annual' END,
    p_billing_status,
    p_athlete_limit
  )
  ON CONFLICT (program_id) DO UPDATE SET
    billing_status = p_billing_status,
    plan_tier = COALESCE(p_plan_tier, public.program_subscriptions.plan_tier),
    athlete_limit = CASE WHEN p_billing_status = 'comped' THEN NULL ELSE COALESCE(p_athlete_limit, public.program_subscriptions.athlete_limit) END,
    billing_interval = CASE WHEN p_billing_status = 'comped' THEN 'comped' ELSE public.program_subscriptions.billing_interval END,
    paused_at = CASE WHEN p_billing_status = 'paused' THEN COALESCE(public.program_subscriptions.paused_at, now()) ELSE NULL END,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_program_billing(text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_program_billing(text, text, text, integer) TO authenticated;

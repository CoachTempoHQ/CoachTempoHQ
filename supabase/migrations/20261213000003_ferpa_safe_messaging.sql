-- FERPA-Safe Team & Group Messaging
-- Rules enforced at Postgres RLS & SECURITY DEFINER RPC level:
--   1. Coach ON/OFF toggle (`team_settings.messaging_enabled`, default false).
--   2. Zero athlete-to-athlete DMs ever (athletes can only write to Team/Group if allowed, or Coaching Staff direct thread).
--   3. Linked parents ALWAYS have non-disableable read-only visibility into Team, linked child's Group, and linked child's Coach Direct threads.
--   4. Head Coach / Program Owner has full oversight visibility across ALL program messages.
--   5. Messages are strictly append-only (no DELETE or silent edit; retract sets `retracted_at` while preserving audit `body`).
--   6. Any reader (including parents) can flag a message for Head Coach review.

ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS messaging_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.message_threads (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  program_id text NOT NULL
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  thread_type text NOT NULL
    CHECK (thread_type IN ('team', 'group', 'direct')),
  title text NOT NULL DEFAULT '',
  target_group text,
  athlete_id text
    REFERENCES public.athletes(id) ON DELETE CASCADE,
  allow_athlete_replies boolean NOT NULL DEFAULT true,
  created_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT message_threads_shape_check CHECK (
    (thread_type = 'team' AND target_group IS NULL AND athlete_id IS NULL)
    OR (thread_type = 'group' AND target_group IS NOT NULL AND athlete_id IS NULL)
    OR (thread_type = 'direct' AND athlete_id IS NOT NULL AND target_group IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS message_threads_direct_unique_idx
  ON public.message_threads (program_id, athlete_id)
  WHERE thread_type = 'direct';

CREATE INDEX IF NOT EXISTS message_threads_program_updated_idx
  ON public.message_threads (program_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS message_threads_program_group_idx
  ON public.message_threads (program_id, target_group)
  WHERE target_group IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  program_id text NOT NULL
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  thread_id uuid NOT NULL
    REFERENCES public.message_threads(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE RESTRICT,
  sender_role text NOT NULL
    CHECK (sender_role IN ('coach', 'admin', 'athlete')),
  sender_name text NOT NULL,
  body text NOT NULL
    CHECK (length(btrim(body)) > 0 AND length(body) <= 4000),
  retracted_at timestamptz,
  retracted_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  flagged_at timestamptz,
  flagged_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  flag_reason text NOT NULL DEFAULT '',
  flag_resolved_at timestamptz,
  flag_resolved_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS messages_thread_created_idx
  ON public.messages (thread_id, created_at ASC);

CREATE INDEX IF NOT EXISTS messages_program_created_idx
  ON public.messages (program_id, created_at DESC);

CREATE INDEX IF NOT EXISTS messages_flagged_idx
  ON public.messages (program_id, flagged_at DESC)
  WHERE flagged_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.message_reads (
  thread_id uuid NOT NULL
    REFERENCES public.message_threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE CASCADE,
  program_id text NOT NULL
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, user_id)
);

CREATE INDEX IF NOT EXISTS message_reads_user_program_idx
  ON public.message_reads (user_id, program_id);

ALTER TABLE public.message_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reads ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.message_threads, public.messages TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.message_reads TO authenticated;
GRANT ALL ON public.message_threads, public.messages, public.message_reads TO service_role;

-- Read permission helper for threads and messages
CREATE OR REPLACE FUNCTION private.can_read_message_thread(p_thread_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.message_threads t
    WHERE t.id = p_thread_id
      AND t.program_id = (SELECT private.current_program_id())
      AND (
        (SELECT private.is_program_head_coach_or_owner())
        OR (SELECT private.is_coach())
        OR (
          NOT (SELECT private.is_parent())
          AND (
            t.thread_type = 'team'
            OR (
              t.thread_type = 'group'
              AND t.target_group = (
                SELECT a.training_group
                FROM public.athletes a
                WHERE a.id = (SELECT private.current_athlete_id())
                  AND a.program_id = t.program_id
              )
            )
            OR (
              t.thread_type = 'direct'
              AND t.athlete_id = (SELECT private.current_athlete_id())
            )
          )
        )
        OR (
          (SELECT private.is_parent())
          AND (
            (
              t.thread_type = 'team'
              AND EXISTS (
                SELECT 1
                FROM public.parent_athlete_links pal
                WHERE pal.parent_user_id = (SELECT auth.uid())
                  AND pal.program_id = t.program_id
                  AND pal.revoked_at IS NULL
              )
            )
            OR (
              t.thread_type = 'group'
              AND EXISTS (
                SELECT 1
                FROM public.parent_athlete_links pal
                JOIN public.athletes a ON a.id = pal.athlete_id
                WHERE pal.parent_user_id = (SELECT auth.uid())
                  AND pal.program_id = t.program_id
                  AND pal.revoked_at IS NULL
                  AND a.training_group = t.target_group
              )
            )
            OR (
              t.thread_type = 'direct'
              AND (SELECT private.is_linked_parent_of(t.athlete_id))
            )
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION private.can_read_message_thread(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_message_thread(uuid) TO authenticated;

-- RLS Policies (SELECT only on threads/messages; writes strictly via audited RPCs)
DROP POLICY IF EXISTS message_threads_select ON public.message_threads;
CREATE POLICY message_threads_select ON public.message_threads
  FOR SELECT TO authenticated
  USING ((SELECT private.can_read_message_thread(id)));

DROP POLICY IF EXISTS messages_select ON public.messages;
CREATE POLICY messages_select ON public.messages
  FOR SELECT TO authenticated
  USING ((SELECT private.can_read_message_thread(thread_id)));

DROP POLICY IF EXISTS message_reads_select_self ON public.message_reads;
CREATE POLICY message_reads_select_self ON public.message_reads
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND program_id = (SELECT private.current_program_id())
  );

DROP POLICY IF EXISTS message_reads_insert_self ON public.message_reads;
CREATE POLICY message_reads_insert_self ON public.message_reads
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND program_id = (SELECT private.current_program_id())
    AND (SELECT private.can_read_message_thread(thread_id))
  );

DROP POLICY IF EXISTS message_reads_update_self ON public.message_reads;
CREATE POLICY message_reads_update_self ON public.message_reads
  FOR UPDATE TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND program_id = (SELECT private.current_program_id())
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND program_id = (SELECT private.current_program_id())
  );

-- RPC: Create or get a message thread (Zero athlete-to-athlete DMs ever)
CREATE OR REPLACE FUNCTION public.create_or_get_message_thread(
  p_thread_type text,
  p_title text DEFAULT '',
  p_target_group text DEFAULT NULL,
  p_athlete_id text DEFAULT NULL,
  p_allow_athlete_replies boolean DEFAULT true
)
RETURNS public.message_threads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text;
  v_profile public.user_profiles%ROWTYPE;
  v_messaging_enabled boolean := false;
  v_clean_type text := lower(btrim(COALESCE(p_thread_type, '')));
  v_clean_group text := NULLIF(btrim(COALESCE(p_target_group, '')), '');
  v_target_athlete_id text := NULLIF(btrim(COALESCE(p_athlete_id, '')), '');
  v_athlete_name text;
  v_clean_title text;
  v_thread public.message_threads%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_profile FROM public.user_profiles up WHERE up.user_id = v_uid;
  v_program_id := private.current_program_id();
  IF v_program_id IS NULL THEN
    RAISE EXCEPTION 'Workspace access is unavailable or suspended';
  END IF;

  IF v_profile.role = 'parent' THEN
    RAISE EXCEPTION 'Parent view-only accounts cannot create or send messages';
  END IF;

  SELECT COALESCE(ts.messaging_enabled, false) INTO v_messaging_enabled
  FROM public.team_settings ts
  WHERE ts.program_id = v_program_id;

  IF NOT v_messaging_enabled THEN
    RAISE EXCEPTION 'Team messaging is currently turned off in Settings';
  END IF;

  IF v_profile.role = 'athlete' THEN
    -- Athletes may ONLY open their own canonical Coaching Staff direct thread
    IF v_profile.athlete_id IS NULL THEN
      RAISE EXCEPTION 'Athlete profile link required to message coaches';
    END IF;
    v_clean_type := 'direct';
    v_target_athlete_id := v_profile.athlete_id;
    v_clean_group := NULL;
  END IF;

  IF v_clean_type = 'direct' THEN
    IF v_target_athlete_id IS NULL THEN
      RAISE EXCEPTION 'Athlete selection is required for a coach-athlete thread';
    END IF;

    SELECT a.display_name INTO v_athlete_name
    FROM public.athletes a
    WHERE a.id = v_target_athlete_id
      AND a.program_id = v_program_id
      AND a.is_active = true;

    IF v_athlete_name IS NULL THEN
      RAISE EXCEPTION 'Selected athlete was not found on active roster';
    END IF;

    SELECT * INTO v_thread
    FROM public.message_threads t
    WHERE t.program_id = v_program_id
      AND t.thread_type = 'direct'
      AND t.athlete_id = v_target_athlete_id
    LIMIT 1;

    IF FOUND THEN
      RETURN v_thread;
    END IF;

    v_clean_title := COALESCE(NULLIF(btrim(p_title), ''), 'Coaching Staff ↔ ' || v_athlete_name);

    INSERT INTO public.message_threads (
      program_id, thread_type, title, target_group, athlete_id, allow_athlete_replies, created_by
    ) VALUES (
      v_program_id, 'direct', v_clean_title, NULL, v_target_athlete_id, true, v_uid
    )
    ON CONFLICT (program_id, athlete_id) WHERE thread_type = 'direct' DO UPDATE SET
      updated_at = now()
    RETURNING * INTO v_thread;

    RETURN v_thread;
  END IF;

  IF v_clean_type = 'group' THEN
    IF v_clean_group IS NULL THEN
      RAISE EXCEPTION 'Training group is required for group channels';
    END IF;
    v_clean_title := COALESCE(NULLIF(btrim(p_title), ''), v_clean_group || ' Group');
    INSERT INTO public.message_threads (
      program_id, thread_type, title, target_group, athlete_id, allow_athlete_replies, created_by
    ) VALUES (
      v_program_id, 'group', v_clean_title, v_clean_group, NULL, COALESCE(p_allow_athlete_replies, true), v_uid
    )
    RETURNING * INTO v_thread;
    RETURN v_thread;
  END IF;

  IF v_clean_type = 'team' THEN
    v_clean_title := COALESCE(NULLIF(btrim(p_title), ''), 'Team Channel');
    INSERT INTO public.message_threads (
      program_id, thread_type, title, target_group, athlete_id, allow_athlete_replies, created_by
    ) VALUES (
      v_program_id, 'team', v_clean_title, NULL, NULL, COALESCE(p_allow_athlete_replies, true), v_uid
    )
    RETURNING * INTO v_thread;
    RETURN v_thread;
  END IF;

  RAISE EXCEPTION 'Invalid thread type';
END;
$$;

-- RPC: Send a message into an authorized thread (strictly append-only)
CREATE OR REPLACE FUNCTION public.send_team_message(
  p_thread_id uuid,
  p_body text
)
RETURNS public.messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text;
  v_profile public.user_profiles%ROWTYPE;
  v_thread public.message_threads%ROWTYPE;
  v_messaging_enabled boolean := false;
  v_athlete_group text;
  v_sender_name text;
  v_clean_body text := btrim(COALESCE(p_body, ''));
  v_msg public.messages%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_clean_body = '' THEN
    RAISE EXCEPTION 'Message cannot be empty';
  END IF;
  IF length(v_clean_body) > 4000 THEN
    RAISE EXCEPTION 'Message exceeds 4,000 character limit';
  END IF;

  SELECT * INTO v_profile FROM public.user_profiles up WHERE up.user_id = v_uid;
  v_program_id := private.current_program_id();
  IF v_program_id IS NULL THEN
    RAISE EXCEPTION 'Workspace access is unavailable or suspended';
  END IF;

  IF v_profile.role = 'parent' THEN
    RAISE EXCEPTION 'Parent view-only accounts cannot send messages';
  END IF;

  SELECT COALESCE(ts.messaging_enabled, false) INTO v_messaging_enabled
  FROM public.team_settings ts
  WHERE ts.program_id = v_program_id;

  IF NOT v_messaging_enabled THEN
    RAISE EXCEPTION 'Team messaging is currently turned off in Settings';
  END IF;

  SELECT * INTO v_thread
  FROM public.message_threads t
  WHERE t.id = p_thread_id
    AND t.program_id = v_program_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message thread not found in this workspace';
  END IF;

  IF v_profile.role = 'athlete' THEN
    IF v_profile.athlete_id IS NULL THEN
      RAISE EXCEPTION 'Athlete roster link required';
    END IF;
    SELECT a.training_group INTO v_athlete_group
    FROM public.athletes a
    WHERE a.id = v_profile.athlete_id
      AND a.program_id = v_program_id;

    IF v_thread.thread_type = 'direct' THEN
      IF v_thread.athlete_id IS DISTINCT FROM v_profile.athlete_id THEN
        RAISE EXCEPTION 'Athletes cannot message other athletes';
      END IF;
    ELSIF v_thread.thread_type = 'group' THEN
      IF NOT v_thread.allow_athlete_replies THEN
        RAISE EXCEPTION 'Replies are disabled on this channel';
      END IF;
      IF v_thread.target_group IS DISTINCT FROM v_athlete_group THEN
        RAISE EXCEPTION 'You are not a member of this training group channel';
      END IF;
    ELSIF v_thread.thread_type = 'team' THEN
      IF NOT v_thread.allow_athlete_replies THEN
        RAISE EXCEPTION 'Replies are disabled on this channel';
      END IF;
    END IF;
  ELSIF v_profile.role NOT IN ('coach', 'admin') THEN
    RAISE EXCEPTION 'Unauthorized sender role';
  END IF;

  v_sender_name := COALESCE(
    NULLIF(btrim(v_profile.display_name), ''),
    split_part(COALESCE(v_profile.email, 'User'), '@', 1)
  );

  INSERT INTO public.messages (
    program_id, thread_id, sender_user_id, sender_role, sender_name, body
  ) VALUES (
    v_program_id, v_thread.id, v_uid, v_profile.role, v_sender_name, v_clean_body
  )
  RETURNING * INTO v_msg;

  UPDATE public.message_threads
  SET updated_at = v_msg.created_at
  WHERE id = v_thread.id;

  INSERT INTO public.message_reads (thread_id, user_id, program_id, last_read_at)
  VALUES (v_thread.id, v_uid, v_program_id, v_msg.created_at)
  ON CONFLICT (thread_id, user_id) DO UPDATE SET last_read_at = EXCLUDED.last_read_at;

  RETURN v_msg;
END;
$$;

-- RPC: Retract message (soft-hide for users while preserving immutable audit body for Head Coach)
CREATE OR REPLACE FUNCTION public.retract_team_message(p_message_id uuid)
RETURNS public.messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text := private.current_program_id();
  v_msg public.messages%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_program_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_msg
  FROM public.messages m
  WHERE m.id = p_message_id
    AND m.program_id = v_program_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  IF v_msg.sender_user_id <> v_uid AND NOT private.is_program_head_coach_or_owner() THEN
    RAISE EXCEPTION 'Only the sender or Head Coach may retract a message';
  END IF;

  UPDATE public.messages
  SET retracted_at = COALESCE(retracted_at, now()),
      retracted_by = COALESCE(retracted_by, v_uid)
  WHERE id = p_message_id
  RETURNING * INTO v_msg;

  RETURN v_msg;
END;
$$;

-- RPC: Flag a message for Head Coach review (allowed for athletes, parents, and coaches who can read it)
CREATE OR REPLACE FUNCTION public.flag_team_message(
  p_message_id uuid,
  p_reason text DEFAULT ''
)
RETURNS public.messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text := private.current_program_id();
  v_msg public.messages%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_program_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_msg
  FROM public.messages m
  WHERE m.id = p_message_id
    AND m.program_id = v_program_id;

  IF NOT FOUND OR NOT private.can_read_message_thread(v_msg.thread_id) THEN
    RAISE EXCEPTION 'Message not found or access denied';
  END IF;

  UPDATE public.messages
  SET flagged_at = COALESCE(flagged_at, now()),
      flagged_by = COALESCE(flagged_by, v_uid),
      flag_reason = CASE
        WHEN NULLIF(btrim(COALESCE(p_reason, '')), '') IS NOT NULL
          THEN left(btrim(p_reason), 500)
        ELSE flag_reason
      END
  WHERE id = p_message_id
  RETURNING * INTO v_msg;

  RETURN v_msg;
END;
$$;

-- RPC: Head Coach / Program Owner marks a flagged message as reviewed
CREATE OR REPLACE FUNCTION public.resolve_flagged_message(p_message_id uuid)
RETURNS public.messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text := private.current_program_id();
  v_msg public.messages%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_program_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT private.is_program_head_coach_or_owner() THEN
    RAISE EXCEPTION 'Head Coach or Program Owner privileges required';
  END IF;

  UPDATE public.messages
  SET flag_resolved_at = now(),
      flag_resolved_by = v_uid
  WHERE id = p_message_id
    AND program_id = v_program_id
  RETURNING * INTO v_msg;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  RETURN v_msg;
END;
$$;

-- RPC: Coach toggles whether athletes can reply to a Team or Group channel
CREATE OR REPLACE FUNCTION public.toggle_thread_athlete_replies(
  p_thread_id uuid,
  p_allow boolean
)
RETURNS public.message_threads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_program_id text := private.current_program_id();
  v_thread public.message_threads%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_program_id IS NULL OR NOT private.is_coach() THEN
    RAISE EXCEPTION 'Coach privileges required';
  END IF;

  UPDATE public.message_threads
  SET allow_athlete_replies = COALESCE(p_allow, true),
      updated_at = now()
  WHERE id = p_thread_id
    AND program_id = v_program_id
    AND thread_type IN ('team', 'group')
  RETURNING * INTO v_thread;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Channel not found';
  END IF;

  RETURN v_thread;
END;
$$;

REVOKE ALL ON FUNCTION public.create_or_get_message_thread(text, text, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.send_team_message(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.retract_team_message(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.flag_team_message(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_flagged_message(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.toggle_thread_athlete_replies(uuid, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_or_get_message_thread(text, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_team_message(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.retract_team_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.flag_team_message(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_flagged_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_thread_athlete_replies(uuid, boolean) TO authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.message_threads;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END;
$$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END;
$$;

NOTIFY pgrst, 'reload schema';

-- Pinned Team Announcements, Per-User Clear-After-Open Tracking & Realtime Alerts
-- Idempotent migration: safe to run repeatedly on live database.

-- 1. Announcements Table (tenant-scoped per program_id)
CREATE TABLE IF NOT EXISTS public.announcements (
  id text PRIMARY KEY,
  program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('normal', 'urgent')),
  is_pinned boolean NOT NULL DEFAULT true,
  notify_athletes boolean NOT NULL DEFAULT true,
  target_groups text[] NOT NULL DEFAULT '{}'::text[],
  author_name text NOT NULL DEFAULT 'Coach',
  expires_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS announcements_program_pinned_idx
  ON public.announcements (program_id, is_pinned DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_announcements_updated_at ON public.announcements;
CREATE TRIGGER trg_announcements_updated_at
  BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS announcements_select_program ON public.announcements;
CREATE POLICY announcements_select_program ON public.announcements
  FOR SELECT TO authenticated
  USING (program_id = (SELECT private.current_program_id()));

DROP POLICY IF EXISTS announcements_coach_insert ON public.announcements;
CREATE POLICY announcements_coach_insert ON public.announcements
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
  );

DROP POLICY IF EXISTS announcements_coach_update ON public.announcements;
CREATE POLICY announcements_coach_update ON public.announcements
  FOR UPDATE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
  )
  WITH CHECK (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
  );

DROP POLICY IF EXISTS announcements_coach_delete ON public.announcements;
CREATE POLICY announcements_coach_delete ON public.announcements
  FOR DELETE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND program_id = (SELECT private.current_program_id())
  );

-- 2. Announcement Reads / Dismissals Table (per-user open & clear tracking)
CREATE TABLE IF NOT EXISTS public.announcement_reads (
  announcement_id text NOT NULL
    REFERENCES public.announcements(id) ON DELETE CASCADE,
  user_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE CASCADE,
  program_id text NOT NULL DEFAULT 'cathedral'
    REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  opened_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz,
  PRIMARY KEY (announcement_id, user_id)
);

CREATE INDEX IF NOT EXISTS announcement_reads_program_idx
  ON public.announcement_reads (program_id, announcement_id);

ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS announcement_reads_select_program ON public.announcement_reads;
CREATE POLICY announcement_reads_select_program ON public.announcement_reads
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (user_id = (SELECT auth.uid()) OR (SELECT private.is_coach()))
  );

DROP POLICY IF EXISTS announcement_reads_insert_self ON public.announcement_reads;
CREATE POLICY announcement_reads_insert_self ON public.announcement_reads
  FOR INSERT TO authenticated
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS announcement_reads_update_self ON public.announcement_reads;
CREATE POLICY announcement_reads_update_self ON public.announcement_reads
  FOR UPDATE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND user_id = (SELECT auth.uid())
  )
  WITH CHECK (
    program_id = (SELECT private.current_program_id())
    AND user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS announcement_reads_delete_self_or_coach ON public.announcement_reads;
CREATE POLICY announcement_reads_delete_self_or_coach ON public.announcement_reads
  FOR DELETE TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (user_id = (SELECT auth.uid()) OR (SELECT private.is_coach()))
  );

-- 3. Explicit Grants & Supabase Realtime Publication
GRANT SELECT, INSERT, UPDATE, DELETE ON public.announcements, public.announcement_reads TO authenticated, service_role;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.announcements;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END;
$$;

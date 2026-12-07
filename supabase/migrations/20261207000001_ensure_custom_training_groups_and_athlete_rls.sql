-- Defensive idempotent migration for custom cohort/training_group inserts and athlete RLS:
-- 1. Drop any remaining CHECK constraint on public.athletes.training_group regardless of auto-generated name
--    (e.g. if an Adult workspace inserts training_group = 'Marathon' or a custom band ID).
-- 2. Re-assert tenant-fenced athletes and athlete_contacts RLS policies and table privileges.

DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.athletes'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%training_group%'
  LOOP
    EXECUTE format('ALTER TABLE public.athletes DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;
END;
$$;

-- Re-assert athletes RLS policies (idempotent)
DROP POLICY IF EXISTS athletes_select_auth ON public.athletes;
DROP POLICY IF EXISTS athletes_select_program ON public.athletes;
CREATE POLICY athletes_select_program ON public.athletes
  FOR SELECT TO authenticated
  USING (
    program_id = (SELECT private.current_program_id())
    AND (is_active = true OR id = (SELECT private.current_athlete_id()) OR (SELECT private.is_coach()))
  );

DROP POLICY IF EXISTS athletes_coach_insert ON public.athletes;
CREATE POLICY athletes_coach_insert ON public.athletes
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

DROP POLICY IF EXISTS athletes_coach_update ON public.athletes;
CREATE POLICY athletes_coach_update ON public.athletes
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()))
  WITH CHECK ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

DROP POLICY IF EXISTS athletes_coach_delete ON public.athletes;
CREATE POLICY athletes_coach_delete ON public.athletes
  FOR DELETE TO authenticated
  USING ((SELECT private.is_coach()) AND program_id = (SELECT private.current_program_id()));

-- Re-assert athlete_contacts RLS policies (idempotent)
DROP POLICY IF EXISTS athlete_contacts_select_self_or_coach ON public.athlete_contacts;
DROP POLICY IF EXISTS athlete_contacts_select_program ON public.athlete_contacts;
CREATE POLICY athlete_contacts_select_program ON public.athlete_contacts
  FOR SELECT TO authenticated
  USING (
    athlete_id = (SELECT private.current_athlete_id())
    OR (
      (SELECT private.is_coach())
      AND EXISTS (
        SELECT 1 FROM public.athletes a
        WHERE a.id = athlete_contacts.athlete_id
          AND a.program_id = (SELECT private.current_program_id())
      )
    )
  );

DROP POLICY IF EXISTS athlete_contacts_coach_insert ON public.athlete_contacts;
CREATE POLICY athlete_contacts_coach_insert ON public.athlete_contacts
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_coach())
    AND EXISTS (
      SELECT 1 FROM public.athletes a
      WHERE a.id = athlete_contacts.athlete_id
        AND a.program_id = (SELECT private.current_program_id())
    )
  );

DROP POLICY IF EXISTS athlete_contacts_update_self_or_coach ON public.athlete_contacts;
DROP POLICY IF EXISTS athlete_contacts_update_program ON public.athlete_contacts;
CREATE POLICY athlete_contacts_update_program ON public.athlete_contacts
  FOR UPDATE TO authenticated
  USING (
    athlete_id = (SELECT private.current_athlete_id())
    OR (
      (SELECT private.is_coach())
      AND EXISTS (
        SELECT 1 FROM public.athletes a
        WHERE a.id = athlete_contacts.athlete_id
          AND a.program_id = (SELECT private.current_program_id())
      )
    )
  )
  WITH CHECK (
    athlete_id = (SELECT private.current_athlete_id())
    OR (
      (SELECT private.is_coach())
      AND EXISTS (
        SELECT 1 FROM public.athletes a
        WHERE a.id = athlete_contacts.athlete_id
          AND a.program_id = (SELECT private.current_program_id())
      )
    )
  );

DROP POLICY IF EXISTS athlete_contacts_coach_delete ON public.athlete_contacts;
CREATE POLICY athlete_contacts_coach_delete ON public.athlete_contacts
  FOR DELETE TO authenticated
  USING (
    (SELECT private.is_coach())
    AND EXISTS (
      SELECT 1 FROM public.athletes a
      WHERE a.id = athlete_contacts.athlete_id
        AND a.program_id = (SELECT private.current_program_id())
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.athletes, public.athlete_contacts TO authenticated, service_role;

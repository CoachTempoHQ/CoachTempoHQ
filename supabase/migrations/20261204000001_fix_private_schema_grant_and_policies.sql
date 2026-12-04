-- Fix USAGE privilege on private schema for authenticated RLS helper calls,
-- split FOR ALL policies to avoid multiple permissive SELECT warnings,
-- and seed an initial active athlete invite code.

GRANT USAGE ON SCHEMA private TO authenticated;

-- vdot_table: split coach write into INSERT / UPDATE / DELETE (SELECT already open to authenticated)
DROP POLICY IF EXISTS vdot_table_coach_write ON public.vdot_table;
DROP POLICY IF EXISTS vdot_table_coach_insert ON public.vdot_table;
DROP POLICY IF EXISTS vdot_table_coach_update ON public.vdot_table;
DROP POLICY IF EXISTS vdot_table_coach_delete ON public.vdot_table;
CREATE POLICY vdot_table_coach_insert ON public.vdot_table
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY vdot_table_coach_update ON public.vdot_table
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY vdot_table_coach_delete ON public.vdot_table
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- routines: split coach write
DROP POLICY IF EXISTS routines_coach_write ON public.routines;
DROP POLICY IF EXISTS routines_coach_insert ON public.routines;
DROP POLICY IF EXISTS routines_coach_update ON public.routines;
DROP POLICY IF EXISTS routines_coach_delete ON public.routines;
CREATE POLICY routines_coach_insert ON public.routines
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY routines_coach_update ON public.routines
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY routines_coach_delete ON public.routines
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- workouts: split coach write
DROP POLICY IF EXISTS workouts_coach_write ON public.workouts;
DROP POLICY IF EXISTS workouts_coach_insert ON public.workouts;
DROP POLICY IF EXISTS workouts_coach_update ON public.workouts;
DROP POLICY IF EXISTS workouts_coach_delete ON public.workouts;
CREATE POLICY workouts_coach_insert ON public.workouts
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY workouts_coach_update ON public.workouts
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY workouts_coach_delete ON public.workouts
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- results: split coach write
DROP POLICY IF EXISTS results_coach_write ON public.results;
DROP POLICY IF EXISTS results_coach_insert ON public.results;
DROP POLICY IF EXISTS results_coach_update ON public.results;
DROP POLICY IF EXISTS results_coach_delete ON public.results;
CREATE POLICY results_coach_insert ON public.results
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY results_coach_update ON public.results
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY results_coach_delete ON public.results
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- events: split coach write
DROP POLICY IF EXISTS events_coach_write ON public.events;
DROP POLICY IF EXISTS events_coach_insert ON public.events;
DROP POLICY IF EXISTS events_coach_update ON public.events;
DROP POLICY IF EXISTS events_coach_delete ON public.events;
CREATE POLICY events_coach_insert ON public.events
  FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY events_coach_update ON public.events
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_coach()))
  WITH CHECK ((SELECT private.is_coach()));
CREATE POLICY events_coach_delete ON public.events
  FOR DELETE TO authenticated USING ((SELECT private.is_coach()));

-- Seed default team athlete invite code for unmatched/new roster members
INSERT INTO public.team_invite_codes (code, target_role, is_active)
VALUES ('IRISH-2027', 'athlete', true)
ON CONFLICT (code) DO NOTHING;

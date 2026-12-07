-- Multi-discipline support (Sprints, Hurdles, Mid-Distance, Distance) & Coach Discipline Scoping
-- Fully idempotent migration (safe to re-run).

-- 1. Tenant settings: enabled disciplines, enabled meet/race events, and customizable workout types
ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS enabled_disciplines jsonb,
  ADD COLUMN IF NOT EXISTS enabled_events jsonb,
  ADD COLUMN IF NOT EXISTS workout_types jsonb;

-- 2. Coaches: assigned disciplines + optional lock to assigned disciplines
ALTER TABLE public.coaches
  ADD COLUMN IF NOT EXISTS disciplines jsonb,
  ADD COLUMN IF NOT EXISTS discipline_locked boolean NOT NULL DEFAULT false;

-- 3. Athletes: multi-discipline tags for crossover athletes (e.g. 800m/1600m or 400m/300H)
ALTER TABLE public.athletes
  ADD COLUMN IF NOT EXISTS disciplines jsonb;

-- 4. Workouts: per-discipline day overrides (location, practice time, routines, coach notes, category)
ALTER TABLE public.workouts
  ADD COLUMN IF NOT EXISTS discipline_details jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 5. Results: allow NULL calculated_vdot for Sprint, Hurdle, and Fly-zone performances
ALTER TABLE public.results
  ALTER COLUMN calculated_vdot DROP NOT NULL;

DO $$
DECLARE
  v_con_name text;
BEGIN
  FOR v_con_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'results'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%calculated_vdot%'
  LOOP
    EXECUTE format('ALTER TABLE public.results DROP CONSTRAINT IF EXISTS %I', v_con_name);
  END LOOP;
END $$;

ALTER TABLE public.results
  ADD CONSTRAINT results_calculated_vdot_check
  CHECK (calculated_vdot IS NULL OR (calculated_vdot BETWEEN 30 AND 85));

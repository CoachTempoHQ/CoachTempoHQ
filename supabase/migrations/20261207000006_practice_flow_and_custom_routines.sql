-- Phase 2: Custom tenant routines & per-day Practice Flow chronological ordering
-- Idempotent migration safe to run multiple times in Supabase SQL Editor.

ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS custom_routines jsonb,
  ADD COLUMN IF NOT EXISTS hidden_routine_ids text[];

ALTER TABLE public.workouts
  ADD COLUMN IF NOT EXISTS practice_flow jsonb;

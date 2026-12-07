-- Phase 3: Sprint/Hurdle logged volume (total meters & >=90% high-intensity meters)
-- Idempotent migration safe to run multiple times in Supabase SQL Editor.

ALTER TABLE public.workout_logs
  ADD COLUMN IF NOT EXISTS actual_meters integer,
  ADD COLUMN IF NOT EXISTS high_intensity_meters integer;

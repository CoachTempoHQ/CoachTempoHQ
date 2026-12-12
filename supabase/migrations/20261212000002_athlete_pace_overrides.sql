-- Per-athlete coach pace category overrides (JSONB map of seconds-per-mile overrides + optional coach note).
-- NULL means the athlete uses pure VDOT table prescriptions across all zones.
ALTER TABLE public.athletes
  ADD COLUMN IF NOT EXISTS custom_pace_overrides jsonb DEFAULT NULL;

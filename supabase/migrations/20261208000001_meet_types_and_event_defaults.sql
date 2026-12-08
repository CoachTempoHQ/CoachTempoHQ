-- Meet types (Outdoor Track, Indoor Track, XC Meet) & customizable tenant defaults
-- Fully idempotent migration (safe to re-run).

ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS meet_event_defaults jsonb;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS meet_type text;

ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_meet_type_check;

ALTER TABLE public.events
  ADD CONSTRAINT events_meet_type_check
  CHECK (meet_type IS NULL OR meet_type IN ('outdoor_track', 'indoor_track', 'xc'));

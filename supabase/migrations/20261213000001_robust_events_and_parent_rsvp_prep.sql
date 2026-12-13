-- Robust Events, Meetings & Banquet Creator + Parent RSVP prep fields
-- Idempotent additive migration on public.events (preserves existing relay_rosters for compatibility).

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS event_category text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS start_time text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS end_time text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS include_parents boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rsvp_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS rsvp_deadline date,
  ADD COLUMN IF NOT EXISTS transport_policy text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS transport_details text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS timeline jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS additional_info jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'events_transport_policy_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_transport_policy_check
      CHECK (transport_policy IN ('none', 'team_bus', 'bus_optional', 'self_transport', 'carpool'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS events_program_season_date_idx
  ON public.events (program_id, season_id, event_date);

NOTIFY pgrst, 'reload schema';

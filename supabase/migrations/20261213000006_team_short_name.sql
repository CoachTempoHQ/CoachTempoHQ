-- Add optional abbreviated team name for compact headers and calendar subscription titles

ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS team_short_name text NOT NULL DEFAULT '';

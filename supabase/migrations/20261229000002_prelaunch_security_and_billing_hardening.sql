-- TempoHQ Pre-Launch Security, Webhook Idempotency & FK Index Hardening
-- Idempotent migration: safe to run repeatedly.

-- 1. Lock down calendar_feed_tokens (all client access goes through SECURITY DEFINER RPCs)
REVOKE ALL ON TABLE public.calendar_feed_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.calendar_feed_tokens TO service_role;

DROP POLICY IF EXISTS calendar_feed_tokens_select_own ON public.calendar_feed_tokens;
DROP POLICY IF EXISTS calendar_feed_tokens_update_own ON public.calendar_feed_tokens;
DROP POLICY IF EXISTS calendar_feed_tokens_service_only ON public.calendar_feed_tokens;
CREATE POLICY calendar_feed_tokens_service_only
  ON public.calendar_feed_tokens
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- 2. Lock down foundry_links server-only token hash table (all client access goes through foundry-bridge)
REVOKE ALL ON TABLE public.foundry_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.foundry_links TO service_role;

DROP POLICY IF EXISTS foundry_links_select_own ON public.foundry_links;
DROP POLICY IF EXISTS foundry_links_service_only ON public.foundry_links;
CREATE POLICY foundry_links_service_only
  ON public.foundry_links
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- 3. Stripe webhook event deduplication table (service_role only)
CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.stripe_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.stripe_webhook_events TO service_role;

DROP POLICY IF EXISTS stripe_webhook_events_service_only ON public.stripe_webhook_events;
CREATE POLICY stripe_webhook_events_service_only
  ON public.stripe_webhook_events
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- 4. Covering foreign-key indexes (prevents full table scans on cascades & delete-my-account)
CREATE INDEX IF NOT EXISTS idx_announcement_reads_user_id
  ON public.announcement_reads (user_id);

CREATE INDEX IF NOT EXISTS idx_announcements_created_by
  ON public.announcements (created_by);

CREATE INDEX IF NOT EXISTS idx_calendar_feed_tokens_athlete_id_full
  ON public.calendar_feed_tokens (athlete_id);

CREATE INDEX IF NOT EXISTS idx_calendar_feed_tokens_user_id_full
  ON public.calendar_feed_tokens (user_id);

CREATE INDEX IF NOT EXISTS idx_events_athlete_id
  ON public.events (athlete_id);

CREATE INDEX IF NOT EXISTS idx_foundry_links_athlete_id
  ON public.foundry_links (athlete_id);

CREATE INDEX IF NOT EXISTS idx_foundry_links_program_id
  ON public.foundry_links (program_id);

CREATE INDEX IF NOT EXISTS idx_foundry_links_user_id
  ON public.foundry_links (user_id);

CREATE INDEX IF NOT EXISTS idx_message_reads_program_id
  ON public.message_reads (program_id);

CREATE INDEX IF NOT EXISTS idx_message_threads_athlete_id
  ON public.message_threads (athlete_id);

CREATE INDEX IF NOT EXISTS idx_message_threads_created_by
  ON public.message_threads (created_by);

CREATE INDEX IF NOT EXISTS idx_messages_flag_resolved_by
  ON public.messages (flag_resolved_by);

CREATE INDEX IF NOT EXISTS idx_messages_flagged_by
  ON public.messages (flagged_by);

CREATE INDEX IF NOT EXISTS idx_messages_retracted_by
  ON public.messages (retracted_by);

CREATE INDEX IF NOT EXISTS idx_messages_sender_user_id
  ON public.messages (sender_user_id);

CREATE INDEX IF NOT EXISTS idx_parent_athlete_links_athlete_id
  ON public.parent_athlete_links (athlete_id);

CREATE INDEX IF NOT EXISTS idx_parent_athlete_links_invited_by_user_id
  ON public.parent_athlete_links (invited_by_user_id);

CREATE INDEX IF NOT EXISTS idx_plan_templates_created_by
  ON public.plan_templates (created_by);

CREATE INDEX IF NOT EXISTS idx_roster_join_requests_linked_athlete_id
  ON public.roster_join_requests (linked_athlete_id);

CREATE INDEX IF NOT EXISTS idx_roster_join_requests_reviewed_by
  ON public.roster_join_requests (reviewed_by);

CREATE INDEX IF NOT EXISTS idx_roster_join_requests_user_id
  ON public.roster_join_requests (user_id);

CREATE INDEX IF NOT EXISTS idx_team_invite_codes_created_by
  ON public.team_invite_codes (created_by);

CREATE INDEX IF NOT EXISTS idx_team_invite_codes_season_id
  ON public.team_invite_codes (season_id);

CREATE INDEX IF NOT EXISTS idx_team_invite_codes_target_athlete_id
  ON public.team_invite_codes (target_athlete_id);

CREATE INDEX IF NOT EXISTS idx_workout_logs_injury_acknowledged_by
  ON public.workout_logs (injury_acknowledged_by);

CREATE INDEX IF NOT EXISTS idx_workout_logs_workout_id
  ON public.workout_logs (workout_id);

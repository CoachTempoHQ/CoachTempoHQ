-- TempoHQ v1.44.0: Rolling 4-Day Garmin Auto-Sync, .FIT Activity Importer & Security Hardening

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

ALTER TABLE public.garmin_connections
  ADD COLUMN IF NOT EXISTS auto_sync boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Indiana/Indianapolis',
  ADD COLUMN IF NOT EXISTS sync_training_group text;

ALTER TABLE public.garmin_pushed_workouts
  ADD COLUMN IF NOT EXISTS garmin_synced_hash text;

ALTER TABLE public.garmin_activities
  ADD COLUMN IF NOT EXISTS laps_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cadence_spm integer,
  ADD COLUMN IF NOT EXISTS calories integer,
  ADD COLUMN IF NOT EXISTS fit_decoded boolean NOT NULL DEFAULT false;

-- Lock down server-only OAuth token tables (all access goes through Edge Functions via service_role)
REVOKE ALL ON TABLE public.garmin_connections FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.garmin_oauth_states FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.garmin_connections TO service_role;
GRANT ALL ON TABLE public.garmin_oauth_states TO service_role;

DROP POLICY IF EXISTS "garmin_connections_select_own" ON public.garmin_connections;
DROP POLICY IF EXISTS "garmin_connections_insert_own" ON public.garmin_connections;
DROP POLICY IF EXISTS "garmin_connections_update_own" ON public.garmin_connections;
DROP POLICY IF EXISTS "garmin_connections_delete_own" ON public.garmin_connections;
DROP POLICY IF EXISTS "garmin_connections_service_only" ON public.garmin_connections;
CREATE POLICY "garmin_connections_service_only"
  ON public.garmin_connections
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "garmin_oauth_states_select_own" ON public.garmin_oauth_states;
DROP POLICY IF EXISTS "garmin_oauth_states_insert_own" ON public.garmin_oauth_states;
DROP POLICY IF EXISTS "garmin_oauth_states_delete_own" ON public.garmin_oauth_states;
DROP POLICY IF EXISTS "garmin_oauth_states_service_only" ON public.garmin_oauth_states;
CREATE POLICY "garmin_oauth_states_service_only"
  ON public.garmin_oauth_states
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- Internal cron shared secret (service_role SELECT only)
CREATE TABLE IF NOT EXISTS public.garmin_internal_cron_secrets (
  id text PRIMARY KEY DEFAULT 'default',
  secret text NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex'),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.garmin_internal_cron_secrets (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON TABLE public.garmin_internal_cron_secrets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.garmin_internal_cron_secrets TO service_role;

ALTER TABLE public.garmin_internal_cron_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "garmin_internal_cron_secrets_service_only" ON public.garmin_internal_cron_secrets;
CREATE POLICY "garmin_internal_cron_secrets_service_only"
  ON public.garmin_internal_cron_secrets
  FOR SELECT TO service_role
  USING (true);

-- Nightly rolling 4-day sync at 09:00 UTC (4:00 AM EST)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'tempohq-garmin-rolling-sync') THEN
    PERFORM cron.unschedule('tempohq-garmin-rolling-sync');
  END IF;
END $$;

SELECT cron.schedule(
  'tempohq-garmin-rolling-sync',
  '0 9 * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://cbfqwcibvmwisnnnctyb.supabase.co/functions/v1/garmin-bridge',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-garmin-cron-secret', (SELECT secret FROM public.garmin_internal_cron_secrets WHERE id = 'default')
    ),
    body := '{"action":"cron_sync_all","days":4}'::jsonb
  );
  $cron$
);

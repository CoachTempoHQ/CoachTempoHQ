-- TempoHQ <-> Foundry Lift Interoperability
-- Adds team_settings.show_foundry_link toggle and foundry_links token/handoff registry.

ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS show_foundry_link boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.foundry_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  program_id text NOT NULL REFERENCES public.team_settings(program_id) ON DELETE CASCADE,
  athlete_id text REFERENCES public.athletes(id) ON DELETE SET NULL,
  sync_token_hash text,
  pending_handoff_hash text,
  pending_handoff_expires_at timestamptz,
  foundry_user_id text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked')),
  connected_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_foundry_links_updated_at ON public.foundry_links;
CREATE TRIGGER trg_foundry_links_updated_at
  BEFORE UPDATE ON public.foundry_links
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE UNIQUE INDEX IF NOT EXISTS foundry_links_user_program_active_uniq
  ON public.foundry_links (user_id, program_id)
  WHERE status <> 'revoked';

CREATE UNIQUE INDEX IF NOT EXISTS foundry_links_sync_token_hash_uniq
  ON public.foundry_links (sync_token_hash)
  WHERE sync_token_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS foundry_links_pending_handoff_hash_uniq
  ON public.foundry_links (pending_handoff_hash)
  WHERE pending_handoff_hash IS NOT NULL;

REVOKE ALL ON TABLE public.foundry_links FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.foundry_links TO authenticated;

ALTER TABLE public.foundry_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS foundry_links_select_own ON public.foundry_links;
CREATE POLICY foundry_links_select_own ON public.foundry_links
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_URL,
} from './supabaseConfig';

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

/**
 * Signs out of Supabase Auth and falls back to local scope if remote revocation
 * fails (e.g., offline or expired/revoked refresh token) so local state always clears.
 */
export async function signOutSupabaseSession(
  sb: Pick<SupabaseClient, 'auth'> | null
): Promise<void> {
  if (!sb) return;
  try {
    const { error } = await sb.auth.signOut();
    if (error) {
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    }
  } catch {
    await sb.auth.signOut({ scope: 'local' }).catch(() => {});
  }
}

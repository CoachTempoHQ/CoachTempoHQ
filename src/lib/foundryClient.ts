import { getSupabaseClient } from './supabase';

export interface FoundryLinkStatus {
  configured: boolean;
  connected: boolean;
  status: 'none' | 'pending' | 'active';
  connectedAt: string | null;
  lastSyncedAt: string | null;
}

export const DEFAULT_FOUNDRY_STATUS: FoundryLinkStatus = {
  configured: false,
  connected: false,
  status: 'none',
  connectedAt: null,
  lastSyncedAt: null,
};

async function invokeFoundryBridge<T>(body: Record<string, unknown>): Promise<T> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data: sessionData } = await sb.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Sign in to your TempoHQ account first to connect Foundry.');
  }

  const { data, error } = await sb.functions.invoke('foundry-bridge', {
    body,
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (error) {
    throw new Error(error.message || 'Foundry bridge request failed');
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}

export async function fetchFoundryLinkStatus(): Promise<FoundryLinkStatus> {
  try {
    const res = await invokeFoundryBridge<Partial<FoundryLinkStatus>>({
      action: 'get_status',
    });
    return {
      configured: Boolean(res.configured),
      connected: Boolean(res.connected),
      status:
        res.status === 'active' || res.status === 'pending' ? res.status : 'none',
      connectedAt: res.connectedAt ? String(res.connectedAt) : null,
      lastSyncedAt: res.lastSyncedAt ? String(res.lastSyncedAt) : null,
    };
  } catch {
    return { ...DEFAULT_FOUNDRY_STATUS };
  }
}

export async function mintFoundryConnectUrl(): Promise<{
  connectUrl: string;
  expiresAt: string;
}> {
  return invokeFoundryBridge<{ connectUrl: string; expiresAt: string }>({
    action: 'mint_connect_token',
  });
}

export async function disconnectFoundryLink(): Promise<FoundryLinkStatus> {
  const res = await invokeFoundryBridge<Partial<FoundryLinkStatus>>({
    action: 'disconnect',
  });
  return {
    configured: true,
    connected: Boolean(res.connected),
    status: 'none',
    connectedAt: null,
    lastSyncedAt: null,
  };
}

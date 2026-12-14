import { buildCalendarSubscribeUrls } from '../engine/calendarFeed';
import { getSupabaseClient } from './supabase';
import { SUPABASE_URL } from './supabaseConfig';

export type CalendarFeedScope = 'athlete' | 'group' | 'coach';

export interface CalendarFeedLink {
  id: string;
  token: string;
  scope: CalendarFeedScope;
  athleteId: string | null;
  trainingGroup: string | null;
  httpsUrl: string;
  webcalUrl: string;
  googleCalendarUrl: string;
  createdAt: string;
  lastAccessedAt: string | null;
}

export function buildFeedUrlsForToken(
  token: string,
  only: 'all' | 'events' = 'all',
  fileSlug?: string
): {
  httpsUrl: string;
  webcalUrl: string;
  googleCalendarUrl: string;
} {
  const base = SUPABASE_URL.replace(/\/+$/, '');
  const query = new URLSearchParams({ token });
  if (only === 'events') {
    query.set('only', 'events');
  }
  const safeSlug = (fileSlug ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  const pathSuffix = safeSlug ? `/${safeSlug}.ics` : '';
  const httpsUrl = `${base}/functions/v1/calendar-feed${pathSuffix}?${query.toString()}`;
  return buildCalendarSubscribeUrls(httpsUrl);
}

export async function getOrCreateCalendarFeedLink(params: {
  scope: CalendarFeedScope;
  athleteId?: string | null;
  trainingGroup?: string | null;
  only?: 'all' | 'events';
  rotate?: boolean;
}): Promise<CalendarFeedLink> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');
  if (!SUPABASE_URL) throw new Error('Supabase URL is missing');

  const { data, error } = await sb.rpc('get_or_create_calendar_feed_token', {
    p_scope: params.scope,
    p_athlete_id: params.athleteId ?? null,
    p_training_group: params.trainingGroup ?? null,
    p_rotate: Boolean(params.rotate),
  });

  if (error) throw error;
  const rec = (data ?? {}) as Record<string, unknown>;
  const token = String(rec.token ?? '');
  if (!token) throw new Error('Unable to issue calendar subscription token');

  const urls = buildFeedUrlsForToken(token, params.only ?? 'all');
  return {
    id: String(rec.id ?? ''),
    token,
    scope: (rec.scope as CalendarFeedScope) ?? params.scope,
    athleteId: rec.athleteId ? String(rec.athleteId) : null,
    trainingGroup: rec.trainingGroup ? String(rec.trainingGroup) : null,
    ...urls,
    createdAt: String(rec.createdAt ?? ''),
    lastAccessedAt: rec.lastAccessedAt ? String(rec.lastAccessedAt) : null,
  };
}

export async function revokeCalendarFeedTokenInCloud(tokenId: string): Promise<boolean> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('revoke_calendar_feed_token', {
    p_token_id: tokenId,
  });
  if (error) throw error;
  return Boolean(data);
}

import type { ParentAthleteLink, ParentInviteSummary, TeamEvent } from '../types/domain';
import { getSupabaseClient } from './supabase';

export function canParentRsvpForEvent(
  event: Pick<TeamEvent, 'includeParents' | 'rsvpEnabled'> | null | undefined
): boolean {
  if (!event) return false;
  return Boolean(event.includeParents) && event.rsvpEnabled !== false;
}

export async function createParentInviteCodeInCloud(
  athleteId?: string
): Promise<ParentInviteSummary> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('create_parent_invite_code', {
    p_athlete_id: athleteId ?? null,
  });
  if (error) throw error;
  const rec = (data ?? {}) as Record<string, unknown>;
  return {
    code: String(rec.code ?? ''),
    athleteId: String(rec.athleteId ?? athleteId ?? ''),
    athleteName: rec.athleteName ? String(rec.athleteName) : undefined,
    expiresAt: rec.expiresAt ? String(rec.expiresAt) : null,
  };
}

export async function linkAdditionalChildInCloud(
  inviteCode: string
): Promise<{ linkId: string; athleteId: string; athleteName: string }> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('link_additional_child_by_code', {
    p_invite_code: inviteCode.trim().toUpperCase(),
  });
  if (error) throw error;
  const rec = (data ?? {}) as Record<string, unknown>;
  return {
    linkId: String(rec.linkId ?? ''),
    athleteId: String(rec.athleteId ?? ''),
    athleteName: String(rec.athleteName ?? 'Student-Athlete'),
  };
}

export async function listParentLinksInCloud(): Promise<{
  links: ParentAthleteLink[];
  invites: ParentInviteSummary[];
}> {
  const sb = getSupabaseClient();
  if (!sb) return { links: [], invites: [] };

  const { data, error } = await sb.rpc('list_my_parent_links');
  if (error) throw error;
  const rec = (data ?? {}) as { links?: unknown[]; invites?: unknown[] };
  const links: ParentAthleteLink[] = Array.isArray(rec.links)
    ? rec.links.map((item) => {
        const r = item as Record<string, unknown>;
        return {
          id: String(r.id ?? ''),
          programId: String(r.programId ?? ''),
          parentUserId: String(r.parentUserId ?? ''),
          ...(r.parentName ? { parentName: String(r.parentName) } : {}),
          ...(r.parentEmail ? { parentEmail: String(r.parentEmail) } : {}),
          athleteId: String(r.athleteId ?? ''),
          ...(r.athleteName ? { athleteName: String(r.athleteName) } : {}),
          ...(r.trainingGroup ? { trainingGroup: String(r.trainingGroup) } : {}),
          ...(r.gradYear != null ? { gradYear: Number(r.gradYear) } : { gradYear: null }),
          relationship: String(r.relationship ?? 'Parent / Guardian'),
          createdAt: String(r.createdAt ?? ''),
        };
      })
    : [];

  const invites: ParentInviteSummary[] = Array.isArray(rec.invites)
    ? rec.invites.map((item) => {
        const r = item as Record<string, unknown>;
        return {
          code: String(r.code ?? ''),
          athleteId: String(r.athleteId ?? ''),
          ...(r.athleteName ? { athleteName: String(r.athleteName) } : {}),
          expiresAt: r.expiresAt ? String(r.expiresAt) : null,
        };
      })
    : [];

  return { links, invites };
}

export async function revokeParentLinkInCloud(linkId: string): Promise<boolean> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');

  const { data, error } = await sb.rpc('revoke_parent_link', { p_link_id: linkId });
  if (error) throw error;
  return Boolean(data);
}

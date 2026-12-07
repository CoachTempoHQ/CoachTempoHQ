export const PLATFORM_NAME = 'TempoHQ';
export const PLATFORM_TAGLINE = 'Distance Running Coaching Platform';
export const PLATFORM_DESCRIPTION =
  'Distance running coaching platform for high school teams and private coaches — training schedules, VDOT paces, and workout logs.';
export const PLATFORM_BRAND_PRIMARY = '#0B1D3A';
export const PLATFORM_BRAND_ACCENT = '#C8A951';

export function formatPlatformDocumentTitle(
  teamName?: string | null,
  teamSubtitle?: string | null
): string {
  const cleanTeam = (teamName ?? '').trim();
  const cleanSubtitle = (teamSubtitle ?? '').trim();
  if (!cleanTeam) {
    return `${PLATFORM_NAME} — ${PLATFORM_TAGLINE}`;
  }
  return cleanSubtitle
    ? `${cleanTeam} — ${cleanSubtitle} | ${PLATFORM_NAME}`
    : `${cleanTeam} | ${PLATFORM_NAME}`;
}

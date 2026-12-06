import { Award, Compass, Flame, Shield, Star, Trophy, Zap } from 'lucide-react';
import type { TeamLogoIconId, TeamSettings } from '../types/domain';
import { hexToRgba } from '../lib/teamSettings';

interface TeamLogoProps {
  settings: Pick<
    TeamSettings,
    'teamName' | 'accentColor' | 'logoType' | 'logoIcon' | 'logoDataUrl'
  >;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<TeamLogoProps['size']>, { box: string; icon: string }> = {
  sm: { box: 'h-9 w-9 rounded-xl', icon: 'w-5 h-5' },
  md: { box: 'h-11 w-11 rounded-xl', icon: 'w-6 h-6' },
  lg: { box: 'h-14 w-14 rounded-2xl', icon: 'w-7 h-7' },
};

export function renderTeamLogoGlyph(iconId: TeamLogoIconId, className: string) {
  switch (iconId) {
    case 'Flame':
      return <Flame className={className} />;
    case 'Shield':
      return <Shield className={className} />;
    case 'Trophy':
      return <Trophy className={className} />;
    case 'Zap':
      return <Zap className={className} />;
    case 'Compass':
      return <Compass className={className} />;
    case 'Star':
      return <Star className={className} />;
    case 'Award':
    default:
      return <Award className={className} />;
  }
}

export function TeamLogo({ settings, size = 'sm' }: TeamLogoProps) {
  const { box, icon } = SIZE_CLASSES[size];
  const accent = settings.accentColor || '#C8A951';

  return (
    <div
      className={`${box} border flex items-center justify-center shrink-0 overflow-hidden`}
      style={{
        backgroundColor: hexToRgba(accent, 0.2),
        borderColor: accent,
      }}
    >
      {settings.logoType === 'image' && settings.logoDataUrl ? (
        <img
          src={settings.logoDataUrl}
          alt={`${settings.teamName} logo`}
          className="h-full w-full object-cover"
        />
      ) : (
        <span style={{ color: accent }}>
          {renderTeamLogoGlyph(settings.logoIcon, icon)}
        </span>
      )}
    </div>
  );
}

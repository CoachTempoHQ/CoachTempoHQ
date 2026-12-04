interface RunnerBodyMapSvgProps {
  mode: 'picker' | 'heatmap';
  selectedParts?: string[];
  countsByPart?: Record<string, number>;
  onTogglePart?: (part: string) => void;
  compact?: boolean;
}

export function RunnerBodyMapSvg({
  mode,
  selectedParts = [],
  countsByPart = {},
  onTogglePart,
  compact = false,
}: RunnerBodyMapSvgProps) {
  const getZoneStyle = (part: string) => {
    const isSelected = selectedParts.some((p) => p.toLowerCase() === part.toLowerCase());
    const count =
      Object.entries(countsByPart).find(([k]) => k.toLowerCase() === part.toLowerCase())?.[1] ?? 0;

    if (mode === 'picker') {
      return {
        fill: isSelected ? '#dc2626' : '#94a3b8',
        fillOpacity: isSelected ? 0.88 : 0.28,
        stroke: isSelected ? '#0B1D3A' : 'var(--border-subtle)',
        strokeWidth: isSelected ? 1.8 : 1.0,
      };
    }

    // heatmap mode
    let fill = '#94a3b8';
    let fillOpacity = 0.24;
    if (count >= 2) {
      fill = '#dc2626';
      fillOpacity = 0.9;
    } else if (count === 1) {
      fill = '#d97706';
      fillOpacity = 0.85;
    }

    return {
      fill,
      fillOpacity,
      stroke: isSelected ? '#0B1D3A' : 'var(--border-subtle)',
      strokeWidth: isSelected ? 2.2 : 1.0,
    };
  };

  const zoneProps = (part: string) => {
    const st = getZoneStyle(part);
    return {
      ...st,
      className: onTogglePart ? 'cursor-pointer transition-opacity hover:opacity-100' : '',
      onClick: () => onTogglePart?.(part),
    };
  };

  const labelFor = (part: string) => {
    if (mode === 'heatmap') {
      const c =
        Object.entries(countsByPart).find(([k]) => k.toLowerCase() === part.toLowerCase())?.[1] ??
        0;
      return `${part}: ${c} report${c === 1 ? '' : 's'}`;
    }
    return `Toggle ${part}`;
  };

  return (
    <div className="space-y-2">
      <svg
        viewBox="0 0 360 280"
        role="img"
        aria-label="Runner anatomical soreness body map"
        className={`w-full mx-auto select-none ${compact ? 'max-w-[290px]' : 'max-w-[360px]'}`}
      >
        {/* Headings */}
        <text
          x="90"
          y="16"
          textAnchor="middle"
          className="fill-[var(--text-muted)] text-[10px] font-bold uppercase tracking-wider"
        >
          Front
        </text>
        <text
          x="270"
          y="16"
          textAnchor="middle"
          className="fill-[var(--text-muted)] text-[10px] font-bold uppercase tracking-wider"
        >
          Back
        </text>

        {/* FRONT LOWER-BODY + PELVIS SILHOUETTE BASE (centered x=90) */}
        <g opacity="0.22" fill="var(--text-muted)">
          <path d="M58,28 L122,28 L128,74 L120,145 L112,248 L120,264 L100,266 L96,245 L92,102 L88,102 L84,245 L80,266 L60,264 L68,248 L60,145 L52,74 Z" />
        </g>

        {/* FRONT INTERACTIVE ZONES */}
        {/* Hip Flexor (Left & Right bilateral mirrored highlight) */}
        <g {...zoneProps('Hip Flexor')}>
          <title>{labelFor('Hip Flexor')}</title>
          <path d="M58,34 Q70,32 76,48 L62,56 Q56,45 58,34 Z" />
          <path d="M122,34 Q110,32 104,48 L118,56 Q124,45 122,34 Z" />
        </g>

        {/* Hip/Groin */}
        <g {...zoneProps('Hip/Groin')}>
          <title>{labelFor('Hip/Groin')}</title>
          <path d="M77,48 L103,48 L95,78 L85,78 Z" />
        </g>

        {/* IT Band (outer lateral thigh) */}
        <g {...zoneProps('IT Band')}>
          <title>{labelFor('IT Band')}</title>
          <rect x="53" y="60" width="8" height="68" rx="4" />
          <rect x="119" y="60" width="8" height="68" rx="4" />
        </g>

        {/* Quad */}
        <g {...zoneProps('Quad')}>
          <title>{labelFor('Quad')}</title>
          <path d="M63,60 Q75,58 84,68 L83,128 Q72,130 63,124 Z" />
          <path d="M117,60 Q105,58 96,68 L97,128 Q108,130 117,124 Z" />
        </g>

        {/* Knee */}
        <g {...zoneProps('Knee')}>
          <title>{labelFor('Knee')}</title>
          <ellipse cx="73" cy="144" rx="10" ry="11" />
          <ellipse cx="107" cy="144" rx="10" ry="11" />
        </g>

        {/* Shin */}
        <g {...zoneProps('Shin')}>
          <title>{labelFor('Shin')}</title>
          <path d="M65,160 Q73,157 81,160 L79,224 Q73,226 67,224 Z" />
          <path d="M99,160 Q107,157 115,160 L113,224 Q107,226 101,224 Z" />
        </g>

        {/* Ankle (Front) */}
        <g {...zoneProps('Ankle')}>
          <title>{labelFor('Ankle')}</title>
          <ellipse cx="73" cy="237" rx="8" ry="8" />
          <ellipse cx="107" cy="237" rx="8" ry="8" />
        </g>

        {/* Foot/Plantar (Front) */}
        <g {...zoneProps('Foot/Plantar')}>
          <title>{labelFor('Foot/Plantar')}</title>
          <path d="M64,248 L80,248 L82,268 L58,266 Z" />
          <path d="M100,248 L116,248 L122,266 L98,268 Z" />
        </g>

        {/* BACK LOWER-BODY SILHOUETTE BASE (centered x=270) */}
        <g opacity="0.22" fill="var(--text-muted)">
          <path d="M238,28 L302,28 L308,74 L300,145 L292,248 L298,264 L278,266 L275,245 L272,102 L268,102 L265,245 L262,266 L242,264 L248,248 L240,145 L232,74 Z" />
        </g>

        {/* BACK INTERACTIVE ZONES */}
        {/* Hamstring */}
        <g {...zoneProps('Hamstring')}>
          <title>{labelFor('Hamstring')}</title>
          <path d="M242,64 Q254,60 264,66 L263,130 Q252,132 243,126 Z" />
          <path d="M298,64 Q286,60 276,66 L277,130 Q288,132 297,126 Z" />
        </g>

        {/* Posterior IT Band */}
        <g {...zoneProps('IT Band')}>
          <title>{labelFor('IT Band')}</title>
          <rect x="233" y="64" width="7" height="62" rx="3.5" />
          <rect x="300" y="64" width="7" height="62" rx="3.5" />
        </g>

        {/* Calf */}
        <g {...zoneProps('Calf')}>
          <title>{labelFor('Calf')}</title>
          <path d="M242,154 Q253,148 263,156 L260,206 Q252,210 245,204 Z" />
          <path d="M277,156 Q287,148 298,154 L295,204 Q288,210 280,206 Z" />
        </g>

        {/* Achilles */}
        <g {...zoneProps('Achilles')}>
          <title>{labelFor('Achilles')}</title>
          <rect x="249" y="210" width="8" height="24" rx="4" />
          <rect x="283" y="210" width="8" height="24" rx="4" />
        </g>

        {/* Ankle (Back) */}
        <g {...zoneProps('Ankle')}>
          <title>{labelFor('Ankle')}</title>
          <ellipse cx="253" cy="240" rx="8" ry="7" />
          <ellipse cx="287" cy="240" rx="8" ry="7" />
        </g>

        {/* Foot/Plantar (Heel/Arch) */}
        <g {...zoneProps('Foot/Plantar')}>
          <title>{labelFor('Foot/Plantar')}</title>
          <path d="M243,250 L262,250 L262,267 L241,267 Z" />
          <path d="M278,250 L297,250 L299,267 L278,267 Z" />
        </g>
      </svg>

      {mode === 'heatmap' && (
        <div className="flex items-center justify-center gap-4 text-[11px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#94a3b8]/40 inline-block" />0 flags
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#d97706] inline-block" />1 athlete
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#dc2626] inline-block" />
            2+ athletes
          </span>
        </div>
      )}
    </div>
  );
}

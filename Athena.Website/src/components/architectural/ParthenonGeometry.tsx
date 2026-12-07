import React from 'react';

export const FriezeDivider: React.FC<{ label?: string }> = ({ label }) => {
  return (
    <div
      aria-hidden={!label}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.85rem',
        width: '100%',
        maxWidth: 'var(--container-max)',
        marginInline: 'auto',
        paddingInline: 'var(--space-6)',
      }}
    >
      <span
        style={{
          flex: 1,
          height: 1,
          background:
            'linear-gradient(90deg, transparent, var(--border-gold) 45%, var(--border-strong))',
        }}
      />
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.45rem',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.68rem',
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          color: 'var(--accent-gold)',
          whiteSpace: 'nowrap',
        }}
      >
        <svg width="26" height="10" viewBox="0 0 26 10" fill="none" aria-hidden="true">
          <path d="M1 9V1M4 9V1M7 9V1" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <polygon points="13,1 17,5 13,9 9,5" stroke="#22C55E" strokeWidth="1.1" fill="none" />
          <path d="M19 9V1M22 9V1M25 9V1" stroke="currentColor" strokeWidth="1" opacity="0.7" />
        </svg>
        {label}
      </span>
      <span
        style={{
          flex: 1,
          height: 1,
          background:
            'linear-gradient(90deg, var(--border-strong), var(--border-gold) 55%, transparent)',
        }}
      />
    </div>
  );
};

/**
 * Sovereign Golden & Emerald Eagle + Parthenon background artwork for the Home Hero.
 * Sculpted geometric plumage, outstretched wings, heraldic eagle crest, and subtle Doric frame
 * engineered in Black, Yellowish, Golden, and Green tones with high text contrast.
 */
export const AthenaEagleHeroBackdrop: React.FC = () => {
  const columns = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="hero-eagle-backdrop" aria-hidden="true">
      <svg
        viewBox="0 0 1440 680"
        preserveAspectRatio="xMidYMin slice"
        className="hero-eagle-svg"
      >
        <defs>
          <radialGradient id="eagle-aura" cx="50%" cy="32%" r="48%">
            <stop offset="0%" stopColor="#F2C94C" stopOpacity="0.22" />
            <stop offset="45%" stopColor="#22C55E" stopOpacity="0.11" />
            <stop offset="100%" stopColor="#050606" stopOpacity="0" />
          </radialGradient>

          <linearGradient id="eagle-wing-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F2C94C" stopOpacity="0.78" />
            <stop offset="52%" stopColor="#D6AD62" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#22C55E" stopOpacity="0.22" />
          </linearGradient>

          <linearGradient id="eagle-wing-fill" x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#D6AD62" stopOpacity="0.16" />
            <stop offset="55%" stopColor="#22C55E" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#050606" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="parthenon-gold-green" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F2C94C" stopOpacity="0.32" />
            <stop offset="60%" stopColor="#22C55E" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#050606" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Atmospheric aura behind Eagle */}
        <rect width="1440" height="680" fill="url(#eagle-aura)" />

        {/* Subtle classical Parthenon octastyle pediment framing behind eagle */}
        <g opacity="0.34">
          <polygon
            points="210,132 720,26 1230,132"
            fill="none"
            stroke="url(#parthenon-gold-green)"
            strokeWidth="1.15"
          />
          <line x1="210" y1="132" x2="1230" y2="132" stroke="#D6AD62" strokeOpacity="0.3" strokeWidth="1" />
          {columns.map((idx) => {
            const x = 250 + idx * 134;
            return (
              <line
                key={idx}
                x1={x}
                y1="142"
                x2={x}
                y2="520"
                stroke="url(#parthenon-gold-green)"
                strokeWidth="0.85"
                strokeDasharray="4 7"
              />
            );
          })}
        </g>

        {/* Sacred Geometric Concentric Arcs framing Eagle */}
        <circle cx="720" cy="235" r="215" fill="none" stroke="#D6AD62" strokeOpacity="0.16" strokeWidth="1" />
        <circle
          cx="720"
          cy="235"
          r="275"
          fill="none"
          stroke="#22C55E"
          strokeOpacity="0.15"
          strokeWidth="1"
          strokeDasharray="6 8"
        />

        {/* Outstretched Left Wing — Layered Eagle Primary Feathers */}
        <g>
          <path
            d="M684,224 C612,188 492,118 286,74 C214,58 148,56 98,66 C158,92 212,112 268,128 C206,120 156,118 112,126 C188,154 258,172 326,184 C254,182 198,184 152,196 C234,218 308,230 378,236 C318,242 264,250 218,266 C306,278 384,280 452,276 C402,290 356,304 316,322 C412,326 498,314 576,288 C624,272 660,250 684,224 Z"
            fill="url(#eagle-wing-fill)"
            stroke="url(#eagle-wing-gold)"
            strokeWidth="1.5"
          />
          {/* Inner Golden & Emerald Secondary Wing Ridges Left */}
          <path
            d="M666,232 C588,200 472,144 302,108 M658,242 C576,220 456,186 286,162 M650,254 C568,244 452,228 296,222 M642,266 C560,268 462,268 338,278"
            fill="none"
            stroke="#F2C94C"
            strokeOpacity="0.44"
            strokeWidth="1.1"
          />
          <path
            d="M620,236 C518,210 388,162 212,112 M598,256 C494,242 368,220 220,192"
            fill="none"
            stroke="#22C55E"
            strokeOpacity="0.38"
            strokeWidth="1"
          />
        </g>

        {/* Outstretched Right Wing — Mirrored Eagle Primary Feathers */}
        <g>
          <path
            d="M756,224 C828,188 948,118 1154,74 C1226,58 1292,56 1342,66 C1282,92 1228,112 1172,128 C1234,120 1284,118 1328,126 C1252,154 1182,172 1114,184 C1186,182 1242,184 1288,196 C1206,218 1132,230 1062,236 C1122,242 1176,250 1222,266 C1134,278 1056,280 988,276 C1038,290 1084,304 1124,322 C1028,326 942,314 864,288 C816,272 780,250 756,224 Z"
            fill="url(#eagle-wing-fill)"
            stroke="url(#eagle-wing-gold)"
            strokeWidth="1.5"
          />
          {/* Inner Golden & Emerald Secondary Wing Ridges Right */}
          <path
            d="M774,232 C852,200 968,144 1138,108 M782,242 C864,220 984,186 1154,162 M790,254 C872,244 988,228 1144,222 M798,266 C880,268 978,268 1102,278"
            fill="none"
            stroke="#F2C94C"
            strokeOpacity="0.44"
            strokeWidth="1.1"
          />
          <path
            d="M820,236 C922,210 1052,162 1228,112 M842,256 C946,242 1072,220 1220,192"
            fill="none"
            stroke="#22C55E"
            strokeOpacity="0.38"
            strokeWidth="1"
          />
        </g>

        {/* Central Heraldic Eagle Crest, Crowned Head, Chest Shield & Spread Tail */}
        <g>
          {/* Eagle Head Silhouette & Hooked Beak facing left in classical heroic profile */}
          <path
            d="M720,116 C738,116 752,126 756,144 C760,162 752,184 748,202 C760,214 764,230 756,248 L720,264 L684,248 C676,230 680,214 692,202 C688,186 686,168 692,152 C682,154 670,158 662,168 C662,150 676,136 694,132 C700,122 708,116 720,116 Z"
            fill="url(#eagle-wing-fill)"
            stroke="#F2C94C"
            strokeOpacity="0.72"
            strokeWidth="1.6"
          />
          {/* Heroic Crown Plume & Eye accent */}
          <path
            d="M708,118 L720,96 L732,118 M702,146 L712,142 L706,152"
            fill="none"
            stroke="#4ADE80"
            strokeOpacity="0.72"
            strokeWidth="1.4"
          />
          {/* Geometric Chest Shield */}
          <polygon
            points="720,194 758,224 744,322 720,356 696,322 682,224"
            fill="rgba(5, 6, 6, 0.56)"
            stroke="#D6AD62"
            strokeOpacity="0.72"
            strokeWidth="1.5"
          />
          <polygon
            points="720,210 744,232 735,310 720,336 705,310 696,232"
            fill="none"
            stroke="#22C55E"
            strokeOpacity="0.52"
            strokeWidth="1.15"
          />
          {/* Eagle Talons & Spread Tail Feathers */}
          <path
            d="M694,326 L668,412 L690,404 L702,438 L720,418 L738,438 L750,404 L772,412 L746,326"
            fill="url(#eagle-wing-fill)"
            stroke="url(#eagle-wing-gold)"
            strokeWidth="1.4"
          />
          <line x1="720" y1="336" x2="720" y2="442" stroke="#F2C94C" strokeOpacity="0.55" strokeWidth="1.2" />
        </g>

        {/* Bottom Horizon Foundation Line */}
        <line x1="120" y1="538" x2="1320" y2="538" stroke="#D6AD62" strokeOpacity="0.22" strokeWidth="1" />
        <line x1="180" y1="548" x2="1260" y2="548" stroke="#22C55E" strokeOpacity="0.16" strokeWidth="1" />
      </svg>
    </div>
  );
};

/**
 * Legacy alias retained if referenced elsewhere; renders Parthenon portico lines in gold/green.
 */
export const ParthenonElevationBackdrop: React.FC = AthenaEagleHeroBackdrop;

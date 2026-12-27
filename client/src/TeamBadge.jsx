// Deterministic original geometric SVG crests for simulated teams.
const PALETTES = [
  { bg: '#16855B', accent: '#B4F34A', dark: '#0B2E20' },
  { bg: '#1E5F74', accent: '#6CE5E8', dark: '#0E2D38' },
  { bg: '#8C3B2B', accent: '#FFBE7B', dark: '#3D1710' },
  { bg: '#4E3B7A', accent: '#C6B3FF', dark: '#211836' },
  { bg: '#7A5E1B', accent: '#FFE066', dark: '#332609' },
  { bg: '#1E4F6E', accent: '#9BE7FF', dark: '#0E2534' },
];

function hashString(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function TeamBadge({ team, size = 44 }) {
  const rawName = (team?.name || team?.shortName || 'TM').replace(' (Simulated)', '').trim();
  const short = (team?.shortName || rawName.slice(0, 3)).toUpperCase().slice(0, 4);
  const palette = PALETTES[hashString(rawName) % PALETTES.length];
  const gradientId = `tb-${short.replace(/[^A-Z0-9]/g, '')}-${hashString(rawName)}`;

  return (
    <span
      className="team-badge"
      style={{ width: size, height: size }}
      aria-hidden="true"
      title={rawName}
    >
      <svg viewBox="0 0 48 48" width={size} height={size} role="presentation">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={palette.bg} />
            <stop offset="100%" stopColor={palette.dark} />
          </linearGradient>
        </defs>
        <path
          d="M24 3 L42 10 L42 25 C42 35.2 33.8 42.1 24 45 C14.2 42.1 6 35.2 6 25 L6 10 Z"
          fill={`url(#${gradientId})`}
          stroke={palette.accent}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M11 14 L24 8.5 L37 14"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.22"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="24" cy="24" r="11" fill={palette.dark} fillOpacity="0.38" />
        <text
          x="24"
          y="28.2"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize={short.length >= 4 ? '9.5' : '11.5'}
          fontWeight="800"
          letterSpacing="0.4"
          style={{ fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}
        >
          {short}
        </text>
      </svg>
    </span>
  );
}

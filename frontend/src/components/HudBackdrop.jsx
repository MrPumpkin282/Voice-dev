const TELEMETRY_FONT = { fontFamily: "var(--font-mono)" };

function TopRightCircuit() {
  return (
    <svg
      viewBox="0 0 420 300"
      fill="none"
      className="absolute right-0 top-0 h-auto w-[min(42%,420px)] min-w-52"
    >
      <defs>
        <linearGradient id="hud-tr-fill" x1="420" y1="0" x2="250" y2="200" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F205CB" stopOpacity="0.22" />
          <stop offset="1" stopColor="#025373" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points="420,0 236,0 292,56 292,148 340,196 420,196" fill="url(#hud-tr-fill)" />
      <path d="M236 0 L292 56 V148 L340 196 H420" stroke="#025373" strokeWidth="1.5" />
      <path d="M264 0 L314 50 V140 L358 184 H420" stroke="#025373" strokeOpacity="0.55" />
      <path d="M326 0 L420 94" stroke="#F205CB" strokeWidth="3" strokeLinecap="square" />
      <path d="M356 0 L420 64" stroke="#F205CB" strokeOpacity="0.45" />
      <path d="M340 196 L388 244 H420" stroke="#05F2DB" strokeOpacity="0.6" />
      <circle className="hud-node" cx="292" cy="56" r="3" fill="#F205CB" />
      <circle className="hud-node" cx="340" cy="196" r="3" fill="#05F2DB" style={{ animationDelay: "1s" }} />
      <circle className="hud-node" cx="388" cy="244" r="2.5" fill="#05F2DB" style={{ animationDelay: "2s" }} />
      <g stroke="#025373" strokeWidth="1.5">
        <path d="M312 214 l8 -12" />
        <path d="M322 214 l8 -12" />
        <path d="M332 214 l8 -12" />
      </g>
      <text x="300" y="232" fill="#025373" fontSize="9" letterSpacing="2" style={TELEMETRY_FONT}>
        /// TELEMETRY
      </text>
      <text x="332" y="262" fill="#F205CB" fillOpacity="0.7" fontSize="8" letterSpacing="2" style={TELEMETRY_FONT}>
        0xF205CB
      </text>
    </svg>
  );
}

function BottomLeftCircuit() {
  return (
    <svg
      viewBox="0 0 460 320"
      fill="none"
      className="absolute bottom-0 left-0 h-auto w-[min(40%,460px)] min-w-56"
    >
      <defs>
        <linearGradient id="hud-bl-fill" x1="0" y1="320" x2="260" y2="100" gradientUnits="userSpaceOnUse">
          <stop stopColor="#025373" stopOpacity="0.4" />
          <stop offset="1" stopColor="#025373" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points="0,96 72,96 124,148 124,240 176,292 300,292 330,320 0,320" fill="url(#hud-bl-fill)" />
      <path d="M0 96 H72 L124 148 V240 L176 292 H300 L330 320" stroke="#025373" strokeWidth="1.5" />
      <path d="M0 130 H56 L96 170 V256 L146 306 H200" stroke="#025373" strokeOpacity="0.55" />
      <path d="M150 268 L212 320" stroke="#05F2DB" strokeWidth="3" strokeLinecap="square" />
      <path d="M0 62 H34 L60 88" stroke="#F205CB" strokeOpacity="0.55" />
      <g stroke="#05F2DB" strokeWidth="3" strokeLinecap="square" strokeLinejoin="miter">
        <path d="M18 190 l14 10 l14 -10" />
        <path d="M18 204 l14 10 l14 -10" strokeOpacity="0.7" />
        <path d="M18 218 l14 10 l14 -10" strokeOpacity="0.4" />
      </g>
      <path d="M80 256 V292" stroke="#05F2DB" strokeOpacity="0.7" />
      <circle cx="80" cy="250" r="4" stroke="#05F2DB" strokeOpacity="0.7" />
      <circle className="hud-node" cx="124" cy="148" r="3" fill="#F205CB" />
      <circle className="hud-node" cx="300" cy="292" r="3" fill="#05F2DB" style={{ animationDelay: "1.2s" }} />
      <circle className="hud-node" cx="176" cy="292" r="2.5" fill="#F205CB" style={{ animationDelay: "2.2s" }} />
      <g stroke="#025373" strokeWidth="1.5">
        <path d="M200 270 l8 -12" />
        <path d="M210 270 l8 -12" />
        <path d="M220 270 l8 -12" />
      </g>
      <text x="236" y="266" fill="#025373" fontSize="9" letterSpacing="2" style={TELEMETRY_FONT}>
        /// SYS.LINK
      </text>
    </svg>
  );
}

export function FilmGrainOverlay() {
  return (
    <svg className="film-grain" aria-hidden="true" width="100%" height="100%">
      <filter id="vdo-film-grain">
        <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="3" stitchTiles="stitch" />
      </filter>
      <rect width="100%" height="100%" filter="url(#vdo-film-grain)" />
    </svg>
  );
}

export function HudBackdrop({ activated }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="hud-dot-grid absolute inset-0" />
      <div
        className={`absolute inset-0 transition-opacity duration-700 ease-out ${
          activated ? "opacity-15" : "opacity-30"
        }`}
      >
        <TopRightCircuit />
        <BottomLeftCircuit />
      </div>
    </div>
  );
}

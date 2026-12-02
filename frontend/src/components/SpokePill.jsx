import { SPOKES } from "../lib/orchestrator";

const DOT_COUNT = 12;

function DotRing({ color }) {
  return (
    <svg viewBox="0 0 24 24" className="ring-icon size-5 shrink-0" aria-hidden="true">
      {Array.from({ length: DOT_COUNT }, (_, index) => {
        const angle = (index / DOT_COUNT) * Math.PI * 2;
        return (
          <circle
            key={index}
            className="ring-dot"
            cx={12 + Math.cos(angle) * 9}
            cy={12 + Math.sin(angle) * 9}
            r={1.3}
            fill={color}
            style={{ animationDelay: `${(index / DOT_COUNT) * 1.4}s` }}
          />
        );
      })}
    </svg>
  );
}

export function SpokePill({ spoke, detail }) {
  const meta = SPOKES[spoke] || SPOKES.github;

  return (
    <div
      key={spoke}
      role="status"
      className="smoked-slab flex max-w-full items-center gap-3 rounded-full px-4 py-1.5"
    >
      <img src={meta.logo} alt="" className="size-4 shrink-0" aria-hidden="true" />
      <DotRing color={meta.accent} />
      <span className="truncate text-[16px] font-medium text-[#E6F4F5]/87">
        <span className="micro-label mr-2" style={{ color: meta.accent }}>
          {meta.name}
        </span>
        <span className="text-[#E6F4F5]/75">{detail || meta.defaultDetail}</span>
      </span>
    </div>
  );
}

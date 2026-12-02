import { useEffect, useRef } from "react";
import { LogOut } from "lucide-react";

const BAR_COUNT = 15;
const CENTER_INDEX = Math.floor(BAR_COUNT / 2);

function LiveFrequencyWaveform({ state, getAnalyser }) {
  const barRefs = useRef([]);
  const active = state === "listening" || state === "speaking";

  useEffect(() => {
    const bars = barRefs.current;
    if (!active) {
      for (const bar of bars) {
        if (!bar) continue;
        bar.style.transform = "scaleY(0.14)";
        bar.style.opacity = "0.5";
      }
      return;
    }

    let freqBuf = null;
    let frame = 0;

    const tick = (now) => {
      const analyser = typeof getAnalyser === "function" ? getAnalyser() : null;
      if (analyser) {
        if (!freqBuf || freqBuf.length !== analyser.frequencyBinCount) {
          freqBuf = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(freqBuf);
      }

      for (let i = 0; i < BAR_COUNT; i++) {
        const bar = bars[i];
        if (!bar) continue;

        const dist = Math.abs(i - CENTER_INDEX);
        let energy = 0;

        if (freqBuf && freqBuf.length > 0) {
          // Symmetrical center-out mapping across vocal frequency bins
          const binStart = Math.min(freqBuf.length - 1, dist * 2 + 1);
          const binEnd = Math.min(freqBuf.length, binStart + 3);
          let sum = 0;
          for (let b = binStart; b < binEnd; b++) sum += freqBuf[b];
          const avg = sum / Math.max(1, binEnd - binStart);
          const centerBias = 1 - (dist / (CENTER_INDEX + 1)) * 0.25;
          energy = Math.min(1, (avg / 235) * centerBias);
        } else {
          const wave = Math.sin(now / 150 - dist * 0.55) * 0.5 + 0.5;
          energy = 0.16 + wave * 0.36 * (1 - dist / (CENTER_INDEX + 2));
        }

        const scale = Math.max(0.14, Math.min(1, 0.14 + energy * 0.86));
        bar.style.transform = `scaleY(${scale.toFixed(3)})`;
        bar.style.opacity = (0.45 + energy * 0.55).toFixed(2);
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, getAnalyser]);

  return (
    <div
      aria-hidden="true"
      className={`sunken-well flex h-6 w-[94px] items-center justify-center gap-[3px] rounded-sm px-1.5 transition-[filter] duration-300 ${
        state === "listening"
          ? "[filter:drop-shadow(0_0_6px_rgba(5,242,219,0.45))]"
          : state === "speaking"
            ? "[filter:drop-shadow(0_0_6px_rgba(242,5,203,0.45))]"
            : ""
      }`}
    >
      {Array.from({ length: BAR_COUNT }, (_, index) => (
        <span
          key={index}
          ref={(el) => {
            barRefs.current[index] = el;
          }}
          className={`eq-bar ${
            state === "speaking"
              ? "bg-[#F205CB]"
              : state === "listening"
                ? "bg-[#05F2DB]"
                : "bg-[#025373]"
          }`}
          style={{ transform: "scaleY(0.14)", opacity: 0.5 }}
        />
      ))}
    </div>
  );
}

const CONNECTION_LABEL = {
  checking: "Checking API",
  connected: "API Connected",
  offline: "API Offline",
};

function getStatusBadge(state) {
  if (state === "listening") return { label: "LISTENING", color: "#05F2DB" };
  if (state === "speaking") return { label: "SPEAKING", color: "#F205CB" };
  return { label: "STANDBY", color: "#D9048E" };
}

export function AppHeader({ isActivated, state, connection, onEndSession, getAnalyser }) {
  const badge = getStatusBadge(state);

  return (
    <header className="smoked-slab relative z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-x-0 border-b-0 px-5 sm:px-8">
      <div className="flex min-w-0 items-center gap-5">
        <h1 className="ink-primary truncate font-display text-xs font-bold uppercase tracking-[0.14em] tabular-nums sm:text-sm">
          Voice Dev Orchestrator
        </h1>

        <span className="micro-label ink-secondary hidden items-center gap-2 rounded-full border border-[#025373]/50 bg-[#01171a]/65 px-2.5 py-1 md:inline-flex">
          <img src="/logos/nvidia.svg" alt="" className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="text-[#05F2DB]">NVIDIA NIM</span>
          <span aria-hidden="true" className="text-[#025373]">•</span>
          <span aria-hidden="true" className="size-1.5 rounded-full bg-[#F205CB]" />
          <span>5 Active Spokes</span>
        </span>
      </div>

      <div className="flex items-center gap-5 sm:gap-7">
        <div className="hidden items-center gap-3 sm:flex" role="status" aria-live="polite">
          <LiveFrequencyWaveform state={state} getAnalyser={getAnalyser} />
          <span className="micro-label ink-secondary flex min-w-[7.5rem] items-center gap-2">
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full transition-colors duration-300"
              style={{
                backgroundColor: badge.color,
                boxShadow: state === "listening" || state === "speaking" ? `0 0 8px ${badge.color}` : "none",
              }}
            />
            {badge.label}
          </span>
        </div>

        <span className="micro-label ink-secondary flex items-center gap-2 whitespace-nowrap">
          <span
            aria-hidden="true"
            className={`size-1.5 rounded-full ${
              connection === "connected"
                ? "bg-[#05F2DB]"
                : connection === "offline"
                  ? "bg-[#D9048E]"
                  : "animate-pulse bg-[#025373]"
            }`}
          />
          {CONNECTION_LABEL[connection] || "Checking API"}
        </span>

        {isActivated && (
          <button
            type="button"
            onClick={onEndSession}
            className="micro-label ink-secondary flex cursor-pointer items-center gap-2 underline decoration-transparent underline-offset-[6px] transition-colors hover:text-[#E6F4F5] hover:decoration-[#D9048E]"
          >
            <LogOut className="size-3.5 text-[#D9048E]" aria-hidden="true" />
            <span className="hidden sm:inline">End Session</span>
            <span className="sr-only sm:hidden">End Session</span>
          </button>
        )}
      </div>
    </header>
  );
}

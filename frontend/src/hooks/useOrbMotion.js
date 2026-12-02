import { useEffect } from "react";

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function readRmsFromAnalyser(analyser, buf) {
  if (!analyser) return null;
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const centered = (buf[i] - 128) / 128;
    sum += centered * centered;
  }
  return Math.min(1, Math.sqrt(sum / buf.length) * 4.8);
}

/**
 * Drives the concentric radial aura's `--audio` (0..1) CSS variable at 60fps
 * directly from the shared Web Audio API AnalyserNode (live mic or TTS output).
 */
export function useOrbMotion(targetRef, state, getAnalyser) {
  useEffect(() => {
    const element = targetRef.current;
    if (!element) return;
    if (prefersReducedMotion()) {
      element.style.setProperty("--audio", "0");
      return;
    }

    let timeBuf = null;
    let frame = 0;
    let level = 0;

    const tick = (now) => {
      let next = 0;
      const analyser = typeof getAnalyser === "function" ? getAnalyser() : null;

      if (state === "listening" || state === "speaking") {
        if (analyser) {
          if (!timeBuf || timeBuf.length !== analyser.fftSize) {
            timeBuf = new Uint8Array(analyser.fftSize);
          }
          const rms = readRmsFromAnalyser(analyser, timeBuf);
          next = rms !== null ? rms : 0;
        } else {
          next = 0.08 + 0.04 * Math.sin(now / 700);
        }
      } else if (state === "thinking" || state === "executing") {
        next = 0.14 + 0.07 * Math.sin(now / 650);
      } else {
        // Standby: tight baseline with very slow, subtle breathing pulse
        next = 0.05 + 0.035 * Math.sin(now / 1700);
      }

      level += (next - level) * (next > level ? 0.36 : 0.14);
      element.style.setProperty("--audio", level < 0.002 ? "0" : level.toFixed(3));
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      element.style.setProperty("--audio", "0");
    };
  }, [targetRef, state, getAnalyser]);
}

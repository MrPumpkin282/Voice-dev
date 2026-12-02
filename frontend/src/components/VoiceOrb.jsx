import { Component, useCallback, useEffect, useRef, useState } from "react";
import Spline from "@splinetool/react-spline";
import { useOrbMotion } from "../hooks/useOrbMotion";

const SPLINE_SCENE_URL = "https://prod.spline.design/x6cCmLfLv7RypdeX/scene.splinecode";

const STATE_LABEL = {
  idle: "Voice assistant standby. Click orb to speak.",
  listening: "Listening. Click orb or press Space to send.",
  thinking: "Voice assistant thinking",
  executing: "Voice assistant running a tool",
  speaking: "Voice assistant speaking",
};

const PARTICLE_RE = /particle|dust|sparkle|粒子/i;

function purgeNonCanvasWatermarkNodes(root) {
  if (!root || typeof root.querySelectorAll !== "function") return;

  // Walk direct and nested children inside .spline-orb-wrapper (and any shadowRoots)
  const nodes = Array.from(root.querySelectorAll("*"));
  for (const el of nodes) {
    if (!el.isConnected) continue;
    if (el.dataset?.orbFallback === "true") continue;

    if (el.shadowRoot) {
      purgeNonCanvasWatermarkNodes(el.shadowRoot);
    }

    const isCanvas = el.tagName === "CANVAS";
    const containsCanvas = Boolean(el.querySelector?.("canvas"));
    const mentionsSpline = /spline/i.test(el.textContent || "");
    const isBadgeNode =
      el.tagName === "A" ||
      el.tagName === "SVG" ||
      el.tagName === "IMG" ||
      el.id === "logo" ||
      /logo|watermark/i.test(el.id || "") ||
      /logo|watermark/i.test(typeof el.className === "string" ? el.className : "");

    if ((!isCanvas && !containsCanvas) || (mentionsSpline && !isCanvas && !containsCanvas) || (isBadgeNode && !containsCanvas)) {
      el.remove();
    }
  }
}

function purgeDocumentSplineLinks() {
  for (const link of document.querySelectorAll('a[href*="spline.design"]')) {
    link.remove();
  }
}

class SplineErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="orb-fallback-sphere" data-orb-fallback="true" aria-hidden="true">
          <div className="orb-fallback-core" data-orb-fallback="true" />
          <div className="orb-fallback-highlight" data-orb-fallback="true" />
        </div>
      );
    }
    return this.props.children;
  }
}

export function VoiceOrb({ state, isActivated, onPress, getAnalyser }) {
  const stageRef = useRef(null);
  const wrapperRef = useRef(null);
  const [splineLoaded, setSplineLoaded] = useState(false);

  useOrbMotion(stageRef, state, getAnalyser);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const clean = () => {
      purgeNonCanvasWatermarkNodes(wrapper);
      purgeDocumentSplineLinks();
    };

    clean();

    const observer = new MutationObserver(() => {
      clean();
    });

    observer.observe(wrapper, { childList: true, subtree: true });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, []);

  const handleSplineLoad = useCallback((spline) => {
    try {
      spline.setBackgroundColor?.("transparent");
      spline.setGlobalEvents?.(false);

      if (spline._controls) spline._controls.enabled = false;
      if (spline.controls) spline.controls.enabled = false;
      spline.pauseGameControls?.();
      spline.setZoom?.(0.62);

      const objects = spline.getAllObjects?.() || [];
      for (const obj of objects) {
        const name = (obj?.name || "").trim();
        if (!name || /eye/i.test(name)) continue;

        if (PARTICLE_RE.test(name)) {
          obj.visible = false;
          obj.hide?.();
        }
      }

      if (wrapperRef.current) {
        purgeNonCanvasWatermarkNodes(wrapperRef.current);
      }
      purgeDocumentSplineLinks();
      spline.requestRender?.();
    } catch {
      // Keep scene running even if optional runtime helpers differ
    } finally {
      setSplineLoaded(true);
    }
  }, []);

  const disabled = state === "thinking" || state === "executing";

  return (
    <div
      ref={stageRef}
      className="orb-stage"
      data-state={state}
      style={{ "--orb-size": "280px" }}
    >
      {/* Grounded radial spotlight */}
      <div className="orb-spotlight" aria-hidden="true" />

      {/* 4 smooth, soft-feathered concentric translucent radial aura rings */}
      <div className="orb-aura" aria-hidden="true">
        <span className="aura-halo aura-halo-4" />
        <span className="aura-halo aura-halo-3" />
        <span className="aura-halo aura-halo-2" />
        <span className="aura-halo aura-halo-1" />
      </div>

      {/* Loading sphere shown behind the Spline wrapper until scene loads */}
      {!splineLoaded && (
        <div className="orb-fallback-sphere z-15 pointer-events-none" aria-hidden="true">
          <div className="orb-fallback-core" />
          <div className="orb-fallback-highlight" />
        </div>
      )}

      {/* Non-interactive 280px circular mask over centered 520px Spline canvas */}
      <div
        ref={wrapperRef}
        className="spline-orb-wrapper pointer-events-none relative h-[280px] w-[280px] select-none overflow-hidden rounded-full"
        aria-hidden="true"
      >
        <div
          className="h-[520px] w-[520px]"
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            width: "520px",
            height: "520px",
            transform: "translate(-50%, -50%)",
          }}
        >
          <SplineErrorBoundary>
            <Spline
              scene={SPLINE_SCENE_URL}
              onLoad={handleSplineLoad}
              className="h-full w-full"
              style={{
                width: "100%",
                height: "100%",
                pointerEvents: "none",
                background: "transparent",
              }}
            />
          </SplineErrorBoundary>
        </div>
      </div>

      {/* Accessible click overlay (since Spline wrapper has pointer-events: none) */}
      <button
        type="button"
        disabled={disabled}
        onClick={onPress}
        aria-label={isActivated ? STATE_LABEL[state] : "Activate voice assistant"}
        className={`absolute inset-0 z-30 rounded-full bg-transparent transition-transform duration-300 focus-visible:outline-none ${
          disabled ? "cursor-wait" : "cursor-pointer hover:scale-[1.02] focus-visible:scale-[1.02]"
        }`}
      />
    </div>
  );
}

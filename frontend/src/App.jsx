import { useEffect, useState } from "react";
import { AppHeader } from "./components/AppHeader";
import { ExecutionFeed } from "./components/ExecutionFeed";
import { FilmGrainOverlay } from "./components/HudBackdrop";
import { VoiceStage } from "./components/VoiceStage";
import { useOrchestrator } from "./hooks/useOrchestrator";

const INTERACTIVE_TARGET = 'input, textarea, select, button, a, [contenteditable="true"]';

export default function App() {
  const {
    isActivated,
    connection,
    view,
    liveTranscript,
    logs,
    activate,
    toggleMic,
    endSession,
    sendCommand,
    getAnalyser,
  } = useOrchestrator();
  const [focusSignal, setFocusSignal] = useState(0);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest(INTERACTIVE_TARGET)) return;

      if (event.code === "Space") {
        event.preventDefault();
        if (!isActivated) activate();
        else toggleMic();
      } else if (event.key === "/") {
        event.preventDefault();
        setFocusSignal((count) => count + 1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activate, isActivated, toggleMic]);

  const handleCommand = (text) => {
    void sendCommand(text);
  };

  return (
    <div className="depth-canvas relative flex h-dvh flex-col overflow-hidden">
      <FilmGrainOverlay />

      <AppHeader
        isActivated={isActivated}
        state={view.state}
        connection={connection}
        onEndSession={endSession}
        getAnalyser={getAnalyser}
      />

      <main className="relative z-10 flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-0 min-w-0 flex-1">
          <VoiceStage
            isActivated={isActivated}
            view={view}
            liveTranscript={liveTranscript}
            focusSignal={focusSignal}
            onActivate={activate}
            onToggleMic={toggleMic}
            onCommand={handleCommand}
            getAnalyser={getAnalyser}
          />
        </div>

        <aside
          aria-label="Live tool audit trail"
          aria-hidden={!isActivated}
          className={`smoked-slab shrink-0 overflow-hidden transition-[width,height,opacity] duration-700 ease-out max-lg:w-full lg:h-full ${
            isActivated
              ? "opacity-100 max-lg:h-[45%] lg:w-[40%]"
              : "pointer-events-none border-0 opacity-0 max-lg:h-0 lg:w-0"
          }`}
        >
          <ExecutionFeed logs={logs} />
        </aside>
      </main>
    </div>
  );
}

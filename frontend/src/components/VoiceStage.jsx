import { useEffect, useRef } from "react";

const QUICK_PROMPTS = [
  { label: "CI Status", prompt: "What is the latest CI status?" },
  { label: "Summarize PR #1", prompt: "Summarize PR 1." },
  { label: "Sandbox Main", prompt: "Run tests in the Agent37 cloud sandbox on branch main." },
  { label: "Finch Audit", prompt: "Run a code security audit on my project." },
  { label: "Band Notify", prompt: "Notify my Band AI room with a workflow status check-in." },
  {
    label: "Lyzr Gmail & Calendar",
    prompt: "Check my urgent unread Gmail emails and Google Calendar events today using Lyzr workspace.",
  },
];

export default function VoiceStage({
  stageState,
  turnStatus,
  turnLatency,
  messages,
  commandText,
  onCommandChange,
  onSubmitCommand,
  onQuickPrompt,
  recording,
  busy,
  onToggleMic,
  inputRef,
}) {
  const feedRef = useRef(null);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [messages]);

  function handleSubmit(e) {
    e.preventDefault();
    onSubmitCommand();
  }

  return (
    <section className="stage-pane" aria-label="Voice and Command Stage">
      <div className="stage-hero">
        <div className="ring-wrap" data-state={stageState}>
          <svg className="calm-ring" viewBox="0 0 88 88" aria-hidden="true">
            <circle className="ring-track" cx="44" cy="44" r="38" />
            <circle className="ring-active" cx="44" cy="44" r="38" />
            <circle className="ring-inner" cx="44" cy="44" r="26" />
            <circle className="ring-core" cx="44" cy="44" r="3.5" />
          </svg>
        </div>
        <div className="hero-copy">
          <p className="eyebrow">NVIDIA NIM · CLOUD WHISPER V3 · 9 TOOLS</p>
          <h1>
            Speak or type <span className="serif-italic">across your dev stack.</span>
          </h1>
          <div className="state-row">
            <span className="state-text">{turnStatus}</span>
            {turnLatency && <span className="mono-meta">{turnLatency}</span>}
          </div>
        </div>
      </div>

      <div className="quick-prompts" aria-label="Quick Prompts">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q.label}
            type="button"
            className="prompt-chip"
            disabled={busy}
            onClick={() => onQuickPrompt(q.prompt)}
          >
            {q.label}
          </button>
        ))}
      </div>

      <div className="transcript-feed" ref={feedRef}>
        {messages.length === 0 ? (
          <div className="empty-stage">
            <p className="empty-title">No conversation turns yet</p>
            <p className="empty-sub">
              Speak naturally or type exact repository slugs like{" "}
              <code>MrPumpkin282/Production-dailykart</code>, <code>AGENTIC-RAG</code>, branch names, or PR numbers below.
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`msg-card ${m.kind}`}>
              <div className="msg-meta">
                {m.label} · {m.time}
              </div>
              <div className="msg-body">{m.body}</div>
              {m.tools?.length > 0 && (
                <div className="tool-pills">
                  {m.tools.map((tc, i) => (
                    <span key={`${tc.name}-${i}`} className="tool-pill">
                      {`${tc.name}(${tc.arguments})`}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <form className="composer" onSubmit={handleSubmit} autoComplete="off">
        <input
          ref={inputRef}
          type="text"
          value={commandText}
          onChange={(e) => onCommandChange(e.target.value)}
          placeholder="Type a command, exact owner/repo, or PR — or click Mic to speak..."
          aria-label="Command input"
        />
        <div className="composer-actions">
          <button
            type="button"
            className={`mic-btn ${recording ? "recording" : ""}`.trim()}
            disabled={busy}
            onClick={onToggleMic}
            title="Record voice via NVIDIA Cloud Whisper v3"
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="5.5" y="1.5" width="5" height="8" rx="2.5" stroke="currentColor" strokeWidth="1.3" />
              <path
                d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2.25M5.75 14.75h4.5"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
            </svg>
            <span>{recording ? "Stop" : "Speak"}</span>
          </button>
          <button type="submit" className="send-btn" disabled={busy}>
            <span>Run</span>
            <kbd>↵</kbd>
          </button>
        </div>
      </form>
    </section>
  );
}

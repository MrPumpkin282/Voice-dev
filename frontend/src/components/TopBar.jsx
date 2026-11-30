export default function TopBar({ status, ttsEnabled, onToggleTts, onOpenPalette }) {
  const spokes = status?.spokes || {};
  const repoLabel = status ? (status.github_repo || status.local_repo_name || "local") : "connecting...";

  const pills = [
    { key: "nim", label: "NIM", state: spokes.nim ? "ok" : "" },
    { key: "stt", label: "Whisper v3", state: spokes.stt ? "ok" : "" },
    { key: "github", label: "GitHub", state: spokes.github || status?.demo_offline ? "ok" : "" },
    { key: "agent37", label: "Agent37", state: spokes.agent37 ? "ok" : "" },
    { key: "band", label: "Band", state: spokes.band ? "ok" : "" },
    {
      key: "lyzr",
      label: "Lyzr",
      state: spokes.lyzr_credits_exhausted ? "warn" : spokes.lyzr ? "ok" : "",
      title: spokes.lyzr_credits_exhausted ? "Lyzr credits exhausted (HTTP 402)" : undefined,
    },
    {
      key: "finch",
      label: "Finch",
      state: spokes.finch_env ? "ok" : spokes.finch_skill ? "warn" : "",
      title: spokes.finch_env ? `Session: ${spokes.finch_env}` : spokes.finch_error || "Skill ready",
    },
  ];

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.25" />
            <circle cx="8" cy="8" r="2" fill="currentColor" />
          </svg>
        </span>
        <span className="brand-name">DevFlow</span>
        <span className="brand-divider">/</span>
        <span className="mono-meta">{repoLabel}</span>
        {status?.demo_offline && <span className="badge-chip">OFFLINE FIXTURES</span>}
      </div>

      <div className="status-strip" aria-label="Connected Spokes">
        {pills.map((p) => (
          <span key={p.key} className={`spoke-pill ${p.state}`.trim()} title={p.title}>
            <i className="dot" />
            {p.label}
          </span>
        ))}
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className={`icon-btn ${ttsEnabled ? "" : "muted"}`.trim()}
          onClick={onToggleTts}
          title="Toggle spoken edge-tts replies"
        >
          <span>{ttsEnabled ? "Audio On" : "Muted"}</span>
        </button>
        <button type="button" className="cmd-btn" onClick={onOpenPalette}>
          <span>Actions</span>
          <kbd>Ctrl K</kbd>
        </button>
      </div>
    </header>
  );
}

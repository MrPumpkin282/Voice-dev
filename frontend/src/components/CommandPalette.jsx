import { useEffect, useRef, useState } from "react";

export default function CommandPalette({ open, actions, onClose }) {
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const searchRef = useRef(null);

  const matches = actions.filter((a) => a.label.toLowerCase().includes(query.toLowerCase().trim()));
  const safeIdx = Math.max(0, Math.min(selectedIdx, Math.max(0, matches.length - 1)));

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      setTimeout(() => searchRef.current?.focus(), 0);
    }
  }, [open]);

  if (!open) return null;

  function handleKeyDown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => (i + 1) % Math.max(1, matches.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => (i - 1 + Math.max(1, matches.length)) % Math.max(1, matches.length));
    } else if (e.key === "Enter" && matches[safeIdx]) {
      e.preventDefault();
      onClose();
      matches[safeIdx].run();
    }
  }

  return (
    <div
      className="palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="palette-modal" onKeyDown={handleKeyDown}>
        <div className="palette-search-row">
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="Jump to tab or run a developer action..."
            autoComplete="off"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-items">
          {matches.map((act, idx) => (
            <button
              key={act.label}
              type="button"
              className={`palette-row ${idx === safeIdx ? "selected" : ""}`.trim()}
              onClick={() => {
                onClose();
                act.run();
              }}
            >
              <span>{act.label}</span>
              <kbd>{act.key}</kbd>
            </button>
          ))}
        </div>
        <div className="palette-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>↵</kbd> run
          </span>
          <span>
            <kbd>ESC</kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}

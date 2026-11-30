import { useState } from "react";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "local", label: "Local/GH" },
  { key: "run_tests", label: "Agent37" },
  { key: "band_notify", label: "Band" },
  { key: "workspace_action", label: "Lyzr" },
  { key: "finch_escalate", label: "Finch" },
];

const LOCAL_TOOLS = new Set(["run_local_tests", "get_ci_status", "summarize_pr", "list_repos", "inspect_repo"]);

export default function ActivityLogTab({ logs }) {
  const [filter, setFilter] = useState("all");
  const [expandedKeys, setExpandedKeys] = useState(() => new Set());

  const filtered = logs.filter((row) => {
    if (filter === "all") return true;
    if (filter === "local") return LOCAL_TOOLS.has(row.tool);
    return row.tool === filter;
  });

  function toggleRow(key) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <section className="tab-panel active">
      <div className="panel-toolbar">
        <div className="filter-group">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`filter-pill ${filter === f.key ? "active" : ""}`.trim()}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="mono-meta">{filtered.length} entries</span>
      </div>

      <div className="log-list">
        {filtered.slice(0, 40).map((row, idx) => {
          const rowKey = `${row.timestamp}-${row.tool}-${idx}`;
          const expanded = expandedKeys.has(rowKey);
          return (
            <div
              key={rowKey}
              className={`log-item ${expanded ? "expanded" : ""}`.trim()}
              onClick={() => toggleRow(rowKey)}
            >
              <div className="log-top">
                <span className="log-tool">{row.tool || "unknown"}</span>
                <span className="log-time">{row.timestamp || ""}</span>
              </div>
              <div className="log-out">{row.output || ""}</div>
              {row.input && row.input !== "-" && <div className="log-input-raw">input: {row.input}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

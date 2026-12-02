import { useEffect, useMemo, useState } from "react";
import { TOOLS } from "../lib/orchestrator";
import { ActionCard } from "./ActionCard";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "tests", label: "Tests" },
  { id: "github", label: "GitHub" },
  { id: "agents", label: "Agents" },
];

export function ExecutionFeed({ logs }) {
  const [filter, setFilter] = useState("all");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const visible = useMemo(
    () => (filter === "all" ? logs : logs.filter((log) => (TOOLS[log.tool]?.group ?? "agents") === filter)),
    [logs, filter]
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="shrink-0 space-y-4 px-6 pb-3 pt-6">
        <div className="flex items-baseline gap-3">
          <h2 className="ink-primary font-display text-xs font-bold uppercase tracking-[0.14em]">
            Live Tool Audit Trail
          </h2>
          <span className="micro-label ink-secondary tabular-nums tracking-widest">{logs.length}</span>
        </div>

        <div
          role="group"
          aria-label="Filter tool calls"
          className="sunken-well inline-flex gap-1.5 rounded-lg p-1"
        >
          {FILTERS.map(({ id, label }) => {
            const active = filter === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(id)}
                className={`micro-label cursor-pointer rounded-md px-3 py-1.5 transition-all duration-150 ${
                  active
                    ? "bg-[#025373]/45 text-[#05F2DB] shadow-[inset_0_1px_0_rgba(5,242,219,0.25)]"
                    : "text-[#E6F4F5]/60 hover:text-[#E6F4F5]/87"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">
        {logs.length === 0 ? (
          <p className="ink-secondary max-w-xs py-8 text-[16px] font-medium leading-relaxed">
            New session active. Speak a command or select a quick action to log live tool runs.
          </p>
        ) : visible.length === 0 ? (
          <p className="ink-secondary py-8 text-[15px]">No matching tool runs in this session yet.</p>
        ) : (
          <ol className="space-y-3">
            {visible.map((log) => (
              <li key={log.id}>
                <ActionCard log={log} now={now || log.timestamp} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

import { useId, useState } from "react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { SPOKES, TOOLS, formatRelativeTime, stringifyOutput, summarizeOutput } from "../lib/orchestrator";

const STATUS_STYLE = {
  passed: { label: "Passed", color: "#05F2DB" },
  sent: { label: "Sent", color: "#05F2DB" },
  escalated: { label: "Escalated", color: "#F205CB" },
  failed: { label: "Failed", color: "#D9048E" },
};

function StatusLabel({ status }) {
  const { label, color } = STATUS_STYLE[status] || STATUS_STYLE.sent;
  return (
    <span className="micro-label inline-flex items-center gap-2 text-[#E6F4F5]/87">
      <span
        aria-hidden="true"
        className="size-1.5 rounded-full"
        style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }}
      />
      {label}
    </span>
  );
}

export function ActionCard({ log, now }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const toolMeta = TOOLS[log.tool];
  const spokeMeta = toolMeta ? SPOKES[toolMeta.spoke] : null;
  const accent = log.status === "failed" ? "#D9048E" : spokeMeta ? spokeMeta.accent : "#05F2DB";
  const logoSrc = toolMeta?.logo || "/logos/nvidia.svg";
  const output = stringifyOutput(log.output);

  return (
    <article className="smoked-slab tactile-card relative overflow-hidden rounded-lg py-3.5 pl-5 pr-4">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5" style={{ backgroundColor: accent }} />

      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded bg-[#011518]/80 p-0.5 ring-1 ring-[#E6F4F5]/10">
          <img src={logoSrc} alt="" className="size-4" aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="truncate font-mono text-[13px] font-medium text-[#E6F4F5]/87">{log.tool}</h3>
            <time
              dateTime={new Date(log.timestamp).toISOString()}
              className="ink-muted shrink-0 font-mono text-[12px]"
            >
              {formatRelativeTime(log.timestamp, now)}
            </time>
          </div>
          <p className="ink-secondary mt-1 truncate font-sans text-[15px] font-medium">
            {summarizeOutput(log.output)}
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pl-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusLabel status={log.status} />
          {log.quotaBadge && (
            <span className="micro-label inline-flex items-center gap-1.5 rounded-full border border-[#D9048E]/60 bg-[#D9048E]/15 px-2.5 py-0.5 text-[#F205CB]">
              <AlertTriangle className="size-3" aria-hidden="true" />
              {log.quotaBadge}
            </span>
          )}
        </div>

        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((value) => !value)}
          className="micro-label ink-secondary inline-flex cursor-pointer items-center gap-1.5 transition-colors hover:text-[#E6F4F5]"
        >
          {open ? "Collapse" : "Expand"}
          <ChevronDown
            className={`size-3.5 transition-transform duration-300 ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>
      </div>

      <div
        id={detailsId}
        aria-hidden={!open}
        className={`grid transition-[grid-template-rows] duration-300 ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="overflow-hidden">
          <div className="space-y-3 pl-8 pt-3">
            <div>
              <h4 className="micro-label ink-muted mb-1.5">Output</h4>
              <pre className="sunken-well max-h-48 overflow-auto whitespace-pre-wrap break-words rounded p-3 font-mono text-[12px] leading-relaxed text-[#E6F4F5]/87">
                {output || "No output returned"}
              </pre>
            </div>
            <div>
              <h4 className="micro-label ink-muted mb-1.5">Parameters</h4>
              <pre className="sunken-well max-h-40 overflow-auto whitespace-pre-wrap break-words rounded p-3 font-mono text-[12px] leading-relaxed text-[#E6F4F5]/60">
                {JSON.stringify(log.input, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

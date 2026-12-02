export const POLL_INTERVAL_MS = 1200;

export const SPOKES = {
  github: {
    name: "GitHub / Local",
    accent: "#05F2DB",
    defaultDetail: "Querying GitHub",
    logo: "/logos/github.svg",
  },
  agent37: {
    name: "Agent37 Sandbox",
    accent: "#05F2DB",
    defaultDetail: "Running node --test",
    logo: "/logos/agent37.svg",
  },
  band: {
    name: "Band AI",
    accent: "#38BDF8",
    defaultDetail: "Notifying IDE Room",
    logo: "/logos/band.svg",
  },
  lyzr: {
    name: "Lyzr AI",
    accent: "#F59E0B",
    defaultDetail: "Syncing Workspace",
    logo: "/logos/lyzr.svg",
  },
  finch: {
    name: "Finch Security",
    accent: "#F205CB",
    defaultDetail: "Running Security Audit",
    logo: "/logos/finch.svg",
  },
};

export const TOOLS = {
  run_local_tests: { spoke: "github", group: "tests", logo: "/logos/github.svg" },
  run_tests: { spoke: "agent37", group: "tests", logo: "/logos/agent37.svg" },
  summarize_pr: { spoke: "github", group: "github", logo: "/logos/github.svg" },
  get_ci_status: { spoke: "github", group: "github", logo: "/logos/github.svg" },
  band_notify: { spoke: "band", group: "agents", logo: "/logos/band.svg" },
  workspace_action: { spoke: "lyzr", group: "agents", logo: "/logos/lyzr.svg" },
  finch_escalate: { spoke: "finch", group: "agents", logo: "/logos/finch.svg" },
  voice_turn: { spoke: "github", group: "agents", logo: "/logos/nvidia.svg" },
};

export const QUICK_COMMANDS = [
  "Run tests on main",
  "Check CI status",
  "Summarize PR 1",
];

export const WELCOME_MESSAGE =
  "Welcome to Voice Dev Orchestrator. Tap the orb or press Space to start speaking—or run a command below.";

export const IDLE_VIEW = {
  state: "idle",
  spoke: null,
  detail: null,
  userText: "",
  reply: "",
  micLive: false,
};

export function inferSpokeFromCommand(text) {
  const value = (text || "").toLowerCase();
  if (/finch|secur|audit|vulnerab|escalat/.test(value)) {
    return { spoke: "finch", detail: "Running Security Audit" };
  }
  if (/band|ide|room|notify|hand\s*off/.test(value)) {
    return { spoke: "band", detail: "Notifying IDE Room" };
  }
  if (/lyzr|gmail|email|calendar|workspace/.test(value)) {
    return { spoke: "lyzr", detail: "Checking Workspace" };
  }
  if (/sandbox|agent37|branch|run tests/.test(value)) {
    return { spoke: "agent37", detail: "Running node --test" };
  }
  if (/\bci\b|build|pipeline|status/.test(value)) {
    return { spoke: "github", detail: "Checking CI status" };
  }
  if (/pr\b|pull request|summar|repo|local test/.test(value)) {
    return { spoke: "github", detail: "Summarizing PR" };
  }
  return { spoke: "github", detail: "Orchestrating Tool" };
}

export function parseTimestamp(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    const localMatch = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(trimmed);
    if (localMatch) {
      const [, y, m, d, h, min, s] = localMatch;
      return new Date(
        Number(y),
        Number(m) - 1,
        Number(d),
        Number(h),
        Number(min),
        Number(s),
        0
      ).getTime();
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return parsed;
    const numeric = Number(trimmed);
    if (!Number.isNaN(numeric)) return numeric < 1e12 ? numeric * 1000 : numeric;
  }
  return Date.now();
}

export function parseToolInput(rawInput) {
  if (rawInput === null || rawInput === undefined || rawInput === "-") return {};
  if (typeof rawInput === "string") {
    const trimmed = rawInput.trim();
    if (!trimmed || trimmed === "-") return {};
    try {
      return JSON.parse(trimmed);
    } catch {
      return { raw: trimmed };
    }
  }
  return rawInput;
}

export function stringifyOutput(output) {
  if (typeof output === "string") return output;
  if (output === null || output === undefined) return "";
  try {
    return JSON.stringify(output, null, 2);
  } catch {
    return String(output);
  }
}

export function isLyzrQuotaError(tool, output) {
  const text = stringifyOutput(output).toLowerCase();
  const mentionsQuota =
    /\b(credit|credits|quota|exhausted|insufficient|billing|402|429|limit reached|out of credits)\b/.test(
      text
    );
  if (tool === "workspace_action" && (mentionsQuota || /\b(couldn't reach|not configured|failed|error)\b/.test(text))) {
    return mentionsQuota ? "Quota Exhausted" : "Lyzr Error";
  }
  return mentionsQuota ? "Quota Exhausted" : null;
}

export function deriveStatus(tool, output, explicit) {
  const label = typeof explicit === "string" ? explicit.toLowerCase() : "";
  if (label.includes("fail") || label.includes("error")) return "failed";
  if (label.includes("escalat")) return "escalated";
  if (label.includes("sent") || label.includes("deliver")) return "sent";
  if (label.includes("pass") || label.includes("success") || label.includes("done")) return "passed";

  const text = stringifyOutput(output).toLowerCase();
  const isError =
    /\b(failed|failure|error|exception|traceback|timed out|couldn't|not configured|unauthorized|exhausted|quota|402|429|502)\b/.test(
      text
    ) && !/\bfail 0\b|0 failed/.test(text);

  if (isError) return "failed";
  if (tool === "finch_escalate") return "escalated";
  if (tool === "band_notify" || tool === "workspace_action") return "sent";
  return TOOLS[tool] ? "passed" : "sent";
}

export function entrySignature(entry) {
  return `${entry.timestamp}|${entry.tool}|${stringifyOutput(entry.output)}`;
}

export function normalizeLogs(raw) {
  const list = raw && typeof raw === "object" && Array.isArray(raw.entries) ? raw.entries : [];

  return list
    .filter((entry) => typeof entry === "object" && entry !== null && !Array.isArray(entry))
    .map((entry, index) => {
      const tool =
        typeof entry.tool === "string" && entry.tool.trim()
          ? entry.tool.trim()
          : typeof entry.name === "string" && entry.name.trim()
            ? entry.name.trim()
            : "unknown_tool";
      const timestamp = parseTimestamp(entry.timestamp ?? entry.time ?? entry.ts);
      const output = entry.output ?? entry.result ?? "";
      const input = parseToolInput(entry.input ?? entry.args ?? entry.arguments);
      const quotaBadge = isLyzrQuotaError(tool, output);
      return {
        id: `${timestamp}-${tool}-${index}`,
        signature: `${timestamp}|${tool}|${stringifyOutput(output)}`,
        timestamp,
        tool,
        input,
        output,
        status: deriveStatus(tool, output, entry.status),
        quotaBadge,
      };
    });
}

export function summarizeOutput(output) {
  if (typeof output === "object" && output !== null && !Array.isArray(output)) {
    for (const key of ["summary", "message", "result", "status"]) {
      if (typeof output[key] === "string" && output[key].trim()) return output[key].trim();
    }
  }
  const text = stringifyOutput(output).replace(/\s+/g, " ").trim();
  return text || "No output returned";
}

export function formatRelativeTime(timestamp, now) {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

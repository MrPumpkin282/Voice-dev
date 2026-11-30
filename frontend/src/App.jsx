import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TopBar from "./components/TopBar.jsx";
import VoiceStage from "./components/VoiceStage.jsx";
import ActivityLogTab from "./components/ActivityLogTab.jsx";
import FinchTab from "./components/FinchTab.jsx";
import RepoTab from "./components/RepoTab.jsx";
import CommsTab from "./components/CommsTab.jsx";
import CommandPalette from "./components/CommandPalette.jsx";
import { encodeWav16k, playSpeech } from "./utils/audio.js";

const TABS = [
  { id: "logs", label: "Activity Log" },
  { id: "finch", label: "Finch Security" },
  { id: "repo", label: "GitHub & Sandbox" },
  { id: "comms", label: "Band & Lyzr" },
];

export default function App() {
  const [status, setStatus] = useState(null);
  const [logs, setLogs] = useState([]);
  const [repos, setRepos] = useState([]);
  const [selectedRepo, setSelectedRepo] = useState("");
  const [activeTab, setActiveTab] = useState("logs");
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [messages, setMessages] = useState([]);
  const [history, setHistory] = useState([]);
  const [commandText, setCommandText] = useState("");
  const [stageState, setStageState] = useState("idle");
  const [turnStatus, setTurnStatus] = useState("Ready — click Mic to speak or press / to type");
  const [turnLatency, setTurnLatency] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);

  const [auditResult, setAuditResult] = useState(null);
  const [auditError, setAuditError] = useState("");
  const [scanningFinch, setScanningFinch] = useState(false);

  const [directRunning, setDirectRunning] = useState(false);
  const [repoResult, setRepoResult] = useState("");
  const [commsResult, setCommsResult] = useState("");

  const cmdInputRef = useRef(null);
  const bandInputRef = useRef(null);
  const msgCounterRef = useRef(0);
  const audioRef = useRef({ ctx: null, stream: null, processor: null, chunks: [] });

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status");
      if (!res.ok) return null;
      const data = await res.json();
      setStatus(data);
      setSelectedRepo((prev) => prev || data.github_repo || "");
      return data;
    } catch {
      return null;
    }
  }, []);

  const fetchLogs = useCallback(async () => {
    try {
      const res = await fetch("/api/logs");
      if (!res.ok) return;
      const data = await res.json();
      setLogs(data.logs || []);
    } catch {
      // Ignore transient poll hiccups
    }
  }, []);

  const fetchRepos = useCallback(async (fallbackRepo = "") => {
    try {
      const res = await fetch("/api/repos");
      if (!res.ok) return;
      const data = await res.json();
      const list = data.repos || [];
      setRepos(list);
      if (list.length) {
        setSelectedRepo((prev) => {
          if (prev && list.some((r) => r.full_name === prev)) return prev;
          if (fallbackRepo && list.some((r) => r.full_name === fallbackRepo)) return fallbackRepo;
          return list[0].full_name;
        });
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    fetchStatus().then((s) => fetchRepos(s?.github_repo || ""));
    fetchLogs();
    const logTimer = setInterval(fetchLogs, 2000);
    const statusTimer = setInterval(fetchStatus, 8000);
    return () => {
      clearInterval(logTimer);
      clearInterval(statusTimer);
    };
  }, [fetchStatus, fetchLogs, fetchRepos]);

  function pushTranscript(kind, label, body, tools = []) {
    msgCounterRef.current += 1;
    const entry = {
      id: msgCounterRef.current,
      kind,
      label,
      body,
      tools,
      time: new Date().toLocaleTimeString([], { hour12: false }),
    };
    setMessages((prev) => [...prev, entry]);
  }

  const submitText = useCallback(
    async (rawText) => {
      const clean = (rawText || "").trim();
      if (!clean || busy) return;
      setBusy(true);
      setCommandText("");
      pushTranscript("user", "You (typed)", clean);
      setStageState("working");
      setTurnStatus("Routing through NVIDIA NIM...");
      setTurnLatency("");
      const t0 = performance.now();
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: clean, history }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Request failed");
        const secs = `${((performance.now() - t0) / 1000).toFixed(1)}s`;
        setHistory((prev) => [...prev, { role: "user", content: clean }, { role: "assistant", content: data.reply }]);
        pushTranscript("agent", "Orchestrator", data.reply, data.tool_calls || []);
        setStageState("idle");
        setTurnStatus("Ready — click Mic to speak or press / to type");
        setTurnLatency(secs);
        await fetchLogs();
        await fetchStatus();
        await playSpeech(data.reply, ttsEnabled);
      } catch (err) {
        pushTranscript("error", "Error", err.message);
        setStageState("idle");
        setTurnStatus("Ready — previous request failed");
      } finally {
        setBusy(false);
      }
    },
    [busy, history, ttsEnabled, fetchLogs, fetchStatus]
  );

  async function toggleMic() {
    if (busy) return;
    if (!recording) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        const source = ctx.createMediaStreamSource(stream);
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        const chunks = [];
        processor.onaudioprocess = (ev) => {
          chunks.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
        };
        source.connect(processor);
        processor.connect(ctx.destination);
        audioRef.current = { ctx, stream, processor, chunks };
        setRecording(true);
        setStageState("recording");
        setTurnStatus("Listening... click Stop when finished");
        setTurnLatency("");
      } catch (err) {
        pushTranscript("error", "Mic", `Microphone unavailable: ${err.message}`);
      }
      return;
    }

    setRecording(false);
    const { ctx, stream, processor, chunks } = audioRef.current;
    const sampleRate = ctx ? ctx.sampleRate : 16000;
    if (processor) processor.disconnect();
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (ctx) await ctx.close();
    audioRef.current = { ctx: null, stream: null, processor: null, chunks: [] };

    const wavBlob = encodeWav16k(chunks, sampleRate);
    setBusy(true);
    setStageState("working");
    setTurnStatus("Transcribing via Cloud Whisper v3...");
    setTurnLatency("");
    const t0 = performance.now();
    try {
      const form = new FormData();
      form.append("audio", wavBlob, "speech.wav");
      form.append("history", JSON.stringify(history));
      const res = await fetch("/api/voice-turn", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Voice turn failed");
      if (!data.transcript) {
        setStageState("idle");
        setTurnStatus("No speech detected — try speaking closer to your mic");
        return;
      }
      const secs = `${((performance.now() - t0) / 1000).toFixed(1)}s`;
      setHistory((prev) => [
        ...prev,
        { role: "user", content: data.transcript },
        { role: "assistant", content: data.reply },
      ]);
      pushTranscript("user", "You (voice)", data.transcript);
      pushTranscript("agent", "Orchestrator", data.reply, data.tool_calls || []);
      setStageState("idle");
      setTurnStatus("Ready — click Mic to speak or press / to type");
      setTurnLatency(secs);
      await fetchLogs();
      await fetchStatus();
      await playSpeech(data.reply, ttsEnabled);
    } catch (err) {
      pushTranscript("error", "Voice Error", err.message);
      setStageState("idle");
      setTurnStatus("Ready — click Mic to speak or press / to type");
    } finally {
      setBusy(false);
    }
  }

  const runFinchAudit = useCallback(async () => {
    setScanningFinch(true);
    setAuditError("");
    try {
      const res = await fetch("/api/finch-audit", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Audit failed");
      setAuditResult(data);
      await fetchLogs();
    } catch (err) {
      setAuditError(err.message);
    } finally {
      setScanningFinch(false);
    }
  }, [fetchLogs]);

  async function runDirectAction(action, body, targetPane) {
    const setOut = targetPane === "comms" ? setCommsResult : setRepoResult;
    setDirectRunning(true);
    setOut(`Running ${action}...`);
    try {
      const res = await fetch(`/api/direct/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Action failed");
      setOut(data.summary || JSON.stringify(data));
      await fetchLogs();
      await fetchStatus();
    } catch (err) {
      setOut(`Error: ${err.message}`);
    } finally {
      setDirectRunning(false);
    }
  }

  const paletteActions = useMemo(
    () => [
      { label: "List all public GitHub repos", key: "1", run: () => submitText("List my public GitHub repositories.") },
      {
        label: "Inspect AGENTIC-RAG repo stats & commits",
        key: "2",
        run: () => submitText("Inspect AGENTIC-RAG repository and count its commits."),
      },
      {
        label: "Inspect Streaming-LLM-API repo",
        key: "3",
        run: () => submitText("Inspect Streaming-LLM-API repository."),
      },
      { label: "Check latest GitHub CI status", key: "4", run: () => submitText("What is the latest CI status?") },
      { label: "Summarize PR #1", key: "5", run: () => submitText("Summarize PR 1.") },
      {
        label: "Run Agent37 sandbox tests on main",
        key: "6",
        run: () => submitText("Run tests in the Agent37 cloud sandbox on branch main."),
      },
      {
        label: "Run Finch Code Security Audit",
        key: "7",
        run: () => {
          setActiveTab("finch");
          runFinchAudit();
        },
      },
      {
        label: "Band AI: Open shared room hand-off composer",
        key: "B",
        run: () => {
          setActiveTab("comms");
          setTimeout(() => bandInputRef.current?.focus(), 0);
        },
      },
      {
        label: "Lyzr: Check unread Gmail inbox",
        key: "G",
        run: () => submitText("Scan my urgent unread Gmail emails using Lyzr workspace."),
      },
      {
        label: "Lyzr: Check Google Calendar events today",
        key: "C",
        run: () => submitText("Check my Google Calendar events for today using Lyzr workspace."),
      },
      {
        label: "Lyzr: Combined Gmail & Calendar summary",
        key: "L",
        run: () => submitText("Check my urgent unread Gmail emails and Google Calendar events today using Lyzr workspace."),
      },
    ],
    [submitText, runFinchAudit]
  );

  useEffect(() => {
    function onGlobalKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (!paletteOpen && e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        cmdInputRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onGlobalKey);
    return () => document.removeEventListener("keydown", onGlobalKey);
  }, [paletteOpen]);

  function handleToggleTts() {
    setTtsEnabled((prev) => {
      if (prev && "speechSynthesis" in window) window.speechSynthesis.cancel();
      return !prev;
    });
  }

  return (
    <div className="app-shell">
      <TopBar
        status={status}
        ttsEnabled={ttsEnabled}
        onToggleTts={handleToggleTts}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      <main className="workbench">
        <VoiceStage
          stageState={stageState}
          turnStatus={turnStatus}
          turnLatency={turnLatency}
          messages={messages}
          commandText={commandText}
          onCommandChange={setCommandText}
          onSubmitCommand={() => submitText(commandText)}
          onQuickPrompt={submitText}
          recording={recording}
          busy={busy}
          onToggleMic={toggleMic}
          inputRef={cmdInputRef}
        />

        <aside className="rail-pane" aria-label="Spoke Workbench and Audit Trail">
          <nav className="rail-tabs" role="tablist">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`tab-btn ${activeTab === tab.id ? "active" : ""}`.trim()}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {activeTab === "logs" && <ActivityLogTab logs={logs} />}
          {activeTab === "finch" && (
            <FinchTab
              auditResult={auditResult}
              auditError={auditError}
              scanning={scanningFinch}
              onRunAudit={runFinchAudit}
            />
          )}
          {activeTab === "repo" && (
            <RepoTab
              repos={repos}
              selectedRepo={selectedRepo}
              onSelectRepo={setSelectedRepo}
              running={directRunning}
              resultText={repoResult}
              onDirectAction={runDirectAction}
            />
          )}
          {activeTab === "comms" && (
            <CommsTab
              lyzrExhausted={Boolean(status?.spokes?.lyzr_credits_exhausted)}
              running={directRunning}
              resultText={commsResult}
              bandInputRef={bandInputRef}
              onDirectAction={runDirectAction}
            />
          )}
        </aside>
      </main>

      <CommandPalette open={paletteOpen} actions={paletteActions} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}

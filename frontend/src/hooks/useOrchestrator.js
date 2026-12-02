import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { encodeWav16k } from "../utils/audio";
import {
  IDLE_VIEW,
  POLL_INTERVAL_MS,
  inferSpokeFromCommand,
  normalizeLogs,
} from "../lib/orchestrator";

function normalizeDevPreview(text) {
  return (text || "")
    .replace(/\b(aunty|anti|authentic)\s+(rat|rack|rag)\b/gi, "agentic RAG")
    .replace(/\bsee\s+eye\b/gi, "CI")
    .replace(/\bpr\s+(\d+)\b/gi, "PR $1")
    .replace(/\bpie\s+test\b/gi, "pytest")
    .replace(/\bfast\s+api\b/gi, "FastAPI")
    .replace(/\bget\s+hub\b/gi, "GitHub");
}

export function useOrchestrator() {
  const [sessionStartedAt, setSessionStartedAt] = useState(null);
  const [connection, setConnection] = useState("checking");
  const [statusMeta, setStatusMeta] = useState(null);
  const [rawLogs, setRawLogs] = useState([]);
  const [history, setHistory] = useState([]);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [view, setView] = useState(IDLE_VIEW);

  const isActivated = sessionStartedAt !== null;

  const sessionNonceRef = useRef(0);
  const baselineCountsRef = useRef(new Map());
  const rawLogsRef = useRef([]);
  const busyRef = useRef(false);
  const recordingRef = useRef(false);
  const executeTimerRef = useRef(null);
  const recognitionRef = useRef(null);

  // Shared AudioContext & active AnalyserNode (used by both concentric orb aura & header waveform)
  const audioCtxRef = useRef(null);
  const activeAnalyserRef = useRef(null);
  const micRef = useRef({ stream: null, source: null, processor: null, muteGain: null, analyser: null, chunks: [] });
  const ttsRef = useRef({ audio: null, url: null, source: null, analyser: null });

  const ensureAudioContext = useCallback(() => {
    if (typeof window === "undefined") return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
      audioCtxRef.current = new Ctx();
    }
    if (audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const clearExecuteTimer = useCallback(() => {
    if (executeTimerRef.current !== null) {
      window.clearTimeout(executeTimerRef.current);
      executeTimerRef.current = null;
    }
  }, []);

  const stopPlayback = useCallback(() => {
    const current = ttsRef.current;
    if (current.audio) {
      current.audio.onended = null;
      current.audio.onerror = null;
      current.audio.pause();
    }
    if (current.source) {
      try {
        current.source.disconnect();
      } catch {
        // Ignore already disconnected node
      }
    }
    if (current.analyser) {
      try {
        current.analyser.disconnect();
      } catch {
        // Ignore already disconnected node
      }
      if (activeAnalyserRef.current === current.analyser) {
        activeAnalyserRef.current = null;
      }
    }
    if (current.url) URL.revokeObjectURL(current.url);
    ttsRef.current = { audio: null, url: null, source: null, analyser: null };

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const stopSpeechPreview = useCallback(() => {
    const rec = recognitionRef.current;
    if (!rec) return;
    recognitionRef.current = null;
    try {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      rec.stop();
    } catch {
      // Ignore already-stopped recognition instance
    }
  }, []);

  const startSpeechPreview = useCallback((nonce) => {
    stopSpeechPreview();
    if (typeof window === "undefined") return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "en-IN";

      recognition.onresult = (event) => {
        if (!recordingRef.current || sessionNonceRef.current !== nonce) return;
        let finalPart = "";
        let interimPart = "";
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || "";
          if (result.isFinal) finalPart += ` ${text}`;
          else interimPart += ` ${text}`;
        }
        const combined = `${finalPart} ${interimPart}`.replace(/\s+/g, " ").trim();
        setLiveTranscript(normalizeDevPreview(combined));
      };

      recognition.onerror = () => {
        // Silently ignore no-speech / aborted / network preview errors so MediaRecorder never blocks
      };

      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      recognitionRef.current = null;
    }
  }, [stopSpeechPreview]);

  const teardownMic = useCallback(() => {
    stopSpeechPreview();
    recordingRef.current = false;
    const { stream, source, processor, muteGain, analyser, chunks } = micRef.current;
    const sampleRate = audioCtxRef.current ? audioCtxRef.current.sampleRate : 16000;
    try {
      if (processor) processor.disconnect();
      if (muteGain) muteGain.disconnect();
      if (analyser) analyser.disconnect();
      if (source) source.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    if (activeAnalyserRef.current === analyser) {
      activeAnalyserRef.current = null;
    }
    if (stream) stream.getTracks().forEach((track) => track.stop());
    micRef.current = { stream: null, source: null, processor: null, muteGain: null, analyser: null, chunks: [] };
    return { chunks, sampleRate };
  }, []);

  const getAnalyser = useCallback(() => activeAnalyserRef.current, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status", { cache: "no-store", headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`Status ${res.status}`);
      const data = await res.json();
      setStatusMeta(data);
      setConnection("connected");
      return data;
    } catch {
      setConnection("offline");
      return null;
    }
  }, []);

  const fetchLogs = useCallback(async () => {
    try {
      const res = await fetch("/api/logs", { cache: "no-store", headers: { Accept: "application/json" } });
      if (!res.ok) return;
      const data = await res.json();
      const normalized = normalizeLogs(data);
      rawLogsRef.current = normalized;
      setRawLogs(normalized);
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    void fetchLogs();
    const timer = window.setInterval(() => {
      void fetchStatus();
      void fetchLogs();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [fetchStatus, fetchLogs]);

  useEffect(() => {
    return () => {
      clearExecuteTimer();
      stopPlayback();
      teardownMic();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [clearExecuteTimer, stopPlayback, teardownMic]);

  const beginSession = useCallback(() => {
    setSessionStartedAt((prev) => {
      if (prev !== null) return prev;
      const nowFloorSec = Math.floor(Date.now() / 1000) * 1000;
      const baseline = new Map();
      for (const item of rawLogsRef.current) {
        if (item.timestamp >= nowFloorSec) {
          baseline.set(item.signature, (baseline.get(item.signature) || 0) + 1);
        }
      }
      baselineCountsRef.current = baseline;
      return nowFloorSec;
    });
  }, []);

  const playReplyAudio = useCallback(
    async (text, nonce) => {
      if (!text || sessionNonceRef.current !== nonce) {
        if (sessionNonceRef.current === nonce) {
          setView((v) => ({ ...v, state: "idle", spoke: null, detail: null, micLive: false }));
        }
        return;
      }

      stopPlayback();
      setView((v) => ({ ...v, state: "speaking", spoke: null, detail: null, micLive: false }));

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        if (!res.ok || sessionNonceRef.current !== nonce) throw new Error(`TTS ${res.status}`);

        const blob = await res.blob();
        if (sessionNonceRef.current !== nonce) return;

        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.crossOrigin = "anonymous";

        let source = null;
        let analyser = null;
        const ctx = ensureAudioContext();
        if (ctx) {
          if (ctx.state === "suspended") {
            await ctx.resume().catch(() => {});
          }
          try {
            source = ctx.createMediaElementSource(audio);
            analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.76;
            source.connect(analyser);
            analyser.connect(ctx.destination);
            activeAnalyserRef.current = analyser;
          } catch {
            source = null;
            analyser = null;
          }
        }

        ttsRef.current = { audio, url, source, analyser };

        await new Promise((resolve) => {
          const finish = () => {
            if (sessionNonceRef.current === nonce) {
              setView((v) => ({ ...v, state: "idle", micLive: false }));
            }
            stopPlayback();
            resolve();
          };
          audio.onended = finish;
          audio.onerror = finish;
          audio.play().catch(finish);
        });
      } catch {
        if (sessionNonceRef.current !== nonce) return;
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          await new Promise((resolve) => {
            const utter = new SpeechSynthesisUtterance(text);
            utter.onend = resolve;
            utter.onerror = resolve;
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(utter);
          });
        }
        if (sessionNonceRef.current === nonce) {
          setView((v) => ({ ...v, state: "idle", micLive: false }));
        }
      }
    },
    [ensureAudioContext, stopPlayback]
  );

  const startExecutingHint = useCallback(
    (hintText, nonce) => {
      clearExecuteTimer();
      const predicted = inferSpokeFromCommand(hintText);
      executeTimerRef.current = window.setTimeout(() => {
        if (sessionNonceRef.current !== nonce || !busyRef.current) return;
        setView((v) => ({
          ...v,
          state: "executing",
          spoke: predicted.spoke,
          detail: predicted.detail,
          micLive: false,
        }));
      }, 650);
    },
    [clearExecuteTimer]
  );

  const sendCommand = useCallback(
    async (rawText) => {
      const command = (rawText || "").trim();
      if (!command || busyRef.current) return;
      ensureAudioContext();
      if (recordingRef.current) {
        teardownMic();
      }
      setLiveTranscript("");

      beginSession();
      stopPlayback();
      const nonce = sessionNonceRef.current;
      busyRef.current = true;

      setView({
        state: "thinking",
        spoke: null,
        detail: null,
        userText: command,
        reply: "",
        micLive: false,
      });
      startExecutingHint(command, nonce);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: command, history: history.slice(-20) }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || data.error || `Request failed (${res.status})`);
        if (sessionNonceRef.current !== nonce) return;

        clearExecuteTimer();
        const replyText = (data.reply || "Done.").trim();
        setHistory((prev) => [
          ...prev.slice(-18),
          { role: "user", content: command },
          { role: "assistant", content: replyText },
        ]);
        setView((v) => ({
          ...v,
          userText: command,
          reply: replyText,
          spoke: null,
          detail: null,
        }));
        void fetchLogs();
        void fetchStatus();
        await playReplyAudio(replyText, nonce);
      } catch (err) {
        clearExecuteTimer();
        if (sessionNonceRef.current !== nonce) return;
        setView((v) => ({
          ...v,
          state: "idle",
          spoke: null,
          detail: null,
          reply: err instanceof Error ? err.message : "Unable to complete command.",
          micLive: false,
        }));
      } finally {
        busyRef.current = false;
      }
    },
    [
      beginSession,
      clearExecuteTimer,
      ensureAudioContext,
      fetchLogs,
      fetchStatus,
      history,
      playReplyAudio,
      startExecutingHint,
      stopPlayback,
      teardownMic,
    ]
  );

  const startRecording = useCallback(async () => {
    if (busyRef.current || recordingRef.current) return;
    const ctx = ensureAudioContext();
    beginSession();
    stopPlayback();
    setLiveTranscript("");
    const nonce = sessionNonceRef.current;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (sessionNonceRef.current !== nonce) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (!ctx) throw new Error("Web Audio API unavailable");
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;

      const chunks = [];
      processor.onaudioprocess = (ev) => {
        chunks.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
      };

      source.connect(analyser);
      analyser.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(ctx.destination);

      micRef.current = { stream, source, processor, muteGain, analyser, chunks };
      activeAnalyserRef.current = analyser;
      recordingRef.current = true;

      setView({
        state: "listening",
        spoke: null,
        detail: null,
        userText: "",
        reply: "",
        micLive: true,
      });
      startSpeechPreview(nonce);
    } catch (err) {
      stopSpeechPreview();
      setLiveTranscript("");
      setView((v) => ({
        ...v,
        state: "idle",
        micLive: false,
        reply: `Microphone unavailable: ${err instanceof Error ? err.message : "permission denied"}. Type a command below instead.`,
      }));
    }
  }, [beginSession, ensureAudioContext, startSpeechPreview, stopPlayback, stopSpeechPreview]);

  const stopAndSubmitVoice = useCallback(async () => {
    if (!recordingRef.current || busyRef.current) return;
    ensureAudioContext();
    const nonce = sessionNonceRef.current;
    const { chunks, sampleRate } = teardownMic();
    const wavBlob = encodeWav16k(chunks, sampleRate);

    busyRef.current = true;
    setView((v) => ({
      ...v,
      state: "thinking",
      spoke: null,
      detail: null,
      micLive: false,
    }));
    startExecutingHint("voice", nonce);

    try {
      const form = new FormData();
      form.append("audio", wavBlob, "speech.wav");
      const res = await fetch("/api/voice-turn", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.detail || `Voice turn failed (${res.status})`);
      if (sessionNonceRef.current !== nonce) return;

      clearExecuteTimer();
      setLiveTranscript("");
      const transcript = (data.transcript || "").trim();
      const replyText = (data.reply || "").trim();

      if (!transcript) {
        setView((v) => ({
          ...v,
          state: "idle",
          spoke: null,
          detail: null,
          reply: "No speech detected—click the orb or press Space to try again.",
          micLive: false,
        }));
        return;
      }

      setHistory((prev) => [
        ...prev.slice(-18),
        { role: "user", content: transcript },
        { role: "assistant", content: replyText || "Done." },
      ]);
      setView({
        state: "thinking",
        spoke: null,
        detail: null,
        userText: transcript,
        reply: replyText,
        micLive: false,
      });

      void fetchLogs();
      void fetchStatus();
      await playReplyAudio(replyText, nonce);
    } catch (err) {
      clearExecuteTimer();
      setLiveTranscript("");
      if (sessionNonceRef.current !== nonce) return;
      setView((v) => ({
        ...v,
        state: "idle",
        spoke: null,
        detail: null,
        reply: err instanceof Error ? err.message : "Voice turn failed.",
        micLive: false,
      }));
    } finally {
      busyRef.current = false;
    }
  }, [clearExecuteTimer, ensureAudioContext, fetchLogs, fetchStatus, playReplyAudio, startExecutingHint, teardownMic]);

  const toggleMic = useCallback(() => {
    if (busyRef.current) return;
    ensureAudioContext();
    if (recordingRef.current) {
      void stopAndSubmitVoice();
    } else {
      void startRecording();
    }
  }, [ensureAudioContext, startRecording, stopAndSubmitVoice]);

  const activate = useCallback(() => {
    ensureAudioContext();
    if (!isActivated) {
      void startRecording();
    } else {
      toggleMic();
    }
  }, [ensureAudioContext, isActivated, startRecording, toggleMic]);

  const endSession = useCallback(() => {
    sessionNonceRef.current += 1;
    busyRef.current = false;
    clearExecuteTimer();
    stopPlayback();
    teardownMic();
    baselineCountsRef.current = new Map();
    setSessionStartedAt(null);
    setHistory([]);
    setLiveTranscript("");
    setView(IDLE_VIEW);
  }, [clearExecuteTimer, stopPlayback, teardownMic]);

  const logs = useMemo(() => {
    if (sessionStartedAt === null) return [];
    const remainingBaseline = new Map(baselineCountsRef.current);
    const filtered = [];
    for (const log of rawLogs) {
      if (log.timestamp < sessionStartedAt) continue;
      const seenCount = remainingBaseline.get(log.signature) || 0;
      if (seenCount > 0) {
        remainingBaseline.set(log.signature, seenCount - 1);
        continue;
      }
      filtered.push(log);
    }
    return filtered.sort((a, b) => b.timestamp - a.timestamp);
  }, [rawLogs, sessionStartedAt]);

  return {
    isActivated,
    connection,
    statusMeta,
    view,
    liveTranscript,
    logs,
    activate,
    toggleMic,
    endSession,
    sendCommand,
    getAnalyser,
  };
}

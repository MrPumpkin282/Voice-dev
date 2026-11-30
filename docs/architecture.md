# Architecture & Engineering Design Specification — Voice-Controlled Developer Workflow Orchestrator

> Technical architecture reference for `Voice-Controlled Developer Workflow Orchestrator`. Every component description, threshold, timeout, schema, and edge case in this document reflects the implemented codebase ([voice_client_nvidia.py](./voice_client_nvidia.py), [server.py](./server.py), [web_api.py](./web_api.py), [tools.py](./tools.py), [voice_client.py](./voice_client.py), `frontend/`, and [finch_skills/code-security-audit/code_audit.py](./finch_skills/code-security-audit/code_audit.py)).

---

## 1. Project Overview

### What the Project Does
**Voice-Controlled Developer Workflow Orchestrator** is a local-first, hands-free engineering assistant that turns natural spoken requests into real actions across local repositories, GitHub, cloud sandboxes, team/agent chat rooms, productivity workspaces, and static security scanners — streaming every execution to a React + FastAPI developer workbench and speaking concise, plain-English summaries back through your speakers.

### The Problem It Solves
Everyday software delivery spans fragmented tools with mismatched trust boundaries:
- **Context-switching overhead**: Checking whether tests pass locally vs. on a clean cloud branch, reading GitHub PR stats, notifying an IDE coding agent, auditing code for risky patterns, and scanning email/calendar blockers usually requires juggling terminals, browser tabs, and OAuth sessions.
- **Metered hosted voice lock-in**: Earlier prototypes (such as the v2 `ElevenLabs` Conversational AI entrypoint preserved in [voice_client.py](./voice_client.py)) bundled Speech-to-Text (STT), tool-calling inference, and Text-to-Speech (TTS) inside one hosted meter (`10,000` monthly credits). Once voice minutes ran out, the entire workflow orchestrator stopped working — even though backend integrations remained healthy.
- **Unsafe AI tool execution**: Passing raw LLM arguments straight into shell commands, repository directories, `.env` secrets, or paid blockchain intents creates unacceptable security and financial exposure.

### Motivation & Core Design Thesis
Instead of building either a monolithic hosted voice bot or an unguarded local script runner, this project splits the system into **lightweight audio capture + cloud STT (`whisper-large-v3`)**, **one stateless tool-routing LLM**, **an authenticated local HTTP bridge**, and **single-purpose specialist spokes**:
1. Speech capture (`pyaudio`), NVIDIA cloud transcription (`whisper-large-v3` via `nvidia-riva-client` using your existing `NVIDIA_API_KEY` so no heavy Whisper weights run on the laptop CPU/RAM), neural/SAPI5 speech synthesis (`edge-tts` / `pyttsx3`), and observability (`frontend/` React UI served by FastAPI) eliminate per-minute hosted voice-platform quotas.
2. External credentials, subprocess sandboxing, third-party SDKs, and strict guardrails live behind [server.py](./server.py) (`x-bridge-secret`), never directly inside the voice capture loop.
3. High-risk boundaries — especially on-chain signing/payment (`finch intent approve`), branch checkout execution (`Agent37`), and repo security scanning (`code_audit.py`) — enforce explicit programmatic constraints rather than relying solely on prompt instructions.

---

## 2. System Architecture

![High-Level Architecture Diagram](./architecture_nvidia.png)

### Architectural Evolution (v2 Hosted Monolith to v3 Decoupled Hub-and-Spoke)
Originally (`v2`), [voice_client.py](./voice_client.py) relied on ElevenLabs Conversational AI for end-to-end audio streaming, intent classification, tool dispatch, and voice synthesis. Exhausting the free-tier monthly quota during live testing exposed an architectural single point of failure: tightly coupling STT/TTS billing to backend tool orchestration made local development fragile.

In **`v3`**, the runtime was re-architected around three explicit separation boundaries:
- **Plane 1 — Voice & Routing Plane ([voice_client_nvidia.py](./voice_client_nvidia.py))**: Owns microphone capture, remote cloud STT via **NVIDIA NVCF Riva (`whisper-large-v3`)**, multi-turn LLM function calling against **NVIDIA NIM**, local/GitHub dispatch, and TTS playback.
- **Plane 2 — Authenticated Orchestration Bridge ([server.py](./server.py))**: Runs as an isolated local FastAPI service (`127.0.0.1:8000`) validating HMAC-compared `x-bridge-secret` headers before touching cloud VMs, Band AI rooms, Lyzr SuperFlow webhooks, or Finch CLI/skill subprocesses. This boundary allows the voice client to remain simple while enabling optional remote exposure (e.g., `ngrok`) without modifying tool handlers.
- **Plane 3 — Observability & Offline Post-Production**: [voice_client.py](./voice_client.py) provides an atomic, secret-scrubbed append log (`status_log.json`) polled every 2 seconds via [web_api.py](./web_api.py) (`GET /api/logs`) into the Vite + React workbench (`frontend/`). Separately, **AdaL** (`adalagent.ai`) stays completely outside the runtime graph, operating offline on screen recordings plus [architecture_nvidia.png](./architecture_nvidia.png) to assemble hackathon demo videos.

### High-Level Component Topology

```mermaid
flowchart LR
    subgraph VoicePlane["Voice Interface Layer (voice_client_nvidia.py)"]
        Mic["PyAudio Mic Stream (16kHz PCM)"] --> Whisper["NVIDIA Cloud Whisper Large v3 (NVCF Riva gRPC)"]
        Whisper --> NIM["NVIDIA NIM API (Nemotron 3.5 30B)"]
        NIM --> TTS["edge-tts + PyAV (pyttsx3 SAPI5 Fallback)"]
        TTS --> Spk["PyAudio Speaker Output (24kHz PCM)"]
    end

    subgraph LocalRunner["Direct Runner (tools.py)"]
        LocalTests["run_local_tests (subprocess)"]
        GH["get_ci_status / summarize_pr"]
        Fixtures["fixtures/ (DEMO_OFFLINE=1)"]
        GH -.->|Offline Fallback| Fixtures
    end

    subgraph Bridge["Orchestration Hub (server.py :8000)"]
        Auth["x-bridge-secret (hmac.compare_digest)"]
        Auth --> R1["POST /tools/run-tests"]
        Auth --> R2["POST /tools/band-notify"]
        Auth --> R3["POST /tools/lyzr-workspace"]
        Auth --> R4["POST /tools/finch-escalate"]
    end

    subgraph Spokes["Specialist Spokes"]
        A37["Agent37 Cloud Sandbox VM"]
        Band["Band AI Shared Room (AsyncRestClient)"]
        Lyzr["Lyzr SuperFlow + Polling API"]
        FinchSkill["Finch code_audit.py (Offline Subprocess)"]
        FinchCLI["Finch CLI (finch status Only)"]
    end

    subgraph Obs["Observability Layer"]
        Logger["log_tool_call() (Secret Scrub + os.replace)"]
        LogFile["status_log.json"]
        UI["React 19 Workbench (frontend/ via FastAPI :8000)"]
        Logger --> LogFile --> UI
    end

    NIM --> LocalRunner
    NIM -->|"HTTP + x-bridge-secret"| Auth
    LocalRunner --> Logger
    NIM -.->|"Bridge Handler Log"| Logger

    R1 --> A37
    R2 --> Band
    R3 --> Lyzr
    R4 --> FinchSkill
    R4 --> FinchCLI
```

---

## 3. Component Breakdown

### 3.1 `voice_client_nvidia.py` — Voice Loop, NIM Router & Bridge Client
- **Responsibility**: Serves as the sole interactive user-facing entrypoint (`main()`), plus the headless `run_turn()` interface usable by automated tests.
- **Inputs / Outputs**:
  - Inputs: Live 16kHz mono PCM mic audio via `pyaudio`, concurrent terminal `stdin` lines (`_keyboard_worker`), `.env` configuration (`NVIDIA_API_KEY`, optional `NVIDIA_MODEL`, `NVIDIA_RIVA_URI`, `NVIDIA_WHISPER_FUNCTION_ID`, `BRIDGE_URL`, `BRIDGE_SECRET`), and HTTP/local string results from 7 registered handlers (`TOOL_HANDLERS`).
  - Outputs: Console transcript logs (`[You (voice)]: ...` / `[You (typed)]: ...`, `[Agent]: ...`), spoken audio via speakers, and `status_log.json` writes via `log_tool_call`.
- **Internal Logic & Algorithms**:
  - **Concurrent Voice + Typing Queue (`_keyboard_worker`, `_voice_worker`, `main`)**: Runs terminal `sys.stdin.readline()` and PyAudio capture on two daemon threads feeding a shared `queue.Queue[tuple[str, str]]` (`("typed", text)` / `("voice", text)`), letting users type exact repo slugs or commands simultaneously alongside voice. A `threading.Event` (`pause_event`) gates microphone capture while `run_turn()` + `speak()` run so speaker TTS cannot re-trigger the mic, and `record_utterance()` yields immediately if paused before speech starts. If no mic hardware is available (`OSError`), `_voice_worker` exits cleanly while typing remains active.
  - **Adaptive Energy VAD (`record_utterance`)**: Reads `CHUNK_FRAMES=512` (~32ms chunks at `16000Hz`). Samples `0.4s` of ambient noise at turn start (`calib_chunks`) and computes `threshold = max(350.0, mean_ambient_rms * 2.5)` to adapt to quiet rooms vs. noisy environments without tuning static thresholds. Once speech crosses `threshold`, recording continues until `SILENCE_SECS=1.2` consecutive quiet seconds or `MAX_RECORD_SECS=15.0`. Clips shorter than `MIN_SPEECH_SECS=0.25` are discarded as transient clicks/coughs (`return None`). Returns raw mono 16-bit signed linear PCM bytes (`tobytes()`).
  - **Cloud Whisper Large v3 (`build_asr_service`, `transcribe_audio`)**: Connects via `nvidia-riva-client` (`riva.client.Auth` + `ASRService`) to `grpc.nvcf.nvidia.com:443` with SSL, `function-id: b702f636-f60c-4a3d-a6f4-f3568c13bd7d`, and `authorization: Bearer <NVIDIA_API_KEY>`, sending `LINEAR_PCM` bytes (`16kHz`, mono, `enable_automatic_punctuation=True`) via `offline_recognize()`. Runs zero heavy ASR weights on the laptop.
  - **Multi-Step Tool Loop (`run_turn`)**: Maintains persistent conversation history `messages` (initialized with `SYSTEM_PROMPT`). Allows up to `5` consecutive LLM/tool round trips per user utterance (`tool_choice="auto"`, `temperature=0.2`, `max_tokens=512`). *Critical design insight*: NVIDIA NIM's `nvidia/nemotron-3.5-lightning-30b-a3b` shares `max_tokens` across internal `reasoning_content` and the final `tool_calls`/`content` payload. At `256` tokens, multi-tool disambiguation truncated inside reasoning (`finish_reason="length"`, `content=None`, defaulting to `"Done."`); raising `max_tokens` to `512` cured reasoning clipping while `SYSTEM_PROMPT` constrains spoken output length (`< 3 short sentences`).
  - **Dual-Path TTS (`speak`)**: Runs `edge-tts` (`en-US-AndrewNeural`) asynchronously into an in-memory `bytearray`, decodes MP3 frames with `av` (`PyAV`), resamples to `24kHz` signed 16-bit mono PCM via `av.AudioResampler`, and writes to a PyAudio output stream. Any exception (no internet, Azure endpoint timeout, codec/stream error) triggers offline `pyttsx3` fallback.
- **Key Technologies**: `nvidia-riva-client` (`whisper-large-v3` on NVCF Riva gRPC), `openai` SDK, `pyaudio`, `numpy`, `edge-tts`, `av`, `pyttsx3`, `requests`.
- **Edge Cases Handled**:
  - Rejects empty/1-char STT hallucinations (`len(text) < 2`), clean exit phrases (`"exit"`, `"quit"`, `"goodbye"`), graceful mic-unavailable fallback (`OSError` -> keyboard-only), and `SIGINT` graceful stop (`stop_event` + `voice_thread.join` before `pa.terminate()`).
  - Sanitizes LLM `"none"` / `"null"` / `"default"` string hallucinations on `branch` in `handle_run_tests` -> `"main"`, and missing `target_summary` in `handle_finch_escalate` -> `"current repository"`.
  - Uses explicit `timeout=95` on `_call_bridge` for slow spokes (`run_tests` and `workspace_action`) vs. default `45s` for fast ones (`band_notify`, `finch_escalate`).
  - Prompt disambiguation rule separates `"summarize a pull request (not a security audit)"` (`summarize_pr`) from `"security audit... including on a PR"` (`finch_escalate`) so phrases like *"Escalate a security audit for PR 1"* do not accidentally fire `summarize_pr`.

### 3.2 `voice_client.py` — Atomic Audit Logger, Base Handlers & Legacy Entrypoint
- **Responsibility**: Provides the thread-safe, secret-scrubbing audit logger (`log_tool_call`) and three direct-tool handlers (`handle_run_local_tests`, `handle_get_ci_status`, `handle_summarize_pr`) imported by `voice_client_nvidia.py`, while isolating the deprecated ElevenLabs startup loop inside `if __name__ == "__main__":`.
- **Inputs / Outputs**: Reads runtime secret values from `.env` (`_SECRET_KEYS`), accepts `(tool_name, parameters, output)`, and updates `status_log.json`.
- **Internal Logic & Algorithms**:
  - **Allowlist + Redaction (`_clean_text`, `log_tool_call`)**: Filters `parameters` strictly to `_ALLOWED_LOG_PARAMS` (`"test_command"`, `"pr_number"`, `"branch"`, `"message"`, `"instruction"`, `"target_summary"`), truncates parameter values to `100` chars and tool output to `200` chars, and replaces loaded secrets with `"[REDACTED]"`.
  - **Crash-Safe Atomic Write**: Acquires `_LOG_LOCK` (`threading.Lock`), loads existing array (resetting to `[]` if corrupted/missing), appends the new record, writes `status_log.json.tmp`, and commits via `os.replace()` — ensuring concurrent UI polling reads never observe half-written JSON.
- **Edge Cases Handled**: Validates `pr_number` integer coercion before calling `summarize_pr(int)`, prompts verbally for missing PR numbers, ignores `"none"/"null"/"default"` `test_command` placeholders, and recovers cleanly if `status_log.json` is empty or malformed.

### 3.3 `tools.py` — Local Runner & GitHub / Offline Fixture Module
- **Responsibility**: Executes local repo tests (`run_local_tests`) and read-only GitHub REST queries (`get_ci_status`, `summarize_pr`), with transparent offline replay (`DEMO_OFFLINE=1`).
- **Inputs / Outputs**: Reads `TEST_COMMAND`, `TEST_REPO_PATH`, `GITHUB_REPO`, `GITHUB_TOKEN`, and `DEMO_OFFLINE` from `.env`; reads JSON snapshots from `fixtures/ci_status.json` and `fixtures/pr_<N>.json`; returns single plain-English strings.
- **Internal Logic & Algorithms**:
  - `run_local_tests`: Splits command string with `cmd.split()`, invokes `subprocess.run(..., shell=False, cwd=TEST_REPO_PATH, encoding="utf-8", errors="replace", timeout=120)`, and slices the final `500` chars of `stdout + stderr`. Setting `encoding="utf-8", errors="replace"` prevents `UnicodeDecodeError` under Windows default `cp1252` codepages when test runners emit checkmarks (`✔`).
  - `_offline_enabled()`: Checks `os.getenv("DEMO_OFFLINE", "").strip() == "1"` dynamically per call so runtime or test overrides take effect without module reload.
- **Edge Cases Handled**: Handles `subprocess.TimeoutExpired`, `FileNotFoundError`, `requests.RequestException`, empty `workflow_runs` lists, missing offline PR fixture files (`No offline fixture cached for PR N.`), and malformed fixture JSON.

### 3.4 `server.py` — Authenticated FastAPI Orchestration Bridge
- **Responsibility**: Exposes local HTTP API endpoints (`/health`, `/tools/run-tests`, `/tools/band-notify`, `/tools/lyzr-workspace`, `/tools/finch-escalate`) bridging NIM tool calls to external services, sandboxes, and local CLI/skill tools.
- **Security Gate (`verify_bridge_secret`)**: Runs as a FastAPI `Depends(...)` guard on every `/tools/*` route. Rejects requests with `HTTP 401` if `BRIDGE_SECRET` is empty/unset (fail-closed) or if `x-bridge-secret` fails `hmac.compare_digest` (mitigating timing side-channels).
- **Endpoint Logic & Edge Cases**:
  1. **`POST /tools/run-tests` (Agent37)**:
     - Accepts `RunTestsRequest(branch: str | None = "main")`. Coerces `None` -> `"main"`, validates `BRANCH_RE = ^[A-Za-z0-9][A-Za-z0-9._/-]{0,59}$` and `".." not in branch` (preventing path traversal or shell metacharacter injection), and builds `cd /home/node/repo && git fetch origin && git checkout {shlex.quote(branch)} && git pull && node --test`.
     - Posts to `https://api.agent37.com/v1/instances/{instance_id}/exec` (`timeout=90`). `_extract_count()` extracts `tests <N>` and `fail <N>` via line-anchored regexes to produce spoken pass/fail summaries.
  2. **`POST /tools/band-notify` (Band AI)**:
     - `async def` route using `band_rest.AsyncRestClient(base_url=..., api_key=BAND_AGENT_KEY)`. Resolves room hierarchy (`req.room_id` -> `BAND_ROOM_ID` -> `list_agent_chats()[0].id`). Fetches bot identity via `get_agent_me()` (`self_id`) and participant list (`list_agent_chat_participants`). Band's REST API requires participant mentions on agent messages, so the handler filters `p.id != self_id` and prefers participants with `type == "Agent"` (waking IDE coding agents) before falling back to any human member.
  3. **`POST /tools/lyzr-workspace` (Lyzr AI SuperFlow)**:
     - Posts `{"workflow_id": workflow_id, "input": [{"message": instruction}]}` (or `{"message": instruction}` if no `workflow_id`) with `x-webhook-secret` (`timeout=45`).
     - Handles three upstream response shapes: plain text, synchronous JSON, or asynchronous `HTTP 202` `{"execution_id": "...", "status": "running"}`. When async with `LYZR_API_KEY` present, derives `{scheme}://{netloc}/api/executions/{exec_id}` from `LYZR_WEBHOOK_URL` using `urlparse` and polls every `1.5s` (`timeout=10` per GET) up to `time.monotonic() + 90.0`.
     - **Anti-Retry Timeout Guard**: On timeout overrun, returns `"Lyzr workspace timed out after 90 seconds."` instead of `"still running"` — previously `"still running"` caused Nemotron to immediately re-invoke `workspace_action`, burning double Lyzr credits. `_extract_lyzr_output()` traverses nested SuperFlow output maps (`outputs[node]["0"][0]["output"|"response"|"message"]`) and truncates at `350` chars.
  4. **`POST /tools/finch-escalate` (Finch Skill + CLI)**:
     - Calls `_run_finch_code_audit(TEST_REPO_PATH or cwd)` (if `finch_skills/code-security-audit/code_audit.py` exists) and `_check_finch_session()` (`finch status`, `15s` timeout).
     - `_collect_audit_files(repo_path, max_files=200, max_bytes=131072)` walks non-hidden directories excluding `.git`, `node_modules`, `.venv`, `venv`, `__pycache__`, `dist`, `build`, `.next`, `.vscode`, `coverage`, `finch_skills`, `.env*`, `.pem`/`.key`/`.p12`, and lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `status_log.json`). Reads remaining code/config/LICENSE files inline (UTF-8 with replacement), avoiding any file path leaks in its spoken summary by aggregating only scanned count, verdict (`block`/`review`/`pass`), severity counts, and top 2 rule labels (excluding `missing license` from top labels when higher findings exist).
     - **Hard Financial Guardrail**: Explicitly never executes `finch intent approve`. Still degrades gracefully if only `code_audit.py` succeeds (CLI unauthenticated) or only `finch status` succeeds (skill script absent).

### 3.5 `finch_skills/code-security-audit/code_audit.py` — Offline Static Security Scanner
- **Responsibility**: Self-contained, zero-dependency Python standard library (`argparse`, `json`, `re`, `sys`, `typing`) SAST-lite scanner sourced from Finch (`Skill ID 35`, MIT).
- **Inputs / Outputs**: Reads `{"mode": "audit", "files": [{"path": ..., "content": ...}]}` via file argument or `stdin`; outputs deterministic JSON `{"ok": true, ..., "data": {"findings": [...], "summary": {...}, "verdict": "block"|"review"|"pass"}}` (`exit 0`) or structured JSON error envelopes (`BAD_INPUT`, `UNKNOWN_MODE`, `INTERNAL`, `exit 1`, never printing Python tracebacks).
- **Internal Logic**: Scans every line against 10 compiled heuristic rules (`dangerous_eval`, `shell_injection`, `unsafe_deserialization`, `sql_injection` via `_sql_injection_guard`, `tls_verification_disabled`, `weak_hash`, `debug_enabled`, `cors_wildcard`, `bind_all_interfaces`, `insecure_random_for_token` via `_insecure_random_guard`) plus a repo-level `missing_license` check (`LICENSE` / `LICENSE.*`). Sorts deterministically by `(SEVERITY_RANK, path, line)`, sets verdict `block` if `high > 0`, `review` if `medium > 0`, else `pass`. Truncates code excerpts to `200` chars.

### 3.6 `frontend/` + `web_api.py` — React Workbench & FastAPI UI API
- **Responsibility**: Replaces the earlier Streamlit viewer with a full Vite + React `19` single-page developer workbench served directly by FastAPI (`GET /` -> `frontend/dist/index.html`, `/assets/*`) alongside loopback-guarded `/api/*` endpoints in [web_api.py](./web_api.py).
- **Internal Logic**: Combines a calm WebAudio 16kHz PCM WAV voice stage (`POST /api/voice-turn` -> Cloud Whisper v3 -> `run_turn()` + `/api/tts`), live `status_log.json` polling (`GET /api/logs` every `2` seconds with spoke filtering), a `Ctrl+K` command palette, structured Finch static audit cards (`POST /api/finch-audit`), multi-repo profile discovery (`GET /api/repos`), and direct action dispatchers (`POST /api/direct/*`).

---

## 4. Data Flow & Connections

### Connection Matrix & Communication Protocols
- **Process 1 (`voice_client_nvidia.py`) ↔ External APIs & Bridge**:
  - HTTPS OpenAI-compatible chat completions to `https://integrate.api.nvidia.com/v1`.
  - HTTPS GET to `api.github.com` (or local filesystem reads under `fixtures/` if `DEMO_OFFLINE=1`).
  - Local `subprocess.run` (`shell=False`) for `run_local_tests`.
  - Local HTTP JSON POST (`http://127.0.0.1:8000/tools/*` + `x-bridge-secret`) to `server.py`.
  - WebSocket/HTTPS audio stream to Microsoft Edge TTS (`edge-tts`) with local COM/SAPI5 IPC (`pyttsx3`) fallback.
- **Process 1 ↔ Process 2 (`server.py` + React UI) via Shared Storage & HTTP**:
  - Terminal calls log atomically to `status_log.json`, while the React workbench reads `GET /api/logs` every 2s from FastAPI (plus executes browser mic/chat/spoke triggers directly via `/api/*`).
- **Process 3 (`server.py`) → External Cloud & Local Subprocess Spokes**:
  - HTTPS POST to Agent37 (`/v1/instances/{id}/exec`, Bearer auth).
  - Async HTTPS REST via `band-client-rest` (`app.band.ai`, Bearer/API key auth).
  - HTTPS webhook POST + GET execution polling loop (`inference.studio.lyzr.ai`, `x-webhook-secret` + `x-api-key`).
  - Local stdin/stdout JSON pipe to `code_audit.py` and local CLI subprocess (`finch status`).

### End-to-End Multi-Tool Sequence & Failure/Fallback Paths

The sequence below traces a realistic developer voice turn (*"Run tests in the sandbox, run a security audit, and check my emails via Lyzr"*) including authentication, async polling, logging, and fallback paths:

```mermaid
sequenceDiagram
    actor Dev as Developer Mic/Speaker
    participant VC as voice_client_nvidia.py
    participant STT as NVIDIA Whisper v3 (Riva gRPC)
    participant NIM as NVIDIA NIM API
    participant Br as server.py (:8000)
    participant A37 as Agent37 VM
    participant Audit as code_audit.py + finch CLI
    participant Lyzr as Lyzr SuperFlow
    participant Log as status_log.json / React UI

    Dev->>VC: Speak command (16kHz PCM, RMS calibrated)
    VC->>STT: offline_recognize(PCM bytes, function-id whisper-large-v3)
    STT-->>VC: transcript text
    VC->>NIM: Chat completion (messages + TOOLS_SCHEMA, max_tokens=512)

    alt Reasoning & Tool Dispatch (up to 5 rounds)
        NIM-->>VC: tool_call run_tests(branch="main")
        VC->>Br: POST /tools/run-tests (x-bridge-secret)
        Br->>Br: verify_bridge_secret (hmac.compare_digest) & regex/shlex check
        alt Invalid secret or branch
            Br-->>VC: 401 Unauthorized OR {"status":"error"}
        else Valid request
            Br->>A37: POST /instances/{id}/exec (node --test, timeout=90s)
            A37-->>Br: exit_code=0, stdout
            Br-->>VC: {"status":"passed", "summary":"All 1 test passed..."}
        end
        VC->>Log: log_tool_call() atomic os.replace (scrubbed, <=200 chars)

        NIM-->>VC: tool_call finch_escalate(target_summary="project")
        VC->>Br: POST /tools/finch-escalate (x-bridge-secret)
        Br->>Audit: Pipe inline repo JSON (skips .env*/venv/node_modules) -> code_audit.py
        Br->>Audit: Subprocess finch status (never finch intent approve)
        Audit-->>Br: verdict="block" + production session active
        Br-->>VC: {"status":"block", "summary":"Finch Code Security Audit scanned 67 files..."}
        VC->>Log: log_tool_call() -> status_log.json

        NIM-->>VC: tool_call workspace_action(instruction="emails & calendar")
        VC->>Br: POST /tools/lyzr-workspace (client timeout=95s)
        Br->>Lyzr: POST /api/workflows/execute (x-webhook-secret)
        Lyzr-->>Br: HTTP 202 {"execution_id":"...", "status":"running"}
        loop Every 1.5s up to 90.0s deadline
            Br->>Lyzr: GET /api/executions/{id} (x-api-key)
            Lyzr-->>Br: status="running" | "success" | "failed"
        end
        alt Timed out at 90s
            Br-->>VC: {"status":"error", "summary":"Lyzr workspace timed out after 90 seconds."}
        else Succeeded
            Br-->>VC: {"status":"ok", "summary":"..."}
        end
        VC->>Log: log_tool_call() -> React Activity Log updates within 2s
    end

    NIM-->>VC: Plain-English spoken summary (<3 sentences)
    VC->>VC: Synthesize via edge-tts + PyAV
    alt Offline or edge-tts failure
        VC->>Dev: Fallback speech via pyttsx3 (Windows SAPI5)
    else Edge TTS succeeded
        VC->>Dev: Play 24kHz PCM via PyAudio headphones/speakers
    end
```

---

## 5. Tech Stack Summary

| Component | Technology & Version | Why This Choice Was Made |
| :--- | :--- | :--- |
| **Language & Runtime** | Python `3.11.9` + React `19` / Vite `6` | Python powers FastAPI, audio/Riva clients, and subprocess tools cleanly; Vite + React provides a crisp modular SPA built into `frontend/dist/` and served straight from FastAPI. |
| **Cloud STT** | NVIDIA Cloud `whisper-large-v3` (`nvidia-riva-client` `2.28.0`) + `pyaudio` `0.2.14` + `numpy` `2.4.6` | Uses your existing `NVIDIA_API_KEY` over NVCF Riva gRPC (`grpc.nvcf.nvidia.com:443`) for higher transcription accuracy without loading Whisper models onto laptop CPU/RAM. |
| **LLM Tool Router** | NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`) via `openai` `3.60.0` | Standard OpenAI SDK drop-in compatibility with strong function calling latency, allowing low-friction switching via `NVIDIA_MODEL` or `base_url`. |
| **TTS Engine** | `edge-tts` `7.3.1` + `av` `18.1.1` + `pyttsx3` `2.99` fallback | Free high-clarity neural voice (`en-US-AndrewNeural`) when online without API keys, paired with deterministic OS-level SAPI5 voice output if offline. |
| **Bridge & API** | `fastapi` `0.165.0` + `uvicorn` `0.55.0` + `pydantic` `2.14.4` | Serves both authenticated `/tools/*` bridge endpoints and loopback-guarded `/api/*` UI endpoints + static React assets from one process. |
| **Web Workbench** | React `19` + Vite (`frontend/`) + `status_log.json` | Replaces the limited Streamlit script with a calm monochrome developer cockpit featuring live `2s` log polling, browser mic capture, `Ctrl+K` actions, and direct spoke tabs. |
| **Cloud Sandbox** | Agent37 REST API (`/v1/instances/{id}/exec`) | Persistent isolated Linux container VM with auto-sleep (`Node v24` / `/home/node/repo`) keeps destructive branch switches and test suites off the host developer machine. |
| **Agent Collaboration** | Band AI (`band-client-rest` `0.0.57`) | Structured agent-to-agent room `@mentions` let voice alerts wake IDE coding agents in shared rooms rather than just dumping logs to passive Slack channels. |
| **Workspace Agent** | Lyzr AI (`DevFlow Coordinator` on Gemini 3.5 Flash + SuperFlow) | Encapsulates GitHub, Gmail, and Google Calendar OAuth tokens + tool reasoning behind one managed webhook instead of maintaining three separate OAuth flows and token stores in Python. |
| **Security & Esc.** | Finch (`@finchtech/cli` `0.7.2`) + MIT `code-security-audit` (`0.1.0`) | Pairs a verified zero-dependency offline regex scanner (`code_audit.py`) with wallet session readiness checks while keeping financial transactions physically outside automated reach. |
| **Video Production** | AdaL (`adalagent.ai`) *(offline)* | Decouples hackathon presentation editing from runtime code so video production adds zero runtime latency, failure modes, or dependencies. |

---

## 6. Current Limitations

Deep inspection of the current codebase reveals several concrete architectural constraints and technical debt items:

1. **Shared-Loop Synchronous Blocking in `voice_client_nvidia.py`**:
   - Audio recording, STT, LLM + bridge HTTP calls (up to `95s` for Lyzr/Agent37), and TTS playback all execute sequentially on the main thread. There is **no barge-in/interruption** during TTS playback and **no echo cancellation** beyond physical separation (headphones) or user waiting before speaking.
   - `messages` grows without bound across turns inside `main()`. After extended sessions with multi-tool JSON payloads, prompt tokens steadily climb and can increase latency or eventually hit context limits.
2. **Threadpool Starvation Risk & Unpooled HTTP Clients in `server.py`**:
   - `api_lyzr_workspace` and `api_run_tests` are synchronous `def` routes using `requests` and `time.sleep(1.5)` inside loops (up to `90s`). Under concurrent traffic, FastAPI's AnyIO worker threadpool (`40` default threads) would quickly saturate compared to true `async def` + `httpx.AsyncClient` + `asyncio.sleep()`.
   - `api_band_notify` instantiates a fresh `AsyncRestClient(...)` on every invocation without closing underlying transport sessions cleanly via an async context manager or lifespan-managed client.
3. **Partial Secret-Scrubbing Coverage in `voice_client.py` & Import Coupling**:
   - `_SECRET_KEYS` in [voice_client.py](./voice_client.py#L17-L20) omits `NVIDIA_API_KEY` and `BRIDGE_SECRET`. While `_ALLOWED_LOG_PARAMS` and bridge generic fallback messages prevent leakage in normal runs, an unexpected raw exception containing those two keys would not be scrubbed by `_clean_text()`.
   - `voice_client.py` imports `elevenlabs` packages unconditionally at module top level even though `voice_client_nvidia.py` only needs `log_tool_call` and the three pure Python handlers — forcing `elevenlabs==2.80.0` in [requirements.txt](./requirements.txt) purely as an import-time dependency.
4. **Static Audit Coverage Bounds & Single-Repo Coupling**:
   - `_collect_audit_files()` caps collection at `max_files=200` and `max_bytes=131072` in deterministic alphabetical `os.walk()` order, silently skipping file `201+` in larger monorepos and ignoring files like `.sh`, `.go`, `.rs`, or `.tf`.
   - `code_audit.py` is strictly line-by-line regex SAST-lite: multi-line SQL queries or indirect `eval` aliases evade detection, while test strings matching `0.0.0.0` or `random.randint` + `"token"` trigger false positives.
   - Both `run_local_tests` and `_run_finch_code_audit` target one global `TEST_REPO_PATH` from `.env`, and Agent37 hardcodes `/home/node/repo && ... && node --test` rather than parameterizing project test commands per repository.
5. **Single-File JSON Persistence (`status_log.json`) & Polling**:
   - `log_tool_call()` parses and re-serializes the entire `status_log.json` array on every invocation ($O(N)$ I/O per write, bounded only manually), while the React frontend polls `GET /api/logs` every `2` seconds instead of pushing live events over Server-Sent Events (SSE) or WebSockets.
6. **Command Tokenization & Hardcoded Execution Target**:
   - `tools.run_local_tests()` parses `cmd.split()` rather than `shlex.split(..., posix=False)` (on Windows), which breaks commands containing spaces inside quoted paths.

---

## 7. Potential Improvements (with Trade-Offs)

| Area | Proposed Improvement | Why & Trade-Offs |
| :--- | :--- | :--- |
| **Bridge Concurrency** | Convert `server.py` external calls (`api_run_tests`, `api_lyzr_workspace`) to `async def` using a lifespan-shared `httpx.AsyncClient` and `await asyncio.sleep(1.5)`, plus proper `async with AsyncRestClient(...)` cleanup. | **Gain**: Eliminates threadpool blocking during 60–90s Lyzr/Agent37 waits and reuses TLS connection pools cleanly.<br>**Trade-off**: Introduces async test setup (`pytest-asyncio` / `httpx.MockTransport`) and requires careful cleanup in FastAPI lifespan hooks; unnecessary if usage strictly stays single-developer sequential voice turns. |
| **Logger & Dependency Decoupling** | Extract `log_tool_call()` into a standalone `audit_log.py` module, add `NVIDIA_API_KEY` and `BRIDGE_SECRET` to `_SECRET_KEYS`, and switch `status_log.json` to SQLite (`WAL` mode) or bounded JSON Lines (`.jsonl`) tailing. | **Gain**: Drops the forced `elevenlabs` dependency from the NVIDIA runtime, closes the two remaining secret-scrub gaps, and switches logging from $O(N)$ rewrites to $O(1)$ appends.<br>**Trade-off**: `.jsonl` or SQLite requires migrating `web_api.py`'s JSON reader; JSON Lines is simpler than SQLite while preserving human readability. |
| **Context Window & Audio Responsiveness** | Bound `messages` in `run_turn()` with a sliding history window (system prompt + last `N` turns) and optionally add push-to-talk / WebRTC VAD echo suppression. | **Gain**: Prevents token bloat and latency creep over long coding sessions, and improves noisy-room barge-in.<br>**Trade-off**: Truncating older turns drops earlier PR/branch references unless summarized; push-to-talk trades pure hands-free convenience for bulletproof noise immunity. |
| **Diff-Aware Security Auditing** | Add an optional PR-diff / `git diff --name-only` mode to `_collect_audit_files()` before hitting the `200`-file cap. | **Gain**: Ensures PR security escalation (*"Escalate a security audit for PR 1"*) prioritizes modified files even in huge monorepos instead of truncating alphabetically at file 200.<br>**Trade-off**: Loses full-repo baseline context unless combined with repo-level rules (`LICENSE`), and requires matching `PR` changed-file retrieval from GitHub or local `git`. |
| **Unified Automated Test Suite** | Add a `tests/` directory (`pytest`) mocking NIM, GitHub, Agent37, Band, and Lyzr transports alongside `TestClient(app)` unit tests (covering auth failures, branch validation, Lyzr timeouts, and `code_audit.py` integration). | **Gain**: Verifies regressions in <2 seconds with zero API credits spent.<br>**Trade-off**: Requires maintaining mock fixtures alongside real API contracts (already partially seeded by `fixtures/`). |

---

## 8. Future Scope

1. **Async Long-Running Job Notifications + Voice Barge-In**:
   - *Direction*: Return immediate acknowledgement for 45–90s Lyzr/Agent37 operations (*"Running sandbox tests and Lyzr workspace check — I'll speak as each finishes"*) while streaming results via an `asyncio.Queue` into TTS as soon as each spoke completes.
   - *Implementation sketch*: Replace `voice_client_nvidia.py`'s synchronous `main()` loop with an async event loop running mic capture, background `asyncio.Task` bridge calls, and a prioritized audio playback worker.
2. **PR-Scoped Diff Auditing & Automatic Fix Handoff Loop**:
   - *Direction*: When `finch_escalate` targets a specific PR (`"Escalate a security audit for PR 1"`), pull only that PR's changed files from GitHub REST API, run `code_audit.py`, and offer a voice-confirmed escalation (*"Want me to send those two high findings to Band AI for your coding agent?"*).
   - *Implementation sketch*: Extend `AuditRequest` with `pr_number: int | None`, reuse `GITHUB_TOKEN` to fetch `/pulls/{pr_number}/files` + file contents, scan inline via `code_audit.py`, and return structured findings for `band_notify`.
3. **Real Finch Remote MCP Integration (`https://www.finchtech.ai/mcp`)**:
   - *Direction*: Move beyond local single-skill scanning (`code-security-audit`) to dynamic discovery of free/specialist Finch skills or staged intents via Finch Remote MCP OAuth, still keeping `finch intent approve` strictly in the human's terminal.
   - *Implementation sketch*: Authorize an MCP client session with `finch mcp authorize`, query matching skills/agents from the MCP catalog in `/tools/finch-escalate`, optionally download free skills (`finch skill download`), and report `finch intent show <ID>` metadata for manual sign-off.
4. **Multi-Repo Workspace Profiles & Parameterized Test Runners**:
   - *Direction*: Allow switching target repositories by voice (*"Switch project to dailykart-api and run pytest"*).
   - *Implementation sketch*: Replace single `.env` `TEST_REPO_PATH` / `GITHUB_REPO` / `/home/node/repo` constants with a `repos.yaml` registry mapping short project aliases (`dailykart`, `orchestrator`) to local path, GitHub slug, test command, and Agent37 working directory.
5. **SSE / WebSocket Token & Log Streaming**:
   - *Direction*: Upgrade React polling (`GET /api/logs`) and blocking turn calls to live Server-Sent Events (SSE) so tool progress badges, partial NIM text, and staged Finch intent banners stream in real time as spokes finish.
   - *Implementation sketch*: Add a FastAPI `StreamingResponse` endpoint subscribing to an in-process broadcast queue fed by `log_tool_call()` and connect `EventSource` in `frontend/src/App.jsx`.

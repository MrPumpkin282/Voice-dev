# Voice-Controlled Developer Workflow Orchestrator

A hands-free, local-first voice assistant that unifies everyday engineering workflows behind natural speech. Speak plain English to run local tests, inspect GitHub CI and pull requests, execute isolated test runs in an **Agent37** cloud sandbox, hand off alerts to an IDE coding agent in **Band AI**, query Gmail/Calendar/GitHub through **Lyzr AI**, and run offline static security scans + wallet readiness checks with **Finch** — with every tool call streamed atomically to a live **React + FastAPI developer workbench** and spoken back cleanly.

![NVIDIA Voice Architecture (v3)](./architecture_nvidia.png)

---

## Why This Project Exists

Modern developer workflows span fragmented interfaces: terminals, GitHub PR tabs, cloud test runners, IDE chat panes, inbox/calendar tabs, and security/audit gates. Switching context breaks focus — and hosted all-in-one voice platforms burn metered audio credits quickly.

This project solves both problems with a **decoupled hub-and-spoke architecture**:
- **Unlimited cloud speech I/O**: **NVIDIA NVCF Riva `whisper-large-v3`** runs speech-to-text on NVIDIA's infrastructure using your existing `NVIDIA_API_KEY` (no local model weights), and `edge-tts` / `pyttsx3` handles speech synthesis with zero per-minute voice fees.
- **One intelligent voice router**: **NVIDIA NIM** (`nvidia/nemotron-3.5-lightning-30b-a3b`) selects across 7 developer tools and compresses technical results into short, plain-language spoken replies (never reading raw stack traces or file paths).
- **Isolated specialist spokes**: Each external capability stays decoupled behind clear boundaries ([tools.py](./tools.py) for local/GitHub work, [server.py](./server.py) for authenticated cloud/CLI spokes, [web_api.py](./web_api.py) for the React workbench, and **AdaL** offline for demo post-production).

---

## Architecture Overview

1. **Audio Capture & Cloud STT** ([voice_client_nvidia.py](./voice_client_nvidia.py)): `pyaudio` samples `0.4s` of ambient noise to set an adaptive RMS threshold (`max(350.0, mean * 2.5)`), records speech (`16kHz`, `1.2s` silence stop, `15s` cap), and transcribes via **NVIDIA NVCF Riva `whisper-large-v3`** (gRPC, `function-id: b702f636-f60c-4a3d-a6f4-f3568c13bd7d`) using your `NVIDIA_API_KEY`.
2. **Intent & Tool Routing**: `run_turn()` sends conversation history plus `TOOLS_SCHEMA` (`7` tools) to **NVIDIA NIM** (`https://integrate.api.nvidia.com/v1`, `temperature=0.2`, `max_tokens=512`, up to `5` tool-calling steps per turn).
3. **Dispatch Layer**:
   - **Local / GitHub Tools** ([tools.py](./tools.py)): `run_local_tests`, `get_ci_status`, and `summarize_pr` execute directly (with `DEMO_OFFLINE=1` fixture fallback via [fixtures/](./fixtures)).
   - **Authenticated FastAPI Bridge** ([server.py](./server.py), port `8000`, `x-bridge-secret` header): Dispatches `run_tests` (**Agent37**), `band_notify` (**Band AI**), `workspace_action` (**Lyzr AI**), and `finch_escalate` (**Finch**).
   - **React Workbench API** ([web_api.py](./web_api.py), port `8001`): Serves the built Vite + React 19 SPA (`frontend/dist/`) and exposes loopback-guarded `/api/*` endpoints for browser mic capture, chat, log streaming, and direct spoke actions.
4. **Live Observability**: `log_tool_call()` in [voice_client.py](./voice_client.py) scrubs secrets, filters inputs to safe allowlisted keys, caps outputs at `200` chars, and writes atomically via `os.replace` to `status_log.json`. The React workbench polls `GET /api/logs` every `2` seconds; [dashboard.py](./dashboard.py) (Streamlit) also reads `status_log.json` for a terminal-based view.
5. **Spoken Synthesis (TTS)**: `edge-tts` (`en-US-AndrewNeural`) streams MP3 audio decoded via PyAV (`av`) to `pyaudio`, with automatic fallback to Windows SAPI5 (`pyttsx3`) when offline.

---

## How Every Stack Is Used in This Project

### 1. NVIDIA Cloud Whisper (`whisper-large-v3` via NVCF Riva gRPC) + `pyaudio` + `numpy` — Zero-Cost Voice Input
- **Role**: Replaces cloud metered STT so unlimited spoken commands cost zero credits and never hit SaaS session quotas. Runs on NVIDIA's infrastructure using your existing `NVIDIA_API_KEY` — no heavy Whisper weights on your laptop.
- **How it works**: `record_utterance()` continuously calibrates ambient mic noise before capturing speech, converts PCM int16 frames to normalized float32 NumPy arrays, and sends raw `LINEAR_PCM` bytes (`16kHz`, mono) to `grpc.nvcf.nvidia.com:443` with SSL, `function-id: b702f636-f60c-4a3d-a6f4-f3568c13bd7d`, and `authorization: Bearer <NVIDIA_API_KEY>` via `nvidia-riva-client` (`riva.client.ASRService.offline_recognize()`).

### 2. NVIDIA NIM (`openai` SDK) — Orchestration Brain & Spoken Summarizer
- **Role**: Acts as the central function-calling router (`nvidia/nemotron-3.5-lightning-30b-a3b`, configurable via `NVIDIA_MODEL`).
- **How it works**: Given `SYSTEM_PROMPT` and `TOOLS_SCHEMA`, NIM decides which tool(s) to invoke, handles disambiguation (e.g., asking for a PR number if omitted while routing PR security audits cleanly to `finch_escalate`), and summarizes responses into 1–3 concise spoken sentences.

### 3. `edge-tts` + `PyAV` (`av`) + `pyttsx3` — Dual Neural/Offline Voice Output
- **Role**: Delivers natural voice replies online with automatic offline resilience.
- **How it works**: `speak()` synthesizes `en-US-AndrewNeural` via `edge-tts`, resamples to `24kHz` mono PCM using PyAV, plays through `pyaudio`, and transparently falls back to `pyttsx3` (local OS TTS) if offline or audio streaming fails.

### 4. FastAPI + Uvicorn ([server.py](./server.py)) + Optional `ngrok` — Authenticated Hub
- **Role**: Separates local mic/UI processes from cloud API credentials, shell commands, and webhook secrets.
- **How it works**: Exposes `GET /health` and four `x-bridge-secret` protected endpoints (`hmac.compare_digest`), normalizes inputs with Pydantic (`RunTestsRequest`, `BandNotifyRequest`, `WorkspaceRequest`, `AuditRequest`), and optionally pairs with `ngrok http 8000` if external services need inbound webhook access.

### 5. GitHub REST API + Offline Fixtures ([tools.py](./tools.py)) — Repo Awareness & Demo Backup
- **Role**: Provides fast read-only checks on CI builds and pull requests, plus instant offline replay.
- **How it works**:
  - Live mode (`DEMO_OFFLINE=0`): Queries `api.github.com/repos/{GITHUB_REPO}/actions/runs` and `/pulls/{pr_number}`.
  - Offline mode (`DEMO_OFFLINE=1`): Reads real captured snapshots in [fixtures/ci_status.json](./fixtures/ci_status.json) and [fixtures/pr_1.json](./fixtures/pr_1.json) so CI and PR demos never stall on venue Wi-Fi.

### 6. Agent37 (`POST /tools/run-tests`) — Isolated Cloud Test Sandbox
- **Role**: Safely checks out branches and executes project tests away from your local working tree.
- **How it works**: Validates `branch` against `^[A-Za-z0-9][A-Za-z0-9._/-]{0,59}$` (rejecting `..`), quotes it with `shlex.quote`, and posts `cd /home/node/repo && git fetch origin && git checkout <branch> && git pull && node --test` to `https://api.agent37.com/v1/instances/{AGENT37_INSTANCE_ID}/exec` (`90s` server / `95s` client timeout to accommodate auto-sleeping sandbox wakeups). `_extract_count()` parses pass/fail counts into one plain sentence.

### 7. Band AI (`POST /tools/band-notify`) — Coding-Agent Hand-Off Layer
- **Role**: Connects hands-free voice commands to IDE coding agents (such as Cursor or Claude Code) collaborating inside a shared Band AI room.
- **How it works**: Uses `band-client-rest` (`AsyncRestClient`) authenticated with `BAND_AGENT_KEY`. It resolves `room_id` (from request, `BAND_ROOM_ID`, or `list_agent_chats()`), looks up self identity via `get_agent_me()`, fetches room participants, and automatically `@mention`s another `Agent` in the room (falling back to any non-self participant so Band's participant-mention constraint succeeds).

### 8. Lyzr AI (`POST /tools/lyzr-workspace`) — Governed Multi-App Workspace Brain
- **Role**: Offloads multi-app OAuth orchestration across **GitHub**, **Gmail**, and **Google Calendar** into Lyzr Studio instead of maintaining three separate OAuth flows inside Python.
- **How it works**:
  - Calls the **Lyzr SuperFlow** webhook (`LYZR_WEBHOOK_URL`) for the `DevFlow Coordinator` agent (running **Gemini 3.5 Flash** with connected GitHub, Gmail, and Google Calendar tools) using `{"workflow_id": LYZR_WORKFLOW_ID, "input": [{"message": instruction}]}` and `x-webhook-secret`.
  - Because multi-tool SuperFlow runs return HTTP `202` (`running`) asynchronously and typically finish in `40–65`s, [server.py](./server.py) polls `GET {origin}/api/executions/{execution_id}` with `x-api-key` every `1.5`s up to a `90.0`s deadline (`95`s client HTTP timeout).
  - `_extract_lyzr_output()` extracts clean plain text from nested `outputs` nodes and returns a terminal timeout message if `90`s elapses so NVIDIA NIM does not auto-retry and spend extra Lyzr credits.

### 9. Finch (`POST /tools/finch-escalate`) — Free Security Audit Skill + Human-Gated Marketplace
- **Role**: Demonstrates two real Finch capabilities with **zero payment**: local security auditing using a free Skill acquired from `finchtech.ai`, plus wallet/session verification via `@finchtech/cli`.
- **How it works**:
  1. **Offline Code Security Audit Skill** ([finch_skills/code-security-audit/code_audit.py](./finch_skills/code-security-audit/code_audit.py)): Audited MIT-licensed Python standard-library scanner (`network: false`, zero file writes, zero env access). `_collect_audit_files()` gathers non-secret repository files from `TEST_REPO_PATH` (explicitly skipping `.env*`, `.pem`, `.key`, `.p12`, `.git`, `node_modules`, `venv`, `finch_skills`, and lockfiles) and runs `code_audit.py` across `11` heuristic rules (`dangerous_eval`, `shell_injection`, `unsafe_deserialization`, `sql_injection`, `tls_verification_disabled`, `weak_hash`, `debug_enabled`, `cors_wildcard`, `bind_all_interfaces`, `insecure_random_for_token`, `missing_license`), returning a `block` / `review` / `pass` verdict and severity breakdown.
  2. **Finch Wallet Session + Hard Guardrail**: `_check_finch_session()` runs `finch status` to verify the active production session (`FINCH_CHAIN_ID=56`). **Never calls `finch intent approve`** — any paid specialist follow-up remains strictly manual (`finch intent show` / `finch intent approve`).

### 10. Streamlit (`dashboard.py`) + `status_log.json` — Real-Time Audit Dashboard
- **Role**: Gives instant visual feedback alongside audio replies during live usage and hackathon demos.
- **How it works**: `dashboard.py` polls `status_log.json` every `2` seconds and renders the newest `50` tool calls (`timestamp`, `tool`, `input`, `output`) with secrets redacted.

### 11. AdaL (`adalagent.ai`) — Offline Demo Video Post-Production
- **Role**: Used **strictly offline after recording** — never imported or called by runtime Python code.
- **How it works**: Takes your recorded screen session (live terminal voice loop + auto-refreshing React workbench) together with [architecture_nvidia.png](./architecture_nvidia.png) to edit and export the final ~60-second hackathon showcase video.

### 12. React 19 + Vite + FastAPI (`frontend/` + [web_api.py](./web_api.py)) — Developer Workbench
- **Role**: Replaces the earlier Streamlit viewer with a full single-page developer cockpit served directly by FastAPI (`GET /` → `frontend/dist/index.html`, `/assets/*`) alongside loopback-guarded `/api/*` endpoints.
- **How it works**: Combines a calm WebAudio 16kHz PCM WAV voice stage (`POST /api/voice-turn` → Cloud Whisper v3 → `run_turn()` + `/api/tts`), live `status_log.json` polling (`GET /api/logs` every `2` seconds with spoke filtering), a `Ctrl+K` command palette, structured Finch static audit cards (`POST /api/finch-audit`), multi-repo profile discovery (`GET /api/repos`), and direct action dispatchers (`POST /api/direct/*`). The SPA is built with `npm run build` in `frontend/` and served statically — no separate Node process needed at runtime.

### Legacy Reference (`voice_client.py`)
- [voice_client.py](./voice_client.py) originally hosted the ElevenLabs Conversational AI front door before the project migrated to the local Whisper + NVIDIA NIM + `edge-tts` stack to eliminate ElevenLabs monthly credit limits. Today it remains imported by [voice_client_nvidia.py](./voice_client_nvidia.py) for shared secret-scrubbing `log_tool_call()` and local/GitHub tool handlers, while its ElevenLabs startup code stays isolated under `if __name__ == "__main__":`.

---

## End-to-End Developer Workflow Example

A single hands-free debugging & release check across all spokes looks like this:

1. *"Summarize PR number 1."* → `summarize_pr` queries GitHub REST API and summarizes file/line changes.
2. *"Run tests in the Agent37 sandbox on main."* → `run_tests` runs `node --test` cleanly inside the remote sandbox VM and speaks the pass count.
3. *"Run a code security audit on my project."* → `finch_escalate` runs Finch's local `code_audit.py` across repository files, catches issues (`block`: e.g., disabled TLS verification / `eval`), checks `finch status`, and states that paid escalation stays manual.
4. *"Tell my Band room the security audit found two high issues."* → `band_notify` `@mention`s your coding agent inside the shared Band room to pick up the fix.
5. *"Check my urgent unread emails and calendar events today using Lyzr."* → `workspace_action` runs `DevFlow Coordinator` via Lyzr SuperFlow across Gmail and Google Calendar and speaks back blockers/schedule.
6. Every call appears within 2 seconds in the **React Workbench** ([web_api.py](./web_api.py) at `http://localhost:8001`) and **Streamlit** ([dashboard.py](./dashboard.py)), and screen recordings + [architecture_nvidia.png](./architecture_nvidia.png) are compiled into the demo video in **AdaL**.

---

## Tech Stack Versions

| Layer | Packages / Tools | Notes |
| :--- | :--- | :--- |
| **Runtime** | Python `3.11.9` | Tested on Windows 11 (`venv`) |
| **Cloud STT** | NVIDIA NVCF Riva `whisper-large-v3` (`nvidia-riva-client==2.28.0`), `pyaudio==0.2.14`, `numpy==2.4.6` | Uses your `NVIDIA_API_KEY` over gRPC (`grpc.nvcf.nvidia.com:443`); no local model weights |
| **LLM Tool Router** | NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`) via `openai==3.60.0` | Standard OpenAI SDK drop-in compatibility with strong function calling latency |
| **TTS Engine** | `edge-tts==7.3.1` + `av==18.1.1` + `pyttsx3==2.99` fallback | Free high-clarity neural voice (`en-US-AndrewNeural`) when online; deterministic OS-level SAPI5 if offline |
| **Bridge & API** | `fastapi==0.165.0`, `uvicorn==0.55.0`, `pydantic==2.14.4`, `requests==2.34.2`, `python-dotenv==1.2.4` | Serves authenticated `/tools/*` bridge + loopback-guarded `/api/*` UI endpoints + static React assets |
| **Web Workbench** | React `19` + Vite `6` (`frontend/`) + `status_log.json` | Calm monochrome developer cockpit: live `2s` log polling, browser mic capture, `Ctrl+K` actions, direct spoke tabs |
| **Legacy UI** | `streamlit==1.67.0` | Auto-refresh (`2s`) status table (Terminal 2 fallback) |
| **Cloud Sandbox** | Agent37 REST API (`/v1/instances/{id}/exec`) | Persistent isolated Linux container VM with auto-sleep (`Node v24` / `/home/node/repo`) |
| **Agent Collaboration** | Band AI (`band-client-rest==0.0.57`) | Structured agent-to-agent room `@mentions` wake IDE coding agents in shared rooms |
| **Workspace Agent** | Lyzr AI (`DevFlow Coordinator` on Gemini 3.5 Flash + SuperFlow) | Encapsulates GitHub, Gmail, Google Calendar OAuth + tool reasoning behind one managed webhook |
| **Security & Esc.** | Finch (`@finchtech/cli` `0.7.2`) + MIT `code-security-audit` (`0.1.0`) | Zero-dependency offline regex scanner + wallet session readiness; financial transactions stay manual |
| **Video Production** | AdaL (`adalagent.ai`) *(offline)* | Decouples hackathon presentation editing from runtime code |
| **Legacy Voice** | `elevenlabs==2.80.0` | Deprecated `voice_client.py` `__main__` mode only |

---

## Repository Structure

```text
.
├── .env                                # Local secrets & config (gitignored; never commit)
├── .env.example                        # Safe environment template with placeholders
├── .gitignore                          # Excludes .env*, venv/, __pycache__/, *.pyc, .pytest_cache/, status_log*
├── architecture_nvidia.png             # System architecture diagram (used in README & AdaL video)
├── dashboard.py                        # Streamlit live status viewer reading status_log.json (legacy UI)
├── requirements.txt                    # Pinned Python dependencies for venv setup
├── server.py                           # FastAPI authenticated bridge server (/health, /tools/*)
├── status_log.json                     # Atomic JSON audit log of tool executions (gitignored)
├── tools.py                            # Local test runner, GitHub CI/PR helpers, DEMO_OFFLINE fixtures
├── voice_client.py                     # Shared secret-scrubbing logger, base handlers, legacy ElevenLabs main
├── voice_client_nvidia.py              # Main voice loop: Cloud Whisper STT + NVIDIA NIM + 7 tools + TTS
├── web_api.py                          # FastAPI React workbench API (/api/*, serves frontend/dist/)
├── frontend/                           # React 19 + Vite 6 developer workbench (source)
│   ├── src/
│   │   ├── components/                 # VoiceStage, VoiceOrb, Transcript, CommandBar, etc.
│   │   ├── hooks/                      # useOrchestrator, useOrbMotion
│   │   ├── lib/orchestrator.js         # Central WebSocket/HTTP bridge to web_api.py
│   │   ├── App.jsx, main.jsx, index.css
│   ├── public/logos/                   # Brand assets (NVIDIA, Lyzr, GitHub, Finch, Band, Agent37)
│   ├── package.json, vite.config.js
│   └── dist/                           # Built SPA (served by web_api.py at GET /)
├── finch_skills/
│   └── code-security-audit/            # Audited Finch MIT skill (offline stdlib SAST-lite scanner)
│       ├── code_audit.py               # Offline regex scanner emitting pass / review / block verdicts
│       ├── SKILL.md                    # Skill specification & schema guide
│       ├── skill.json                  # Input/output JSON schemas & offline permission manifest
│       ├── judge_rules.yaml            # Acceptance constraints
│       ├── requirements.txt            # Python standard library only
│       ├── README.md                   # Upstream skill usage notes
│       ├── LICENSE                     # MIT License
│       └── examples/                   # audit.json & audit_clean.json fixtures
├── skills/
│   └── code-security-audit/            # Mirror of finch_skills/ for local development
│       ├── code_audit.py
│       ├── SKILL.md
│       ├── skill.json
│       ├── judge_rules.yaml
│       ├── requirements.txt
│       ├── README.md
│       ├── LICENSE
│       ├── examples/
│       └── .gitignore
└── fixtures/
    ├── ci_status.json                  # Captured GitHub Actions workflow runs response for DEMO_OFFLINE=1
    ├── pr_1.json                       # Captured GitHub PR #1 metadata response for DEMO_OFFLINE=1
    └── public_repos.json               # Cached GitHub user repos for offline list_repos()
```

---

## Voice Tools Reference

Say `"exit"`, `"quit"`, or `"goodbye"` to stop [voice_client_nvidia.py](./voice_client_nvidia.py) cleanly.

| Tool Name | Executed In | Parameters | Purpose | Example Spoken Prompt |
| :--- | :--- | :--- | :--- | :--- |
| `run_local_tests` | [tools.py](./tools.py) | `test_command` *(optional)* | Runs `TEST_COMMAND` (default `pytest`) inside `TEST_REPO_PATH` (120s timeout) | *"Run my local tests."* |
| `get_ci_status` | [tools.py](./tools.py) | *(none)* | Checks latest GitHub Actions workflow run (or `fixtures/ci_status.json` if offline) | *"What is the latest CI status?"* |
| `summarize_pr` | [tools.py](./tools.py) | `pr_number` *(required)* | Summarizes PR title, file count, line diff, and state (or `fixtures/pr_<N>.json`) | *"Summarize PR number 1."* |
| `run_tests` | [server.py](./server.py) `/tools/run-tests` | `branch` *(default `"main"`)* | Syncs branch & runs `node --test` inside Agent37 (`/home/node/repo`, 90s timeout) | *"Run tests in the Agent37 sandbox on main."* |
| `band_notify` | [server.py](./server.py) `/tools/band-notify` | `message` *(required)* | Posts update + `@mention` to coding agent in Band AI room | *"Tell my Band room the security audit found two issues."* |
| `workspace_action` | [server.py](./server.py) `/tools/lyzr-workspace` | `instruction` *(required)* | Runs Lyzr SuperFlow across GitHub, Gmail, and Google Calendar (90s poll limit) | *"Check my urgent unread emails and calendar events today using Lyzr."* |
| `finch_escalate` | [server.py](./server.py) `/tools/finch-escalate` | `target_summary` *(required)* | Runs Finch `code_audit.py` on target repo + checks `finch status` (manual approval only) | *"Run a code security audit on my project."* |

---

## Setup & Installation

### 1. Create Virtual Environment & Install Packages

```powershell
cd "D:\hackthon\Voice-Controlled Developer Workflow Orchestrator"
python -m venv venv
.\venv\Scripts\Activate.ps1

pip install -r requirements.txt
```

*(Install `@finchtech/cli` separately and run `finch login` if using live Finch wallet checks.)*

### 2. Configure `.env`

Copy [.env.example](./.env.example) to `.env` (`copy .env.example .env`) and fill in your credentials (`.env` is ignored by `.gitignore`):

```ini
# --- NVIDIA NIM Voice Router ---
NVIDIA_API_KEY=nvapi-...
# Optional override (defaults to nvidia/nemotron-3.5-lightning-30b-a3b)
# NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b

# --- Cloud Whisper STT (NVCF Riva / Groq-compatible) ---
# Uses NVIDIA_API_KEY by default for NVCF Riva; set WHISPER_API_KEY for a different OpenAI-compatible endpoint
WHISPER_API_KEY=sk-...
# WHISPER_BASE_URL=https://api.openai.com/v1

# --- Local Test Runner & GitHub ---
TEST_REPO_PATH=D:\your-target-repo
TEST_COMMAND=node --test
GITHUB_TOKEN=github_pat_...
GITHUB_REPO=owner/repo
GITHUB_USERNAME=your-github-username

# --- Local FastAPI Bridge ---
BRIDGE_URL=http://127.0.0.1:8000
BRIDGE_SECRET=<generate-a-long-random-secret>

# --- Agent37 Cloud Sandbox ---
AGENT37_API_KEY=sk_live_...
AGENT37_INSTANCE_ID=<your-instance-id>

# --- Band AI ---
BAND_BASE_URL=https://app.band.ai
BAND_AGENT_KEY=<your-band-agent-key>
# Optional; defaults to first chat returned by list_agent_chats()
# BAND_ROOM_ID=<room-uuid>
BAND_USER_KEY=<optional>

# --- Lyzr AI SuperFlow ---
LYZR_API_KEY=<your-lyzr-api-key>
LYZR_WEBHOOK_URL=https://inference.studio.lyzr.ai/api/workflows/execute
LYZR_WEBHOOK_SECRET=<your-webhook-secret>
LYZR_WORKFLOW_ID=<your-workflow-uuid>

# --- Finch ---
FINCH_CHAIN_ID=56

# --- Demo Backup Mode ---
# Keep 0 for live GitHub API; set 1 for offline fixture replay
DEMO_OFFLINE=0

# --- Web API (React Workbench) ---
# Set 1 to allow /api/* from non-loopback origins (staging only)
# ALLOW_EXTERNAL_API=0
```

---

## Running & Demo Launch

### Interactive 4-Terminal Launch (Recommended: React Workbench)
Open **4 terminals** in the project root and activate the venv in each:

1. **Terminal 1 — FastAPI Bridge Server** (port `8000`)
   ```powershell
   uvicorn server:app --host 127.0.0.1 --port 8000
   ```
2. **Terminal 2 — React Workbench API + SPA** (port `8001`, serves `frontend/dist/`)
   ```powershell
   uvicorn web_api:app --host 127.0.0.1 --port 8001
   ```
   Open `http://localhost:8001` — the full developer cockpit with browser mic, live log feed, Finch audit cards, repo picker, and `Ctrl+K` command palette.
3. **Terminal 3 — Streamlit Legacy Dashboard** (`http://localhost:8501`, optional)
   ```powershell
   streamlit run dashboard.py
   ```
4. **Terminal 4 — NVIDIA Voice Client**
   ```powershell
   python voice_client_nvidia.py
   ```

*(Optional Terminal 5: `ngrok http 8000` if exposing external webhook traffic to the bridge.)*

### 3-Terminal Launch (Streamlit Only — Legacy)
Open **3 PowerShell terminals** in the project root and run `.\venv\Scripts\Activate.ps1` in each:

1. **Terminal 1 — FastAPI Bridge Server**
   ```powershell
   uvicorn server:app --host 127.0.0.1 --port 8000
   ```
2. **Terminal 2 — Streamlit Live Dashboard** (`http://localhost:8501`)
   ```powershell
   streamlit run dashboard.py
   ```
3. **Terminal 3 — NVIDIA Voice Client**
   ```powershell
   python voice_client_nvidia.py
   ```

*(Optional Terminal 4: `ngrok http 8000` if exposing external webhook traffic to the bridge.)*

### Quick Smoke Test (Without Microphone)
With `uvicorn` running on port `8000`:

```powershell
.\venv\Scripts\python.exe -c "import os; from openai import OpenAI; import voice_client_nvidia as vc; llm=OpenAI(base_url='https://integrate.api.nvidia.com/v1', api_key=os.getenv('NVIDIA_API_KEY')); print(vc.run_turn(llm, os.getenv('NVIDIA_MODEL') or 'nvidia/nemotron-3.5-lightning-30b-a3b', [{'role':'system','content':vc.SYSTEM_PROMPT}], 'Run a code security audit on my project.'))"
```

### Demo Video Production (AdaL)
1. Optional: clear `status_log.json` to `[]` before recording so the Streamlit table fills cleanly from scratch.
2. Record your screen + audio running the spoken workflow across `voice_client_nvidia.py` and [dashboard.py](./dashboard.py).
3. Import the recording and [architecture_nvidia.png](./architecture_nvidia.png) into **AdaL** (`adalagent.ai`) to cut and export your final pitch video.

---

## Bridge API Reference ([server.py](./server.py))

All `/tools/*` endpoints enforce `x-bridge-secret: <BRIDGE_SECRET>` (`HTTP 401` if invalid/missing).

| Endpoint | Request JSON Body | Response JSON Shape |
| :--- | :--- | :--- |
| `GET /health` | *(none)* | `{"status": "ok"}` |
| `POST /tools/run-tests` | `{"branch": "main"}` | `{"status": "passed" \| "failed" \| "error", "summary": "..."}` |
| `POST /tools/band-notify` | `{"message": "...", "room_id": null}` | `{"status": "sent" \| "error", "summary": "..."}` |
| `POST /tools/lyzr-workspace` | `{"instruction": "..."}` | `{"status": "ok" \| "error", "summary": "..."}` |
| `POST /tools/finch-escalate` | `{"target_summary": "..."}` | `{"status": "block" \| "review" \| "pass" \| "staged" \| "error", "summary": "..."}` |

---

## Web API Reference ([web_api.py](./web_api.py))

All `/api/*` endpoints are loopback-guarded (only `127.0.0.1` / `::1` may call them unless `ALLOW_EXTERNAL_API=1` is set in `.env`). The React SPA is served at `GET /` (and `GET /*` for client-side routing).

| Endpoint | Method | Request Body | Response | Description |
| :--- | :--- | :--- | :--- | :--- |
| `/api/status` | GET | — | `{"server": "ok", "finch": "...", "repos_cached": true}` | Health + Finch CLI status + fixture cache flag |
| `/api/logs` | GET | — | `{"entries": [...]}` | Latest 50 `status_log.json` entries |
| `/api/repos` | GET | — | `{"summary": "..."}` | List cached or live GitHub repos |
| `/api/chat` | POST | `{"message": "...", "history": [...]}` | `{"reply": "..."}` | Full NIM tool-calling turn (text in, text out) |
| `/api/voice-turn` | POST | `multipart/form-data` `audio` (WAV) | `{"transcript": "...", "reply": "..."}` | Browser mic → Whisper → NIM → reply |
| `/api/tts` | POST | `{"text": "..."}` | `audio/mpeg` stream | `edge-tts` synthesis (`en-US-AndrewNeural`) |
| `/api/finch-audit` | POST | — | `{verdict, files_scanned, high, medium, low, findings, finch_session}` | Runs offline `code_audit.py` + `finch status` |
| `/api/direct/list-repos` | POST | — | `{"summary": "..."}` | Direct `tools.list_repos()` |
| `/api/direct/inspect-repo` | POST | `{"params": {"repo_name": "..."}}` | `{"summary": "..."}` | Direct `tools.inspect_repo()` |
| `/api/direct/ci-status` | POST | `{"params": {"repo": "..."}}` | `{"summary": "..."}` | Direct `tools.get_ci_status()` |
| `/api/direct/summarize-pr` | POST | `{"params": {"pr_number": 1, "repo": "..."}}` | `{"summary": "..."}` | Direct `tools.summarize_pr()` |

---

## Key Design & Security Decisions

- **`max_tokens=512` in `run_turn()`**: NVIDIA NIM Nemotron counts reasoning tokens toward `max_tokens`; raising from `256` to `512` prevents mid-reasoning truncation while `SYSTEM_PROMPT` keeps spoken output concise.
- **Terminal Timeout for Lyzr**: Returning `"Lyzr workspace timed out after 90 seconds."` instead of `"still running"` ensures NVIDIA NIM does not automatically retry and spend extra Lyzr monthly credits.
- **Read-Only Audit Isolation**: `code_audit.py` inspects inline strings purely in memory with Python stdlib only, and `_collect_audit_files()` explicitly strips `.env*`, keyfiles, lockfiles, `.git`, `node_modules`, `venv`, and `finch_skills` before scanning (`max_files=200`, `max_bytes=131072`).
- **Strict Human-in-the-Loop Financial Boundary**: `finch intent approve` is explicitly prohibited inside automation — voice triggers audit checks and readiness status only.
- **Secret Scrubbing & Atomic Logs**: `log_tool_call()` redacts configured API keys (`ELEVENLABS_API_KEY`, `GITHUB_TOKEN`, `AGENT37_API_KEY`, `BAND_USER_KEY`, `BAND_AGENT_KEY`, `LYZR_API_KEY`, `LYZR_WEBHOOK_SECRET`), retains only safe parameter names, caps output to `200` chars, and writes atomically (`status_log.json`).

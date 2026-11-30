"""
web_api.py — FastAPI web layer for the React 19 workbench.

Serves the built React SPA at GET / and exposes /api/* endpoints.
All /api/* routes are loopback-guarded (only 127.0.0.1 / ::1 may call them
unless ALLOW_EXTERNAL_API=1 is set in .env, e.g. for staging).
"""
import io
import json
import os
import wave
from pathlib import Path

import numpy as np
import requests
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Request, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import tools
from voice_client import log_tool_call
from voice_client_nvidia import TOOLS_SCHEMA, run_turn, SYSTEM_PROMPT, speak
from openai import OpenAI

load_dotenv()

# ---------------------------------------------------------------------------
# App & CORS (dev Vite proxy adds x-forwarded-for: 127.0.0.1)
# ---------------------------------------------------------------------------
app = FastAPI(title="Voice Orchestrator Web API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DIST = Path(__file__).parent / "frontend" / "dist"
_ALLOW_EXTERNAL = (os.getenv("ALLOW_EXTERNAL_API") or "").strip() == "1"

# ---------------------------------------------------------------------------
# Loopback guard
# ---------------------------------------------------------------------------
_LOOPBACK = {"127.0.0.1", "::1", "localhost", "0:0:0:0:0:0:0:1"}


def _is_loopback(ip: str) -> bool:
    return ip.strip() in _LOOPBACK


def verify_local_ui(request: Request, x_forwarded_for: str | None = Header(default=None)) -> None:
    if _ALLOW_EXTERNAL:
        return
    # Allow Vite dev-proxy forwarded loopback
    if x_forwarded_for and all(_is_loopback(ip.strip()) for ip in x_forwarded_for.split(",")):
        return
    client_host = getattr(request.client, "host", "") or ""
    if not _is_loopback(client_host):
        raise HTTPException(status_code=403, detail="API only accessible from localhost.")


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------
class ChatRequest(BaseModel):
    message: str
    history: list[dict] = []


class DirectToolRequest(BaseModel):
    params: dict = {}


# ---------------------------------------------------------------------------
# LLM singleton (lazy)
# ---------------------------------------------------------------------------
_llm: OpenAI | None = None
_llm_model: str = ""


def _get_llm() -> tuple[OpenAI, str]:
    global _llm, _llm_model
    if _llm is None:
        key = os.getenv("NVIDIA_API_KEY") or ""
        _llm = OpenAI(base_url="https://integrate.api.nvidia.com/v1", api_key=key)
        _llm_model = os.getenv("NVIDIA_MODEL") or "nvidia/nemotron-3.5-lightning-30b-a3b"
    return _llm, _llm_model


# ---------------------------------------------------------------------------
# API routes
# ---------------------------------------------------------------------------
@app.get("/api/status")
def api_status(request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    import shutil, subprocess, threading

    result = {"server": "ok", "finch": "unknown", "repos_cached": False}

    def _check_finch():
        finch_bin = shutil.which("finch")
        if not finch_bin:
            result["finch"] = "not_installed"
            return
        try:
            proc = subprocess.run([finch_bin, "status"], capture_output=True, text=True, timeout=10)
            result["finch"] = "active" if proc.returncode == 0 else "not_logged_in"
        except Exception:
            result["finch"] = "error"

    t = threading.Thread(target=_check_finch, daemon=True)
    t.start()
    t.join(timeout=3)
    result["repos_cached"] = (Path("fixtures") / "public_repos.json").exists()
    return result


@app.get("/api/repos")
def api_repos(request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    summary = tools.list_repos(limit=30)
    return {"summary": summary}


@app.get("/api/logs")
def api_logs(request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    log_path = Path("status_log.json")
    if not log_path.exists():
        return {"entries": []}
    try:
        entries = json.loads(log_path.read_text(encoding="utf-8"))
        return {"entries": entries[-50:] if isinstance(entries, list) else []}
    except Exception:
        return {"entries": []}


@app.post("/api/chat")
async def api_chat(body: ChatRequest, request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    llm, model = _get_llm()
    messages: list[dict] = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages.extend(body.history[-20:])  # keep last 20 turns max
    reply = run_turn(llm, model, messages, body.message)
    return {"reply": reply}


@app.post("/api/voice-turn")
async def api_voice_turn(
    request: Request,
    audio: UploadFile = File(...),
    x_forwarded_for: str | None = Header(default=None),
):
    """Accept a WAV upload, transcribe via Whisper API, run LLM turn, return reply."""
    verify_local_ui(request, x_forwarded_for)
    whisper_key = os.getenv("WHISPER_API_KEY") or os.getenv("NVIDIA_API_KEY") or ""
    whisper_base = (os.getenv("WHISPER_BASE_URL") or "https://api.openai.com/v1").rstrip("/")

    raw = await audio.read()
    try:
        resp = requests.post(
            f"{whisper_base}/audio/transcriptions",
            headers={"Authorization": f"Bearer {whisper_key}"},
            files={"file": (audio.filename or "audio.wav", io.BytesIO(raw), "audio/wav")},
            data={"model": "whisper-large-v3", "language": "en"},
            timeout=30,
        )
        resp.raise_for_status()
        transcript = (resp.json().get("text") or "").strip()
    except Exception as exc:
        return JSONResponse({"error": f"STT failed: {exc}"}, status_code=502)

    if not transcript:
        return {"transcript": "", "reply": ""}

    llm, model = _get_llm()
    messages: list[dict] = [{"role": "system", "content": SYSTEM_PROMPT}]
    reply = run_turn(llm, model, messages, transcript)
    log_tool_call("voice_turn", {"transcript": transcript[:100]}, reply)
    return {"transcript": transcript, "reply": reply}


@app.post("/api/tts")
async def api_tts(request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    body = await request.json()
    text = (body.get("text") or "").strip()[:500]
    if not text:
        raise HTTPException(400, "text required")

    import edge_tts, asyncio
    buf = bytearray()

    async def _synth():
        comm = edge_tts.Communicate(text, voice="en-US-AndrewNeural")
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                buf.extend(chunk["data"])

    asyncio.run(_synth())
    return StreamingResponse(io.BytesIO(bytes(buf)), media_type="audio/mpeg")


@app.post("/api/finch-audit")
async def api_finch_audit(request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    import subprocess, sys, shutil
    repo_path = os.getenv("TEST_REPO_PATH") or os.getcwd()
    skill_script = Path("skills") / "code-security-audit" / "code_audit.py"
    if not skill_script.exists():
        return {"verdict": "unavailable", "summary": "Finch skill not found. Run: git submodule update."}

    from server import _collect_audit_files, _check_finch_session
    files = _collect_audit_files(repo_path)
    if not files:
        return {"verdict": "empty", "summary": "No auditable files found."}

    try:
        proc = subprocess.run(
            [sys.executable, str(skill_script)],
            input=json.dumps({"mode": "audit", "files": files}),
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        )
        audit = json.loads(proc.stdout) if proc.returncode == 0 else {}
        data = audit.get("data") if audit.get("ok") else {}
    except Exception:
        data = {}

    env_name, finch_err = _check_finch_session()
    if data:
        summary_obj = data.get("summary") or {}
        sev = summary_obj.get("by_severity") or {}
        return {
            "verdict": data.get("verdict", "review"),
            "files_scanned": summary_obj.get("files_scanned", 0),
            "high": sev.get("high", 0),
            "medium": sev.get("medium", 0),
            "low": sev.get("low", 0),
            "findings": data.get("findings", [])[:10],
            "finch_session": env_name,
        }
    return {"verdict": "error", "summary": finch_err or "Audit failed."}


# Direct tool shortcuts (loopback only)
@app.post("/api/direct/list-repos")
async def direct_list_repos(request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    return {"summary": tools.list_repos()}


@app.post("/api/direct/inspect-repo")
async def direct_inspect_repo(body: DirectToolRequest, request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    return {"summary": tools.inspect_repo(body.params.get("repo_name", ""))}


@app.post("/api/direct/ci-status")
async def direct_ci_status(body: DirectToolRequest, request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    return {"summary": tools.get_ci_status(repo=body.params.get("repo"))}


@app.post("/api/direct/summarize-pr")
async def direct_summarize_pr(body: DirectToolRequest, request: Request, x_forwarded_for: str | None = Header(default=None)):
    verify_local_ui(request, x_forwarded_for)
    pr_num = int(body.params.get("pr_number", 1))
    repo = body.params.get("repo")
    return {"summary": tools.summarize_pr(pr_num, repo=repo)}


# ---------------------------------------------------------------------------
# Serve React SPA (must be last)
# ---------------------------------------------------------------------------
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=str(DIST / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        file_path = DIST / full_path
        if file_path.is_file():
            return FileResponse(str(file_path))
        return FileResponse(str(DIST / "index.html"))
else:
    @app.get("/", include_in_schema=False)
    def spa_not_built():
        return {"error": "Frontend not built. Run: cd frontend && npm install && npm run build"}

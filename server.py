import hmac
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from urllib.parse import urlparse
import requests
from band_rest import AsyncRestClient
from band_rest.types.chat_message_request import ChatMessageRequest
from band_rest.types.chat_message_request_mentions_item import ChatMessageRequestMentionsItem
from dotenv import load_dotenv
from fastapi import Body, Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel

load_dotenv()
app = FastAPI()

BRANCH_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,59}$")


class RunTestsRequest(BaseModel):
    branch: str | None = "main"


class BandNotifyRequest(BaseModel):
    message: str
    room_id: str | None = None


class WorkspaceRequest(BaseModel):
    instruction: str


class AuditRequest(BaseModel):
    target_summary: str | None = "current repository"


def verify_bridge_secret(x_bridge_secret: str | None = Header(default=None)) -> None:
    expected_secret = os.getenv("BRIDGE_SECRET") or ""
    if not expected_secret or not x_bridge_secret or not hmac.compare_digest(x_bridge_secret, expected_secret):
        raise HTTPException(status_code=401, detail="Unauthorized")


def _extract_count(text: str, label: str) -> int | None:
    match = re.search(rf"(?m)^[^\da-zA-Z\n]*{label}\s+(\d+)\s*$", text)
    return int(match.group(1)) if match else None


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/tools/run-tests", dependencies=[Depends(verify_bridge_secret)])
def api_run_tests(req: RunTestsRequest = Body(default_factory=RunTestsRequest)):
    branch = "main" if req.branch is None else req.branch
    if not BRANCH_RE.fullmatch(branch) or ".." in branch:
        return {"status": "error", "summary": "That doesn't look like a valid branch name."}

    api_key = os.getenv("AGENT37_API_KEY")
    instance_id = os.getenv("AGENT37_INSTANCE_ID")
    if not api_key or not instance_id:
        return {
            "status": "error",
            "summary": "I couldn't reach the test sandbox. It may be waking up, so try again in a few seconds.",
        }

    cmd = f"cd /home/node/repo && git fetch origin && git checkout {shlex.quote(branch)} && git pull && node --test"
    try:
        res = requests.post(
            f"https://api.agent37.com/v1/instances/{instance_id}/exec",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={"command": cmd},
            timeout=90,
        )
        res.raise_for_status()
        data = res.json()
    except (requests.RequestException, ValueError):
        return {
            "status": "error",
            "summary": "I couldn't reach the test sandbox. It may be waking up, so try again in a few seconds.",
        }

    exit_code = data.get("exit_code")
    stdout = data.get("stdout") or ""
    total = _extract_count(stdout, "tests")
    failed = _extract_count(stdout, "fail")

    if exit_code == 0:
        if total is not None:
            noun = "test" if total == 1 else "tests"
            summary = f"All {total} {noun} passed on branch {branch}."
        else:
            summary = f"All tests passed on branch {branch}."
        return {"status": "passed", "summary": summary}

    if failed is not None and total is not None and total > 0:
        noun = "test" if failed == 1 else "tests"
        summary = f"{failed} of {total} {noun} failed on branch {branch}."
    else:
        summary = f"The test run failed on branch {branch}."
    return {"status": "failed", "summary": summary}


@app.post("/tools/band-notify", dependencies=[Depends(verify_bridge_secret)])
async def api_band_notify(req: BandNotifyRequest):
    message = (req.message or "").strip()
    if not message:
        return {"status": "error", "summary": "Tell me what update to send to your coding agent."}

    agent_key = os.getenv("BAND_AGENT_KEY")
    base_url = (os.getenv("BAND_BASE_URL") or "https://app.band.ai").rstrip("/")
    if not agent_key:
        return {"status": "error", "summary": "Band AI credentials are not configured yet."}

    client = AsyncRestClient(base_url=base_url, api_key=agent_key)
    try:
        room_id = (req.room_id or os.getenv("BAND_ROOM_ID") or "").strip()
        if not room_id:
            chats = await client.agent_api_chats.list_agent_chats()
            if chats.data:
                room_id = chats.data[0].id
        if not room_id:
            return {
                "status": "error",
                "summary": "No shared Band room is connected yet. Add your Voice Orchestrator agent to a Band room or set BAND_ROOM_ID in dot env.",
            }
        me = await client.agent_api_identity.get_agent_me()
        self_id = me.data.id
        parts_resp = await client.agent_api_participants.list_agent_chat_participants(chat_id=room_id)
        others = [p for p in (parts_resp.data or []) if p.id != self_id]
        other_agents = [p for p in others if getattr(p, "type", None) == "Agent"]
        target = (other_agents or others or [None])[0]
        if target is None:
            return {"status": "error", "summary": "No recipient participant is in the Band room yet."}
        mentions = [ChatMessageRequestMentionsItem(id=target.id, handle=target.handle)]
        await client.agent_api_messages.create_agent_chat_message(
            chat_id=room_id,
            message=ChatMessageRequest(content=message, mentions=mentions),
        )
        return {"status": "sent", "summary": f"Posted that update to your Band room for {target.name}."}
    except Exception:
        return {"status": "error", "summary": "I couldn't post to your Band room right now."}


def _extract_lyzr_output(body: dict) -> str | None:
    outputs = body.get("outputs")
    if isinstance(outputs, dict):
        for node_val in outputs.values():
            if isinstance(node_val, dict):
                items = node_val.get("0")
                if isinstance(items, list) and items and isinstance(items[0], dict):
                    out = items[0].get("output") or items[0].get("response") or items[0].get("message")
                    if out:
                        return str(out).strip()
    for key in ("output", "response", "reply", "message"):
        if body.get(key):
            return str(body[key]).strip()
    return None


@app.post("/tools/lyzr-workspace", dependencies=[Depends(verify_bridge_secret)])
def api_lyzr_workspace(req: WorkspaceRequest):
    instruction = (req.instruction or "").strip()
    if not instruction:
        return {"status": "error", "summary": "Tell me what workspace task you want Lyzr to check."}

    webhook_url = (os.getenv("LYZR_WEBHOOK_URL") or "").strip()
    secret = (os.getenv("LYZR_WEBHOOK_SECRET") or "").strip()
    workflow_id = (os.getenv("LYZR_WORKFLOW_ID") or "").strip()
    api_key = (os.getenv("LYZR_API_KEY") or "").strip()
    if not webhook_url:
        return {
            "status": "error",
            "summary": "Lyzr workspace is not configured yet. Create your agent in Lyzr Studio and add its webhook URL to dot env.",
        }

    headers = {"Content-Type": "application/json"}
    if secret:
        headers["x-webhook-secret"] = secret

    payload = (
        {"workflow_id": workflow_id, "input": [{"message": instruction}]}
        if workflow_id
        else {"message": instruction}
    )

    try:
        res = requests.post(webhook_url, headers=headers, json=payload, timeout=45)
        res.raise_for_status()
        try:
            body = res.json()
        except ValueError:
            return {"status": "ok", "summary": res.text.strip()[:300] or "Lyzr workspace workflow completed."}

        exec_id = body.get("execution_id") if isinstance(body, dict) else None
        if exec_id and body.get("status") in ("running", "pending", "queued") and api_key:
            parsed = urlparse(webhook_url)
            exec_url = f"{parsed.scheme}://{parsed.netloc}/api/executions/{exec_id}"
            deadline = time.monotonic() + 90.0
            while time.monotonic() < deadline:
                time.sleep(1.5)
                poll = requests.get(exec_url, headers={"x-api-key": api_key}, timeout=10)
                poll.raise_for_status()
                body = poll.json()
                status = body.get("status")
                if status not in ("running", "pending", "queued"):
                    break
            if body.get("status") in ("running", "pending", "queued"):
                return {"status": "error", "summary": "Lyzr workspace timed out after 90 seconds."}
            if body.get("status") in ("failed", "error"):
                return {"status": "error", "summary": "The Lyzr workspace workflow failed."}

        text = _extract_lyzr_output(body) if isinstance(body, dict) else None
        if not text:
            text = json.dumps(body)
        return {"status": "ok", "summary": text[:350] or "Lyzr workspace workflow completed."}
    except (requests.RequestException, ValueError):
        return {"status": "error", "summary": "I couldn't reach your Lyzr workspace agent right now."}


_AUDIT_SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    ".vscode",
    "coverage",
    "finch_skills",
    "skills",
}
_AUDIT_EXTS = {".py", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".yml", ".yaml", ".json"}
_AUDIT_SKIP_FILES = {"package-lock.json", "yarn.lock", "pnpm-lock.yaml", "status_log.json"}


def _collect_audit_files(repo_path: str, max_files: int = 200, max_bytes: int = 131072) -> list[dict[str, str]]:
    """Collect non-secret source/config files inline for Finch's offline code_audit.py."""
    files: list[dict[str, str]] = []
    for root, dirs, names in os.walk(repo_path):
        dirs[:] = sorted(d for d in dirs if d not in _AUDIT_SKIP_DIRS and not d.startswith("."))
        for name in sorted(names):
            lower = name.lower()
            if lower.startswith(".env") or lower in _AUDIT_SKIP_FILES or lower.endswith((".pem", ".key", ".p12")):
                continue
            upper = name.upper()
            is_license = upper == "LICENSE" or upper.startswith("LICENSE.")
            _, ext = os.path.splitext(lower)
            if not is_license and ext not in _AUDIT_EXTS:
                continue
            full_path = os.path.join(root, name)
            try:
                if os.path.getsize(full_path) > max_bytes:
                    continue
                with open(full_path, "r", encoding="utf-8", errors="replace") as fh:
                    files.append({"path": os.path.relpath(full_path, repo_path).replace(os.sep, "/"), "content": fh.read()})
            except OSError:
                continue
            if len(files) >= max_files:
                return files
    return files


def _run_finch_code_audit(repo_path: str) -> dict | None:
    """Execute the downloaded Finch code-security-audit skill offline if installed."""
    skill_script = os.path.join(os.path.dirname(__file__), "skills", "code-security-audit", "code_audit.py")
    if not os.path.isfile(skill_script) or not os.path.isdir(repo_path):
        return None
    files = _collect_audit_files(repo_path)
    if not files:
        return None
    proc = subprocess.run(
        [sys.executable, skill_script],
        input=json.dumps({"mode": "audit", "files": files}),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=20,
    )
    if proc.returncode != 0:
        return None
    payload = json.loads(proc.stdout)
    return payload.get("data") if payload.get("ok") else None


def _check_finch_session() -> tuple[str | None, str | None]:
    """Check Finch CLI login/session status; never approves or signs intents."""
    finch_bin = shutil.which("finch")
    if not finch_bin:
        return None, "Finch CLI is not installed on this machine."
    try:
        proc = subprocess.run(
            [finch_bin, "status"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
        )
        if proc.returncode != 0:
            return None, "Finch CLI is not logged in. Run finch login first."
        payload = json.loads(proc.stdout)
        session = payload.get("data") or {}
        if not session.get("sessionId"):
            return None, "No active Finch session found. Run finch login first."
        return (session.get("environment") or "production"), None
    except (subprocess.TimeoutExpired, OSError, json.JSONDecodeError):
        return None, "Could not verify Finch CLI session right now."


@app.post("/tools/finch-escalate", dependencies=[Depends(verify_bridge_secret)])
def api_finch_escalate(req: AuditRequest = Body(default_factory=AuditRequest)):
    # HARD GUARDRAIL: Never call `finch intent approve` here.
    # Signing and paying for on-chain marketplace operations must always remain manual.
    target = (req.target_summary or "current repository").strip() or "current repository"
    repo_path = os.getenv("TEST_REPO_PATH") or os.getcwd()

    audit_data = None
    try:
        audit_data = _run_finch_code_audit(repo_path)
    except (subprocess.TimeoutExpired, OSError, json.JSONDecodeError):
        audit_data = None

    env_name, finch_err = _check_finch_session()

    if audit_data:
        summary_obj = audit_data.get("summary") or {}
        sev = summary_obj.get("by_severity") or {}
        verdict = audit_data.get("verdict") or "review"
        scanned = summary_obj.get("files_scanned") or 0
        high = sev.get("high", 0)
        medium = sev.get("medium", 0)
        low = sev.get("low", 0)
        top_rules: list[str] = []
        for item in audit_data.get("findings") or []:
            rule_label = (item.get("rule_id") or "").replace("_", " ")
            if rule_label and rule_label != "missing license" and rule_label not in top_rules:
                top_rules.append(rule_label)
            if len(top_rules) >= 2:
                break
        rules_note = f" (top issues: {', '.join(top_rules)})" if top_rules else ""
        audit_sentence = (
            f"Finch Code Security Audit scanned {scanned} files for {target} and returned verdict {verdict}: "
            f"{high} high, {medium} medium, and {low} low findings{rules_note}."
        )
        session_sentence = (
            f" Finch {env_name} session is active; any paid specialist escalation stays manual via finch intent approve."
            if env_name
            else f" {finch_err}"
        )
        return {"status": verdict, "summary": audit_sentence + session_sentence}

    if finch_err:
        return {"status": "error", "summary": finch_err}
    return {
        "status": "staged",
        "summary": (
            f"Finch {env_name} wallet session is active and ready to escalate a security review for {target}. "
            "Approve any paid intent manually using finch intent approve."
        ),
    }

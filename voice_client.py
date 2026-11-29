import json
import os
import signal
import threading
from datetime import datetime
from pathlib import Path
from dotenv import load_dotenv
from elevenlabs import ElevenLabs
from elevenlabs.conversational_ai.conversation import Conversation, ClientTools
from elevenlabs.conversational_ai.default_audio_interface import DefaultAudioInterface
from tools import run_local_tests, get_ci_status, summarize_pr

load_dotenv()

LOG_PATH = Path(__file__).with_name("status_log.json")
_LOG_LOCK = threading.Lock()
_SECRET_KEYS = (
    "ELEVENLABS_API_KEY", "GITHUB_TOKEN", "AGENT37_API_KEY",
    "BAND_USER_KEY", "BAND_AGENT_KEY", "LYZR_API_KEY", "LYZR_WEBHOOK_SECRET",
)
_SECRETS = [v for k in _SECRET_KEYS if (v := os.getenv(k))]


def _clean_text(value: object, max_len: int | None = None) -> str:
    text = str(value)
    for secret in _SECRETS:
        text = text.replace(secret, "[REDACTED]")
    if max_len and len(text) > max_len:
        return text[: max_len - 3] + "..."
    return text


_ALLOWED_LOG_PARAMS = ("test_command", "pr_number", "branch", "message", "instruction", "target_summary")


def log_tool_call(tool_name: str, parameters: dict | None, output: str) -> None:
    safe_params = {
        k: _clean_text(v, 100)
        for k, v in (parameters or {}).items()
        if k in _ALLOWED_LOG_PARAMS and v is not None
    }
    entry = {
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "tool": tool_name,
        "input": json.dumps(safe_params) if safe_params else "-",
        "output": _clean_text(output, 200),
    }
    try:
        with _LOG_LOCK:
            try:
                entries = json.loads(LOG_PATH.read_text(encoding="utf-8")) if LOG_PATH.exists() else []
                if not isinstance(entries, list):
                    entries = []
            except (OSError, json.JSONDecodeError):
                entries = []
            entries.append(entry)
            tmp_path = LOG_PATH.with_suffix(".json.tmp")
            tmp_path.write_text(json.dumps(entries, indent=2), encoding="utf-8")
            os.replace(tmp_path, LOG_PATH)
    except Exception as e:
        print(f"Failed to write status_log.json: {e}", flush=True)


def handle_run_local_tests(parameters):
    test_command = None
    try:
        params = parameters or {}
        raw_cmd = params.get("test_command")
        test_command = raw_cmd.strip() if isinstance(raw_cmd, str) else None
        if not test_command or test_command.lower() in ("none", "null", "default"):
            test_command = None
        result = run_local_tests(test_command) if test_command else run_local_tests()
    except Exception as e:
        result = f"Failed to run tests: {e}"
    log_tool_call("run_local_tests", {"test_command": test_command} if test_command else {}, result)
    return result


def handle_get_ci_status(parameters):
    try:
        result = get_ci_status()
    except Exception as e:
        result = f"Failed to check CI status: {e}"
    log_tool_call("get_ci_status", parameters, result)
    return result


def handle_summarize_pr(parameters):
    try:
        params = parameters or {}
        raw_pr = params.get("pr_number")
        if raw_pr is None or str(raw_pr).strip() == "":
            result = "Please tell me which pull request number you want me to summarize."
        else:
            try:
                pr_number = int(raw_pr)
                result = summarize_pr(pr_number)
            except (TypeError, ValueError):
                result = "I didn't catch a valid pull request number. Please say the pull request number again."
    except Exception as e:
        result = f"Failed to summarize that pull request: {e}"
    log_tool_call("summarize_pr", parameters, result)
    return result


if __name__ == "__main__":
    client_tools = ClientTools()
    client_tools.register("run_local_tests", handle_run_local_tests)
    client_tools.register("get_ci_status", handle_get_ci_status)
    client_tools.register("summarize_pr", handle_summarize_pr)

    api_key = os.getenv("ELEVENLABS_API_KEY")
    agent_id = os.getenv("ELEVENLABS_AGENT_ID")
    if not api_key or not agent_id:
        raise RuntimeError("Missing ELEVENLABS_API_KEY or ELEVENLABS_AGENT_ID in .env")

    client = ElevenLabs(api_key=api_key)
    conversation = Conversation(
        client=client,
        agent_id=agent_id,
        requires_auth=True,
        client_tools=client_tools,
        audio_interface=DefaultAudioInterface(),
        callback_agent_response=lambda r: print(f"\n[Agent]: {r}", flush=True),
        callback_user_transcript=lambda t: print(f"\n[You]: {t}", flush=True),
    )

    signal.signal(signal.SIGINT, lambda s, f: conversation.end_session())
    print("Voice Orchestrator live! Speak into your mic (Ctrl+C to stop)...", flush=True)
    conversation.start_session()
    conversation.wait_for_session_end()

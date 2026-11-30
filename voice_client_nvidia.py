import asyncio
import io
import json
import os
import queue
import signal
import threading
import av
import edge_tts
import numpy as np
import pyaudio
import pyttsx3
import requests
from openai import OpenAI
from dotenv import load_dotenv
from voice_client import (
    handle_get_ci_status,
    handle_run_local_tests,
    handle_summarize_pr,
    log_tool_call,
)

load_dotenv()

SAMPLE_RATE = 16000
CHUNK_FRAMES = 512  # ~32ms at 16kHz
SILENCE_SECS = 1.2
MAX_RECORD_SECS = 15.0
MIN_SPEECH_SECS = 0.25

SYSTEM_PROMPT = (
    "You are a hands-free engineering workflow assistant. Keep every spoken answer under 3 short sentences. "
    "Never read file paths, stack traces, or code symbols aloud — summarize everything in plain spoken language. "
    "When the user asks to run tests locally or says 'run my tests', call run_local_tests. "
    "When they ask to run tests in the sandbox, in isolation, in the cloud, or on a specific branch, "
    "call run_tests with the branch name, using main if none is given. "
    "When they ask about CI or build status, call get_ci_status. "
    "When they ask to summarize a pull request (not a security audit), call summarize_pr with the PR number they give you. "
    "If they don't give a PR number, ask for it. "
    "When they ask to tell or hand off a failure to their coding agent or Band room, call band_notify. "
    "When they ask to check email, calendar, or multi-app workspace status via Lyzr, call workspace_action. "
    "When they ask to run a security audit, scan code for vulnerabilities, use Finch, or escalate a security review (including on a PR or sensitive auth/payment code), call finch_escalate."
)

TOOLS_SCHEMA = [
    {
        "type": "function",
        "function": {
            "name": "run_local_tests",
            "description": "Run the project's local test suite. Omit test_command unless the user explicitly specifies a command.",
            "parameters": {
                "type": "object",
                "properties": {
                    "test_command": {"type": "string", "description": "Optional custom test command."}
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_tests",
            "description": "Run tests inside the isolated Agent37 cloud sandbox on a git branch.",
            "parameters": {
                "type": "object",
                "properties": {
                    "branch": {"type": "string", "description": "Git branch name, defaults to main."}
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_ci_status",
            "description": "Check the latest GitHub Actions CI run status.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "summarize_pr",
            "description": "Fetch and summarize a GitHub pull request by number.",
            "parameters": {
                "type": "object",
                "properties": {
                    "pr_number": {"type": "string", "description": "Pull request integer number."}
                },
                "required": ["pr_number"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "band_notify",
            "description": "Post a failure or task hand-off message to the shared Band AI room for the IDE coding agent.",
            "parameters": {
                "type": "object",
                "properties": {
                    "message": {"type": "string", "description": "Plain-language update for the coding agent."}
                },
                "required": ["message"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "workspace_action",
            "description": "Run a multi-step GitHub, Gmail, or Calendar workflow through the Lyzr AI workspace agent.",
            "parameters": {
                "type": "object",
                "properties": {
                    "instruction": {"type": "string", "description": "Workspace task or question for Lyzr."}
                },
                "required": ["instruction"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "finch_escalate",
            "description": "Run the free local Finch Code Security Audit skill on the target repo and check Finch CLI wallet session for optional manual escalation (never auto-pays).",
            "parameters": {
                "type": "object",
                "properties": {
                    "target_summary": {"type": "string", "description": "Short summary of the repo, PR, or code area needing audit."}
                },
                "required": ["target_summary"],
            },
        },
    },
]


def _call_bridge(
    tool_name: str,
    endpoint: str,
    payload: dict,
    log_params: dict,
    fallback_msg: str,
    timeout: int = 45,
) -> str:
    bridge_url = (os.getenv("BRIDGE_URL") or "http://127.0.0.1:8000").rstrip("/")
    secret = os.getenv("BRIDGE_SECRET") or ""
    try:
        res = requests.post(
            f"{bridge_url}{endpoint}",
            headers={"x-bridge-secret": secret, "Content-Type": "application/json"},
            json=payload,
            timeout=timeout,
        )
        res.raise_for_status()
        result = res.json().get("summary") or "Done."
    except Exception:
        result = fallback_msg
    log_tool_call(tool_name, log_params, result)
    return result


def handle_run_tests(parameters: dict | None) -> str:
    raw_branch = (parameters or {}).get("branch")
    branch = raw_branch.strip() if isinstance(raw_branch, str) else ""
    if not branch or branch.lower() in ("none", "null", "default"):
        branch = "main"
    return _call_bridge(
        "run_tests",
        "/tools/run-tests",
        {"branch": branch},
        {"branch": branch},
        "I couldn't reach the test sandbox. Make sure the local bridge is running.",
        timeout=95,
    )


def handle_band_notify(parameters: dict | None) -> str:
    message = (parameters or {}).get("message") or ""
    return _call_bridge(
        "band_notify",
        "/tools/band-notify",
        {"message": message},
        {"message": message},
        "I couldn't reach the Band bridge right now.",
    )


def handle_workspace_action(parameters: dict | None) -> str:
    instruction = (parameters or {}).get("instruction") or ""
    return _call_bridge(
        "workspace_action",
        "/tools/lyzr-workspace",
        {"instruction": instruction},
        {"instruction": instruction},
        "I couldn't reach your Lyzr workspace bridge right now.",
        timeout=95,
    )


def handle_finch_escalate(parameters: dict | None) -> str:
    raw = (parameters or {}).get("target_summary")
    target_summary = raw.strip() if isinstance(raw, str) and raw.strip() else "current repository"
    return _call_bridge(
        "finch_escalate",
        "/tools/finch-escalate",
        {"target_summary": target_summary},
        {"target_summary": target_summary},
        "I couldn't reach the Finch escalation bridge right now.",
    )


TOOL_HANDLERS = {
    "run_local_tests": handle_run_local_tests,
    "run_tests": handle_run_tests,
    "get_ci_status": handle_get_ci_status,
    "summarize_pr": handle_summarize_pr,
    "band_notify": handle_band_notify,
    "workspace_action": handle_workspace_action,
    "finch_escalate": handle_finch_escalate,
}


def speak(text: str, pa: pyaudio.PyAudio) -> None:
    print(f"\n[Agent]: {text}", flush=True)
    try:
        buf = bytearray()

        async def _synth() -> None:
            comm = edge_tts.Communicate(text, voice="en-US-AndrewNeural")
            async for chunk in comm.stream():
                if chunk["type"] == "audio":
                    buf.extend(chunk["data"])

        asyncio.run(_synth())
        container = av.open(io.BytesIO(bytes(buf)), format="mp3")
        resampler = av.AudioResampler(format="s16", layout="mono", rate=24000)
        stream = pa.open(format=pyaudio.paInt16, channels=1, rate=24000, output=True)
        try:
            for frame in container.decode(audio=0):
                for out_frame in resampler.resample(frame):
                    stream.write(out_frame.to_ndarray().tobytes())
        finally:
            stream.stop_stream()
            stream.close()
    except Exception:
        engine = pyttsx3.init()
        engine.say(text)
        engine.runAndWait()


def record_utterance(pa: pyaudio.PyAudio, stop_flag: list[bool]) -> np.ndarray | None:
    stream = pa.open(
        format=pyaudio.paInt16,
        channels=1,
        rate=SAMPLE_RATE,
        input=True,
        frames_per_buffer=CHUNK_FRAMES,
    )
    chunks_per_sec = SAMPLE_RATE / CHUNK_FRAMES
    calib_chunks = int(0.4 * chunks_per_sec)
    silence_limit = int(SILENCE_SECS * chunks_per_sec)
    max_chunks = int(MAX_RECORD_SECS * chunks_per_sec)
    min_speech_chunks = int(MIN_SPEECH_SECS * chunks_per_sec)

    try:
        ambient = []
        for _ in range(calib_chunks):
            if stop_flag[0]:
                return None
            data = np.frombuffer(stream.read(CHUNK_FRAMES, exception_on_overflow=False), dtype=np.int16)
            ambient.append(float(np.sqrt(np.mean(data.astype(np.float32) ** 2))))
        threshold = max(350.0, (sum(ambient) / max(1, len(ambient))) * 2.5)

        frames: list[np.ndarray] = []
        speaking = False
        speech_chunks = 0
        silent_chunks = 0

        while not stop_flag[0]:
            raw = stream.read(CHUNK_FRAMES, exception_on_overflow=False)
            arr = np.frombuffer(raw, dtype=np.int16)
            rms = float(np.sqrt(np.mean(arr.astype(np.float32) ** 2)))

            if not speaking:
                if rms >= threshold:
                    speaking = True
                    speech_chunks = 1
                    silent_chunks = 0
                    frames.append(arr)
            else:
                frames.append(arr)
                if rms >= threshold:
                    speech_chunks += 1
                    silent_chunks = 0
                else:
                    silent_chunks += 1
                if silent_chunks >= silence_limit or len(frames) >= max_chunks:
                    break

        if not speaking or speech_chunks < min_speech_chunks:
            return None
        audio_i16 = np.concatenate(frames)
        return audio_i16.astype(np.float32) / 32768.0
    finally:
        stream.stop_stream()
        stream.close()


def run_turn(llm: OpenAI, model: str, messages: list[dict], user_text: str) -> str:
    messages.append({"role": "user", "content": user_text})
    for _ in range(5):
        resp = llm.chat.completions.create(
            model=model,
            messages=messages,
            tools=TOOLS_SCHEMA,
            tool_choice="auto",
            temperature=0.2,
            max_tokens=512,
        )
        msg = resp.choices[0].message
        tool_calls = getattr(msg, "tool_calls", None) or []
        if not tool_calls:
            reply = (msg.content or "Done.").strip()
            messages.append({"role": "assistant", "content": reply})
            return reply

        messages.append({
            "role": "assistant",
            "content": msg.content or "",
            "tool_calls": [
                {
                    "id": tc.id,
                    "type": "function",
                    "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                }
                for tc in tool_calls
            ],
        })
        for tc in tool_calls:
            fn_name = tc.function.name
            try:
                args = json.loads(tc.function.arguments or "{}")
            except json.JSONDecodeError:
                args = {}
            handler = TOOL_HANDLERS.get(fn_name)
            tool_out = handler(args) if handler else f"Unknown tool: {fn_name}"
            messages.append({"role": "tool", "tool_call_id": tc.id, "content": str(tool_out)})

    return "I ran the tools, let me know what you'd like to check next."


def _transcribe_via_api(audio_f32: np.ndarray) -> str:
    """Send float32 PCM audio to the OpenAI-compatible Whisper API and return transcript."""
    import wave
    whisper_key = os.getenv("WHISPER_API_KEY") or os.getenv("NVIDIA_API_KEY") or ""
    whisper_base = (os.getenv("WHISPER_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
    pcm_i16 = (audio_f32 * 32767).clip(-32768, 32767).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm_i16.tobytes())
    buf.seek(0)
    buf.name = "audio.wav"
    try:
        resp = requests.post(
            f"{whisper_base}/audio/transcriptions",
            headers={"Authorization": f"Bearer {whisper_key}"},
            files={"file": ("audio.wav", buf, "audio/wav")},
            data={"model": "whisper-large-v3", "language": "en"},
            timeout=30,
        )
        resp.raise_for_status()
        return (resp.json().get("text") or "").strip()
    except Exception as exc:
        print(f"[STT error] {exc}", flush=True)
        return ""


def _typing_thread(input_queue: "queue.Queue[str | None]", stop_flag: list[bool]) -> None:
    """Read lines from stdin and push into the shared queue (concurrent with voice)."""
    print("[Type your message and press Enter, or just speak. Ctrl+C to quit]", flush=True)
    while not stop_flag[0]:
        try:
            line = input("> ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if line:
            input_queue.put(line)
    input_queue.put(None)  # sentinel


def _voice_thread(
    pa: pyaudio.PyAudio,
    input_queue: "queue.Queue[str | None]",
    stop_flag: list[bool],
) -> None:
    """Record microphone utterances and push transcripts into the shared queue."""
    while not stop_flag[0]:
        audio = record_utterance(pa, stop_flag)
        if audio is None or stop_flag[0]:
            continue
        text = _transcribe_via_api(audio)
        if text and len(text) >= 2:
            input_queue.put(text)


def main() -> None:
    nvidia_key = os.getenv("NVIDIA_API_KEY")
    if not nvidia_key:
        raise RuntimeError("Missing NVIDIA_API_KEY in .env")
    model = os.getenv("NVIDIA_MODEL") or "nvidia/nemotron-3.5-lightning-30b-a3b"

    llm = OpenAI(base_url="https://integrate.api.nvidia.com/v1", api_key=nvidia_key)

    pa = pyaudio.PyAudio()
    stop_flag = [False]
    input_queue: queue.Queue[str | None] = queue.Queue()

    signal.signal(signal.SIGINT, lambda s, f: (stop_flag.__setitem__(0, True), input_queue.put(None)))

    messages: list[dict] = [{"role": "system", "content": SYSTEM_PROMPT}]

    # Concurrent voice + typing threads — speak and type simultaneously
    t_voice = threading.Thread(target=_voice_thread, args=(pa, input_queue, stop_flag), daemon=True)
    t_type = threading.Thread(target=_typing_thread, args=(input_queue, stop_flag), daemon=True)
    t_voice.start()
    t_type.start()

    print("NVIDIA Voice Orchestrator live! Speak or type (Ctrl+C to stop)...", flush=True)
    speak("Hey, I'm your dev workflow assistant. Ask me to run tests, check CI, or summarize a PR.", pa)

    try:
        while not stop_flag[0]:
            try:
                text = input_queue.get(timeout=0.5)
            except queue.Empty:
                continue
            if text is None:
                break
            if not text or len(text) < 2:
                continue
            print(f"\n[You]: {text}", flush=True)
            if text.lower().strip(".!? ") in ("exit", "quit", "goodbye"):
                speak("Goodbye.", pa)
                break
            reply = run_turn(llm, model, messages, text)
            speak(reply, pa)
    finally:
        stop_flag[0] = True
        pa.terminate()


if __name__ == "__main__":
    main()

import json
import time
from pathlib import Path
import streamlit as st

LOG_PATH = Path(__file__).with_name("status_log.json")

st.set_page_config(page_title="Voice Orchestrator Status", layout="wide")
st.title("Voice-Controlled Dev Orchestrator")


def load_entries() -> list[dict]:
    if not LOG_PATH.exists():
        return []
    try:
        raw = LOG_PATH.read_text(encoding="utf-8").strip()
        if not raw:
            return []
        data = json.loads(raw)
        return [e for e in data if isinstance(e, dict)] if isinstance(data, list) else []
    except (OSError, json.JSONDecodeError):
        return []


entries = load_entries()
if not entries:
    st.info("Waiting for tool calls in status_log.json...")
else:
    recent = list(reversed(entries))[:50]
    st.dataframe(recent, width="stretch", hide_index=True)

time.sleep(2)
st.rerun()

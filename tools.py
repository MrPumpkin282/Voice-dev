import json
import os
import subprocess
from pathlib import Path
import requests
from dotenv import load_dotenv

load_dotenv()

FIXTURES_DIR = Path(__file__).with_name("fixtures")


def _offline_enabled() -> bool:
    return (os.getenv("DEMO_OFFLINE") or "").strip() == "1"


def run_local_tests(test_command: str = None) -> str:
    cmd = test_command or os.getenv("TEST_COMMAND") or "pytest"
    cwd = os.getenv("TEST_REPO_PATH") or None
    try:
        result = subprocess.run(cmd.split(), cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    except subprocess.TimeoutExpired:
        return "Tests timed out after 2 minutes."
    except FileNotFoundError:
        return f"Could not find command: {cmd}"
    tail = (result.stdout + result.stderr)[-500:]
    status = "passed" if result.returncode == 0 else "failed"
    return f"Tests {status}. Last output: {tail}"


def get_ci_status() -> str:
    if _offline_enabled():
        try:
            data = json.loads((FIXTURES_DIR / "ci_status.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as e:
            return f"Could not load offline CI fixture: {e}"
    else:
        repo = os.getenv("GITHUB_REPO")
        token = os.getenv("GITHUB_TOKEN")
        url = f"https://api.github.com/repos/{repo}/actions/runs?per_page=1"
        try:
            r = requests.get(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}, timeout=10)
            r.raise_for_status()
            data = r.json()
        except requests.RequestException as e:
            return f"Could not reach GitHub: {e}"

    runs = data.get("workflow_runs", [])
    if not runs:
        return "No CI runs found for this repository yet."
    run = runs[0]
    return f"Latest CI run is {run['status']}, conclusion {run['conclusion']}, on branch {run['head_branch']}."


def summarize_pr(pr_number: int) -> str:
    if _offline_enabled():
        fixture_path = FIXTURES_DIR / f"pr_{pr_number}.json"
        if not fixture_path.exists():
            return f"No offline fixture cached for PR {pr_number}."
        try:
            pr = json.loads(fixture_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as e:
            return f"Could not load offline PR {pr_number} fixture: {e}"
    else:
        repo = os.getenv("GITHUB_REPO")
        token = os.getenv("GITHUB_TOKEN")
        url = f"https://api.github.com/repos/{repo}/pulls/{pr_number}"
        try:
            r = requests.get(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}, timeout=10)
            r.raise_for_status()
            pr = r.json()
        except requests.RequestException as e:
            return f"Could not fetch PR {pr_number}: {e}"

    return (
        f"PR number {pr_number}: {pr['title']}. {pr['changed_files']} files changed, "
        f"{pr['additions']} additions, {pr['deletions']} deletions. State: {pr['state']}."
    )

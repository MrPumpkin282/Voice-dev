import json
import os
import subprocess
from pathlib import Path
import requests
from dotenv import load_dotenv

load_dotenv()

FIXTURES_DIR = Path(__file__).with_name("fixtures")

# Public repos fixture — ships with the repo for offline/demo mode
_PUBLIC_REPOS_FIXTURE = FIXTURES_DIR / "public_repos.json"


def _offline_enabled() -> bool:
    return (os.getenv("DEMO_OFFLINE") or "").strip() == "1"


def _github_headers() -> dict:
    token = os.getenv("GITHUB_TOKEN")
    h = {"Accept": "application/vnd.github+json"}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return h


def _github_username() -> str:
    return (os.getenv("GITHUB_USERNAME") or os.getenv("GITHUB_REPO", "").split("/")[0] or "").strip()


def run_local_tests(test_command: str = None) -> str:
    cmd = test_command or os.getenv("TEST_COMMAND") or "pytest"
    cwd = os.getenv("TEST_REPO_PATH") or None
    try:
        result = subprocess.run(
            cmd.split(), cwd=cwd, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=120,
        )
    except subprocess.TimeoutExpired:
        return "Tests timed out after 2 minutes."
    except FileNotFoundError:
        return f"Could not find command: {cmd}"
    tail = (result.stdout + result.stderr)[-500:]
    status = "passed" if result.returncode == 0 else "failed"
    return f"Tests {status}. Last output: {tail}"


def get_ci_status(repo: str | None = None) -> str:
    if _offline_enabled():
        try:
            data = json.loads((FIXTURES_DIR / "ci_status.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as e:
            return f"Could not load offline CI fixture: {e}"
    else:
        target_repo = repo or os.getenv("GITHUB_REPO")
        if not target_repo:
            return "No GITHUB_REPO configured."
        url = f"https://api.github.com/repos/{target_repo}/actions/runs?per_page=1"
        try:
            r = requests.get(url, headers=_github_headers(), timeout=10)
            r.raise_for_status()
            data = r.json()
        except requests.RequestException as e:
            return f"Could not reach GitHub: {e}"

    runs = data.get("workflow_runs", [])
    if not runs:
        return "No CI runs found for this repository yet."
    run = runs[0]
    return f"Latest CI run is {run['status']}, conclusion {run['conclusion']}, on branch {run['head_branch']}."


def summarize_pr(pr_number: int, repo: str | None = None) -> str:
    if _offline_enabled():
        fixture_path = FIXTURES_DIR / f"pr_{pr_number}.json"
        if not fixture_path.exists():
            return f"No offline fixture cached for PR {pr_number}."
        try:
            pr = json.loads(fixture_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as e:
            return f"Could not load offline PR {pr_number} fixture: {e}"
    else:
        target_repo = repo or os.getenv("GITHUB_REPO")
        if not target_repo:
            return "No GITHUB_REPO configured."
        url = f"https://api.github.com/repos/{target_repo}/pulls/{pr_number}"
        try:
            r = requests.get(url, headers=_github_headers(), timeout=10)
            r.raise_for_status()
            pr = r.json()
        except requests.RequestException as e:
            return f"Could not fetch PR {pr_number}: {e}"

    return (
        f"PR number {pr_number}: {pr['title']}. {pr['changed_files']} files changed, "
        f"{pr['additions']} additions, {pr['deletions']} deletions. State: {pr['state']}."
    )


def list_repos(limit: int = 15) -> str:
    """List the GitHub user's public repositories."""
    if _offline_enabled() or _PUBLIC_REPOS_FIXTURE.exists():
        try:
            data = json.loads(_PUBLIC_REPOS_FIXTURE.read_text(encoding="utf-8"))
            repos = data if isinstance(data, list) else data.get("repos", [])
            names = [r.get("name") or r.get("full_name") for r in repos[:limit]]
            return f"Found {len(names)} public repos: {', '.join(names)}."
        except (OSError, json.JSONDecodeError):
            pass

    username = _github_username()
    if not username:
        return "Set GITHUB_USERNAME in .env to list repos."
    url = f"https://api.github.com/users/{username}/repos?per_page={min(limit, 100)}&sort=pushed"
    try:
        r = requests.get(url, headers=_github_headers(), timeout=10)
        r.raise_for_status()
        repos = r.json()
    except requests.RequestException as e:
        return f"Could not fetch repos: {e}"

    names = [repo["name"] for repo in repos]
    # Cache for offline use
    try:
        _PUBLIC_REPOS_FIXTURE.parent.mkdir(parents=True, exist_ok=True)
        _PUBLIC_REPOS_FIXTURE.write_text(json.dumps(repos, indent=2), encoding="utf-8")
    except OSError:
        pass
    return f"Found {len(names)} public repos: {', '.join(names)}."


def inspect_repo(repo_name: str) -> str:
    """Fetch key stats for a specific repo (commits, stars, open issues, language)."""
    username = _github_username()
    # Support bare name or full owner/name
    if "/" not in repo_name:
        if not username:
            return "Set GITHUB_USERNAME in .env or use owner/repo format."
        full_name = f"{username}/{repo_name}"
    else:
        full_name = repo_name

    try:
        r = requests.get(
            f"https://api.github.com/repos/{full_name}",
            headers=_github_headers(), timeout=10,
        )
        if r.status_code == 404:
            return f"Repository {full_name} not found or is private."
        r.raise_for_status()
        repo = r.json()
    except requests.RequestException as e:
        return f"Could not fetch repo info: {e}"

    # Fetch commit count from default branch
    try:
        c = requests.get(
            f"https://api.github.com/repos/{full_name}/commits?per_page=1",
            headers=_github_headers(), timeout=10,
        )
        link = c.headers.get("Link", "")
        import re
        m = re.search(r'page=(\d+)>; rel="last"', link)
        commit_count = int(m.group(1)) if m else "unknown"
    except Exception:
        commit_count = "unknown"

    return (
        f"{full_name}: {repo.get('description') or 'No description'}. "
        f"Language: {repo.get('language') or 'N/A'}, "
        f"Stars: {repo.get('stargazers_count', 0)}, "
        f"Open issues: {repo.get('open_issues_count', 0)}, "
        f"Commits: {commit_count}."
    )


import { useState } from "react";

export default function RepoTab({ repos, selectedRepo, onSelectRepo, running, resultText, onDirectAction }) {
  const [testCmd, setTestCmd] = useState("");
  const [prNumber, setPrNumber] = useState(1);
  const [branch, setBranch] = useState("main");

  return (
    <section className="tab-panel active">
      <div className="control-block">
        <h3>Public Profile Repositories</h3>
        <p className="panel-sub">Select any public repository on your GitHub profile to inspect, check CI, or read PRs</p>
        <div className="inline-form">
          <select
            value={selectedRepo}
            onChange={(e) => onSelectRepo(e.target.value)}
            aria-label="Target public GitHub repository"
          >
            {repos.length === 0 ? (
              <option value={selectedRepo || ""}>{selectedRepo || "Loading repositories..."}</option>
            ) : (
              repos.map((r) => (
                <option key={r.full_name} value={r.full_name}>
                  {r.language ? `${r.name} (${r.language})` : r.name}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            className="action-btn"
            disabled={running}
            onClick={() => onDirectAction("inspect_repo", { repo: selectedRepo || null }, "repo")}
          >
            Inspect Repo
          </button>
          <button
            type="button"
            className="ghost-btn"
            disabled={running}
            onClick={() => onDirectAction("list_repos", {}, "repo")}
          >
            List All
          </button>
        </div>
      </div>

      <div className="control-block">
        <h3>Local Test Suite</h3>
        <p className="panel-sub">
          Executes inside <code>TEST_REPO_PATH</code> via <code>tools.py</code>
        </p>
        <div className="inline-form">
          <input
            type="text"
            value={testCmd}
            onChange={(e) => setTestCmd(e.target.value)}
            placeholder="Optional override (e.g. node --test)"
          />
          <button
            type="button"
            className="action-btn"
            disabled={running}
            onClick={() => onDirectAction("run_local_tests", { test_command: testCmd.trim() || null }, "repo")}
          >
            Run Local
          </button>
        </div>
      </div>

      <div className="control-block">
        <h3>GitHub Actions &amp; Pull Requests</h3>
        <p className="panel-sub">
          Targets the selected repository above (or <code>fixtures/</code> when <code>DEMO_OFFLINE=1</code>)
        </p>
        <div className="inline-form">
          <input
            type="number"
            min="1"
            value={prNumber}
            onChange={(e) => setPrNumber(parseInt(e.target.value || "1", 10))}
          />
          <button
            type="button"
            className="action-btn"
            disabled={running}
            onClick={() =>
              onDirectAction("summarize_pr", { pr_number: prNumber || 1, repo: selectedRepo || null }, "repo")
            }
          >
            Summarize PR
          </button>
          <button
            type="button"
            className="ghost-btn"
            disabled={running}
            onClick={() => onDirectAction("get_ci_status", { repo: selectedRepo || null }, "repo")}
          >
            CI Status
          </button>
        </div>
      </div>

      <div className="control-block">
        <h3>Agent37 Cloud Sandbox</h3>
        <p className="panel-sub">
          Isolated <code>git fetch / checkout / node --test</code> in <code>/home/node/repo</code>
        </p>
        <div className="inline-form">
          <input
            type="text"
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            placeholder="Branch name"
          />
          <button
            type="button"
            className="action-btn"
            disabled={running}
            onClick={() => onDirectAction("run_tests", { branch: branch.trim() || "main" }, "repo")}
          >
            Run Sandbox
          </button>
        </div>
      </div>

      {resultText && <div className="direct-output">{resultText}</div>}
    </section>
  );
}

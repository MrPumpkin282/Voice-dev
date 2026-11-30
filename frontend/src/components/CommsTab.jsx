import { useState } from "react";

export default function CommsTab({
  lyzrExhausted,
  running,
  resultText,
  bandInputRef,
  onDirectAction,
}) {
  const [bandMsg, setBandMsg] = useState("");
  const [lyzrInstr, setLyzrInstr] = useState("");

  function runLyzrPreset(preset) {
    setLyzrInstr(preset);
    onDirectAction("workspace_action", { instruction: preset }, "comms");
  }

  return (
    <section className="tab-panel active">
      <div className="control-block">
        <h3>Band AI Shared Room Hand-off</h3>
        <p className="panel-sub">
          Posts an <code>@mention</code> alert to wake your IDE coding agent
        </p>
        <textarea
          ref={bandInputRef}
          rows={2}
          value={bandMsg}
          onChange={(e) => setBandMsg(e.target.value)}
          placeholder="Describe test failure or security fix for your coding agent..."
        />
        <div className="block-footer">
          <button
            type="button"
            className="action-btn"
            disabled={running}
            onClick={() => onDirectAction("band_notify", { message: bandMsg.trim() }, "comms")}
          >
            Notify Band Room
          </button>
        </div>
      </div>

      <div className="control-block">
        <h3>Lyzr AI SuperFlow Workspace</h3>
        <p className="panel-sub">DevFlow Coordinator (GitHub, Gmail, Calendar)</p>
        {lyzrExhausted && (
          <div className="warn-banner">
            Lyzr Studio returned <code>402 Credits exhausted</code> on recent runs. Top up credits in Lyzr Studio to
            resume live workspace calls.
          </div>
        )}
        <textarea
          rows={2}
          value={lyzrInstr}
          onChange={(e) => setLyzrInstr(e.target.value)}
          placeholder="Check urgent unread emails and calendar events today..."
        />
        <div className="block-footer">
          <button
            type="button"
            className="ghost-btn"
            disabled={running}
            onClick={() => runLyzrPreset("Scan my urgent unread Gmail emails.")}
          >
            Gmail
          </button>
          <button
            type="button"
            className="ghost-btn"
            disabled={running}
            onClick={() => runLyzrPreset("Check my Google Calendar events for today.")}
          >
            Calendar
          </button>
          <button
            type="button"
            className="action-btn"
            disabled={running}
            onClick={() => onDirectAction("workspace_action", { instruction: lyzrInstr.trim() }, "comms")}
          >
            Run SuperFlow
          </button>
        </div>
      </div>

      {resultText && <div className="direct-output">{resultText}</div>}
    </section>
  );
}

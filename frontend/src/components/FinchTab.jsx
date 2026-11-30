export default function FinchTab({ auditResult, auditError, scanning, onRunAudit }) {
  const verdict = String(auditResult?.verdict || "").toUpperCase();
  const verdictClass =
    auditResult?.verdict === "block" ? "danger" : auditResult?.verdict === "review" ? "warn" : "";
  const sev = auditResult?.summary?.by_severity || {};
  const findings = auditResult?.findings || [];

  return (
    <section className="tab-panel active">
      <div className="panel-header">
        <div>
          <h2>Code Security Audit</h2>
          <p className="panel-sub">
            Offline Finch skill (<code>code_audit.py</code>) + manual signing guardrail
          </p>
        </div>
        <button type="button" className="action-btn" disabled={scanning} onClick={onRunAudit}>
          {scanning ? "Scanning..." : "Run Static Audit"}
        </button>
      </div>

      <div className="guardrail-box">
        <span className="guardrail-tag">HUMAN-IN-THE-LOOP</span>
        <p>
          Scans run locally with zero payment. On-chain intents never auto-sign — approve manually via{" "}
          <code>finch intent approve</code>.
        </p>
      </div>

      {auditResult && (
        <div className="metric-row">
          <div className="metric-box">
            <span className="metric-label">Verdict</span>
            <strong className={verdictClass}>{verdict || "—"}</strong>
          </div>
          <div className="metric-box">
            <span className="metric-label">Scanned</span>
            <strong className="tabular">{auditResult.summary?.files_scanned || 0}</strong>
          </div>
          <div className="metric-box">
            <span className="metric-label">High</span>
            <strong className="tabular danger">{sev.high || 0}</strong>
          </div>
          <div className="metric-box">
            <span className="metric-label">Medium</span>
            <strong className="tabular warn">{sev.medium || 0}</strong>
          </div>
        </div>
      )}

      <div className="findings-list">
        {auditError && <p className="danger">{auditError}</p>}
        {!auditError && !auditResult && (
          <p className="empty-sub">
            Click <strong>Run Static Audit</strong> to scan your target repository offline.
          </p>
        )}
        {!auditError && auditResult && findings.length === 0 && (
          <p className="empty-sub">No issues detected.</p>
        )}
        {findings.map((f, idx) => (
          <div key={`${f.path}-${f.line}-${f.rule_id}-${idx}`} className="finding-card">
            <div className="finding-head">
              <span>{`${f.path}:${f.line} · ${f.rule_id}`}</span>
              <span className={`sev-badge sev-${f.severity}`}>{f.severity}</span>
            </div>
            <p className="finding-rec">{f.recommendation}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

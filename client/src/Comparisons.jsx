import React, { useState } from "react";
import { apiRequest } from "./api";
import { useCollection, LoadError } from "./collections";

export function ComparisonReport({ comparison, versionName }) {
  const { result } = comparison;
  const groups = ["breaking", "safe"];
  return (
    <section
      className="panel comparison-report"
      aria-labelledby="report-heading"
    >
      <h3 id="report-heading">
        {versionName(comparison.from_spec_id)} to{" "}
        {versionName(comparison.to_spec_id)}
      </h3>
      <p className="help">
        Saved {new Date(comparison.created_at).toLocaleString()}. App usage and
        owners reflect the time this comparison was run.
      </p>
      <dl className="report-summary">
        <div>
          <dt>Breaking changes</dt>
          <dd>{result.summary.breaking}</dd>
        </div>
        <div>
          <dt>Safe changes</dt>
          <dd>{result.summary.safe}</dd>
        </div>
        <div>
          <dt>Affected apps</dt>
          <dd>{result.impact?.affected_clients ?? "Unavailable"}</dd>
        </div>
      </dl>
      {result.impact?.unmatched_breaking_changes > 0 && (
        <p className="notice">
          {result.impact.unmatched_breaking_changes} breaking changes have no
          matching registered usage. This does not prove that no apps are
          affected.
        </p>
      )}
      {!result.impact && (
        <p className="help">
          This saved report has no impact data. Run a new comparison to include
          current app usage.
        </p>
      )}
      {result.changes.length === 0 ? (
        <p role="status">
          No changes detected by BreakCheck’s comparison rules.
        </p>
      ) : (
        groups.map((severity) => {
          const changes = result.changes.filter(
            (change) => change.severity === severity,
          );
          return (
            <section
              key={severity}
              aria-label={`${severity} changes`}
              className="change-group"
            >
              <h4>
                {severity === "breaking" ? "Breaking" : "Safe"} changes (
                {changes.length})
              </h4>
              {changes.length === 0 ? (
                <p>No {severity} changes.</p>
              ) : (
                <ul className="change-list">
                  {changes.map((change, index) => (
                    <li key={index}>
                      <span className={`change-badge ${severity}`}>
                        {severity === "breaking" ? "Breaking" : "Safe"}
                      </span>
                      <h5>
                        {change.method} {change.path}
                      </h5>
                      <p>{change.message}</p>
                      <p className="help">
                        {[
                          change.location,
                          change.field && `Field: ${change.field}`,
                          change.parameterIn &&
                            `Parameter: ${change.parameterIn}`,
                          change.status && `Status: ${change.status}`,
                          change.mediaType,
                          change.schemaBranch &&
                            `Branch: ${change.schemaBranch}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {change.before && change.after && (
                        <p className="help">
                          Type: {change.before.join(" | ")} to{" "}
                          {change.after.join(" | ")}
                        </p>
                      )}
                      {severity === "breaking" &&
                        (change.affected_clients?.length ? (
                          <>
                            <h6>Affected apps and owners</h6>
                            <ul className="impact-list">
                              {change.affected_clients.map((client) => (
                                <li key={client.id}>
                                  <strong>{client.name}</strong>
                                  <span>
                                    {client.owner_name} · {client.owner_contact}
                                  </span>
                                  <p>{client.reason}</p>
                                  <details>
                                    <summary>
                                      Matched usage ({client.field_usage.length}
                                      )
                                    </summary>
                                    <ul>
                                      {client.field_usage.map(
                                        (entry, index) => (
                                          <li key={index}>
                                            {entry.method} {entry.path} ·{" "}
                                            {entry.location} · {entry.field}
                                          </li>
                                        ),
                                      )}
                                    </ul>
                                  </details>
                                </li>
                              ))}
                            </ul>
                          </>
                        ) : (
                          <p className="help">
                            {change.affected_clients
                              ? "No registered app usage matches this change."
                              : "Impact data is unavailable in this saved report."}
                          </p>
                        ))}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}
    </section>
  );
}

export function Comparisons({ project, token, specRevision }) {
  const path = `/projects/${project.id}`;
  const specs = useCollection(`${path}/specs`, token, "specs", specRevision);
  const history = useCollection(`${path}/comparisons`, token, "comparisons");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const versionName = (id) =>
    specs.items.find((spec) => String(spec.id) === String(id))?.version ??
    `Spec #${id}`;
  const validPair =
    from &&
    to &&
    from !== to &&
    [from, to].every((id) =>
      specs.items.some((spec) => String(spec.id) === id),
    );

  async function compare(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (!validPair) {
      setError("Choose two different spec versions.");
      return;
    }
    setBusy(true);
    setReport(null);
    try {
      const { comparison } = await apiRequest(`${path}/comparisons`, {
        token,
        method: "POST",
        body: { from: Number(from), to: Number(to) },
      });
      setReport(comparison);
      history.reload();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="comparisons" aria-labelledby="comparisons-heading">
      <div className="page-heading">
        <h2 id="comparisons-heading">Compare versions</h2>
        <p>See what changed and which registered apps could break.</p>
      </div>
      <div className="dashboard-grid">
        <section className="panel" aria-label="Run a comparison">
          <h3>Choose your versions</h3>
          {specs.loading ? (
            <p role="status">Loading comparison versions…</p>
          ) : specs.error ? (
            <LoadError error={specs.error} retry={specs.reload} />
          ) : specs.items.length < 2 ? (
            <p>Upload at least two spec versions to compare changes.</p>
          ) : (
            <form onSubmit={compare}>
              <label>
                From version (baseline)
                <select
                  name="from"
                  value={from}
                  required
                  disabled={busy}
                  onChange={(event) => setFrom(event.target.value)}
                >
                  <option value="">Choose a baseline</option>
                  {specs.items.map((spec) => (
                    <option key={spec.id} value={spec.id}>
                      {spec.version}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                To version (proposed)
                <select
                  name="to"
                  value={to}
                  required
                  disabled={busy}
                  onChange={(event) => setTo(event.target.value)}
                >
                  <option value="">Choose a proposed version</option>
                  {specs.items.map((spec) => (
                    <option key={spec.id} value={spec.id}>
                      {spec.version}
                    </option>
                  ))}
                </select>
              </label>
              {from && from === to && (
                <p className="help">Choose two different versions.</p>
              )}
              <button className="primary" disabled={busy || !validPair}>
                {busy ? "Comparing…" : "Compare versions"}
              </button>
            </form>
          )}
          {busy && <p role="status">Running comparison…</p>}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </section>
        <section className="panel" aria-label="Comparison history">
          <h3>Comparison history</h3>
          {history.loading ? (
            <p role="status">Loading comparison history…</p>
          ) : history.error ? (
            <LoadError error={history.error} retry={history.reload} />
          ) : history.items.length === 0 ? (
            <p>
              No comparisons yet. Run your first comparison to save a report.
            </p>
          ) : (
            <ul className="resource-list comparison-history">
              {history.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="history-button"
                    disabled={busy}
                    aria-pressed={report?.id === item.id}
                    onClick={() => {
                      setReport(item);
                      setError("");
                    }}
                  >
                    {versionName(item.from_spec_id)} to{" "}
                    {versionName(item.to_spec_id)}
                  </button>
                  <span>
                    {new Date(item.created_at).toLocaleString()} ·{" "}
                    {item.result.summary.breaking} breaking ·{" "}
                    {item.result.summary.safe} safe
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {report && (
        <ComparisonReport comparison={report} versionName={versionName} />
      )}
    </section>
  );
}

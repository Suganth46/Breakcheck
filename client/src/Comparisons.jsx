import { rules } from "./rules";
import { useToast, Skeleton } from "./Feedback";
import React, { useState } from "react";
import { apiRequest } from "./api";
import { useCollection, LoadError } from "./collections";
import { pluralize } from "./pluralize";

const severityLabels = { breaking: "Breaking", warning: "Warning", safe: "Safe" };
const groups = Object.keys(severityLabels);

function ImpactGraph({ paths, severityFilter }) {
  return (
    <section className="impact-graph-section" aria-labelledby="impact-graph-title">
      <h4 id="impact-graph-title">Change to app impact map</h4>
      <p className="help">
        Follow each breaking change or warning to the affected app and its owner.
      </p>
      {paths.length === 0 ? (
        <p className="help" role="status">
          {severityFilter === "all"
            ? "No affected apps were identified from registered usage."
            : "No affected app paths match this severity filter."}
        </p>
      ) : (
        <div className="impact-graph" role="list" aria-label="Change to app impact paths">
          {paths.map(({ change, client, key }) => (
            <div className="impact-path" role="listitem" key={key}>
              <article className={`impact-node change-node ${change.severity}`}>
                <span className="impact-node-label">
                  {change.severity === "warning" ? "Warning" : "Breaking change"}
                </span>
                <strong>{change.method} {change.path}</strong>
                <p>{change.message}</p>
              </article>
              <span className="impact-graph-arrow" aria-hidden="true">→</span>
              <article className="impact-node app-node">
                <span className="impact-node-label">Affected app</span>
                <strong>{client.name}</strong>
              </article>
              <span className="impact-graph-arrow" aria-hidden="true">→</span>
              <article className="impact-node owner-node">
                <span className="impact-node-label">Owner</span>
                <strong>{client.owner_name}</strong>
                <p>{client.owner_contact}</p>
              </article>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ChangeMessage({ change }) {
  const request = change.location === "request";
  const value = <code>{JSON.stringify(change.enumValue)}</code>;
  switch (change.type) {
    case "enum_value_added":
      return request
        ? <p>Requests now accept {value}.</p>
        : <p>Responses may now contain {value}. Check clients that handle a fixed list of values.</p>;
    case "enum_value_removed":
      return request
        ? <p>Requests no longer accept {value}.</p>
        : <p>Responses no longer include {value}.</p>;
    case "enum_restricted":
      return <p>Values are now limited to <code>{JSON.stringify(change.enumValues)}</code>.</p>;
    case "enum_unrestricted":
      return <p>The previous limit of <code>{JSON.stringify(change.enumValues)}</code> was removed.</p>;
    default:
      return <p>{change.message}</p>;
  }
}

export function ComparisonReport({ comparison, versionName }) {
  const { result } = comparison;
  const unmatched = result.impact?.unmatched_breaking_changes;
  const affectedCount = result.impact?.affected_clients;
  // Summarize the saved report, independent of the selected severity filter.
  const affectedApps = [...new Map(result.changes
    .filter((change) => change.severity !== "safe")
    .flatMap((change) => change.affected_clients ?? [])
    .map((client) => [client.id, client])).values()];
  const verdict = affectedCount == null
    ? "App impact unavailable"
    : affectedCount === 0
      ? "No registered apps affected"
      : `${affectedCount} ${pluralize(affectedCount, "app")} affected`;
  const warnings = result.summary.warning ?? 0;
  const impactClass = result.summary.breaking > 0 ? "has-impact" : "warning-count";
  const [severityFilter, setSeverityFilter] = useState("all");
  const severityOptions = [
    { value: "all", label: "All", count: result.changes.length },
    ...groups.map((severity) => ({
      value: severity,
      label: severityLabels[severity],
      count: result.changes.filter((change) => change.severity === severity).length,
    })),
  ];
  const visibleChanges = result.changes.filter(
    (change) => severityFilter === "all" || change.severity === severityFilter,
  );
  const visibleGroups = severityFilter === "all" ? groups : [severityFilter];
  const impactPaths = visibleChanges.flatMap((change, changeIndex) =>
    (Array.isArray(change.affected_clients) ? change.affected_clients : []).map(
      (client) => ({ change, client, key: `${changeIndex}-${client.id}` }),
    ),
  );
  return (
    <section
      className="panel comparison-report"
      aria-labelledby="report-heading"
    >
      <h3 id="report-heading">
        {comparison.from_version ?? versionName(comparison.from_spec_id)} to{" "}
        {comparison.to_version ?? versionName(comparison.to_spec_id)}
      </h3>
      {comparison.created_at && <p className="help">
        Saved {new Date(comparison.created_at).toLocaleString()}. App usage and
        owners reflect the time this comparison was run.
      </p>}
      {(result.impact || comparison.created_at) && <p className="impact-verdict">{verdict}</p>}
      <dl className="report-summary">
        <div className={affectedCount > 0 ? `affected-count ${impactClass}` : "affected-count"}>
          <dt>Affected {pluralize(affectedCount, "app")}</dt>
          <dd>{affectedCount ?? "Unavailable"}</dd>
        </div>
        <div>
          <dt>Breaking {pluralize(result.summary.breaking, "change")}</dt>
          <dd>{result.summary.breaking}</dd>
        </div>
        <div className={warnings > 0 ? "warning-count" : undefined}>
          <dt>{pluralize(warnings, "Warning")}</dt>
          <dd>{warnings}</dd>
        </div>
        <div>
          <dt>Safe {pluralize(result.summary.safe, "change")}</dt>
          <dd>{result.summary.safe}</dd>
        </div>
      </dl>
      {result.coverage && (
        <section aria-label="Client coverage">
          <h4>Client coverage at comparison time</h4>
          <p className="help">Reviews last 30 days. Unknown coverage can hide affected apps.</p>
          {!result.coverage.length && <p>Unknown coverage · no clients registered</p>}
          <ul>{result.coverage.map((row, index) => <li key={index}>
            <strong>{row.name}</strong> · {row.state === "matched" ? "Matched" : row.state === "reviewed" ? "Reviewed, no match" : "Unknown"}
            {row.state === "matched" && !row.fresh && " · stale or unverified"}
            {" · "}{row.source} {row.revision} {row.verified_at && new Date(row.verified_at).toLocaleDateString()}
          </li>)}</ul>
        </section>
      )}
      {affectedApps.length > 0 && (
        <section className="affected-apps-summary" aria-labelledby="affected-apps-heading">
          <h4 id="affected-apps-heading">Affected apps and owners</h4>
          <ul className="impact-list">
            {affectedApps.map((client) => (
              <li key={client.id}>
                <strong>{client.name}</strong>
                <span>{client.owner_name}{client.owner_contact && " · " + client.owner_contact}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {unmatched > 0 && (
        <p className="notice notice-warning">
          {unmatched} breaking {pluralize(unmatched, "change has", "changes have")} no
          matching registered usage. This does not prove that no apps are
          affected.
        </p>
      )}
      {comparison.created_at && !result.impact && (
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
        <>
          <div className="severity-filters" role="group" aria-label="Filter changes by severity">
            {severityOptions.map(({ value, label, count }) => (
              <button
                type="button"
                key={value}
                className="severity-filter-button"
                aria-label={`Show ${label.toLowerCase()} changes`}
                aria-pressed={severityFilter === value}
                onClick={() => setSeverityFilter(value)}
              >
                {label} ({count})
              </button>
            ))}
          </div>
          {result.impact && <ImpactGraph paths={impactPaths} severityFilter={severityFilter} />}
          {visibleGroups.map((severity) => {
            const changes = visibleChanges.filter(
              (change) => change.severity === severity,
            );
            if (severity === "warning" && severityFilter === "all" && !changes.length) return null;
            const Group = severity === "safe" ? "details" : "section";
            const Heading = severity === "safe" ? "summary" : "h4";
            return (
              <Group
                key={`${severity}-${severityFilter}`}
                aria-label={`${severity} changes`}
                className="change-group"
                open={severity === "safe" ? severityFilter === "safe" : undefined}
              >
                <Heading>
                  {severity === "warning"
                    ? pluralize(changes.length, "Warning")
                    : `${severityLabels[severity]} ${pluralize(changes.length, "change")}`} ({changes.length})
                </Heading>
                {changes.length === 0 ? (
                  <p>{severity === "warning" ? "No warnings." : `No ${severity} changes.`}</p>
                ) : (
                  <ul className="change-list">
                    {changes.map((change, index) => (
                      <li key={index}>
                        <span className={`change-badge ${severity}`}>
                          {severityLabels[severity]}
                        </span>
                        <h5>
                          {change.method} {change.path}
                        </h5>
                        <ChangeMessage change={change} />
                        {Object.hasOwn(rules, change.type) && (
                          <a href={`/rules#${change.type}`} target="_blank" rel="noreferrer">Why this change?</a>
                        )}
                        <p className="help">
                          {[
                            change.location,
                            change.headerName && change.location === "response"
                              ? `Header: ${change.field.slice("header:".length)}`
                              : change.field && `Field: ${change.field}`,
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
                        {severity !== "safe" &&
                          (change.affected_clients?.length ? (
                            <>
                              <h6>Affected apps and owners</h6>
                              <ul className="impact-list">
                                {change.affected_clients.map((client) => (
                                  <li key={client.id}>
                                    <strong>{client.name}</strong>
                                    <span>
                                      {client.owner_name}{client.owner_contact && " · " + client.owner_contact}
                                    </span>
                                    <p>{client.reason}</p>
                                    <details>
                                      <summary>
                                        Matched usage ({client.field_usage.length})
                                      </summary>
                                      <ul>
                                        {client.field_usage.map(
                                          (entry, index) => (
                                            <li key={index}>
                                              {entry.method} {entry.path} ·{" "}
                                              {entry.location} · {entry.field}
                                              {entry.status && " · " + entry.status}
                                              {entry.mediaType && " · " + entry.mediaType}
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
              </Group>
            );
          })}
        </>
      )}
    </section>
  );
}

export function Comparisons({ project, token, specRevision, role = project.role ?? "viewer", initialReportId }) {
  const toast = useToast();
  const canCompare = role === "owner" || role === "editor";
  const path = `/projects/${project.id}`;
  const specs = useCollection(`${path}/specs`, token, "specs", specRevision);
  const history = useCollection(`${path}/comparisons`, token, "comparisons");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selection, setReport] = useState(undefined);
  const report = selection === undefined
    ? history.items.find(item => item.id === initialReportId)
    : selection;
  const [notifications, setNotifications] = useState(null);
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
    setNotifications(null);
    try {
      const {
        comparison,
        notifications: delivery,
      } = await apiRequest(`${path}/comparisons`, {
        token,
        method: "POST",
        body: { from: Number(from), to: Number(to) },
      });
      setReport(comparison);
      toast("Comparison saved.");
      setNotifications(delivery ?? null);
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
        {canCompare && <section className="panel" aria-label="Run a comparison">
          <h3>Choose your versions</h3>
          {specs.loading ? (
            <Skeleton>Loading comparison versions…</Skeleton>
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
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {notifications?.status === "queued" && (
            <p role="status">Owner notifications are queued for background delivery. Check server logs for the delivery result.</p>
          )}
          {notifications?.status === "sent" && (
            <p role="status">
              The notification webhook accepted updates for{" "}
              {notifications.owner_count} affected {pluralize(notifications.owner_count, "owner")}.
            </p>
          )}
          {notifications?.status === "not_configured" && (
            <p role="status">
              No owner notifications were sent. Set{" "}
              <code>BREAKCHECK_OWNER_WEBHOOK_URL</code> on the server to enable
              delivery.
            </p>
          )}
          {notifications?.status === "failed" && (
            <p role="alert" className="error">
              The comparison was saved, but owner notifications failed
              ({notifications.reason}). Check the server configuration and logs.
            </p>
          )}
        </section>}
        <section className="panel" aria-label="Comparison history">
          <h3>Comparison history</h3>
          {history.loading ? (
            <Skeleton>Loading comparison history…</Skeleton>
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
                      setNotifications(null);
                      setError("");
                    }}
                  >
                    {item.from_version ?? versionName(item.from_spec_id)} to{" "}
                    {item.to_version ?? versionName(item.to_spec_id)}
                  </button>
                  <span>
                    {new Date(item.created_at).toLocaleString()} ·{" "}
                    {item.result.summary.breaking} breaking ·{" "}
                    {item.result.summary.warning ?? 0} {pluralize(item.result.summary.warning ?? 0, "warning")} ·{" "}
                    {item.result.summary.safe} safe
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {!canCompare && (
        <p className="help" role="status">
          Viewer access: comparison history is read-only.
        </p>
      )}
      {initialReportId != null && selection === undefined && !history.loading && !history.error && !report && (
        <p role="alert">This comparison is unavailable. Check the link or select a saved report.</p>
      )}
      {busy && <Skeleton report>Running comparison…</Skeleton>}
      {report && role === "owner" && <ShareControls key={report.id} id={report.id} path={path} token={token} />}
      {report && (
        <ComparisonReport key={report.id} comparison={report} versionName={versionName} />
      )}
    </section>
  );
}

function ShareControls({ path, token, id }) {
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  async function update(method) {
    try {
      const data = await apiRequest(`${path}/comparisons/${id}/share`, { method, token });
      setLink(data ? `${location.origin}/shared/${id}#${data.token}` : "");
      setMessage(data ? "Copy the new link below. Previous links have expired." : "Link revoked.");
    } catch (error) { setMessage(error.message); }
  }
  return <details className="panel">
    <summary>Share report</summary>
    <p>Anyone with this link can read this comparison, including owner contact details.</p>
    <button className="secondary" onClick={() => update("POST")}>Create new link</button>{" "}
    <button className="secondary" onClick={() => update("DELETE")}>Revoke link</button>
    <p role="status">{message}</p>
    {link && <input aria-label="Share link" readOnly value={link} onFocus={e => e.target.select()} />}
  </details>;
}

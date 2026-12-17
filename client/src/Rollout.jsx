import React, { useState } from "react";
import { apiRequest } from "./api";
import { ComparisonReport } from "./Comparisons";
import { users, versions } from "./demoSpecs";

const initial = { from: users("id"), transition: users("id", "userId"), to: users("userId"),
  usage: versions, oldField: "id", newField: "userId" };
const labels = { from: "Original", transition: "Transition", to: "Final", usage: "Client usage file" };

export function Rollout() {
  const [draft, setDraft] = useState(initial);
  const [report, setReport] = useState();
  const [retired, setRetired] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stage, select] = useState(2);
  const [copied, setCopied] = useState(false);
  const { oldField, newField } = draft;

  function edit(key, value) {
    setDraft({ ...draft, [key]: value });
    setRetired([]);
    setReport(null);
    setError("");
  }

  async function preview(ids) {
    const { from, to, transition, usage } = draft;
    setBusy(true);
    setRetired(ids);
    setError("");
    setCopied(false);
    try {
      const rollout = { oldField, newField, transition, retired: ids };
      const data = await apiRequest("/sandbox", { method: "POST", body: { from, to, usage, rollout } });
      setReport(data);
      select(2);
    } catch (e) { setRetired(retired); setError(e.message); }
    finally { setBusy(false); }
  }

  const stages = report && [
    ["Immediate switch", "Original", "Final", report.result],
    ["Serve both fields", "Original", "Transition", report.rollout.introduce],
    ["Remove old field", "Transition", "Final", report.rollout.remove],
  ];
  const final = report?.rollout.remove;
  const blockers = [...new Set(final?.changes.filter(c => c.severity === "breaking")
    .flatMap(c => c.affected_clients.map(app => app.name + " · " + app.owner_name)))];
  const unknown = final?.coverage.filter(row => !row.fresh).map(row => row.name);
  const checklist = final && [
    "Serve both " + oldField + " and " + newField + " during migration.",
    "Confirm these retired versions have stopped calling the API: " +
      (report.rollout.versions.filter(v => retired.includes(v.id)).map(v => v.name).join(", ") || "none selected"),
    "Resolve remaining matches: " + (blockers.join(", ") || "none registered"),
    "Verify incomplete coverage: " + (unknown.join(", ") || (final.coverage.length ? "none registered" : "no active evidence")),
    "Check unregistered consumers before removing " + oldField + ". The contract change remains breaking.",
  ].map(line => "- [ ] " + line).join("\n");

  return <main className="dashboard rehearsal">
    <a href="/try">Back to comparison</a>
    <header className="page-heading">
      <p className="eyebrow">Migration preview</p>
      <h1>When can we retire a field?</h1>
      <p>Start with fictional Mobile 1, Mobile 2 and Admin clients. This preview never changes a project or sends notifications.</p>
    </header>
    <fieldset className="panel" disabled={busy}>
      <legend>Confirm a possible response rename</legend>
      <div className="pair">
        <label>Old field<input value={oldField} onChange={e => edit("oldField", e.target.value)} /></label>
        <label>New field<input value={newField} onChange={e => edit("newField", e.target.value)} /></label>
      </div>
      <details><summary>Review or replace the three specs and client versions</summary>
        <p>Use public JSON or YAML only. The complete request must fit in 2 MB.</p>
        <div className="pair">{Object.entries(labels).map(([key, label]) =>
          <label key={key}>{label}<textarea rows={8} value={draft[key]} onChange={e => edit(key, e.target.value)} /></label>)}</div>
      </details>
      <button className="primary" disabled={!oldField || !newField} onClick={() => preview(retired)}>
        {busy ? "Comparing…" : "Confirm rename and preview"}
      </button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {report && <>
      <fieldset disabled={busy} className="panel">
        <legend>Simulate retirement before the final step</legend>
        {report.rollout.versions.map(({id,name}) => <label key={id} className="retire">
          <input type="checkbox" checked={retired.includes(id)} onChange={e =>
            preview(e.target.checked ? [...retired,id] : retired.filter(value => value !== id))} />
          Retire {name}
        </label>)}
      </fieldset>
      <div className="stage-list" aria-label="Migration stages">
        {stages.map(([name,,,result], index) => <button key={name} className="panel" aria-pressed={stage === index}
          onClick={() => select(index)}>
          <strong>{name}</strong>
          <span>{result.summary.breaking} breaking · {result.impact.affected_clients} matched</span>
        </button>)}
      </div>
      <section className="panel">
        <h2>Removal checklist</h2>
        <p role="status">{blockers.length ? "Still blocked by " + blockers.join(", ") : "No registered blockers remain. Verify coverage before removal."}</p>
        <pre>{checklist}</pre>
        <button className="secondary" onClick={async () => {
          try { await navigator.clipboard.writeText(checklist); setCopied(true); }
          catch { setError("Select the checklist text to copy it manually."); }
        }}>{copied ? "Copied" : "Copy checklist"}</button>
      </section>
      <ComparisonReport key={stage} comparison={{from_version:stages[stage][1], to_version:stages[stage][2], result:stages[stage][3]}} />
    </>}
  </main>;
}

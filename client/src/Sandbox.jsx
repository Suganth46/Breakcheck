import React, { useState } from "react";
import { ReplayPanel } from "./ReplayPanel";
import { apiRequest } from "./api";
import { ComparisonReport } from "./Comparisons";
import { users, sampleUsage } from "./demoSpecs";

const files = "https://github.com/Suganth46/Breakcheck/tree/main/samples";
const action = `- uses: Suganth46/Breakcheck@v2.0.0
  with:
    baseline: samples/users-v1.json
    spec: samples/users-v2.json`;

export function Sandbox() {
  const [specs, setSpecs] = useState({ from: "", to: "" });
  const [example, setExample] = useState(null);
  const [custom, setCustom] = useState(false);
  const [result, setResult] = useState();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  async function compare(body, mode = null) {
    setBusy(true);
    setError("");
    setResult(null);
    setExample(mode);
    setCustom(!mode);
    try {
      const request = mode ? { ...body, usage: sampleUsage } : body;
      setResult((await apiRequest("/sandbox", { method: "POST", body: request })).result);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function load(staged) {
    const pair = { from: users("id"), to: staged ? users("id", "userId") : users("userId") };
    setSpecs(pair);
    compare(pair, staged ? "transition" : "rename");
  }
  const staged = example === "transition";
  return <main className="dashboard rehearsal sandbox">
    <nav><a href="/">BreakCheck</a><a href="/rules">Rules</a><a href="/rollout">Preview a migration</a></nav>
    <header className="page-heading">
      <p className="eyebrow">Interactive demo · No account needed</p>
      <h1>One field renamed. Which app breaks?</h1>
      <p>Two fictional clients call <code>GET /users/{"{id}"}</code>. Mobile reads <code>id</code>. Admin reads <code>name</code>.</p>
    </header>
    <section className="panel" aria-label="Users API example">
      <div className="pair">
        <div><strong>Original response</strong><code>{'{ "id": 42, "name": "Alex" }'}</code></div>
        <div><strong>{staged ? "Transition response" : "Proposed response"}</strong>
          <code>{staged ? '{ "id": 42, "userId": 42, "name": "Alex" }' : '{ "userId": 42, "name": "Alex" }'}</code>
        </div>
      </div>
      <div className="demo-buttons">
        <button className="primary" disabled={busy} onClick={() => load(false)}>{example ? "Replace id" : "Load sample"}</button>
        <button className="secondary" disabled={busy} onClick={() => load(true)}>Serve both fields</button>
      </div>
      {!custom && <ReplayPanel staged={staged} />}
      {example && result && <p role="status" className="scenario">
        {staged ? "Both apps can still read their fields. Keep id while Mobile moves to userId."
          : "Mobile loses id. The Mobile team needs to update its reader. Admin still receives name."}
      </p>}
    </section>
    <details className="panel">
      <summary>Compare your own specs</summary>
      <p>Paste public JSON or YAML, up to 2 MB total. Custom runs skip the fictional clients and save nothing.</p>
      <div className="pair">
        {["from","to"].map(key => <label key={key}>{key === "from" ? "Baseline" : "Proposed version"}
          <textarea rows={8} disabled={busy} value={specs[key]} onChange={e => {
            setSpecs({ ...specs, [key]: e.target.value });
            setResult(null);
            setExample(null);
            setCustom(true);
            setError("");
          }} />
        </label>)}
      </div>
      <button className="primary" disabled={busy || !specs.from || !specs.to} onClick={() => compare(specs)}>Compare specs</button>
    </details>
    {busy && <p role="status">Comparing… The demo server may take a minute to wake up.</p>}
    {error && <p role="alert">{error}</p>}
    {result && <ComparisonReport comparison={{ from_version:"Baseline", to_version:staged ? "transition" : "proposed version", result }} />}
    <section className="panel">
      <h2>Run a check on GitHub</h2>
      <p>Add this step after checkout with the <a href={files}>sample files</a> in your repository.
        This released Action checks specs alone. See the <a href="https://github.com/Suganth46/Breakcheck/blob/main/docs/USAGE.md">usage guide</a> for client-aware checks.</p>
      <pre>{action}</pre>
      <button className="secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(action); setCopyStatus("Step copied."); }
        catch { setCopyStatus("Select the step above and copy it manually."); }
      }}>Copy Action step</button>
      <span role="status"> {copyStatus}</span>
    </section>
  </main>;
}

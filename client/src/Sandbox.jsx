import React, { useState } from "react";
import { apiRequest } from "./api";
import { ComparisonReport } from "./Comparisons";

const sample = name => JSON.stringify({
  openapi: "3.1.0", paths: { "/users/{id}": { get: { responses: {
    200: { description: "User", content: { "application/json": {
      schema: { type: "object", properties: { [name]: { type: "integer" } } },
    } } },
  } } } },
}, null, 2);

export function Sandbox() {
  const [specs, setSpecs] = useState({ from: "", to: "" });
  const [result, setResult] = useState();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function compare(body) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult((await apiRequest("/sandbox", { method: "POST", body })).result);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function load() {
    const pair = { from: sample("id"), to: sample("userId") };
    setSpecs(pair);
    compare(pair);
  }
  return <main className="dashboard">
    <a href="/">BreakCheck</a> · <a href="/rollout">Preview a migration</a>
    <h1>Try an API comparison</h1>
    <p>Load the example or paste JSON or YAML. The server compares without saving. Use public data only, up to 2 MB total.</p>
    <button className="secondary" disabled={busy} onClick={load}>Load sample</button>
    <div className="dashboard-grid">
      {["from","to"].map(key => <label key={key}>{key === "from" ? "Baseline" : "Proposed version"}
        <textarea rows={8} disabled={busy} value={specs[key]} onChange={e => {
          setSpecs({ ...specs, [key]: e.target.value });
          setResult(null);
        }} />
      </label>)}
    </div>
    <button className="primary" disabled={busy || !specs.from || !specs.to} onClick={() => compare(specs)}>
      {busy ? "Comparing…" : "Compare specs"}
    </button>
    {error && <p role="alert">{error}</p>}
    {result && <ComparisonReport comparison={{ from_version:"Baseline", to_version:"proposed version", result }} />}
  </main>;
}

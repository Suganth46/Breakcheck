import React, { useEffect } from "react";
import { rules } from "./rules";

export function Rules() {
  useEffect(() => { document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, []);
  return <main className="dashboard">
    <a href="/try">Try a comparison</a>
    <h1>Compatibility rules</h1>
    <p>Each example shows one direction. A rename counts as a removal and an addition.</p>
    {Object.entries(rules).map(([type, [before, after, result, reason]]) =>
      <section className="panel" key={type} id={type}>
        <h2>{type.replaceAll("_", " ")}</h2>
        <p>{before} → {after}</p>
        <strong className={"change-badge " + result.toLowerCase()}>{result}</strong>
        <p>{reason}</p>
      </section>)}
  </main>;
}

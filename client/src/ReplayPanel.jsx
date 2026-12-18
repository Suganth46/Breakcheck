import React, { useState } from "react";
import { original, replacement, transition, mobile, mobile2, admin } from "./userAssertions";

const checks = [
  ["Mobile 1", "id", mobile],
  ["Mobile 2", "userId", mobile2],
  ["Admin", "name", admin],
];

function outcome(check, response) {
  return check({ ...response }) ? "Pass" : "Fail";
}

export function ReplayPanel({ staged }) {
  const [visible, show] = useState(false);
  const proposed = staged ? transition : replacement;
  return <section aria-label="Consumer test simulation" className="replay">
    <button className="secondary" aria-expanded={visible} onClick={() => show(!visible)}>
      {visible ? "Reset client tests" : "Run client tests"}
    </button>
    <div aria-live="polite">
      {visible && <>
        <h2>Simulated client tests</h2>
        <table>
          <thead><tr><th>Reader</th><th>Original</th><th>{staged ? "Both fields" : "Direct switch"}</th></tr></thead>
          <tbody>{checks.map(([name, field, check]) => <tr key={name}>
            <th scope="row">{name} <code>{field}</code></th>
            {[original, proposed].map((response, index) => {
              const result = outcome(check, response);
              return <td key={index} data-outcome={result}>{result}</td>;
            })}
          </tr>)}</tbody>
        </table>
        <p>{staged ? "Both mobile versions pass. Removing id now would still break Mobile 1."
          : "Mobile 1 fails because id is missing. Choose Serve both fields to rerun these tests."}</p>
        <p>Mobile 2 needs userId, which the original lacks. These fictional tests cover only the examples shown. They cannot clear a contract warning or verify real apps.</p>
      </>}
    </div>
  </section>;
}

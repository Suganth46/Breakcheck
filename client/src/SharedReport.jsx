import React, { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { apiRequest } from "./api";
import { ComparisonReport } from "./Comparisons";

export function SharedReport() {
  const { id } = useParams();
  const { hash } = useLocation();
  const [report, setReport] = useState();
  useEffect(() => {
    let active = true;
    apiRequest(`/shared/${encodeURIComponent(id)}`, { method: "POST", body: { token: hash.slice(1) } })
      .then(({ comparison }) => { if (active) setReport(comparison); })
      .catch(() => { if (active) setReport(null); });
    return () => { active = false; };
  }, [id, hash]);
  return <main className="dashboard"><title>Shared comparison · BreakCheck</title>
    <meta name="robots" content="noindex" /><h1>Shared comparison</h1>
    {report ? <ComparisonReport comparison={report} /> :
      <p>{report === null ? "This link is invalid or has been revoked." : "Loading report…"}</p>}
  </main>;
}

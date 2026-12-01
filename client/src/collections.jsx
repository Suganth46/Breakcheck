import React, { useEffect, useState } from "react";
import { apiRequest } from "./api";
export function useCollection(path, token, property, refreshKey = 0) {
  const [state, setState] = useState({ loading: true, items: [], error: "" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ loading: true, items: [], error: "" });
    apiRequest(path, { token })
      .then((data) => {
        if (active)
          setState({ loading: false, items: data[property], error: "" });
      })
      .catch((error) => {
        if (active)
          setState({ loading: false, items: [], error: error.message });
      });
    return () => {
      active = false;
    };
  }, [path, token, property, revision, refreshKey]);
  return { ...state, reload: () => setRevision((value) => value + 1) };
}

export function LoadError({ error, retry }) {
  return (
    <div>
      <p className="error" role="alert">
        {error}
      </p>
      <button type="button" className="secondary" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

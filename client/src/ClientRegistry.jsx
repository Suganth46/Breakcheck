import React, { useEffect, useState } from "react";
import { apiRequest } from "./api";
import { useCollection, LoadError } from "./collections";

const usageKey = (entry) =>
  JSON.stringify([entry.method, entry.path, entry.location, entry.field]);
const emptyClient = {
  name: "",
  owner_name: "",
  owner_contact: "",
  field_usage: [],
};

export function ClientRegistry({ project, token, specRevision, role = project.role ?? "viewer" }) {
  const canEdit = role === "owner" || role === "editor";
  const path = `/projects/${project.id}/clients`;
  const clients = useCollection(path, token, "clients");
  const [catalog, setCatalog] = useState({
    loading: true,
    spec: null,
    endpoints: [],
    error: "",
  });
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState(emptyClient);
  const [endpointKey, setEndpointKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    setCatalog({ loading: true, spec: null, endpoints: [], error: "" });
    apiRequest(`${path}/usage-options`, { token })
      .then((data) => {
        if (active) setCatalog({ ...data, loading: false, error: "" });
      })
      .catch((error) => {
        if (active)
          setCatalog({
            loading: false,
            spec: null,
            endpoints: [],
            error: error.message,
          });
      });
    return () => {
      active = false;
    };
  }, [path, token, specRevision, attempt]);

  const endpoint = catalog.endpoints.find(
    (item) => JSON.stringify([item.method, item.path]) === endpointKey,
  );
  const available = new Set(
    catalog.endpoints.flatMap((item) =>
      item.fields.map((field) =>
        usageKey({ method: item.method, path: item.path, ...field }),
      ),
    ),
  );
  const selected = new Set(draft.field_usage.map(usageKey));

  function edit(client) {
    setEditing(client.id);
    setDraft({
      name: client.name,
      owner_name: client.owner_name,
      owner_contact: client.owner_contact,
      field_usage: client.field_usage.map(
        ({ method, path, location, field }) => ({
          method,
          path,
          location,
          field,
        }),
      ),
    });
    setError("");
    setNotice("");
    setEndpointKey("");
  }
  function reset() {
    setEditing(null);
    setDraft(emptyClient);
    setError("");
    setEndpointKey("");
  }
  function toggle(entry) {
    const key = usageKey(entry);
    setDraft((current) => ({
      ...current,
      field_usage: current.field_usage.some((value) => usageKey(value) === key)
        ? current.field_usage.filter((value) => usageKey(value) !== key)
        : [...current.field_usage, entry],
    }));
  }
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    if (
      ![draft.name, draft.owner_name, draft.owner_contact].every((value) =>
        value.trim(),
      )
    ) {
      setError("Enter the app name, owner name, and owner contact.");
      return;
    }
    setBusy(true);
    try {
      const { client } = await apiRequest(
        editing === null ? path : `${path}/${editing}`,
        {
          token,
          method: editing === null ? "POST" : "PUT",
          body: draft,
        },
      );
      reset();
      setNotice(`Saved ${client.name}.`);
      clients.reload();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="client-registry" aria-labelledby="clients-title">
      <div className="page-heading">
        <h2 id="clients-title">Client apps</h2>
        <p>Register the apps that call this API and the fields they use.</p>
      </div>
      <div className="dashboard-grid">
        <section className="panel" aria-label="Registered apps">
          <h3>Registered apps</h3>
          {clients.loading ? (
            <p role="status">Loading client apps…</p>
          ) : clients.error ? (
            <LoadError error={clients.error} retry={clients.reload} />
          ) : clients.items.length === 0 ? (
            <p>No client apps yet. Add an app and select its field usage.</p>
          ) : (
            <ul className="resource-list">
              {clients.items.map((client) => (
                <li key={client.id}>
                  <strong>{client.name}</strong>
                  <span>
                    {client.owner_name} · {client.owner_contact}
                  </span>
                  <p>{client.field_usage.length} registered usage entries</p>
                  {canEdit && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => edit(client)}
                      aria-label={`Edit ${client.name}`}
                    >
                      Edit
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        {canEdit && <section className="panel" aria-labelledby="client-form-title">
          <h3 id="client-form-title">
            {editing === null ? "Add a client app" : "Edit client app"}
          </h3>
          {notice && (
            <p role="status" className="notice">
              {notice}
            </p>
          )}
          <form onSubmit={save}>
            <fieldset disabled={busy}>
              {[
                ["name", "App name", 100],
                ["owner_name", "Owner name", 100],
                ["owner_contact", "Owner contact", 500],
              ].map(([name, label, maxLength]) => (
                <label key={name}>
                  {label}
                  <input
                    name={name}
                    required
                    maxLength={maxLength}
                    value={draft[name]}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        [name]: event.target.value,
                      }))
                    }
                  />
                </label>
              ))}
              <h4>Field usage</h4>
              {catalog.loading ? (
                <p role="status">Loading fields…</p>
              ) : catalog.error ? (
                <LoadError
                  error={catalog.error}
                  retry={() => setAttempt((value) => value + 1)}
                />
              ) : !catalog.spec ? (
                <p>Upload a spec above to select endpoints and fields.</p>
              ) : (
                <>
                  <p className="help">
                    Latest upload: {catalog.spec.version}. Fields are combined
                    across response statuses and media types.
                  </p>
                  {catalog.endpoints.length === 0 ? (
                    <p>This spec has no endpoints.</p>
                  ) : (
                    <>
                      <label>
                        Endpoint
                        <select
                          name="endpoint"
                          value={endpoint ? endpointKey : ""}
                          onChange={(event) =>
                            setEndpointKey(event.target.value)
                          }
                        >
                          <option value="">Choose an endpoint</option>
                          {catalog.endpoints.map((item) => {
                            const key = JSON.stringify([
                              item.method,
                              item.path,
                            ]);
                            return (
                              <option key={key} value={key}>
                                {item.method} {item.path}
                              </option>
                            );
                          })}
                        </select>
                      </label>
                      {endpoint && (
                        <div className="field-options">
                          {endpoint.fields.map((field) => {
                            const entry = {
                              method: endpoint.method,
                              path: endpoint.path,
                              ...field,
                            };
                            return (
                              <label
                                className="checkbox-label"
                                key={usageKey(entry)}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected.has(usageKey(entry))}
                                  onChange={() => toggle(entry)}
                                />
                                <span>
                                  {field.location} ·{" "}
                                  {field.field === "$"
                                    ? "Whole body / endpoint usage ($)"
                                    : field.field}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                      <p className="help">
                        Whole-body usage marks all fields as used. Recursive
                        schemas stop at a repeated object; select that object to
                        cover its descendants.
                      </p>
                    </>
                  )}
                </>
              )}
              <h4>Selected usage ({draft.field_usage.length})</h4>
              {draft.field_usage.length === 0 ? (
                <p className="help">
                  No usage selected. You can save the app and add usage later.
                </p>
              ) : (
                <ul className="selected-usage">
                  {draft.field_usage.map((entry) => (
                    <li key={usageKey(entry)}>
                      <span>
                        {entry.method} {entry.path} · {entry.location} ·{" "}
                        {entry.field}
                        {!catalog.loading &&
                          !catalog.error &&
                          !available.has(usageKey(entry)) && (
                            <small>
                              Not in the latest spec; kept until you remove it.
                            </small>
                          )}
                      </span>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => toggle(entry)}
                        aria-label={`Remove ${entry.method} ${entry.path} ${entry.location} ${entry.field}`}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <button className="primary" disabled={busy}>
                {busy
                  ? "Saving…"
                  : editing === null
                    ? "Add client app"
                    : "Save client app"}
              </button>
              {editing !== null && (
                <button
                  type="button"
                  className="secondary cancel-edit"
                  onClick={reset}
                >
                  Cancel edit
                </button>
              )}
            </fieldset>
          </form>
        </section>}
      </div>
    </section>
  );
}

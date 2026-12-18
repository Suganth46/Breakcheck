import { useToast, Skeleton } from "./Feedback";
import { RowMenu } from "./RowMenu";
import { FormField, validateField } from './FormField';
import React, { useEffect, useState } from "react";
import { apiRequest } from "./api";
import { useCollection, LoadError } from "./collections";
import { FileDrop } from "./FileDrop";
import { readHarFile } from "./harUsage";
import { pluralize } from "./pluralize";

const usageKey = (entry) =>
  JSON.stringify([entry.method, entry.path, entry.location, entry.field, entry.status, entry.mediaType]);
const choices = endpoint => [...endpoint.fields, ...(endpoint.scopedFields ?? [])];
const variant = entry => [entry.status, entry.mediaType].filter(Boolean).join(" · ");

const fieldKey = row => JSON.stringify([row.method, row.path, row.location, row.field]);

function indexFields(endpoints) {
  const fields = new Map();
  for (const endpoint of endpoints) {
    for (const field of choices(endpoint)) {
      const key = fieldKey({ method: endpoint.method, path: endpoint.path, ...field });
      if (!fields.has(key)) fields.set(key, []);
      // Generic picker rows combine all variants and cannot establish an exact match.
      if (field.status || field.mediaType) fields.get(key).push(field);
    }
  }
  return fields;
}

function isAvailable(fields, entry) {
  const variants = fields.get(fieldKey(entry));
  if (!variants) return false;
  if (!entry.status && !entry.mediaType) return true;
  return variants.some(({ status, mediaType }) => {
    if (entry.mediaType && mediaType && entry.mediaType.toLowerCase() !== mediaType.toLowerCase()) return false;
    const saved = entry.status;
    if (!saved || !status || saved === status || saved === "default" || status === "default") return true;
    return saved[0] === status[0] && (saved.endsWith("XX") || status.endsWith("XX"));
  });
}

const clientFields = [
  { name: 'name', label: 'App name', maxLength: 100, placeholder: 'Mobile App', autoComplete: 'off', hint: 'A name your team will recognize. Up to 100 characters.' },
  { name: 'owner_name', label: 'Owner name', maxLength: 100, placeholder: 'Asha', autoComplete: 'name', hint: 'The person or team responsible for this app. Up to 100 characters.' },
  { name: 'owner_contact', label: 'Owner contact', maxLength: 500, placeholder: 'owner@company.com', autoComplete: 'off', hint: 'Email address, chat handle, or contact URL. Up to 500 characters.' },
];
const emptyClient = {
  name: "",
  owner_name: "",
  owner_contact: "",
  field_usage: [],
};

export function ClientRegistry({ project, token, specRevision, role = project.role ?? "viewer" }) {
  const toast = useToast();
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
  const [fieldErrors, setFieldErrors] = useState({});
  const [notice, setNotice] = useState("");
  const [harSuggestions, setHarSuggestions] = useState([]);
  const [selectedHarSuggestions, setSelectedHarSuggestions] = useState([]);
  const [harSummary, setHarSummary] = useState("");
  const [harFileKey, setHarFileKey] = useState(0);
  const [harAlreadySelected, setHarAlreadySelected] = useState(false);

  function clearHarImport(resetFile = true) {
    setHarSuggestions([]);
    setSelectedHarSuggestions([]);
    setHarSummary("");
    if (resetFile) setHarFileKey(value => value + 1);
    setHarAlreadySelected(false);
  }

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
  const available = indexFields(catalog.endpoints);
  const selected = new Set(draft.field_usage.map(usageKey));

  function edit(client) {
    setFieldErrors({});
    setEditing(client.id);
    setDraft({
      name: client.name,
      owner_name: client.owner_name,
      owner_contact: client.owner_contact,
      field_usage: client.field_usage.map(
        ({ method, path, location, field, status, mediaType }) => ({
          method,
          path,
          location,
          field, status, mediaType,
        }),
      ),
    });
    setError("");
    setNotice("");
    setEndpointKey("");
    clearHarImport();
  }
  function reset() {
    setFieldErrors({});
    setEditing(null);
    setDraft(emptyClient);
    setError("");
    setEndpointKey("");
    clearHarImport();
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
    const errors = Object.fromEntries(clientFields.map(field => [field.name,
      validateField(draft[field.name], field.label, field.maxLength)]));
    setFieldErrors(errors);
    const first = clientFields.find(field => errors[field.name]);
    if (first) {
      event.currentTarget?.elements?.namedItem(first.name)?.focus();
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
      toast("Client app saved.");
      clients.reload();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  function importHar(file, result) {
    clearHarImport(false);
    if (!file) return;
    const existing = new Set(draft.field_usage.map(usageKey));
    const suggestions = result.suggestions.filter((entry) => !existing.has(usageKey(entry)));
    setHarSuggestions(suggestions);
    setSelectedHarSuggestions(suggestions.map(usageKey));
    setHarAlreadySelected(result.suggestions.length > 0 && suggestions.length === 0);
    setHarSummary(
      `Analyzed ${result.matchedRequests} matching ${pluralize(result.matchedRequests, "request")}. Skipped ${result.unmatchedRequests} unmatched ${pluralize(result.unmatchedRequests, "entry", "entries")}.`
      + (result.skippedBodies
        ? ` Skipped ${result.skippedBodies} unsupported or oversized request bodies.`
        : ""),
    );
  }

  function acceptHarSuggestions() {
    const selected = new Set(selectedHarSuggestions);
    const existing = new Set(draft.field_usage.map(usageKey));
    const additions = harSuggestions.filter((entry) =>
      selected.has(usageKey(entry)) && !existing.has(usageKey(entry)));
    setDraft((current) => {
      const existing = new Set(current.field_usage.map(usageKey));
      return {
        ...current,
        field_usage: [
          ...current.field_usage,
          ...additions.filter((entry) => !existing.has(usageKey(entry))),
        ],
      };
    });
    setNotice(`Added ${additions.length} request usage ${pluralize(additions.length, "suggestion")} to the draft.`);
    setHarSuggestions([]);
    setSelectedHarSuggestions([]);
    setHarSummary("");
    setHarAlreadySelected(false);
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
            <Skeleton>Loading client apps…</Skeleton>
          ) : clients.error ? (
            <LoadError error={clients.error} retry={clients.reload} />
          ) : clients.items.length === 0 ? (
            <p>No client apps yet. Add an app and select its field usage.</p>
          ) : (
            <ul className="resource-list">
              {clients.items.map((client) => (
                <li key={client.id} className="resource-row">
                  <div className="resource-info">
                    <strong>{client.name}</strong>
                    <span className="resource-meta">
                      {client.owner_name} · {client.owner_contact}
                    </span>
                    <span className="resource-meta">{client.review
                      ? `Reviewed ${client.review.revision} · ${new Date(client.review.verified_at).toLocaleDateString()}`
                      : "Usage review pending"}</span>
                    <span className="resource-meta">{client.field_usage.length} registered usage {pluralize(client.field_usage.length, "entry", "entries")}</span>
                  </div>
                  {canEdit && (
                    <RowMenu label={`Actions for client ${client.name}`}>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => edit(client)}
                        aria-label={`Edit ${client.name}`}
                      >
                        Edit
                      </button>
                    </RowMenu>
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
          <form onSubmit={save} noValidate>
            <fieldset disabled={busy}>
              {clientFields.map(field => (
                <FormField key={field.name} {...field} type="text" required
                  value={draft[field.name]} error={fieldErrors[field.name]}
                  onBlur={() => setFieldErrors(current => ({ ...current,
                    [field.name]: validateField(draft[field.name], field.label, field.maxLength) }))}
                  onChange={event => {
                    const value = event.target.value;
                    setDraft(current => ({ ...current, [field.name]: value }));
                    if (fieldErrors[field.name]) setFieldErrors(current => ({ ...current,
                      [field.name]: validateField(value, field.label, field.maxLength) }));
                  }} />
              ))}
              <label>Reviewed client version (optional)
                <input maxLength={100} value={draft.reviewed_version ?? ""} onChange={event => {
                  const { value } = event.target;
                  setDraft(current => ({ ...current, reviewed_version: value.trim() ? value : undefined }));
                }} />
              </label>
              <p className="help">Enter the version after verifying its selected fields. Saving without a version marks usage unverified.</p>
              <section className="panel har-import" aria-label="Import HAR request logs">
                <h4>Suggest request usage from HAR</h4>
                <p className="help">
                  HAR files are analyzed in this browser; only accepted field
                  paths are saved. Logs cannot show which response fields a
                  client reads, so response usage is never inferred.
                </p>
                <FileDrop key={harFileKey} inputName="har" label="HAR file"
                  accept=".har,.json,application/json"
                  disabled={busy || catalog.loading || Boolean(catalog.error) || !catalog.spec}
                  validate={(file) => readHarFile(file, catalog.endpoints)}
                  onSelected={importHar} />
                {harSummary && <p role="status">{harSummary}</p>}
                {harSuggestions.length > 0 ? (
                  <>
                    <fieldset className="field-options">
                      <legend>Review request-field suggestions</legend>
                      {harSuggestions.map((entry) => {
                        const key = usageKey(entry);
                        return (
                          <label className="checkbox-label" key={key}>
                            <input
                              type="checkbox"
                              checked={selectedHarSuggestions.includes(key)}
                              onChange={() => setSelectedHarSuggestions((current) =>
                                current.includes(key)
                                  ? current.filter((value) => value !== key)
                                  : [...current, key])}
                            />
                            <span>{entry.method} {entry.path} · request · {entry.field}</span>
                          </label>
                        );
                      })}
                    </fieldset>
                    <button
                      type="button"
                      className="secondary"
                      disabled={selectedHarSuggestions.length === 0}
                      onClick={acceptHarSuggestions}
                    >
                      Accept selected suggestions
                    </button>
                  </>
                ) : harSummary ? (
                  <p>
                    {harAlreadySelected
                      ? "All matching request fields are already in this draft."
                      : "No request fields in this HAR matched the current spec."}
                  </p>
                ) : null}
              </section>
              <h4>Field usage</h4>
              {catalog.loading ? (
                <Skeleton>Loading fields…</Skeleton>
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
                    Latest upload: {catalog.spec.version}. Choose broad usage or a specific
                    response status and media type. Broad usage covers every variant.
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
                          {choices(endpoint).map((field) => {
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
                                  {variant(field) && " · " + variant(field)}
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
                        {entry.field}{variant(entry) && " · " + variant(entry)}
                        {!catalog.loading &&
                          !catalog.error &&
                          !isAvailable(available, entry) && (
                            <small>
                              Not in the latest spec; kept until you remove it.
                            </small>
                          )}
                      </span>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => toggle(entry)}
                        aria-label={`Remove ${entry.method} ${entry.path} ${entry.location} ${entry.field}${variant(entry) ? " " + variant(entry) : ""}`}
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

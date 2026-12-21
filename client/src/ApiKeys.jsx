import { useToast, Skeleton } from "./Feedback";
import React, { useState } from "react";
import { apiRequest } from "./api";
import { useCollection, LoadError } from "./collections";

const date = (value) => (value ? new Date(value).toLocaleString() : "Never");

export function ApiKeys({ project, token }) {
  const toast = useToast();
  const path = `/projects/${project.id}/keys`;
  const keys = useCollection(path, token, "keys");
  const [label, setLabel] = useState("");
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function create(event) {
    event.preventDefault();
    if (busy || created) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const key = await apiRequest(path, {
        token,
        method: "POST",
        body: { label: label.trim() || null },
      });
      setCreated(key);
      toast("API key created.");
      setLabel("");
      keys.reload();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(key) {
    if (
      busy ||
      !window.confirm(
        `Revoke ${key.label || `key #${key.id}`}? CI jobs using it will no longer authenticate. This cannot be undone.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(path, {
        token,
        method: "DELETE",
        body: { key_id: key.id },
      });
      if (created?.id === key.id) setCreated(null);
      setNotice(`Key #${key.id} revoked.`);
      toast("API key revoked.");
      keys.reload();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    setError("");
    setNotice("");
    try {
      await navigator.clipboard.writeText(created.key);
      toast("API key copied.");
      setNotice("Key copied. Save it as the BREAKCHECK_API_KEY GitHub secret.");
    } catch {
      toast(null);
      setError(
        "Clipboard unavailable. Select and copy the key from the field.",
      );
    }
  }

  return (
    <section className="api-keys" aria-labelledby="keys-title">
      <div className="page-heading">
        <h2 id="keys-title">CI API keys</h2>
        <p>
          Create a project key for GitHub Actions. Save it as the{" "}
          <code>BREAKCHECK_API_KEY</code> repository secret.
        </p>
        <a
          href="https://github.com/Suganth46/Breakcheck/blob/main/docs/CI.md"
          target="_blank"
          rel="noreferrer"
        >
          CI setup instructions
        </a>
      </div>
      <div className="dashboard-grid">
        <section className="panel" aria-label="Project API keys">
          <h3>Project keys</h3>
          <button
            type="button"
            className="secondary"
            disabled={busy || keys.loading}
            onClick={keys.reload}
          >
            Refresh keys
          </button>
          {keys.loading ? (
            <Skeleton>Loading API keys…</Skeleton>
          ) : keys.error ? (
            <LoadError error={keys.error} retry={keys.reload} />
          ) : keys.items.length === 0 ? (
            <p>No API keys yet.</p>
          ) : (
            <ul className="resource-list">
              {keys.items.map((key) => (
                <li key={key.id}>
                  <strong>{key.label || `Key #${key.id}`}</strong>
                  <span>
                    Key #{key.id} · {key.revoked_at ? "Revoked" : "Active"}
                  </span>
                  <p className="help">
                    Created: {date(key.created_at)}
                    <br />
                    Last used: {date(key.last_used_at)}
                  </p>
                  {key.revoked_at ? (
                    <p className="help">Revoked: {date(key.revoked_at)}</p>
                  ) : (
                    <button
                      type="button"
                      className="secondary danger"
                      disabled={busy}
                      onClick={() => revoke(key)}
                      aria-label={`Revoke key ${key.id}`}
                    >
                      Revoke
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="help">
            Last used records authenticated CI requests, including requests that
            later fail validation. Refresh to see recent activity.
          </p>
        </section>
        <section className="panel" aria-labelledby="create-key-title">
          <h3 id="create-key-title">Create a key</h3>
          {created ? (
            <div className="new-api-key">
              <p>
                Copy this key now. It cannot be retrieved after you dismiss it
                or leave this page.
              </p>
              <label>
                New API key
                <input
                  type="text"
                  readOnly
                  value={created.key}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <div className="action-buttons">
                <button type="button" className="secondary" onClick={copy}>
                  Copy key
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setCreated(null);
                    setError("");
                    setNotice("");
                  }}
                >
                  I saved the key
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={create}>
              <label>
                Key label (optional)
                <input
                  name="label"
                  value={label}
                  maxLength={100}
                  disabled={busy}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="e.g. GitHub Actions"
                />
              </label>
              <button className="primary" disabled={busy}>
                {busy ? "Creating…" : "Create API key"}
              </button>
            </form>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {notice && (
            <p className="notice">
              {notice}
            </p>
          )}
          <p className="help">
            Keys only access this project’s CI check. Select a CI baseline
            above, or configure an explicit baseline ID in your workflow.
          </p>
        </section>
      </div>
    </section>
  );
}

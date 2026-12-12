import { useToast } from "./Feedback";
import React, { useEffect, useRef, useState } from "react";
import { apiRequest } from "./api";
import { RowMenu } from "./RowMenu";

export function ResourceActions({
  kind,
  value,
  path,
  field,
  token,
  onChanged,
  onDeleted,
  deleteMessage,
  children,
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const container = useRef(null);
  const wasEditing = useRef(false);

  useEffect(() => {
    if (wasEditing.current && !editing) {
      container.current?.querySelector("summary")?.focus();
    }
    wasEditing.current = editing;
  }, [editing]);

  async function rename(event) {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a name.");
      return;
    }
    if (!window.confirm(`Rename ${kind} "${value}" to "${trimmed}"?`)) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(path, {
        token,
        method: "PATCH",
        body: { [field]: trimmed },
      });
      setEditing(false);
      toast(kind === "project" ? "Project renamed." : "Version renamed.");
      onChanged();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (
      busy ||
      !window.confirm(
        `Delete ${kind} "${value}"? ${deleteMessage} This cannot be undone.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(path, { token, method: "DELETE" });
      toast(kind === "project" ? "Project deleted." : "Version deleted.");
      onDeleted();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="resource-actions" ref={container}>
      {editing ? (
        <form onSubmit={rename}>
          <label>
            New {kind} name
            <input
              name={field}
              value={name}
              required
              maxLength={100}
              disabled={busy}
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="action-buttons">
            <button className="secondary" disabled={busy}>
              Save name
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <RowMenu label={`Actions for ${kind} ${value}`}>
          {children}
          <button
            type="button"
            className="secondary"
            disabled={busy}
            aria-label={`Rename ${kind} ${value}`}
            onClick={() => {
              setName(value);
              setEditing(true);
              setError("");
            }}
          >
            Rename
          </button>
          <button
            type="button"
            className="secondary danger"
            disabled={busy}
            aria-label={`Delete ${kind} ${value}`}
            onClick={remove}
          >
            {busy ? "Deleting…" : "Delete"}
          </button>
        </RowMenu>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}

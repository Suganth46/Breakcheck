import React, { useState } from "react";
import { apiRequest } from "./api";
import { LoadError, useCollection } from "./collections";

export function ProjectMembers({ project, token, role = project.role ?? "viewer" }) {
  const path = `/projects/${project.id}/members`;
  const members = useCollection(path, token, "members");
  const [email, setEmail] = useState("");
  const [newRole, setNewRole] = useState("viewer");
  const [pendingRoles, setPendingRoles] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canManage = role === "owner";

  async function addMember(event) {
    event.preventDefault();
    if (busy) return;
    setBusy("add");
    setError("");
    setNotice("");
    try {
      const { member } = await apiRequest(path, {
        token,
        method: "POST",
        body: { email: email.trim(), role: newRole },
      });
      setEmail("");
      setNotice(`Added ${member.email} as ${member.role}.`);
      members.reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(null);
    }
  }

  async function saveRole(member) {
    const roleValue = pendingRoles[member.id] ?? member.role;
    if (busy || roleValue === member.role) return;
    setBusy(member.id);
    setError("");
    setNotice("");
    try {
      await apiRequest(`${path}/${member.id}`, {
        token,
        method: "PATCH",
        body: { role: roleValue },
      });
      setNotice(`Updated ${member.email} to ${roleValue}.`);
      setPendingRoles((current) => {
        const next = { ...current };
        delete next[member.id];
        return next;
      });
      members.reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(null);
    }
  }

  async function removeMember(member) {
    if (busy || !window.confirm(`Remove ${member.email} from this project?`)) return;
    setBusy(member.id);
    setError("");
    setNotice("");
    try {
      await apiRequest(`${path}/${member.id}`, { token, method: "DELETE" });
      setNotice(`Removed ${member.email}.`);
      members.reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="project-members panel" aria-labelledby="members-title">
      <h2 id="members-title">Project members</h2>
      {members.loading ? (
        <p role="status">Loading project members…</p>
      ) : members.error ? (
        <LoadError error={members.error} retry={members.reload} />
      ) : (
        <ul className="resource-list">
          {members.items.map((member) => (
            <li key={member.id}>
              <strong>{member.name}</strong>
              <span>{member.email} · {member.role}</span>
              {canManage && member.role !== "owner" && (
                <div className="action-buttons">
                  <label>
                    Role for {member.email}
                    <select
                      value={pendingRoles[member.id] ?? member.role}
                      disabled={busy !== null}
                      onChange={(event) =>
                        setPendingRoles((current) => ({
                          ...current,
                          [member.id]: event.target.value,
                        }))
                      }
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy !== null || (pendingRoles[member.id] ?? member.role) === member.role}
                    onClick={() => saveRole(member)}
                  >
                    {busy === member.id ? "Saving…" : "Save role"}
                  </button>
                  <button
                    type="button"
                    className="secondary danger"
                    disabled={busy !== null}
                    onClick={() => removeMember(member)}
                  >
                    Remove
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}
      {canManage ? (
        <form onSubmit={addMember}>
          <label>
            Add registered user by email
            <input
              type="email"
              name="member-email"
              value={email}
              required
              maxLength={254}
              disabled={busy !== null}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            Role
            <select
              value={newRole}
              disabled={busy !== null}
              onChange={(event) => setNewRole(event.target.value)}
            >
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
          </label>
          <button className="primary" disabled={busy !== null}>
            {busy === "add" ? "Adding…" : "Add member"}
          </button>
        </form>
      ) : (
        <p className="help">Only the project owner can manage members.</p>
      )}
    </section>
  );
}

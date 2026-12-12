import { useToast, Skeleton } from "./Feedback";
import { FormField, validateField } from './FormField';
import React, { useState } from "react";
import { apiRequest } from "./api";
import { LoadError, useCollection } from "./collections";

export function ProjectMembers({ project, token, role = project.role ?? "viewer" }) {
  const toast = useToast();
  const path = `/projects/${project.id}/members`;
  const members = useCollection(path, token, "members");
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState('');
  const [newRole, setNewRole] = useState("viewer");
  const [pendingRoles, setPendingRoles] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canManage = role === "owner";

  async function addMember(event) {
    event.preventDefault();
    if (busy) return;
    const invalid = validateField(email, 'Email address', 254, true);
    setEmailError(invalid);
    if (invalid) {
      event.currentTarget?.elements?.namedItem('member-email')?.focus();
      return;
    }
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
      setEmailError("");
      setNotice(`Added ${member.email} as ${member.role}.`);
      toast("Member added.");
      members.reload();
    } catch (requestError) {
      if (/User not found|already.*member|already.*project/i.test(requestError.message)) setEmailError(requestError.message);
      else setError(requestError.message);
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
      toast("Member role saved.");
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
      toast("Member removed.");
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
        <Skeleton>Loading project members…</Skeleton>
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
      {notice && <p className="notice">{notice}</p>}
      {canManage ? (
        <form onSubmit={addMember} noValidate>
          <FormField label="Add registered user by email" type="email" name="member-email"
            placeholder="owner@company.com" autoComplete="email" autoCapitalize="none" spellCheck={false}
            hint="Use the email address of an existing BreakCheck account. Invitations are not sent."
            value={email} required maxLength={254} disabled={busy !== null} error={emailError}
            onBlur={() => setEmailError(validateField(email, 'Email address', 254, true))}
            onChange={event => {
              setEmail(event.target.value);
              if (emailError) setEmailError(validateField(event.target.value, 'Email address', 254, true));
            }} />
          <label>
            Role
            <select
              aria-describedby="member-role-help"
              value={newRole}
              disabled={busy !== null}
              onChange={(event) => setNewRole(event.target.value)}
            >
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
          </label>
          <p className="help" id="member-role-help">Viewers can read project data. Editors can also manage specs, clients, and comparisons.</p>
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

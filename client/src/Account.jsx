import { useToast } from "./Feedback";
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';

export function Account() {
  const toast = useToast();
  const auth = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event, deleting) {
    event.preventDefault();
    setError('');
    if (deleting) {
      if (!confirmed || !window.confirm('Permanently delete your account and all projects you own, including their specs, clients, reports and API keys? This cannot be undone.')) return;
    } else if (password !== confirmation) {
      setError('New passwords must match.'); return;
    } else if ([...password].length < 8 || new TextEncoder().encode(password).length > 72) {
      setError('New password must have at least 8 characters and at most 72 UTF-8 bytes.'); return;
    }
    setBusy(true);
    try {
      await auth.request(deleting ? '/auth/account' : '/auth/password', {
        method: deleting ? 'DELETE' : 'PATCH',
        body: deleting ? { current_password: deletePassword, delete_owned_projects: true }
          : { current_password: current, new_password: password },
      });
      toast(deleting ? "Account deleted." : "Password changed.");
      auth.signOut(deleting ? 'Account deleted.' : 'Password changed. All sessions were signed out. Sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <main className="panel">
    <Link to="/">Back to projects</Link>
    <h1>Account settings</h1>
    <p>{auth.session.user.email}</p>
    {error && <p role="alert" className="error">{error}</p>}
    <section>
      <h2>Change password</h2>
      <p>Changing your password signs out all sessions.</p>
      <form onSubmit={event => submit(event, false)}>
        <label>Current password<input name="current_password" type="password" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)} /></label>
        <label>New password<input name="new_password" type="password" autoComplete="new-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label>Confirm new password<input name="confirmation" type="password" autoComplete="new-password" required value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>
        <button disabled={busy}>Change password</button>
      </form>
    </section>
    <section>
      <h2>Delete account</h2>
      <p>This permanently deletes every project you own, its specs, clients, comparison history, and API keys. Projects owned by other people remain; your memberships are removed. This cannot be undone.</p>
      <form onSubmit={event => submit(event, true)}>
        <label>Confirm current password<input name="delete_password" type="password" autoComplete="current-password" required value={deletePassword} onChange={e => setDeletePassword(e.target.value)} /></label>
        <label><input name="confirm_delete" type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Delete my account and all projects I own</label>
        <button disabled={busy || !confirmed}>Permanently delete account</button>
      </form>
    </section>
  </main>;
}

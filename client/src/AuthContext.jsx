import React, { createContext, useContext, useEffect, useState, useRef } from "react";
import { apiRequest } from "./api";
import { useServerHealth } from "./useServerHealth";

const AuthContext = createContext(null);
const storageKey = "breakcheck.session";

function expiresAt(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(part));
    return Number.isFinite(claims.exp) ? claims.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function readSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (saved?.user?.email && expiresAt(saved.token) > Date.now()) return saved;
    sessionStorage.removeItem(storageKey);
  } catch {
    /* Unavailable storage starts a new session. */
  }
  return null;
}

export function AuthProvider({ children }) {
  const server = useServerHealth();
  const [session, setSession] = useState(readSession);
  const [checking, setChecking] = useState(Boolean(session));
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [sessionWarning, setSessionWarning] = useState('');
  const [notice, setNotice] = useState('');
  const [renewing, setRenewing] = useState(false);
  const current = useRef(session);
  const lastActivity = useRef(Date.now());
  const renewal = useRef(false);
  current.current = session;

  function signOut(message = '') {
    setNotice(typeof message === 'string' ? message : '');
    current.current = null;
    setSessionWarning('');
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* Clear memory too. */
    }
    setSession(null);
    setChecking(false);
    setError("");
  }

  function signIn(value) {
    setNotice('');
    if (!value?.user?.email || expiresAt(value.token) <= Date.now())
      throw new Error("Invalid login response");
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* Memory session remains usable. */
    }
    current.current = value;
    lastActivity.current = Date.now();
    setSessionWarning('');
    setSession(value);
    setChecking(true);
    setError("");
  }

  useEffect(() => {
    if (!session || server.status !== "ready") return;
    let active = true;
    setChecking(true);
    setError("");
    apiRequest("/projects", { token: session.token })
      .then(() => {
        if (active) setChecking(false);
      })
      .catch((error) => {
        if (active) {
          setError(error.message);
          setChecking(false);
        }
      });
    return () => {
      active = false;
    };
  }, [session?.user?.email, attempt, server.status]);

  async function renew() {
    const saved = current.current;
    if (!saved || renewal.current) return;
    renewal.current = true;
    setRenewing(true);
    try {
      const value = await apiRequest('/auth/refresh', { method: 'POST', token: saved.token });
      if (current.current?.token !== saved.token) return;
      if (!value?.user?.email || expiresAt(value.token) <= Date.now()) throw new Error('Invalid renewal response');
      if (expiresAt(value.token) <= expiresAt(saved.token)) {
        setSessionWarning('This session cannot be extended further. Save your work and sign in again before it expires.');
        return;
      }
      try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* Memory remains usable. */ }
      current.current = value;
      setSession(value);
      setSessionWarning('');
    } catch {
      if (current.current?.token === saved.token) setSessionWarning('Session renewal failed. Save your work and retry before your session expires.');
    } finally {
      renewal.current = false;
      setRenewing(false);
    }
  }

  useEffect(() => {
    if (!session) return;
    const unauthorized = event => { if (event.detail === current.current?.token) signOut(); };
    const activity = () => { lastActivity.current = Date.now(); };
    window.addEventListener('breakcheck:unauthorized', unauthorized);
    for (const name of ['pointerdown', 'keydown', 'focus']) window.addEventListener(name, activity);
    const warn = () => {
      setSessionWarning('Your session expires in less than five minutes. Save your work or extend your session.');
      const claims = JSON.parse(atob(session.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      const started = claims.session_started_at ?? claims.iat;
      const canRenew = !started || started * 1000 + 7 * 86400000 - Date.now() > 300000;
      if (canRenew && Date.now() - lastActivity.current < 15 * 60000) void renew();
    };
    const warningTimer = setTimeout(warn, Math.max(0, expiresAt(session.token) - Date.now() - 300000));
    const expiryTimer = setTimeout(signOut, Math.max(0, expiresAt(session.token) - Date.now()));
    return () => {
      clearTimeout(warningTimer);
      clearTimeout(expiryTimer);
      window.removeEventListener('breakcheck:unauthorized', unauthorized);
      for (const name of ['pointerdown', 'keydown', 'focus']) window.removeEventListener(name, activity);
    };
  }, [session?.token]);

  return (
    <AuthContext.Provider
      value={{
        server,
        session,
        sessionWarning, renewing, renew, notice,
        checking,
        error,
        signIn,
        signOut,
        retry: () => setAttempt((value) => value + 1),
        request: (path, options) =>
          apiRequest(path, { ...options, token: session?.token }),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

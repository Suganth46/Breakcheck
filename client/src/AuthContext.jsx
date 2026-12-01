import React, { createContext, useContext, useEffect, useState } from "react";
import { apiRequest } from "./api";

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
  const [session, setSession] = useState(readSession);
  const [checking, setChecking] = useState(Boolean(session));
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  function signOut() {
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
    if (!value?.user?.email || expiresAt(value.token) <= Date.now())
      throw new Error("Invalid login response");
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* Memory session remains usable. */
    }
    setSession(value);
    setChecking(true);
    setError("");
  }

  useEffect(() => {
    if (!session) return;
    let active = true;
    const unauthorized = (event) => {
      if (event.detail === session.token) signOut();
    };
    window.addEventListener("breakcheck:unauthorized", unauthorized);
    const timeout = setTimeout(
      signOut,
      Math.max(0, expiresAt(session.token) - Date.now()),
    );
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
      clearTimeout(timeout);
      window.removeEventListener("breakcheck:unauthorized", unauthorized);
    };
  }, [session, attempt]);

  return (
    <AuthContext.Provider
      value={{
        session,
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

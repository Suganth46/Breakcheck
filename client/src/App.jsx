import { useToast, Skeleton, ToastProvider } from "./Feedback";
import { ThemeProvider, ThemePicker } from "./Theme";
import React, { useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { apiRequest } from "./api";
import { useAuth } from "./AuthContext";
import { Account } from "./Account";
import { Projects } from "./Projects";
import { LoadError } from "./collections";

function ServerStatus({ server }) {
  if (server.status === "unavailable") {
    return <LoadError error="The demo server is still unavailable. Please try again." retry={server.retry} />;
  }
  if (server.status === "waking") {
    return (
      <p className="server-status" role="status">
        The demo server is waking up, this can take up to a minute
      </p>
    );
  }
  return null;
}

function Brand() {
  return (
    <Link className="brand" to="/">
      <span className="brand-mark" aria-hidden="true">
        B
      </span>
      BreakCheck
    </Link>
  );
}

function AuthPage({ register = false }) {
  const toast = useToast();
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canSubmit = !busy && auth.server.status === "ready";
  if (auth.session) return <Navigate to="/" replace />;

  async function submit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setError("");
    const form = new FormData(event.currentTarget);
    const body = { email: form.get("email"), password: form.get("password") };
    if (register) body.name = form.get("name");
    if (new TextEncoder().encode(body.password).length > 72) {
      setError("Password must be at most 72 UTF-8 bytes.");
      return;
    }
    setBusy(true);
    try {
      if (register) {
        await apiRequest("/auth/register", { method: "POST", body });
        toast("Account created.");
        navigate("/login", {
          replace: true,
          state: { message: "Account created. Sign in to continue." },
        });
      } else {
        auth.signIn(await apiRequest("/auth/login", { method: "POST", body }));
        navigate("/", { replace: true });
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="intro">
        <Brand />
        <div className="intro-content">
          <h1>
            Ship API changes.
            <br />
            <span>Keep apps working.</span>
          </h1>
          <p>
            See breaking changes and the client apps they affect before you
            release.
          </p>
          <div className="example" aria-label="Example API change">
            <div className="example-heading">
              Example API change <span>GET /users</span>
            </div>
            <pre>
              <span className="removed">− "id": 42,</span>
              {"\n"} "name": "Alex"
            </pre>
            <div className="example-note">
              Response field removed <span>Breaking</span>
            </div>
          </div>
        </div>
        <p className="intro-footer">
          API compatibility, with your consumers in view.
        </p>
      </section>
      <section className="form-panel">
        <div className="auth-form">
          <ThemePicker />
          <h2>{register ? "Create your account" : "Welcome back"}</h2>
          <p>
            {register
              ? "Start checking your API changes."
              : "Sign in to your BreakCheck workspace."}
          </p>
          {(auth.notice || location.state?.message) && (
            <p className="notice" role="status">
              {auth.notice || location.state?.message}
            </p>
          )}
          <form onSubmit={submit}>
            {register && (
              <label>
                Name
                <input
                  name="name"
                  autoComplete="name"
                  maxLength={100}
                  required
                />
              </label>
            )}
            <label>
              Email address
              <input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={register ? "new-password" : "current-password"}
                minLength={register ? 8 : undefined}
                required
                aria-describedby={register ? "password-help" : undefined}
              />
            </label>
            {register && (
              <p className="help" id="password-help">
                At least 8 characters, up to 72 UTF-8 bytes.
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <ServerStatus server={auth.server} />
            <button className="primary" disabled={!canSubmit}>
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
            </button>
          </form>
          <p className="switch">
            {register ? "Already have an account? " : "New to BreakCheck? "}
            <Link to={register ? "/login" : "/register"}>
              {register ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}

function Workspace() {
  const auth = useAuth();
  const location = useLocation();
  if (!auth.session) return <Navigate to="/login" replace />;
  return (
    <div className="workspace">
      <header>
        <Brand />
        <nav className="desktop-account-nav" aria-label="Account">
          <ThemePicker />
          <Link to="/account">Account settings</Link>
          <button className="secondary" onClick={auth.signOut}>Sign out</button>
        </nav>
        <details className="mobile-account-nav" key={location.pathname}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary').focus();
            }
          }}>
          <summary className="secondary">Account</summary>
          <nav className="account-menu" aria-label="Account">
            <ThemePicker />
            <Link to="/account" onClick={event => { event.currentTarget.closest('details').open = false; }}>Account settings</Link>
            <button className="secondary" onClick={auth.signOut}>Sign out</button>
          </nav>
        </details>
      </header>
      {auth.sessionWarning && <section className="panel" role="alert">
        <p>{auth.sessionWarning}</p>
        <button disabled={auth.renewing} onClick={auth.renew}>{auth.renewing ? 'Extending…' : 'Extend session'}</button>
      </section>}
      <div className={auth.checking || auth.error ? "account-card" : undefined}>
        {auth.server.status === "waking" || auth.server.status === "unavailable" ? (
          <ServerStatus server={auth.server} />
        ) : auth.checking ? (
          <Skeleton>Checking your session…</Skeleton>
        ) : auth.error ? (
          <>
            <h1>Unable to load your account</h1>
            <p role="alert" className="error">
              {auth.error}
            </p>
            <button className="primary" onClick={auth.retry}>
              Try again
            </button>
          </>
        ) : (
          location.pathname === "/account" ? <Account /> : <Projects />
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<AuthPage key="login" />} />
          <Route path="/register" element={<AuthPage key="register" register />} />
          <Route path="/" element={<Workspace />} />
          <Route path="/account" element={<Workspace />} />
          <Route path="/projects/:projectId" element={<Workspace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ToastProvider>
    </ThemeProvider>
  );
}

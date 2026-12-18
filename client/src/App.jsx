import { Rules } from "./Rules";
import { Rollout } from "./Rollout";
import { Sandbox } from "./Sandbox";
import { SharedReport } from "./SharedReport";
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
import { createDemoProject } from "./demo";

const samples = import.meta.env?.DEMO_SAMPLES;

function ServerStatus({ server }) {
  if (server.status === "blocked") {
    return (
      <p className="server-status" role="status">
        You may be offline, or a content blocker may be preventing the health check.
      </p>
    );
  }
  if (server.status === "unavailable") {
    return <LoadError error="We couldn't confirm the demo server's status." retry={server.retry} />;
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

function AuthPage({ register = false, demo = false }) {
  const toast = useToast();
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [demoReport, setDemoReport] = useState(null);
  const [demoCreated, setDemoCreated] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [login] = useState(() => demo && {
    email: `demo-${crypto.randomUUID().slice(0, 18)}@example.test`,
    password: crypto.randomUUID(),
  });
  const canSubmit = !busy && !demoCreated;
  if (auth.session && demoReport) {
    return <Navigate to={`/projects/${demoReport.project_id}?tab=compare`} replace state={{ reportId: demoReport.id }} />;
  }
  const target = location.state?.returnTo;
  const destination = typeof target === "string" && /^\/projects\/[1-9]\d*(?:\?[^#]*)?$/.test(target)
    ? target : "/";
  if (auth.session) return <Navigate to={destination} replace />;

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
      if (demo) {
        await apiRequest("/auth/register", { method: "POST", body: { ...body, name: "Demo Developer" } });
        setDemoCreated(true);
        const session = await apiRequest("/auth/login", { method: "POST", body });
        const { comparison } = await createDemoProject(apiRequest, session.token, samples);
        setDemoReport(comparison);
        auth.signIn(session);
      } else if (register) {
        await apiRequest("/auth/register", { method: "POST", body });
        toast("Account created.");
        navigate("/login", {
          replace: true,
          state: { message: "Account created. Sign in to continue." },
        });
      } else {
        auth.signIn(await apiRequest("/auth/login", { method: "POST", body }));
        navigate(destination, { replace: true });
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
          <h2>{demo ? "Try BreakCheck" : register ? "Create your account" : "Welcome back"}</h2>
          <p>
            {demo
              ? "Save these generated details to return to your private demo. Sign in to create the account and see the sample report."
              : register ? "Start checking your API changes." : "Sign in to your BreakCheck workspace."}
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
                readOnly={demo}
                defaultValue={login?.email}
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
                readOnly={demo}
                defaultValue={login?.password}
                type={showPassword ? "text" : "password"}
                autoComplete={register || demo ? "new-password" : "current-password"}
                minLength={register ? 8 : undefined}
                required
                aria-describedby={register ? "password-help" : undefined}
              />
            </label>
            {demo && (
              <button type="button" className="secondary demo-password"
                onClick={() => setShowPassword(value => !value)}>
                {showPassword ? "Hide password" : "Show password"}
              </button>
            )}
            {register && (
              <p className="help" id="password-help">
                At least 8 characters, up to 72 UTF-8 bytes.
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
                {demoCreated && " Your account was created. Save these details to sign in or reload to try a new demo."}
              </p>
            )}
            <ServerStatus server={auth.server} />
            <button className="primary" disabled={!canSubmit}>
              {busy ? "Please wait…" : demo ? "Sign in as demo" : register ? "Create account" : "Sign in"}
            </button>
          </form>
          <p className="switch">
            {register || demo ? "Already have an account? " : "New to BreakCheck? "}
            <Link to={register || demo ? "/login" : "/register"}>
              {register || demo ? "Sign in" : "Create an account"}
            </Link>
            {!register && !demo && <> · <Link to="/try">Try without signing up</Link></>}
            {samples && !register && !demo && <> · <Link to="/demo">Try the demo</Link></>}
          </p>
        </div>
      </section>
    </main>
  );
}

function Workspace() {
  const auth = useAuth();
  const location = useLocation();
  if (!auth.session) {
    return <Navigate to="/login" replace state={{ returnTo: location.pathname + location.search }} />;
  }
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
        {auth.checking ? (
          <>
            <Skeleton>Checking your session…</Skeleton>
            <ServerStatus server={auth.server} />
          </>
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
          <Route path="/rules" element={<Rules />} />
          <Route path="/rollout" element={<Rollout />} />
          <Route path="/try" element={<Sandbox />} />
          <Route path="/shared/:id" element={<SharedReport />} />
          <Route path="/login" element={<AuthPage key="login" />} />
          {samples && <Route path="/demo" element={<AuthPage key="demo" demo />} />}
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

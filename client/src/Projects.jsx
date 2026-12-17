import { useToast, Skeleton } from "./Feedback";
import { ApiKeys } from "./ApiKeys";
import { ResourceActions } from "./ResourceActions";
import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiRequest } from "./api";
import { useAuth } from "./AuthContext";
import { useCollection, LoadError } from "./collections";
import { Comparisons } from "./Comparisons";
import { ClientRegistry } from "./ClientRegistry";
import { ProjectMembers } from "./ProjectMembers";
import { FileDrop } from "./FileDrop";
import { prepareSpecUpload, validateSpecFile } from "./specUpload";
import { pluralize } from "./pluralize";

function CreatedDate({ value }) {
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })}
    </time>
  );
}

export function Projects() {
  const toast = useToast();
  const { session } = useAuth();
  const { projectId } = useParams();
  const navigate = useNavigate();
  const projects = useCollection("/projects", session.token, "projects", projectId ?? "list");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const nameInput = useRef(null);

  async function createProject(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    if (!name.trim()) {
      setError("Enter a project name.");
      return;
    }
    setBusy(true);
    try {
      const { project } = await apiRequest("/projects", {
        token: session.token,
        method: "POST",
        body: { name: name.trim() },
      });
      setName("");
      setNotice(`Created ${project.name}.`);
      toast("Project created.");
      projects.reload();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  if (projectId) {
    const project = projects.items.find(
      (item) => String(item.id) === projectId,
    );
    return (
      <main className="dashboard">
        <Link to="/">All projects</Link>
        {projects.loading ? (
          <Skeleton>Loading project…</Skeleton>
        ) : projects.error ? (
          <LoadError error={projects.error} retry={projects.reload} />
        ) : project ? (
          <>
            <ProjectDetails
              key={project.id}
              project={project}
              token={session.token}
              role={project.role ?? "viewer"}
              actions={project.role === "owner" && (
                <ResourceActions
                  kind="project"
                  value={project.name}
                  path={`/projects/${project.id}`}
                  field="name"
                  token={session.token}
                  onChanged={projects.reload}
                  onDeleted={() => {
                    navigate("/");
                    projects.reload();
                  }}
                  deleteMessage="All versions, comparison history, clients, field usage, and API keys will be deleted."
                />
              )}
            />
          </>
        ) : (
          <>
            <h1>Project not found</h1>
            <p>
              This project is unavailable or does not belong to your account.
            </p>
          </>
        )}
      </main>
    );
  }

  return (
    <main className="dashboard">
      <div className="page-heading">
        <p className="eyebrow">Your workspace</p>
        <h1>Projects</h1>
        <p>Organize your APIs and keep their spec versions in one place.</p>
      </div>
      <div className="dashboard-grid">
        <section className="panel" aria-labelledby="projects-heading">
          <h2 id="projects-heading">Your projects</h2>
          {projects.loading ? (
            <Skeleton>Loading projects…</Skeleton>
          ) : projects.error ? (
            <LoadError error={projects.error} retry={projects.reload} />
          ) : projects.items.length === 0 ? (
            <div className="empty-state">
              <h3>No projects yet</h3>
              <p>Create your first project to start uploading API specs.</p>
              <button type="button" className="primary empty-project-action"
                onClick={() => nameInput.current?.focus()}>
                Create your first project
              </button>
            </div>
          ) : (
            <ul className="resource-list project-cards">
              {projects.items.map((project) => (
                <li key={project.id} className="resource-row">
                  <div className="resource-info">
                    <Link to={`/projects/${project.id}`}>{project.name}</Link>
                    <span className="resource-meta">
                      Created <CreatedDate value={project.created_at} />
                    </span>
                  </div>
                  {project.role === "owner" && (
                    <ResourceActions
                      kind="project"
                      value={project.name}
                      path={`/projects/${project.id}`}
                      field="name"
                      token={session.token}
                      onChanged={projects.reload}
                      onDeleted={projects.reload}
                      deleteMessage="All versions, comparison history, clients, field usage, and API keys will be deleted."
                    />
                  )}
                  <div className="project-overview">
                    <p className="project-counts">
                      <span>{project.version_count ?? 0} {pluralize(project.version_count ?? 0, "version")}</span>
                      <span>{project.client_count ?? 0} client {pluralize(project.client_count ?? 0, "app")}</span>
                    </p>
                    {project.baseline_spec_id == null && (
                      <span className="missing-baseline-badge">No CI baseline set</span>
                    )}
                    {project.latest_comparison ? (
                      <div className="project-latest-result">
                        <p className="resource-meta">
                          Latest comparison · <CreatedDate value={project.latest_comparison.created_at} />
                        </p>
                        <p className={project.latest_comparison.breaking > 0
                          ? "project-result needs-attention" : "project-result"}>
                          <span>{project.latest_comparison.breaking ?? "Unknown"} breaking {pluralize(project.latest_comparison.breaking, "change")}</span>
                          {project.latest_comparison.warning > 0 && (
                            <span className="warning-count">
                              {project.latest_comparison.warning} {pluralize(project.latest_comparison.warning, "warning")}
                            </span>
                          )}
                          <span>{project.latest_comparison.affected_clients == null
                            ? "App impact unavailable"
                            : `${project.latest_comparison.affected_clients} ${pluralize(project.latest_comparison.affected_clients, "app")} affected`}</span>
                        </p>
                      </div>
                    ) : (
                      <p className="resource-meta project-latest-result">No comparisons yet</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel" aria-labelledby="create-heading">
          <h2 id="create-heading">Create a project</h2>
          <form onSubmit={createProject}>
            <label>
              Project name
              <input
                ref={nameInput}
                name="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={100}
                required
                disabled={busy}
                placeholder="e.g. Payments API"
              />
            </label>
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
            <button className="primary" disabled={busy}>
              {busy ? "Creating…" : "Create project"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}

export function ProjectDetails({ project, token, role, actions }) {
  const { state } = useLocation();
  const [revision, setRevision] = useState(0);
  const [params, setParams] = useSearchParams();
  const tabs = [
    ["versions", "Versions"],
    ["compare", "Compare"],
    ["clients", "Clients"],
    ...(role === "owner" ? [["team", "Team"], ["ci", "CI"]] : []),
  ];
  const requested = params.get("tab");
  const selected = tabs.some(([id]) => id === requested) ? requested : "versions";
  const [visited, setVisited] = useState(() => new Set([selected]));
  useEffect(() => {
    // Mount on first visit, then keep drafts alive while their panel is hidden.
    setVisited((current) =>
      current.has(selected) ? current : new Set([...current, selected]),
    );
    if (requested && requested !== selected) {
      const next = new URLSearchParams(params);
      next.set("tab", selected);
      setParams(next, { replace: true });
    }
  }, [selected, requested, params, setParams]);

  function tabUrl(id) {
    const next = new URLSearchParams(params);
    next.set("tab", id);
    return `?${next}`;
  }

  function keyDown(event, index) {
    const positions = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    if (Object.hasOwn(positions, event.key)) {
      event.preventDefault();
      const labels = event.currentTarget.parentElement.querySelectorAll('[role="tab"]');
      labels[positions[event.key]].focus();
    } else if (event.key === " ") {
      event.preventDefault();
      event.currentTarget.click();
    }
  }

  const panels = {
    versions: (
      <SpecVersions
        project={project}
        token={token}
        role={role}
        onUploaded={() => setRevision((value) => value + 1)}
      />
    ),
    compare: (
      <Comparisons
        key={revision}
        initialReportId={Number(params.get("report")) || state?.reportId}
        project={project}
        token={token}
        role={role}
        specRevision={revision}
      />
    ),
    clients: <ClientRegistry project={project} token={token} role={role} specRevision={revision} />,
    team: <ProjectMembers project={project} token={token} role={role} />,
    ci: <ApiKeys project={project} token={token} />,
  };
  return (
    <>
      <div className="page-heading">
        <div className="project-title-row">
          <div className="project-title">
            <p className="eyebrow">API project</p>
            <h1>{project.name}</h1>
          </div>
          {actions}
        </div>
      </div>
      <div className="project-tabs" role="tablist" aria-label="Project sections">
        {tabs.map(([id, label], index) => (
          <Link
            key={id}
            to={tabUrl(id)}
            role="tab"
            id={`project-${project.id}-tab-${id}`}
            aria-controls={`project-${project.id}-panel-${id}`}
            aria-selected={selected === id}
            tabIndex={selected === id ? 0 : -1}
            onKeyDown={(event) => keyDown(event, index)}
          >
            {label}
          </Link>
        ))}
      </div>
      {tabs.map(([id]) => (
        <section
          key={id}
          role="tabpanel"
          className="project-tab-panel"
          id={`project-${project.id}-panel-${id}`}
          aria-labelledby={`project-${project.id}-tab-${id}`}
          hidden={selected !== id}
          tabIndex={0}
        >
          {(visited.has(id) || selected === id) && panels[id]}
        </section>
      ))}
    </>
  );
}

export function SpecVersions({ project, token, onUploaded, role = project.role ?? "viewer" }) {
  const toast = useToast();
  const canEdit = role === "owner" || role === "editor";
  const path = `/projects/${project.id}/specs`;
  const specs = useCollection(path, token, "specs");
  const [source, setSource] = useState(project.spec_url ?? "");
  const [version, setVersion] = useState("");
  const [file, setFile] = useState(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [baselineId, setBaselineId] = useState(
    project.baseline_spec_id ?? null,
  );
  const [savingBaseline, setSavingBaseline] = useState(null);
  const [baselineError, setBaselineError] = useState("");
  const [baselineNotice, setBaselineNotice] = useState("");

  async function markBaseline(specId) {
    if (savingBaseline !== null) return;
    setSavingBaseline(specId);
    setBaselineError("");
    setBaselineNotice("");
    try {
      const { project: updated } = await apiRequest(
        `/projects/${project.id}/baseline`,
        {
          token,
          method: "PUT",
          body: { spec_id: specId },
        },
      );
      setBaselineId(updated.baseline_spec_id);
      toast("CI baseline updated.");
      setBaselineNotice("CI baseline updated. New uploads will not change it.");
    } catch (error) {
      setBaselineError(error.message);
    } finally {
      setSavingBaseline(null);
    }
  }

  async function upload(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const remote = source.trim() && !file;
      const body = remote ? { version, url: source.trim() } : await prepareSpecUpload(version, file);
      const { spec } = await apiRequest(remote ? path + "/import" : path, { token, method: "POST", body });
      setNotice(`Version ${spec.version} uploaded.`);
      toast("Spec uploaded.");
      setVersion("");
      setFile(null);
      setFileKey((value) => value + 1);
      specs.reload();
      onUploaded?.();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="help tab-intro">Upload an OpenAPI JSON or YAML file for each version of your API.</p>
      <div className="dashboard-grid">
        <section className="panel" aria-labelledby="versions-heading">
          <h2 id="versions-heading">Spec versions</h2>
          <p className="help">
            {baselineId === null
              ? "No CI baseline selected. Choose a version below before running CI without an explicit from ID."
              : `CI baseline: ${specs.items.find((spec) => spec.id === baselineId)?.version ?? `Spec #${baselineId}`}. New uploads do not change it.`}
          </p>
          {baselineError && (
            <p role="alert" className="error">
              {baselineError}
            </p>
          )}
          {baselineNotice && (
            <p className="notice">
              {baselineNotice}
            </p>
          )}
          {specs.loading ? (
            <Skeleton>Loading versions…</Skeleton>
          ) : specs.error ? (
            <LoadError error={specs.error} retry={specs.reload} />
          ) : specs.items.length === 0 ? (
            <div className="empty-state">
              <h3>No versions uploaded</h3>
              <p>Upload your first spec to build this API’s version history.</p>
            </div>
          ) : (
            <ul className="resource-list">
              {specs.items.map((spec) => (
                <li key={spec.id} className="resource-row">
                  <div className="resource-info">
                    <div className="resource-title">
                      <strong>{spec.version}</strong>
                      {baselineId === spec.id && <span className="baseline-badge">Baseline</span>}
                    </div>
                    <span className="resource-meta">
                      Uploaded <CreatedDate value={spec.created_at} />
                    </span>
                  </div>
                  {canEdit && (
                    <ResourceActions
                      kind="version"
                      value={spec.version}
                      path={`${path}/${spec.id}`}
                      field="version"
                      token={token}
                      onChanged={() => {
                        specs.reload();
                        onUploaded?.();
                      }}
                      onDeleted={() => {
                        if (baselineId === spec.id) setBaselineId(null);
                        specs.reload();
                        onUploaded?.();
                      }}
                      deleteMessage="Saved comparison reports and their version names will be kept. If it is the CI baseline, the baseline will be cleared. Client usage remains registered."
                    >
                      <button
                        type="button"
                        className="secondary"
                        disabled={savingBaseline !== null || baselineId === spec.id}
                        aria-label={
                          baselineId === spec.id
                            ? `Current CI baseline ${spec.version}`
                            : `Use ${spec.version} as CI baseline`
                        }
                        onClick={() => markBaseline(spec.id)}
                      >
                        {savingBaseline === spec.id
                          ? "Saving…"
                          : baselineId === spec.id
                            ? "Current CI baseline"
                            : "Use as CI baseline"}
                      </button>
                    </ResourceActions>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        {canEdit && <section className="panel" aria-labelledby="upload-heading">
          <h2 id="upload-heading">Upload a spec</h2>
          <form onSubmit={upload}>
            <label>
              Version
              <input
                name="version"
                value={version}
                onChange={(event) => setVersion(event.target.value)}
                maxLength={100}
                required
                disabled={busy}
                placeholder="e.g. 1.0.0"
              />
            </label>
            <label>Public spec URL (optional)
              <input type="url" value={source} disabled={busy || !!file}
                onChange={e => setSource(e.target.value)} placeholder="https://example.org/openapi.json" />
            </label>
            <p className="help">Successful imports remember the URL for this project. Never enter secrets. A selected file takes priority.</p>
            <FileDrop key={fileKey} inputName="spec" label="OpenAPI JSON or YAML file"
              accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
              disabled={busy} validate={validateSpecFile}
              onSelected={(selected) => { setFile(selected); setError(""); setNotice(""); }} />
            <p className="help" id="upload-help">
              Maximum request size: 2 MB, including the version.
            </p>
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
            <button className="primary" disabled={busy || (!file && !source.trim())}>
              {busy ? "Uploading…" : source.trim() && !file ? "Import spec" : "Upload spec"}
            </button>
          </form>
        </section>}
      </div>
    </>
  );
}

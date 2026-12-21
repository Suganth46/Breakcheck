# BreakCheck

[![CI status on main](https://github.com/Suganth46/Breakcheck/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Suganth46/Breakcheck/actions/workflows/ci.yml) [![ISC license](docs/badges/license.svg)](LICENSE) [![Live demo](docs/badges/demo.svg)](https://breakcheck.netlify.app/try)

**See which apps an OpenAPI change could break before you merge.**
When `id` becomes `userId`, BreakCheck flags Mobile App and shows its owner, Alex Chen.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/spec-impact.png">
  <source media="(max-width: 640px)" srcset="docs/screenshots/spec-comparison-mobile.gif">
  <img alt="Upload two Users API specs and compare them. Removing id breaks Mobile App, owned by Alex Chen. Adding userId is safe." src="docs/screenshots/spec-comparison.gif">
</picture>

[Quick start](#quick-start) · [GitHub Action](#github-action) · [Architecture](#architecture) · [Walkthrough](docs/DEMO.md) · [Deployment](docs/DEPLOY.md) · [Full report](docs/screenshots/rename-impact.png)

## GitHub Action

Check a Swagger 2.0 or OpenAPI 3.0/3.1 spec on each pull request.
The [BreakCheck Action](https://github.com/marketplace/actions/breakcheck-openapi-compatibility) runs
on the GitHub Actions Node.js 24 runtime with bundled dependencies.
No npm install, BreakCheck account or API key is needed.

After checkout, add this step.

```yaml
- uses: Suganth46/Breakcheck@v2.0.0
  with:
    baseline: api/released.yaml
    spec: api/openapi.yaml
```

For connected mode supply `api-url` and `api-key` from trusted settings and
secrets. The Action posts the current spec to that HTTPS API. Omit
`baseline` for the pinned project version or provide a saved spec ID.

### Compare with the pull request base

Save this as `.github/workflows/openapi.yml` and change both paths to match
your file. Fetch the history so Git can read the base commit.

```yaml
name: OpenAPI compatibility
on: pull_request
permissions:
  contents: read

jobs:
  compare:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: '22'
      - uses: Suganth46/Breakcheck@v2.0.0
        id: check
        with:
          baseline: git:${{ github.event.pull_request.base.sha }}:api/openapi.yaml
          spec: api/openapi.yaml
```

### Compare with a file or an artifact

For a **checked-in file**, replace the last step with this one. Both files
come from the checkout. Use the Git example above to keep a pull request
from changing its own baseline.

```yaml
- uses: Suganth46/Breakcheck@v2.0.0
  id: check
  with:
    baseline: api/released.yaml
    spec: api/openapi.yaml
```

For a **workflow artifact**, [upload a spec on the default branch](docs/CI.md#upload-a-spec-on-push-to-main).
Keep `contents: read` and add `actions: read` under `permissions`. Replace the last step with

```yaml
- uses: Suganth46/Breakcheck@v2.0.0
  id: check
  with:
    baseline: artifact:openapi
    spec: api/openapi.yaml
    github-token: ${{ github.token }}
```

### Inputs

The examples pinned to v2.0.0 use the released spec-only check. To use
offline client evidence and the review policy, pin a reviewed commit that
includes these changes. See [the usage guide](docs/USAGE.md).

| Name | Use |
| --- | --- |
| `spec` | Required. Current JSON or YAML file in the workspace. Each spec can be up to 2 MB. |
| `baseline` | Required in standalone mode. File path, `git:ref:path`, `artifact:name`, `release:asset` or `url:https://…`. |
| `usage` | Optional client usage file from the repository. PRs enforce the trusted base version. |
| `replay` | Optional [consumer test results](docs/REPLAY.md) for standalone checks with `usage`. Advisory only. |
| `fail-on` | `breaking` (default), `warning`, `affected`, `review` or `never`. The two impact policies require client usage or a connected project. |
| `api-url` and `api-key` | Optional connected mode. Configure both together and omit `usage`. |
| `on-missing-baseline` | `fail` (default) or `notice` to skip a missing baseline on a first run. |
| `run-id` | Optional artifact run ID. Defaults to the latest matching successful non-PR run on the default branch. |
| `github-token` | Pass `${{ github.token }}` for artifacts (`actions: read`) or private release assets (`contents: read`). |

Checkout needs `contents: read`. Local files, Git history and public URLs
need no token for the comparison. No write permissions are required.
See [baseline sources](docs/CI.md#baseline-sources) and [data handling](SECURITY.md#github-action-data-handling).

### Outputs

Read the results with expressions such as `${{ steps.check.outputs.warning-count }}`.
Use `if: always()` on a reporting step that should also run after a policy failure.

| Name | Value |
| --- | --- |
| `exit-code` | `0` for pass or skip, `1` for a policy failure, `2` for an input or check error. |
| `breaking-count`, `warning-count`, `safe-count` | Number of changes in each severity. Empty for skips and errors. |
| `report-path` | Runner-local JSON file with changes and counts, or a skip notice. Empty on error. |

The job summary and annotations highlight changes. The [dashboard](#quick-start)
can also match changes to registered client apps.

## Live demo

[Try without signing up](https://breakcheck.netlify.app/try). Select **Load sample**
to see why Mobile loses `id` while Admin still reads `name`. Choose **Serve both
fields** to compare the transition. **Run client tests** replays the fictional readers
against the responses in your browser. [Preview a migration](https://breakcheck.netlify.app/rollout)
to model retiring Mobile 1 without changing real registrations.

<picture>
  <source media="(max-width: 640px)" srcset="docs/screenshots/sandbox-390.png">
  <img src="docs/screenshots/sandbox-1280.png" alt="Mobile loses id in a direct replacement. Admin still receives name. Serve both fields to try a staged rollout.">
</picture>

**[Try the live demo](https://breakcheck.netlify.app/demo)**. Save your generated
login privately and choose **Sign in as demo**. Your copy opens the saved
**1.0.0 to 2.0.0** report. Look for **Mobile App** and its owner **Alex Chen**.
The free API can take a minute to wake up. Use sample data only. The demo
database expires and may be reset.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/impact-map-dark.png">
  <img alt="BreakCheck dashboard showing that removing id from GET /users/{id} affects Mobile App, owned by Alex Chen" src="docs/screenshots/impact-map.png">
</picture>

## Quick start

With Git and Docker Compose installed, start the local development stack.

```sh
git clone https://github.com/Suganth46/Breakcheck.git
cd Breakcheck
docker compose -f docker-compose.dev.yml up --build
```

Open <http://127.0.0.1:8080> and create an account, or [load the sample project](docs/DEVELOPMENT.md#4-prepare-the-demo)
to reproduce the report above. Use the [production Compose instructions](docs/DOCKER.md#run-with-docker-compose)
for deployment. The development stack uses public defaults.

### Compare two files without a server

From a checkout with Node.js 22.12 or newer, install just the CLI and run
the sample rename. No API key, project or database is needed.

```sh
npm ci --workspace @breakcheck/cli --ignore-scripts
npx --offline breakcheck compare samples/users-v1.json samples/users-v2.json --fail-on breaking
```

The example exits with **1**. Removing `id` from the response is breaking and
adding `userId` is safe. Comparing v1 with itself exits with **0**.
The CLI accepts Swagger 2.0 and OpenAPI 3.0.x and 3.1.x in JSON or YAML, up to 2 MB per file.
It uses the same comparison rules as the dashboard. For offline impact,
supply a [reviewed client file](docs/USAGE.md) with `--usage samples/usage.yaml`.
The hosted check uses a project's registered clients.

The baseline can also come from [Git, a workflow artifact, a release asset
or a public HTTPS URL](docs/CI.md#baseline-sources). Missing baselines fail by
default. Use `--on-missing-baseline notice` to allow a first run to skip.

Use `--format github` for a capped job summary and file annotations.
For a full report, use `--format markdown` (default) or `--format json`. JSON contains
`changes` and `summary`. Both formats print the full report to stdout even
when the policy fails. The standalone policy defaults to `breaking`.
Use `--fail-on warning` to block warnings as well as breaking changes.
Use `--fail-on never` to report all changes without blocking the job.
Input errors still fail.

| Exit code | Meaning |
| --- | --- |
| 0 | Policy passed, report-only mode or an explicitly allowed skip |
| 1 | A change met the selected failure threshold |
| 2 | Invalid command, unavailable baseline, unreadable file or invalid input. See stderr. |

[Run the same comparison in GitHub Actions](docs/CI.md#compare-two-files).

### Try a warning-only change

The export example adds `202 Accepted` alongside `200 OK`. A client that
expects the export to be ready immediately may need to handle queued work.
BreakCheck flags the additional success status as a warning. Both commands
report one warning, zero breaking changes and zero safe changes.

```sh
# Exit 0 with the default breaking threshold
npx --offline breakcheck compare samples/status-v1.yaml samples/status-v2.yaml
# Exit 1 with the warning threshold
npx --offline breakcheck compare samples/status-v1.yaml samples/status-v2.yaml --fail-on warning
```

The dashboard's **Warning** filter shows the changes and matching apps.
Older reports show zero warnings and keep their saved matches. Run a new
comparison to apply the current rules.

### Compare enum values

BreakCheck checks allowed values in request and response bodies, parameters
and headers. A client may still send a removed input or have a switch that
only handles known output values.

| Enum change | Request | Response |
| --- | --- | --- |
| Remove a value | Breaking | Safe |
| Add a value | Safe | Warning |

```sh
npx --offline breakcheck compare samples/enum-v1.yaml samples/enum-v2.yaml
```

The orders example replaces `pending` with `scheduled` on both sides of
`POST /orders`. Expect one breaking change, one warning and two safe changes.
The default check exits with code 1 because clients can still send `pending`.

### What fails on a pull request?

This local replay shows the result of running the CI checker on the
[sample rename](docs/DEMO.md). Mobile App still reads `id`, so the check exits
with code 1. [Configure GitHub Actions](docs/CI.md) and require **API compatibility**
to block merging when this happens.

![Pull request replay showing id renamed to userId, Mobile App affected, and the API compatibility check failing with exit code 1](docs/screenshots/pr-check.gif)

[Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Report a vulnerability](SECURITY.md) · [ISC license](LICENSE)

## Features

[Compatibility rules and examples](https://breakcheck.netlify.app/rules)

- JWT sign-in, owner-scoped projects, and OpenAPI 3.0.x/3.1.x JSON and YAML uploads (2 MB request limit).
- Breaking-change detection: removed endpoints or response fields, changed field
  types, new required inputs, and optional inputs made required.
- Local `$ref` resolution, including recursive schemas, and nested field paths.
- Client registry with owner details, field choices from the latest upload, and
  reviewed request-usage suggestions from HAR logs.
- Comparison history with saved impact snapshots and breaking, warning and safe filters.
- Project sharing with owner, editor, and viewer roles.
- Optional HTTPS webhook notifications for affected owners after each comparison.
- Explicit project CI baselines that stay pinned when new specs are uploaded.
- Revocable project API keys stored only as hashes.
- CI checks that never save a spec version. Saving a report for a PR link is opt-in.
- GitHub Actions summaries listing affected apps and owners. By default,
  any breaking change fails CI. See [CI policies](docs/CI.md#policy-and-exit-codes)
  to block warnings or use registered app impact.

A rename is a removal plus an addition. In the included demo, `id` becomes
`userId`: removing `id` is breaking, adding `userId` is safe, and the Mobile App
that reads `id` is affected.

## Import a published spec

In Versions, supply a new version and a public HTTP or HTTPS URL. The API
fetches on demand, validates every redirect and remembers the successful
URL for the project. Prefer HTTPS and never include secrets. Existing
databases need migrations 095 and 097 unless startup schema setup is enabled.

## Architecture

![The React client and hosted CI check call the Express API, which reads PostgreSQL and can send owner webhooks. The standalone Action and CLI run the comparison locally.](docs/architecture.svg)

The dashboard saves comparisons. When a breaking change affects a registered
app, the API can send a [signed webhook](docs/WEBHOOKS.md#owner-notification-webhook) after
saving the report. The [hosted CI check](docs/CI.md) reads the project's baseline
and client usage without saving the proposed spec or triggering webhooks.

The [standalone Action](#github-action) and CLI use the same comparison
engine on the runner. They report changes without querying the client registry.

The backend uses Node.js ES modules and parameterized SQL with `pg`, without an
ORM. Passwords use bcrypt; JWTs expire after one hour. API keys contain 256 random
bits and are stored as SHA-256 hashes. The frontend keeps its JWT in tab-scoped
sessionStorage and clears it on sign-out, expiry, or an authenticated 401.

```text
client/                  React dashboard and component tests
packages/cli/            Standalone file comparison command
packages/input/          Shared JSON and YAML validation
packages/engine/         OpenAPI parsing, comparison and client impact reports
server/src/config/       PostgreSQL and auth configuration
server/src/middleware/   Authentication, ownership and error handling
server/src/routes/       HTTP routes
server/src/controllers/  Input validation and responses
server/src/services/     SQL services and API workflows
server/scripts/          Database setup and demo seeding
server/schema.sql        Complete schema for a fresh database
server/migrations/       Incremental changes for existing databases
samples/                 Before/after specs and usage files
examples/                Replay and consumer-test example scripts
scripts/                 CI checker plus action/, demo/, release/, repository/ and checks/
deploy/                  Helm chart and Prometheus/Grafana configuration
docs/                    Guides, screenshots and the architecture diagram
action.yml, dist/        GitHub Action definition and its bundle
.github/workflows/       GitHub Actions compatibility check
```

The server, CLI, input parser and [comparison engine](packages/engine/README.md)
share the root npm workspace lockfile. The dashboard installs separately in `client`.

## Documentation

| Guide | What it covers |
| --- | --- |
| [Walkthrough](docs/DEMO.md) | The rename demo from upload to impact report |
| [Deploy on Render and Netlify](docs/DEPLOY.md) | Hosted demo, smoke test, database replacement and release |
| [GitHub Actions and required checks](docs/CI.md) | Baselines, policies, job summaries and merge protection |
| [API keys and the CI endpoint](server/API_KEYS.md) | Creating and revoking keys, calling the hosted check |
| [Client usage and consumer tests](docs/USAGE.md) · [Replay](docs/REPLAY.md) | Registering what each app reads, and replaying its tests |
| [Development](docs/DEVELOPMENT.md) | Run locally, tests, browser smoke test, production build |
| [Docker Compose](docs/DOCKER.md) | Run the stack in containers |
| [PostgreSQL setup and upgrades](docs/DATABASE.md) | Fresh database, migrations and upgrade notes |
| [Owner webhooks](docs/WEBHOOKS.md) | Payload, retries and signature verification |
| [Report links and project sharing](docs/SHARING.md) | Read-only links, roles and members |
| [Limits and configuration](docs/LIMITATIONS.md) | Rate limits, CORS, history and sessions |
| [Operations](docs/OPERATIONS.md) | Monitoring, Kubernetes and release images |
| [Dashboard](client/README.md) · [Comparison engine](packages/engine/README.md) | Component documentation |

The compatibility job skips until `BREAKCHECK_URL` is configured. For this
repository, [use the live API and v1 sample](docs/DEPLOY.md#connect-github-actions).
Once enabled, the workflow needs a deployed HTTPS origin, an uploaded baseline, client usage,
and a project key in GitHub Secrets. Committing it alone does **not** enable
merge protection. The required status check must be configured in GitHub.

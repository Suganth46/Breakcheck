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

For a **workflow artifact**, [upload a spec on the default branch](CI.md#upload-a-spec-on-push-to-main).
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
See [baseline sources](CI.md#baseline-sources) and [data handling](SECURITY.md#github-action-data-handling).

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

## Upgrading an existing database

Enable `BREAKCHECK_INIT_SCHEMA=true` for additive upgrades or apply
[131_client_review.sql](server/migrations/131_client_review.sql) and
[139_response_variants.sql](server/migrations/139_response_variants.sql) to a v2.0.0
database before deploying this API. Existing registrations start unverified.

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

Open <http://127.0.0.1:8080> and create an account, or [load the sample project](#4-prepare-the-demo)
to reproduce the report above. Use the [production Compose instructions](#run-with-docker-compose)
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
or a public HTTPS URL](CI.md#baseline-sources). Missing baselines fail by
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

[Run the same comparison in GitHub Actions](CI.md#compare-two-files).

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
with code 1. [Configure GitHub Actions](CI.md) and require **API compatibility**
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
  any breaking change fails CI. See [CI policies](CI.md#policy-and-exit-codes)
  to block warnings or use registered app impact.

A rename is a removal plus an addition. In the included demo, `id` becomes
`userId`: removing `id` is breaking, adding `userId` is safe, and the Mobile App
that reads `id` is affected.

## Owner notification webhook

For the default JSON format, set `BREAKCHECK_OWNER_WEBHOOK_URL` to an HTTPS endpoint and set
`BREAKCHECK_WEBHOOK_SECRET` to a random secret of at least 32 bytes (generate with
`openssl rand -hex 32`). Configure the same secret at the receiver. Docker Compose
passes both variables from its environment. A URL without a valid secret sends
nothing and returns `notifications.status: failed` with `invalid_configuration`.

Comparisons respond immediately after saving with `notifications.status: queued`
when an event is eligible. Network delivery starts after the response finishes.
The event's `owners` array groups affected clients and breaking changes by owner
contact. A 2xx response acknowledges receipt, not downstream notification delivery.
Missing configuration returns `not_configured`; no affected owners returns
`not_needed`.

Each attempt has a five-second timeout. Failures (including non-2xx responses)
are retried after one second and then five seconds, for at most three attempts.
Redirects are rejected. Structured `breakcheck.webhook.delivery` server logs record
comparison ID, attempt number, `retrying`/`sent`/`failed`, and a sanitized reason.
They never include secrets, owner contacts, endpoint URLs, or response bodies.
The UI reports queued delivery; final results are available in server logs.

Delivery runs in memory, not a durable outbox. Restarts can lose pending events;
there is no automatic recovery or manual replay endpoint. Retain server logs to
keep delivery records. No database migration is required for webhook delivery.

For Slack, set `BREAKCHECK_WEBHOOK_FORMAT=slack`, use the incoming webhook URL
as `BREAKCHECK_OWNER_WEBHOOK_URL` and set `BREAKCHECK_DASHBOARD_URL` to your HTTPS
dashboard origin. Slack authenticates with the private URL. It gets counts,
up to five changes and an authenticated report link. Retries may duplicate
messages. The default `json` format retains signed owner details and retries.

### Verify webhook signatures

Headers are `X-BreakCheck-Timestamp` (Unix seconds) and
`X-BreakCheck-Signature` (`sha256=` followed by a lowercase hex digest).
The HMAC-SHA256 input is the timestamp, a literal `.`, then the **exact raw JSON
body bytes**, using the configured secret as a UTF-8 string. Do not parse and
reserialize JSON before verifying. Reject timestamps more than five minutes from
your server clock and compare signatures in constant time. For Node.js:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyWebhook(rawBody, timestamp, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || typeof secret !== 'string' || !secret
      || !/^[0-9]{1,12}$/.test(timestamp ?? '')
      || !/^sha256=[a-f0-9]{64}$/.test(signature ?? '')) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac('sha256', secret)
    .update(timestamp).update('.').update(rawBody).digest();
  const received = Buffer.from(signature.slice(7), 'hex');
  return timingSafeEqual(expected, received);
}
```

For Express, capture the body with `express.raw({ type: 'application/json',
limit: '2mb' })` on the receiver route **before** any JSON parser, verify it, then
parse the authenticated JSON. Persist the authenticated `comparison_id` (scoped
to the sending BreakCheck deployment) for deduplication before delivering owner
notifications. `Idempotency-Key` is stable (`breakcheck-comparison-<id>`) across
retries, but derive identity from the signed body rather than trusting that
unsigned header. Retry timestamps/signatures change; the JSON body stays the
same. Timestamp checks limit replay age, while persisted deduplication prevents
replays within the accepted window. Keep clocks synchronized and the secret
private; anyone with it can produce valid events.

## Report links

Owners can open a comparison and select **Share report** to issue or revoke a
read-only link. Anyone with the link sees that saved result and owner contacts.
A new link invalidates the old one. The token stays in the URL fragment until
the page submits it in a POST body. Existing databases need `097_share.sql`.

## Project sharing

The project creator is its owner. An owner can add existing BreakCheck accounts
by email as editors or viewers, change their roles, and remove their access.
No invitation email is sent. Owners can manage members, API keys, the project
name, and project deletion. Editors can upload/manage specs, register clients,
compare versions, and change the CI baseline, but cannot manage members, API
keys, or project deletion/name. Viewers can read project data but cannot change
it. These role checks are enforced by the API as well as the dashboard.

Existing databases must apply `server/migrations/038_add_project_members.sql`
before running the updated API; fresh databases receive the same table from
`server/schema.sql`.

## Architecture

![The React client and hosted CI check call the Express API, which reads PostgreSQL and can send owner webhooks. The standalone Action and CLI run the comparison locally.](docs/architecture.svg)

The dashboard saves comparisons. When a breaking change affects a registered
app, the API can send a [signed webhook](#owner-notification-webhook) after
saving the report. The [hosted CI check](CI.md) reads the project's baseline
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
samples/                 Before/after OpenAPI rename demo
scripts/                 Demo setup, CI checker and tests
.github/workflows/       GitHub Actions compatibility check
```

The server, CLI, input parser and [comparison engine](packages/engine/README.md)
share the root npm workspace lockfile. The dashboard installs separately in `client`.

## Run with Docker Compose

The production Compose file `docker-compose.yml` requires independently generated
JWT and database secrets. From the repository root:

```sh
export JWT_SECRET=$(openssl rand -hex 32)
export POSTGRES_PASSWORD=$(openssl rand -hex 32)
docker compose up --build
```

In PowerShell, generate both values before running Compose:

```powershell
$env:JWT_SECRET = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
$env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
docker compose up --build
```

Alternatively, copy the root `.env.example` to `.env` and fill both values with
independently generated secrets. The root `.env` is ignored by Git; `server/.env`
is for running Node directly and is not Compose's configuration source. Preserve
these deployment secrets across restarts. Missing or empty values cause Compose
to fail before starting containers. In production the server also rejects the old
public JWT default, even if it is supplied explicitly. Length checks cannot prove
randomness: generate a fresh secret for each deployment and never reuse examples.

Open `http://localhost:8080`. Compose runs PostgreSQL, the API, and the built
React client behind nginx. It initializes a fresh database from `server/schema.sql`
and preserves data in its `postgres-data` volume. Existing volumes need missing
migrations applied separately. Set up HTTPS and the deployment controls appropriate
to your host before exposing the stack publicly.

For local development only, use the separate file:

```sh
docker compose -f docker-compose.dev.yml up --build
```

It explicitly uses `NODE_ENV=development`, public local defaults, a separate
`postgres-dev-data` volume, and binds the dashboard to loopback. Never deploy this
file on a public server. No production override file is needed.

Both Compose files pass `PGPASSWORD` separately to the API instead of embedding
it in a URL, so reserved characters in database passwords are supported.
`DATABASE_URL` remains supported for direct Node deployments and takes precedence
over PG variables. Changing `POSTGRES_PASSWORD` does **not** rotate an existing
PostgreSQL volume's user password: use the existing password, or rotate the database
role credential and application configuration together. Do not delete volumes to
resolve a credential mismatch if they contain data you need.

To check startup configuration without printing secrets, run `docker compose
config --quiet`. CI generates temporary runtime secrets for its disposable
Compose stack and keeps them out of Docker build arguments and images.
The server startup regression checks run with `npm --prefix server test`.

For a database volume created before project sharing, apply migration 038 once
from PowerShell if it has not already been applied:

```powershell
docker compose up -d db
docker compose cp .\server\migrations\038_add_project_members.sql db:/tmp/038_add_project_members.sql
docker compose exec -T db psql -U breakcheck -d breakcheck -v ON_ERROR_STOP=1 -f /tmp/038_add_project_members.sql
```

Compose trusts one proxy hop because the API is reached through the bundled
nginx container. For another deployment, set `TRUST_PROXY_HOPS` only to the
known number of trusted proxies; the default is zero.

Pull requests and pushes to `main` run the CLI, engine, server and client tests, build the
client and Docker images, and run the [browser smoke test](#browser-smoke-test).

## Render API Blueprint

Follow the [Render and Netlify deployment guide](docs/DEPLOY.md) for the full
setup, smoke test, repository settings and database replacement procedure.

In Render, choose **New → Blueprint** and connect this repository on `main`.
The root [render.yaml](render.yaml) creates a free Docker web service and a
private free PostgreSQL 17 database in Oregon. Use a workspace with an available
free database slot. Enter the exact HTTPS origin of your Netlify site for
`CORS_ORIGINS`, with no path or trailing slash. Render generates `JWT_SECRET`
and supplies the internal `DATABASE_URL`. Owner webhooks stay disabled.

The service uses Render's `PORT`. On startup, `BREAKCHECK_INIT_SCHEMA=true`
applies `server/schema.sql` only to an empty schema before the API listens.
Startup leaves account creation and upgrades to you. For an older database, follow
the [migration instructions](#upgrade-an-older-database). External database
connections are blocked by `ipAllowList: []`. If you need external access for
maintenance or seeding, temporarily allow only your own IP and restore the
empty list afterward.

The [free web service](https://render.com/docs/free) has no persistent disk.
BreakCheck stores application data in PostgreSQL. It can take about a minute
to wake after 15 minutes idle. The free database expires after 30 days and
has no backups.

### Check the first Render deploy

Set `BREAKCHECK_URL` to the service's public HTTPS origin without a trailing
slash. Run the health check, then check the login IP limit with an empty
request body. No credentials are needed.

```sh
curl -fsS "$BREAKCHECK_URL/health"
curl -i -H 'Content-Type: application/json' -d '{}' "$BREAKCHECK_URL/api/auth/login"
```

Expect HTTP 200 with `{"status":"ok","database":"connected"}` for health.
The empty login returns HTTP 400 and a `RateLimit-Remaining` header. On a
quiet, freshly started instance, send two empty logins from one network and
one from another public IP (for example, Wi-Fi then mobile data). Within the
same 15-minute window, expect **99, 98, 99**. Use separate /56 networks for
IPv6. Send the requests directly to Render without adding forwarding headers.

If the third request continues the first network's count, confirm the two
public IPs differ and check the trusted proxy chain. Change `TRUST_PROXY_HOPS`
from `1` only to match the verified number of trusted hops on every route.
Redeploy and repeat the check. Trusting extra hops can let callers choose
the address used for rate limiting.

## Set up a PostgreSQL database

Run these commands from a full checkout with Node.js 22.12+ and
`npm ci` completed. Set `DATABASE_URL` in your shell or
`server/.env` (see [server/.env.example](server/.env.example)). An exported
shell value takes precedence. The scripts connect directly to PostgreSQL.
They need neither a running API nor a JWT secret. Docker Compose already
initializes a new database volume.

For Render, use the external database URL from a trusted terminal. Keep its
hostname and append `?sslmode=verify-full` for certificate and hostname checks.
Use `&sslmode=verify-full` if other query parameters are present. Replace any
existing `sslmode` instead of adding a second one. Keep this URL private.

### Fresh database

Choose one command from the repository root.

| Goal | Command |
| --- | --- |
| Create tables only | `npm --prefix server run db:init` |
| Create a ready demo from empty | `npm --prefix server run db:seed-demo` |

`db:init` applies [schema.sql](server/schema.sql) and prints
`BreakCheck schema initialized.` If the target schema already contains tables,
it exits with an error before applying any SQL changes.

`db:seed-demo` initializes an empty schema or uses a current BreakCheck schema.
It prints the project link, `demo@example.test` and a randomly generated
password **once**. Save the password privately. Run this interactively so
the login stays out of deployment logs. A rerun skips an existing email,
preserving its credentials and data. If seeding fails, all demo rows roll
back together and you can retry after correcting the cause.

Sign in and open **Users API**. The saved comparison shows one breaking change,
one safe change and one affected app. Mobile App reads `id`, while Web App
reads the unchanged `name`. The two versions come from [samples](samples),
with v1 pinned as the CI baseline.

With `NODE_ENV=production`, seeding stops before initialization. For an
intentional demo on a production-mode server, use
`npm --prefix server run db:seed-demo -- --force`. This only overrides the
environment guard. It never resets an existing account.

### Upgrade an older database

Back up the database and pause application writes. Check the migration history
or inspect the schema against [server/migrations](server/migrations). Apply
only missing files once, in numeric order. The scripts do not maintain a
migration ledger. Skip `db:init` and `schema.sql` on an existing installation.

For example, if 038 was the last migration applied, export `DATABASE_URL`
in the shell and run this from the repository root with `psql` installed.

```sh
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f server/migrations/039_preserve_comparison_history.sql \
  -f server/migrations/040_account_sessions.sql
```

Each file has its own transaction. On error, fix the cause and resume at the
failed file. Record completed migrations before restarting the API.

## Run locally

Prerequisites: Node.js **22.12+**, npm, Git, and Docker for the PostgreSQL command
below. You can use your own PostgreSQL instance instead. Commands assume Bash
and a fresh local database. If you used the [Quick start](#quick-start), skip to
[Prepare the demo](#4-prepare-the-demo).

### 1. Install dependencies

```sh
git clone https://github.com/Suganth46/Breakcheck.git
cd Breakcheck
npm ci
npm ci --prefix client
```

### 2. Start PostgreSQL and initialize the schema

Use an unused local port 5432 and a new database/volume. `schema.sql` is a fresh
install, not a repeatable migration. Do not run it over existing tables.

```sh
DB_PASSWORD=$(openssl rand -hex 24)
docker run --name breakcheck-postgres -d \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD="$DB_PASSWORD" \
  -e POSTGRES_DB=breakcheck \
  -p 127.0.0.1:5432:5432 \
  -v breakcheck-postgres:/var/lib/postgresql/data \
  postgres:17-alpine

until docker exec breakcheck-postgres pg_isready -U postgres -d breakcheck; do
  sleep 1
done

docker exec -i breakcheck-postgres psql -U postgres -d breakcheck \
  -v ON_ERROR_STOP=1 < server/schema.sql

printf 'PORT=3000\nDATABASE_URL=postgresql://postgres:%s@127.0.0.1:5432/breakcheck\nJWT_SECRET=%s\n' \
  "$DB_PASSWORD" "$(openssl rand -hex 32)" > server/.env
unset DB_PASSWORD
```

Keep `server/.env` private; it is ignored by Git. See
[server/.env.example](server/.env.example) for the configuration names. With an
existing PostgreSQL database, configure its URL and follow the
[upgrade instructions](#upgrade-an-older-database).

### 3. Start the API and dashboard

In one terminal, from the repository root:

```sh
npm --prefix server start
```

Expected: `BreakCheck listening on port 3000`.

In another terminal:

```sh
npm --prefix client run dev
```

Open the URL Vite prints, normally `http://localhost:5173`. Vite proxies `/api`
to port 3000. `curl http://localhost:3000/health` should return HTTP 200 when the
database is ready. The API also works with Postman, but the demo requires none.

### 4. Prepare the demo

Open another Bash terminal at the repository root with Node.js 22.12+.
If you used Docker Compose, point the demo at the dashboard's API proxy first.
Skip this command if the API is running directly on port 3000.

```sh
export DEMO_API_URL=http://127.0.0.1:8080
```

Choose a password of at least eight characters (at most 72 UTF-8 bytes).

```sh
export DEMO_EMAIL=demo@example.test
read -rsp 'Demo password: ' DEMO_PASSWORD; echo
export DEMO_PASSWORD
node scripts/demo.mjs
```

The script registers or signs in the demo user, creates a new project, uploads
both sample specs, pins v1 as the CI baseline, registers the Mobile App's `id` usage, saves a comparison,
and runs the actual CI checker with a temporary key. It revokes that key afterward.
Expected output includes:

```text
CI correctly rejected the affected breaking change (exit 1).
Demo ready: project 1; 1 breaking change, 1 safe change, 1 affected app.
The temporary CI key was revoked. Existing projects were not changed.
```

The project ID varies. The setup script itself exits **0** when the expected CI
rejection is verified. Sign in to the dashboard with your demo email/password,
open the printed project, choose **Compare**, and select **1.0.0 to 2.0.0** in comparison history.
Do not run the setup script against production: each successful run intentionally
creates another project. If a run fails partway, partial demo data may remain;
it does not delete or reset existing data. A reused email requires its original
password. Optional `DEMO_API_URL` selects a different API origin.

Use the [two-minute presenter script](docs/DEMO.md) for the walkthrough.
Afterward, `unset DEMO_PASSWORD` removes the password from that shell's environment.

![Project list after the demo setup](docs/screenshots/projects.png)

The [Playwright demo](client/e2e/demo.spec.js) captures the project list,
comparison report and both themes of the impact map. Dates vary by run.

## Tests and production build

From the repository root:

```sh
npm test
npm --prefix client test
node --test scripts/*.test.mjs
npm --prefix client run build
```

Tests cover authentication, parsing, comparison rules, impact matching, registry
and dashboard state, API-key/CI behavior, the CI executable, and the sample rename.
The frontend unit suite uses React's deprecated test renderer. The production
build is written to `client/dist`.
Production hosting must serve SPA routes and either proxy `/api` to the backend
or [configure a separate API URL](#cross-origin-browser-access).

### Browser smoke test

The required **Tests and Docker builds** check runs Chromium against the
production Compose stack. Playwright signs up, signs in, creates a project,
uploads `samples/users-v1.json` and registers Mobile App while the field picker
still lists `id`. It uploads `samples/users-v2.json`, compares the versions and
checks that the report links the removed field to Mobile App and Alex Chen.
A second test blocks health requests and verifies that registration, sign-in
and session restoration still work.

To run locally, free port 8080 and start a disposable development stack from
the repository root with Docker Compose and Node.js 22.12+.

```sh
npm ci --prefix client
cd client
npx playwright install --with-deps --only-shell chromium
cd ..
docker compose -p breakcheck-e2e -f docker-compose.dev.yml up --build --wait --wait-timeout 120
npm --prefix client run test:e2e
```

Expect `2 passed`. Each test creates a fresh account at `http://127.0.0.1:8080`.
On failure, look for a PNG under `client/test-results/`. GitHub Actions keeps
the `demo-failure` screenshot artifact for seven days.

To regenerate the four README images in `docs/screenshots/`, run
`UPDATE_README_SCREENSHOTS=1 npm --prefix client run test:e2e` in Bash before
cleanup. In PowerShell, set `$env:UPDATE_README_SCREENSHOTS = '1'`, run the test,
then run `Remove-Item Env:UPDATE_README_SCREENSHOTS`.

When finished, remove the test stack and its disposable database.

```sh
docker compose -p breakcheck-e2e -f docker-compose.dev.yml down --volumes
```

### PostgreSQL integration tests

CI starts PostgreSQL 16 and runs the real Express API against it after applying
`server/schema.sql`. This suite covers login/registration, ownership across two
users, unique spec versions, saved comparisons, client usage replacement and
transaction rollback, API key revocation, and foreign-key cascades. No database
queries are mocked. The database scripts also run against isolated schemas to
check setup, repeat runs, production safeguards and rollback after a failed seed.
Run `npm test` for all workspace suites without a database.

To run the integration suite locally with Docker and installed server dependencies:

```sh
docker run --rm -d --name breakcheck-test-db \
  -e POSTGRES_DB=breakcheck_test -e POSTGRES_HOST_AUTH_METHOD=trust \
  -p 127.0.0.1:55439:5432 postgres:16-alpine
# Wait until PostgreSQL reports that it is accepting connections:
docker exec breakcheck-test-db pg_isready -U postgres -d breakcheck_test
TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55439/breakcheck_test \
  npm --prefix server run test:integration
docker stop breakcheck-test-db
```

If `pg_isready` reports startup is still in progress, run it again before testing.
All tests should pass, including account management, the API scenarios, and comparison-history migration.
The suite fails instead of skipping if `TEST_DATABASE_URL` is missing or the
database is unavailable. Use a disposable test database with permission to create
schemas. Each run creates a randomly named schema, applies the real schema there,
and drops only that schema afterward, including on test failure. Repeated runs
need no manual reset. JWT secrets and account passwords are generated per run;
application `DATABASE_URL` and `.env` credentials are not used. Trust authentication
in this example is for the temporary, loopback-only test container.

With `oasdiff` on your PATH, run `npm run test:oasdiff --workspace @breakcheck/engine`
for an optional cross-check of the comparison fixtures.

## CI and API references

- [Configure GitHub Actions and a required status check](CI.md).
- [Create/revoke API keys and call the CI endpoint](server/API_KEYS.md).
- [Frontend behavior and routes](client/README.md).

The compatibility job skips until `BREAKCHECK_URL` is configured. For this
repository, [use the live API and v1 sample](docs/DEPLOY.md#connect-github-actions).
Once enabled, the workflow needs a deployed HTTPS origin, an uploaded baseline, client usage,
and a project key in GitHub Secrets. Committing it alone does **not** enable
merge protection. The required status check must be configured in GitHub.

## Limitations

**The usage registry can become outdated.** Apps may start using fields that were
never registered, or stop using fields that remain registered. Missing usage can
hide real impact; stale usage can overstate it. Keep registrations aligned with
client releases. A report with no affected apps is not a guarantee of safety.
Saved reports preserve the registry snapshot from when they were created.

- Only the implemented OpenAPI compatibility rules are checked; semantic behavior,
  latency, runtime authentication behavior and every JSON Schema constraint are not covered.
- Only local references are supported. External/network references are rejected.
- Usage is keyed by method, path, request/response location and field; response
  body usage can optionally narrow matches by status and media type. Recursive picker expansion stops
  at repeated schema objects; selecting an object covers its descendants.
- The optional hosted `affected` policy allows unmatched breaking changes.
  Fork and Dependabot PRs use the standalone check and fall back to the
  `breaking` threshold when `affected` is configured. See the [CI guide](CI.md#job-summaries-and-annotations).
- The hosted demo uses free Render and Netlify plans. Treat its data as temporary.

To stop the demo database without deleting its data, run
`docker stop breakcheck-postgres`; restart it with `docker start breakcheck-postgres`.

### Authentication rate limits

Registration has its own limit of 10 requests per IP every 15 minutes. In the
same period, login allows 10 failures per email and client IP pair, with a
ceiling of 100 failures across all emails from one IP. Email matching trims
whitespace and ignores case. Both limits group IPv6 clients by /56 subnet.
Successful logins do not consume either login budget.

Exhausting a pair's budget blocks further logins for that email from that
network. The owner can still sign in from another network with available
budget. This also means distributed password guesses can use separate budgets.
Users sharing an IP share its 100-failure ceiling. A 429 response reports the
remaining seconds in the error message, the `retry_after_seconds` JSON field
and the `Retry-After` header.

These limits use in-memory stores per server process and reset on restart.
Multiple server instances need a shared limiter store to enforce a global budget.
Keep `TRUST_PROXY_HOPS` aligned with the actual deployment proxy configuration.

### Saved comparison history

Deleting a spec keeps its comparison reports. Reports store `from_version` and
`to_version` at comparison time; those names remain unchanged after a rename or
deletion. Deleted source IDs become null. Deleting the project still deletes its
history, as described in the project deletion confirmation.

Existing databases must apply `server/migrations/039_preserve_comparison_history.sql`
once, after migration 038 and before running this server version. For example:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/migrations/039_preserve_comparison_history.sql
```

The migration backfills names from the currently stored specs and preserves all
existing report results. It cannot recover reports already deleted by the old
cascade behavior. Fresh databases use the updated `server/schema.sql` instead.

### Cross-origin browser access

By default the API sends no CORS headers. The production nginx dashboard and the
Vite proxy use same-origin requests for `/api` and `/health` and need no CORS permission. Requests
without an `Origin` header, including CI/API clients, continue to work normally.

For a dashboard hosted separately, such as on Netlify, configure both sides.

1. Set `VITE_API_URL=https://api.example.com` in the dashboard's build environment
   or in `client/.env.local` (see [client/.env.example](client/.env.example)).
   Rebuild the client or restart the Vite dev server. The client appends `/api`,
   so a project request goes to `https://api.example.com/api/projects`.
2. Set `CORS_ORIGINS=https://dashboard.example.com` on the API server using the
   dashboard's actual origin, then restart the server.

Leave `VITE_API_URL` empty or unset for the default Vite and Docker proxies.
Vite strips trailing slashes and rejects invalid HTTP(S) URLs, credentials,
queries and fragments at build time. This value is public in the client bundle.

To allow multiple dashboards, set `CORS_ORIGINS` to a comma-separated list of
exact origins, for example `https://dashboard.example.com,https://admin.example.com`.
Surrounding spaces are trimmed; schemes and ports must match. Use origins without
trailing slashes. Invalid entries (including wildcards, `null`, empty list entries,
credentials, paths, queries, fragments, or non-HTTP(S) schemes) stop server startup.
Unknown origins receive no CORS headers, including on preflight requests.

Only when `NODE_ENV=development` and `CORS_ORIGINS` is omitted does the server
allow `http://localhost:5173` automatically. An explicit list replaces that default;
an empty value disables it. `.env.example` and Docker Compose set an empty value,
so remove it or explicitly allow the Vite origin if accessing the API directly
in development. Restart the server after changing configuration.

CORS controls browser access to responses; it does not replace authentication or
block requests from command-line clients. JWT and project permissions still apply.

### Account settings and renewable sessions

Open **Account settings** in the dashboard to change your password or delete your
account. `PATCH /api/auth/password` accepts `current_password` and `new_password`;
the new password uses the same 8-character / 72-UTF-8-byte rules as registration.
A successful change returns 204 and invalidates all existing JWT sessions, including
renewed tokens. Sign in again with the new password. Project API keys remain valid
unless individually revoked.

`DELETE /api/auth/account` requires `current_password` and the explicit boolean
`delete_owned_projects: true`. It returns 204 and permanently deletes the account,
all owned projects and their dependent data/API keys, and memberships in others'
projects. Other owners' projects remain. There is no project transfer in this flow;
the UI requires a checkbox and a final destructive confirmation.

`POST /api/auth/refresh` requires a currently valid Bearer JWT and returns the same
`{ token, user }` shape as login. Tokens last up to one hour; renewal preserves an
absolute seven-day deadline from login. Expired or revoked tokens cannot renew.
The dashboard attempts renewal five minutes before expiry if there was keyboard,
pointer, or focus activity in the last 15 minutes. Renewal preserves the workspace
and its unsaved form state. An expiry warning offers **Extend session**; failed
renewal preserves the current session until expiry. Idle sessions and sessions at
the seven-day limit require sign-in again. Closing the tab clears sessionStorage;
passwords and separate refresh tokens are never stored there. Sign-out clears the
local token; password changes revoke tokens on the server.

Existing databases must apply `server/migrations/040_account_sessions.sql` after
migration 039 before starting this server. It adds a per-user token version;
existing one-hour JWTs remain valid until expiry unless a password change revokes
them. Every authenticated request checks that the account exists and its token
version matches. Fresh databases use `server/schema.sql`.

Member lookup trade-off: adding a member is restricted to project owners, but
`User not found` still reveals whether an email is registered. This release adds
existing users only; it does not queue invitations or send invitation emails.
Only grant owner access to people permitted to perform these lookups. A future
invitation flow would be needed to hide account existence consistently.

## Import a published spec

In Versions, supply a new version and a public HTTP or HTTPS URL. The API
fetches on demand, validates every redirect and remembers the successful
URL for the project. Prefer HTTPS and never include secrets. Existing
databases need migrations 095 and 097 unless startup schema setup is enabled.

## Monitoring

Run `docker compose -f docker-compose.dev.yml --profile monitoring up -d`.
Open Grafana on localhost port 3030 and select **BreakCheck API**. Prometheus
runs on port 9090. Production disables the API's internal `/metrics` endpoint
unless `METRICS_TOKEN` is configured. Send it as a Bearer token to scrape.
Match the response's `X-Request-Id` with the JSON request log and the latest
request ID comment for that route. Latency includes parsing and database time.

### Kubernetes

Use one release per namespace. The client uses the internal Service `server:3000`.
Provision an external PostgreSQL 17 database and set `DATABASE_URL` and
`JWT_SECRET` in your shell. The chart initializes an empty database on startup.

```sh
kubectl create secret generic breakcheck-secrets \
  --from-literal=DATABASE_URL="$DATABASE_URL" --from-literal=JWT_SECRET="$JWT_SECRET"
helm lint deploy/helm/breakcheck
helm install demo deploy/helm/breakcheck --wait
kubectl port-forward svc/client 8080:80
```

Open http://localhost:8080/api/health to verify the connection. Override
`secret.name`, `secret.databaseKey` and `secret.jwtKey` to use an existing Secret.
For an ingress controller, set `ingress.enabled=true`, `ingress.host` and
`ingress.className`. Configure HTTPS at your ingress before public use.

### Release images

From the checkout of the matching version, set `POSTGRES_PASSWORD` and
`JWT_SECRET` in your local ignored `.env` as described above. If a package is
private, authenticate with `docker login ghcr.io` using a token with
`read:packages`. Pull and start the versioned images with PostgreSQL.

```sh
export BREAKCHECK_VERSION=v2.0.0
docker compose -f docker-compose.yml -f docker-compose.release.yml pull
docker compose -f docker-compose.yml -f docker-compose.release.yml up --no-build -d --wait
curl -fsS http://localhost:8080/api/health
```

Stable `vMAJOR.MINOR.PATCH` tags on commits from main run the Action self-test
and Trivy scans. A critical finding blocks both image pushes. GitHub generates
release notes after publication. See [CHANGELOG.md](CHANGELOG.md).

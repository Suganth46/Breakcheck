# Development

## Run locally

Prerequisites: Node.js **22.12+**, npm, Git, and Docker for the PostgreSQL command
below. You can use your own PostgreSQL instance instead. Commands assume Bash
and a fresh local database. If you used the [Quick start](../README.md#quick-start), skip to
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
[server/.env.example](../server/.env.example) for the configuration names. With an
existing PostgreSQL database, configure its URL and follow the
[upgrade instructions](DATABASE.md#upgrade-an-older-database).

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
node scripts/demo/demo.mjs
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

Use the [two-minute presenter script](DEMO.md) for the walkthrough.
Afterward, `unset DEMO_PASSWORD` removes the password from that shell's environment.

![Project list after the demo setup](screenshots/projects.png)

The [Playwright demo](../client/e2e/demo.spec.js) captures the project list,
comparison report and both themes of the impact map. Dates vary by run.

## Tests and production build

From the repository root:

```sh
npm test
npm --prefix client test
node --test "scripts/**/*.test.mjs"
npm --prefix client run build
```

Tests cover authentication, parsing, comparison rules, impact matching, registry
and dashboard state, API-key/CI behavior, the CI executable, and the sample rename.
The frontend unit suite uses React's deprecated test renderer. The production
build is written to `client/dist`.
Production hosting must serve SPA routes and either proxy `/api` to the backend
or [configure a separate API URL](LIMITATIONS.md#cross-origin-browser-access).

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

# Contributing to BreakCheck

Read the [code of conduct](CODE_OF_CONDUCT.md) before contributing. Report
suspected vulnerabilities [privately](SECURITY.md). For other bugs or feature
requests, search [existing issues](https://github.com/Suganth46/Breakcheck/issues)
before opening a new one.

## Set up a local copy

Use Git, Node.js 22.12 or newer, npm and Docker with Compose. If you plan to
submit a pull request from a fork, clone your fork instead. Run the remaining
commands from the repository root.

```sh
git clone https://github.com/Suganth46/Breakcheck.git
cd Breakcheck
npm ci
npm ci --prefix client
docker compose -f docker-compose.dev.yml up --build
```

Open <http://127.0.0.1:8080> and register a test account. The development
stack uses local-only credentials and initializes PostgreSQL on the first
start. Rebuild after editing the app. To run the API and Vite separately
while editing, follow [Run locally](docs/DEVELOPMENT.md#run-locally).

Stop the stack from a second terminal with the following command. It keeps
your database volume.

```sh
docker compose -f docker-compose.dev.yml down
```

## Test your changes

Run the workspace, dashboard and script tests, then build the dashboard.

```sh
npm test
npm --prefix client test
node --test "scripts/**/*.test.mjs"
npm --prefix client run build
```

The suites should finish with zero failures and the build should write
`client/dist`. For API or database changes, also run the
[PostgreSQL integration tests](docs/DEVELOPMENT.md#postgresql-integration-tests).
Set `TEST_DATABASE_URL` to a disposable database as described there before
running the command below. Never use a shared or production database.

```sh
npm --prefix server run test:integration
```

## Update the GitHub Action

After changing the CLI, input parser, engine or a bundled dependency,
run `npm run build:action` after `npm ci`. Commit the generated files in
`dist/` with the source changes. CI rebuilds them and rejects differences.
Run `node --test scripts/action/action-self-test.test.mjs` to check the bundle.
See [release steps](docs/DEPLOY.md#tag-the-verified-release) for publishing.

## Submit a pull request

- Keep the change focused on one issue. Include a regression test for a bug.
- For comparison rules, use small, synthetic OpenAPI examples and check which
  registered clients the change affects. For a regression found in a public
  spec, follow the [fixture and snapshot guide](packages/engine/test/fixtures/public/README.md).
- For API changes, validate input, use parameterized SQL and check project
  permissions against the authenticated identity.
- Link the issue and describe how you tested the change. Include screenshots
  for visible changes and migration steps for schema changes.
- Review the diff for secrets, private specs, HAR data and personal details
  before pushing. Keep local `.env` files out of Git.

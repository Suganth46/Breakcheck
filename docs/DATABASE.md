# Set up a PostgreSQL database

Run these commands from a full checkout with Node.js 22.12+ and
`npm ci` completed. Set `DATABASE_URL` in your shell or
`server/.env` (see [server/.env.example](../server/.env.example)). An exported
shell value takes precedence. The scripts connect directly to PostgreSQL.
They need neither a running API nor a JWT secret. Docker Compose already
initializes a new database volume.

For Render, use the external database URL from a trusted terminal. Keep its
hostname and append `?sslmode=verify-full` for certificate and hostname checks.
Use `&sslmode=verify-full` if other query parameters are present. Replace any
existing `sslmode` instead of adding a second one. Keep this URL private.

## Fresh database

Choose one command from the repository root.

| Goal | Command |
| --- | --- |
| Create tables only | `npm --prefix server run db:init` |
| Create a ready demo from empty | `npm --prefix server run db:seed-demo` |

`db:init` applies [schema.sql](../server/schema.sql) and prints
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
reads the unchanged `name`. The two versions come from [samples](../samples),
with v1 pinned as the CI baseline.

With `NODE_ENV=production`, seeding stops before initialization. For an
intentional demo on a production-mode server, use
`npm --prefix server run db:seed-demo -- --force`. This only overrides the
environment guard. It never resets an existing account.

## Upgrade an older database

Back up the database and pause application writes. Check the migration history
or inspect the schema against [server/migrations](../server/migrations). Apply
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


## Upgrading an existing database

Enable `BREAKCHECK_INIT_SCHEMA=true` for additive upgrades or apply
[131_client_review.sql](../server/migrations/131_client_review.sql) and
[139_response_variants.sql](../server/migrations/139_response_variants.sql) to a v2.0.0
database before deploying this API. Existing registrations start unverified.

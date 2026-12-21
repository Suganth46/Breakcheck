# Run with Docker Compose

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
client and Docker images, and run the [browser smoke test](DEVELOPMENT.md#browser-smoke-test).

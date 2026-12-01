# BreakCheck

Pull requests run the server and client tests, build the client, and build both
Docker images. The same workflow runs on pushes to `main`.

## Run with Docker Compose

With Docker Compose installed, start the application from the repository root:

```sh
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). Compose starts PostgreSQL,
initializes a new database from `server/schema.sql`, starts the API after the
database is healthy, and serves the client with API requests proxied to the
server. Database data is kept in the `postgres-data` volume.

The default database credentials and JWT secret are for local development only.
Do not expose this configuration publicly as-is. For other environments, use
deployment-appropriate credentials and a strong `JWT_SECRET` of at least 32
bytes. For example, in PowerShell:

```powershell
$env:JWT_SECRET = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
docker compose up --build
```

The schema initialization runs only when PostgreSQL creates an empty data
directory. Existing databases require applying the relevant migrations. To
recreate a local database from scratch, run `docker compose down -v`; this
deletes the database volume and all data in it.

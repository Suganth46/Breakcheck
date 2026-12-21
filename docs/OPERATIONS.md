# Operations

## Monitoring

Run `docker compose -f docker-compose.dev.yml --profile monitoring up -d`.
Open Grafana on localhost port 3030 and select **BreakCheck API**. Prometheus
runs on port 9090. Production disables the API's internal `/metrics` endpoint
unless `METRICS_TOKEN` is configured. Send it as a Bearer token to scrape.
Match the response's `X-Request-Id` with the JSON request log and the latest
request ID comment for that route. Latency includes parsing and database time.

## Kubernetes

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

## Release images

From the checkout of the matching version, set `POSTGRES_PASSWORD` and
`JWT_SECRET` in your local ignored `.env`, as described in [Run with Docker Compose](DOCKER.md). If a package is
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
release notes after publication. See [CHANGELOG.md](../CHANGELOG.md).

# BreakCheck changelog

## Upcoming compatibility rules

A simple scalar that starts accepting null in requests or stops returning null
in responses now passes the breaking threshold. The reverse directions remain
breaking. Losing a required response guarantee, removing a response header or
changing its type incompatibly can now block a PR. Zero minimum string lengths
and array sizes compare equally to omitted limits.

The CLI and Action support reviewed offline usage files and source evidence.
The dashboard adds a no-login two-client example and a migration preview.
For an existing v2.0.0 database, apply migration 131 before deployment or
enable schema initialization. No automatic release is triggered by merging.

## v2.0.0

- Compare Swagger 2.0, OpenAPI 3.1 constants, constraints, security and deprecations.
- Import URL specs, try sample comparisons, explore rule examples and share revocable reports.
- Send Slack alerts and link PR summaries to saved reports.
- Run the bundled Node 24 Action locally or with the hosted registry. Self-hosted runners need Node 24 Action support.
- Monitor the API with request IDs, Prometheus and Grafana. Deploy with Helm or versioned GHCR images.
- Existing databases need migrations 095 and 097 or schema initialization enabled on startup.

## v1.0.1

- Published the standalone GitHub Action with file, Git, artifact, release and URL baselines.

## v1.0.0

- Added the dashboard, project registry and API compatibility reports.

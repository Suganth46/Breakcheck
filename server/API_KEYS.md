# Project API keys and CI checks

For an existing database that already has migrations 009 and 011, apply:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/migrations/017_add_api_keys.sql
```

For a new database, use `server/schema.sql` instead. Do not apply migration 017
after creating the same table from the complete schema.

## Create and revoke

With the owner's login JWT in `Authorization: Bearer <JWT>`:

- `POST /api/projects/:id/keys` returns 201 with `id`, `project_id`, `created_at`,
  and `key`. No request body is required. Save the key and its ID immediately:
  the plaintext key is returned only once. The response is marked `no-store`.
- `DELETE /api/projects/:id/keys` with JSON `{ "key_id": 12 }` returns 204.
  Revoking an already revoked key also returns 204. An unknown key or a key
  belonging to another project returns 404. Only the project owner can revoke.

Keys contain 256 random bits. Only a SHA-256 hash is stored; plaintext keys
cannot be retrieved. Keep keys in CI secrets, use HTTPS, and revoke lost keys.
Project deletion cascades to its keys. Revocation prevents new checks; a check
already authenticated before revocation may finish.

## Check an incoming spec

`POST /api/ci/check` uses the **API key**, not the login JWT, as its Bearer token.
The JSON request is:

```json
{
  "from": 1,
  "content": { "openapi": "3.0.3", "paths": {} }
}
```

`content` may also be a YAML string; both forms use the same OpenAPI validation.

`from` is an optional saved spec ID in the key's project. If omitted, the
project’s selected `baseline_spec_id` is used. There is no latest-upload fallback.
If no baseline has been selected, the check returns 404 with instructions to
select a baseline or supply `from`. An explicit `from` overrides the selection.
The key determines the project and owner. Body-supplied identities are ignored.
The complete request must fit the existing 2 MB JSON limit.

A successful check returns 200:

```json
{
  "project_id": 1,
  "baseline": { "id": 1, "version": "1.0.0" },
  "result": {
    "changes": [],
    "summary": { "total": 0, "breaking": 0, "warning": 0, "safe": 0 },
    "impact": { "affected_clients": 0, "warning_changes": 0, "unmatched_breaking_changes": 0 }
  }
}
```

The result uses the same comparison and impact logic as saved comparisons.
Valid reports return 200 for all severities. Both warnings and breaking
changes can match registered usage. The impact total counts each app once.
GitHub Actions blocks breaking changes by default. Set `fail-on: warning`
to block warnings too. See [CI policies](../docs/CI.md#policy-and-exit-codes).
The incoming spec and report are **not saved**. Baseline specs and client usage
are read from the key's project only.

Missing, malformed, unknown, revoked, or deleted-project keys return 401.
A missing or foreign baseline returns 404. Invalid input returns 400, oversized
requests return 413, and database failures return 500 rather than masquerading
as invalid credentials.

## Verification

```sh
npm --prefix server test
```

Tests cover key hashing, identity scoping, revocation queries, invalid inputs,
read-only CI behavior, baseline selection, and impact reports. For an HTTP check,
create a key, call `/api/ci/check` against an uploaded baseline (expect 200), revoke
it, then repeat the call (expect 401). Verify the counts in `specs` and
`comparisons` remain unchanged by both CI calls.

Both spec uploads and CI checks accept only OpenAPI `3.0.x` or `3.1.x` with a
numeric patch version. Swagger 2.0 is also supported. Unknown versions return a clear 400 error.
Saved comparisons require distinct `from` and `to` spec IDs; comparing the same
ID returns 400. CI can still compare identical content against its baseline.

## Pin the default CI baseline

Apply `server/migrations/035_add_project_baseline.sql` to existing databases
before deploying this change. It requires PostgreSQL 15+ (the project uses 17).
Fresh installations already include it in `schema.sql`. Existing projects start
with no baseline; the migration deliberately does not pin an arbitrary upload.
CI callers already supplying `from` continue to use that explicit spec.

With the owner's JWT, `PUT /api/projects/:id/baseline` with JSON
`{ "spec_id": 12 }` returns `{ project }`, including `baseline_spec_id`.
The project list also includes this field. Invalid IDs return 400; missing or
foreign projects/specs return 404. The database enforces that the baseline spec
belongs to the same project. Deleting that spec clears the baseline; deleting
the project still cascades normally. Uploading a spec never changes the pointer.

The project page shows the current CI baseline and provides a **Use as CI
baseline** button for every version. Changing it affects future CI requests
that omit `from`; saved comparisons remain unchanged.

## Dashboard key management

Apply `server/migrations/037_add_api_key_metadata.sql` to existing databases
before deploying this change. New databases already include these columns in
`schema.sql`. Existing keys remain valid, with a null label and last-used time.

`GET /api/projects/:id/keys` requires the owner's JWT and returns `{ keys }`.
Each row contains only `id`, `label`, `created_at`, `revoked_at`, and
`last_used_at`; it never contains the plaintext key or its hash. Revoked keys
remain in the list for reference. The response uses `Cache-Control: no-store`.

Key creation accepts an optional `{ "label": "GitHub Actions" }`. Labels are
trimmed, limited to 100 characters, and blank labels become null. They need not
be unique; use the key ID to distinguish entries. Creation still returns the
plaintext key only once. The existing DELETE endpoint revokes by `key_id`.

`last_used_at` updates atomically when an active key authenticates a CI request,
even if the subsequent spec validation fails. Invalid or revoked keys do not
update it. Key authentication therefore writes metadata, but CI still never
saves the candidate spec or report.

The project's **CI API keys** section lets users create and copy a key, dismiss
its one-time display, list metadata, refresh usage times, and confirm revocation.
The plaintext is kept only in component memory, not browser storage. Leaving
the project, refreshing the page, or dismissing the key removes the display.
If clipboard access is unavailable, select and copy the visible field manually.
The screen links directly to the repository's CI setup guide.

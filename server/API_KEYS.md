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

`from` is an optional saved spec ID in the key's project. If omitted, the
most recently uploaded spec is used (upload time, then ID; not semantic version).
The key determines the project and owner. Body-supplied identities are ignored.
The complete request must fit the existing 2 MB JSON limit.

A successful check returns 200:

```json
{
  "project_id": 1,
  "baseline": { "id": 1, "version": "1.0.0" },
  "result": {
    "changes": [],
    "summary": { "total": 0, "breaking": 0, "safe": 0 },
    "impact": { "affected_clients": 0, "unmatched_breaking_changes": 0 }
  }
}
```

The result uses the same comparison and impact logic as saved comparisons.
Breaking changes also return 200. The GitHub Actions integration fails when a
breaking change affects a registered client; see `../CI.md` for configuration.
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
numeric patch version. Swagger 2.0 and unknown versions return a clear 400 error.
Saved comparisons require distinct `from` and `to` spec IDs; comparing the same
ID returns 400. CI can still compare identical content against its baseline.

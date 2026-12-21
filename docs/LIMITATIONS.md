# Limitations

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

## Authentication rate limits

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

## Saved comparison history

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

## Cross-origin browser access

By default the API sends no CORS headers. The production nginx dashboard and the
Vite proxy use same-origin requests for `/api` and `/health` and need no CORS permission. Requests
without an `Origin` header, including CI/API clients, continue to work normally.

For a dashboard hosted separately, such as on Netlify, configure both sides.

1. Set `VITE_API_URL=https://api.example.com` in the dashboard's build environment
   or in `client/.env.local` (see [client/.env.example](../client/.env.example)).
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

## Account settings and renewable sessions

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

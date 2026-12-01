# BreakCheck client

Requires Node.js 22.12+ and the backend running at `http://127.0.0.1:3000`.
Start the backend using its configured PostgreSQL database and environment variables.

```sh
cd client
npm ci
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). Create an
account, sign in, reload to check session persistence, and sign out. Visiting
`/` without a session redirects to `/login`.

```sh
npm test
npm run build
```

Tests check authentication, project creation, spec validation, upload errors,
and list loading/retry states. A successful build writes
`dist/`. The tests use React's deprecated test renderer for component state;
they do not replace browser testing.

The JWT is kept in sessionStorage for this browser tab and cleared on sign-out,
expiry, or an authenticated 401 response. A restored session is checked with
the backend before displaying the workspace. Network errors offer a retry.

Development requests to `/api` are proxied to port 3000. Production hosting
must route `/api` to the backend and serve `index.html` for client routes.
`vite preview` only previews built assets; it is not the production API server.

## Projects and spec versions

After signing in, create a project and select its name. On `/projects/:id`,
enter a version and choose an OpenAPI JSON file, then select **Upload spec**.
A successful upload appears in the version list and clears the form. Reusing
a version shows an error and preserves the selected file for correction.
The entire JSON request, including the version wrapper, must fit within 2 MB.

Try a file containing `{"openapi":"3.0.3","paths":{}}` with version `1.0.0`.
Expected result: **Version 1.0.0 uploaded.** and `1.0.0` in the version list.
Lists show loading, empty, and retryable error states. Projects outside the
signed-in account are unavailable; the API also enforces ownership.

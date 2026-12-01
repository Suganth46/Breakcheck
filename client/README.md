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

Tests check authentication state and the API helper. A successful build writes
`dist/`. The tests use React's deprecated test renderer for component state;
they do not replace browser testing.

The JWT is kept in sessionStorage for this browser tab and cleared on sign-out,
expiry, or an authenticated 401 response. A restored session is checked with
the backend before displaying account details. Network errors offer a retry.

Development requests to `/api` are proxied to port 3000. Production hosting
must route `/api` to the backend and serve `index.html` for client routes.
`vite preview` only previews built assets; it is not the production API server.

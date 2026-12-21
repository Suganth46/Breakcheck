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
`dist/`. Unit tests use React's deprecated test renderer for component state.
See the [Playwright smoke test](../docs/DEVELOPMENT.md#browser-smoke-test) to run the
full demo in Chromium or regenerate the README screenshots.

The JWT is kept in sessionStorage for this browser tab and cleared on sign-out,
expiry, or an authenticated 401 response. A restored session is checked with
the backend before displaying the workspace. Network errors offer a retry.

The dashboard calls `GET /api/health` in the background. Registration, sign-in
and session restoration proceed independently. Two consecutive network failures
in under 500 ms each trigger an offline or content blocker notice and stop
automatic retries. A slow startup shows progress after two seconds. The
dashboard retries the probe with increasing delays and offers **Try again**
after 75 seconds. It never retries form submissions.

By default Vite proxies `/api` and `/health` to port 3000. Docker uses nginx for
both routes. For a separate API host, set `VITE_API_URL` before building and
allow the dashboard origin on the server.
See [cross-origin browser access](../docs/LIMITATIONS.md#cross-origin-browser-access).
Production hosting must serve `index.html` for client routes.

## Netlify

See the [deployment guide](../docs/DEPLOY.md) for the complete setup.
Netlify production sets `VITE_PUBLIC_DEMO=true` to bundle the two JSON
samples from the full repository. The optional `/demo` page generates a
separate login and sample report for each visitor. Leave the flag unset
when building just the client directory.

Import the repository into Netlify with `main` as the production branch.
The root [netlify.toml](../netlify.toml) selects Node 22, runs `npm run build`
in `client` and publishes `client/dist`. It sets the public production
`VITE_API_URL` to `https://breakcheck-api.onrender.com`. If the API moves,
update both this value and the `connect-src` origin in the same file and rebuild.

On Render, set `CORS_ORIGINS` on the API to the exact production Netlify HTTPS
origin without a trailing slash. Save and redeploy the API. Git-based PR
previews and branch deploys are skipped so they do not use the demo API.
Keep preview origins out of the API allowlist.

To check routing, sign in, open a project's **Compare** tab and reload.
The document should return HTTP 200, the tab should remain selected, and the
browser console should show no CSP or CORS errors. The final rewrite leaves
existing scripts, stylesheets and fonts intact.

## Appearance and feedback

Vite bundles Inter with the app. To check the local fonts, block external
requests and reload `/login` with the browser cache disabled. The Network
panel should show WOFF2 files served from the app's own origin. The build
includes [Inter's license](public/inter-license.txt).

Choose **System**, **Light**, or **Dark** in the header or on the sign-in and
registration pages. On small screens, open **Account** to find the theme
selector. System follows changes to the device's color scheme. Manual choices
are saved in this browser under `breakcheck.theme` when storage is available.

Successful saves, deletions, and clipboard copies show a dismissible notification
for five seconds. Notifications never include an API key. Lists and pending
comparisons show loading placeholders alongside an accessible status message.
The placeholders stay still when reduced motion is enabled.

## Projects and spec versions

The projects page shows version and client-app counts, the latest saved
comparison's breaking changes, warnings and affected apps, and a **No CI baseline
set** badge where needed. Warning counts appear in amber.
**No comparisons yet** means the project has not been compared; **App impact
unavailable** means an older report lacks impact data. These are saved results,
not a new check of the current specs or client usage. Returning to the projects
page refreshes the summaries. A new account's **Create your first project**
button focuses the project-name field.

`GET /api/projects` includes numeric `version_count` and `client_count`, plus
`latest_comparison` (`null` or `{ id, created_at, breaking, warning, affected_clients }`).
The latest report is selected by creation time, then ID, both descending.
Older reports default to zero warnings. Other missing counts remain `null`. Only owned and shared projects
are returned. Summaries arrive with the project list; the browser does not
download individual specs, client lists, or full reports for each card.

After signing in, create a project and select its name. The project page has
**Versions**, **Compare**, and **Clients** tabs; owners also see **Team** and **CI**.
Versions opens by default. The selected tab is stored in the URL, for example
`/projects/7?tab=clients`, so links, reloads, and browser Back/Forward restore it.
Unknown or unavailable tabs fall back to Versions. Switching tabs keeps unsaved
drafts while you stay on the project; reloading or leaving the project clears them.

Use Tab to focus the selected tab, Left/Right to move between tab labels,
Home/End to reach the first/last label, and Enter or Space to open it. Tab then
moves into the active panel. Inactive panels are hidden from screen readers.

In **Versions**, enter a version and drop one OpenAPI JSON or YAML file into
the upload area, or use **Choose file** with the mouse or keyboard. The area
shows its name and size and validates the extension, 2 MB file limit, syntax,
and required `openapi`/`paths` properties immediately. Invalid YAML, duplicate
keys, cyclic aliases, and excessive alias expansion are rejected in the browser.
**Upload spec** becomes available after the file passes these checks.
A successful upload appears in the version list and clears the form. Reusing
a version shows an error and preserves the selected file for correction.
The entire JSON request, including the version wrapper, must fit within 2 MB.

Try a JSON file containing `{"openapi":"3.0.3","paths":{}}` or a YAML file
containing `openapi: "3.0.3"` and `paths: {}` with version `1.0.0`.
Expected result: **Version 1.0.0 uploaded.** and `1.0.0` in the version list.
Lists show loading, empty, and retryable error states. Projects outside the
signed-in account are unavailable; the API also enforces ownership.

Project owners can share projects with existing registered users by email from
the **Team** tab. Owners can add, change roles, or remove members.
Editors can change specs, client usage, comparisons, and the CI baseline, but
cannot manage members, API keys, or the project name/deletion. Viewers can read
project data but cannot make changes. The API enforces the same permissions even
if a caller bypasses the dashboard.

## Client registry

In the **Clients** tab, enter an app name, owner name,
and contact, then choose an endpoint and check its request or response fields.
**Add client app** saves the registry entry; **Edit** in its **⋯** row menu loads the saved details
and usage for replacement with **Save client app**. Uncheck a field or use
**Remove** to stop tracking it. Canceling an edit leaves the saved entry unchanged.

The picker uses the most recently uploaded spec, ordered by upload time and ID,
not by semantic version. `GET /api/projects/:id/clients/usage-options` is a
project-access-protected helper endpoint returning that spec's ID/version and field
choices. It reuses the comparison parser and field notation, including local
references, nested fields, arrays, and circular schemas. Response statuses and
media types share choices because usage is tracked per endpoint/location/field.
Select `request · x-state` for a request header named `X-State` and
`response · header:x-state` for the corresponding response header.
For enum changes, select the field that the app sends or reads. The report
identifies matching apps by field, since the registry does not record
which individual values an app handles.
`$` tracks the whole body or a schema-free endpoint. Recursive object choices
cover descendants; expansion stops when a schema repeats.

Owners and editors can drop a `.har` or `.json` request log into the HAR area
or use its **Choose file** button. HAR files also have a 2 MB limit; invalid
JSON or an invalid HAR archive is reported immediately, before any suggestions
are accepted. The name and size remain visible for review. Suggestions are
matched against the current OpenAPI spec by HTTP method and path, then
reviewed before they are added to the unsaved client draft. The HAR is analyzed
in the browser; request values and response data are never saved from it. Logs
cannot show which response fields a client reads, so response usage is never
inferred.

Saved fields absent from the latest spec remain selected and are labeled until
explicitly removed. You can save an app with no usage, including before the first
spec upload. Loading or invalid-spec errors do not erase saved selections.

## Comparisons and impact

In the **Compare** tab, use **Compare versions** to choose a baseline (**From**) and a
proposed (**To**) spec. Choose distinct versions, then run the comparison.
The saved report shows each affected app once, along with its owner and
contact details. Use **Breaking**, **Warning** or **Safe** to filter the
change list and impact map. The summary always covers the whole report.
Warnings have an amber badge in both themes. Expand matched usage for a
breaking change or warning to see why an app appears. Safe changes start
collapsed and open when you select **Safe**.

History preserves the original matches. Reports saved before warnings were
introduced display zero warnings. Run a new comparison to apply current rules.

After a comparison, the dashboard reports whether the configured owner
notification webhook accepted the event or whether notifications were not
configured or failed. Configure `BREAKCHECK_OWNER_WEBHOOK_URL` on the server to
enable delivery; the webhook receiver routes one notification per distinct
owner contact in the event.

For a demo, upload two specs with a `GET /users` response: version 1 has an
integer `id` field and version 2 removes it and adds `GET /health`. Register a
client using `GET /users`, response field `id`. Compare version 1 to version 2.
Expected: a breaking removal affecting that client and its owner, a safe endpoint
addition, and a saved history entry. Open the history entry to view the report
again. No matching usage is reported explicitly and is not treated as proof of
compatibility. Older reports without impact data explain that a new comparison
is needed. These checks can be repeated through the UI when a browser is available.

The spec list API (`GET /api/projects/:id/specs`) returns metadata only:
`id`, `project_id`, `version`, and `created_at`. Version history and comparison
selectors do not download spec content. To retrieve one complete spec, an
owner-authenticated caller can use `GET /api/projects/:id/specs/:specId`, which
returns `{ spec: { id, project_id, version, content, created_at } }`. Unknown
or foreign specs return 404; invalid spec IDs return 400. Upload responses still
include the uploaded content. The client registry's field picker continues to
use its dedicated usage-options endpoint.


## CI baseline

The spec-version list marks the current CI baseline with a **Baseline** badge,
visible to all project roles. Open a version's **⋯** menu and select **Use as CI
baseline** to pin it. New uploads leave this selection unchanged.
A failed update preserves the displayed baseline and shows an error. Projects
without a selected baseline must choose one before CI checks that omit `from`.
Explicit `from` IDs still override the default; manual dashboard comparisons keep
their own From/To choices. The client registry picker still uses the latest upload.

## Rename and delete

Project rows, the project detail heading, and version rows offer **Rename** and
**Delete** in a compact **⋯** menu. Only owners can manage projects; owners and
editors can manage versions and edit client apps. Viewers see no action menus.
Each menu has a resource-specific accessible label. Enter or Space opens it;
Tab moves through its actions. Escape closes it and returns focus to the trigger,
and moving focus outside closes it. Canceling a rename returns focus to the menu.
Saving a new name asks for confirmation;
Cancel leaves the existing label unchanged. Version labels must be unique within
a project. Renaming changes only the label, not the spec content or IDs.

Deletion asks for confirmation and explains the records that will be removed:

- Deleting a project removes its versions, comparisons, clients, field usage,
  and API keys, then returns to the project list.
- Deleting a version removes comparisons involving it and clears the CI baseline
  if it points to that version. Other specs, clients, usage, and keys remain.
  CI then needs a new baseline or an explicit `from` ID.

The comparison panel and field picker refresh after a version changes; removed
reports are no longer displayed. Failed mutations keep the resource visible
and display an error. These actions cannot be undone.

Owner-authenticated routes:

| Route | Request | Success |
| --- | --- | --- |
| `PATCH /api/projects/:id` | `{ "name": "New name" }` | 200 `{ project }` |
| `DELETE /api/projects/:id` | No body | 204 |
| `PATCH /api/projects/:id/specs/:specId` | `{ "version": "1.0.1" }` | 200 `{ spec }` metadata |
| `DELETE /api/projects/:id/specs/:specId` | No body | 204 |

Invalid labels/IDs return 400; unknown or foreign resources return 404;
a conflicting version label returns 409. All queries scope mutations to the
JWT owner and, for specs, the specified project. Existing schema foreign keys
handle deletion; this feature needs no new migration.

## CI API keys

Open a project's **CI** tab. Optionally enter a label and select
**Create API key**. Save the one-time value in the `BREAKCHECK_API_KEY` GitHub
secret, then select **I saved the key**. The UI never stores this value in
sessionStorage or localStorage. After leaving or refreshing the page it cannot
be retrieved; create a replacement and revoke the lost key if needed.

The list shows labels/IDs, creation dates, active/revoked status, and last-used
times. **Refresh keys** updates activity. **Revoke** asks for confirmation and
prevents future authentication. The **CI setup instructions** link explains
repository variables, secrets, the baseline, and required status checks.


Account settings at `/account` supports current-password-protected password changes
and confirmed account deletion. Password changes sign out all sessions; account
deletion also removes owned projects. Active sessions renew shortly before expiry
without remounting the workspace; an expiry warning offers manual extension.
Sessions have a seven-day absolute limit. See the root README for API contracts
and migration 040.

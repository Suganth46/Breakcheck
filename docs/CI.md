# Continuous integration

## Protect BreakCheck's main branch

The [CI workflow](../.github/workflows/ci.yml) reports **Tests and Docker builds**.
It runs on pull requests without a deployed BreakCheck service. The separate
**API compatibility** job below is optional and can be skipped.

To configure `Suganth46/Breakcheck`, use Node.js 22.12+ and GitHub CLI with
repository administration write access. Run the first command to preview
the changes and the second to apply them and read back the active rules.

```sh
node scripts/repository/configure-repository.mjs
node scripts/repository/configure-repository.mjs --apply
```

The command adds missing topics, fills a blank description and requires
**Tests and Docker builds** from GitHub Actions on `main`. It leaves other
rules in place. Once active, the rule can also reject direct pushes that
have no passing check. Use a pull request for those changes.

For the hosted demo, follow [the deployment guide](DEPLOY.md#connect-github-actions)
to publish the [dashboard](https://breakcheck.netlify.app) as the repository
homepage, connect the live API and verify the release. The demo checks
`samples/users-v1.json` against its pinned v1 baseline. The v2 sample is the
deliberately breaking test case.

## Local action self-test

Use the [GitHub Action](../README.md#github-action) in a consumer repository.
[Action self-test](../.github/workflows/action-self-test.yml) runs on pull
requests and is called by the [release workflow](../.github/workflows/release.yml)
for stable tags. It runs the committed JavaScript bundle on Node.js 24
before installing any npm dependencies.

| Case | Expected action result |
| --- | --- |
| Users v1 to v2, with a file, Git or uploaded artifact baseline | Exit 1. Removing `id` breaks the API and adding `userId` is safe. |
| Empty API to users v1 | Exit 0 with one safe endpoint addition. |
| Status v1 to v2 | Exit 0 by default and exit 1 with `fail-on: warning`. Both reports contain one warning. |
| Users v1 to v2 with `fail-on: never` | Exit 0 with the same changes and a warning annotation. |
| Missing baseline, including with `fail-on: never` | Exit 2 without a report. |
| Missing baseline with `on-missing-baseline: notice` | Exit 0 with a skipped report. |

The final step checks the original step outcomes, `exit-code`, severity counts
and JSON files at `report-path`. The counts describe the changes themselves.
A warning annotation in report-only mode still counts as a breaking change.
The artifact step uses the current run ID and a read-only token. Each rerun
uploads a new artifact with one-day retention.

To verify the failure case locally in a disposable checkout, temporarily
classify a removed response field as safe in `packages/engine/src/compareSpecs.js`
and run `npm run build:action` before the workflow's first comparison. The check expects exit 1 and one
breaking change. Returning exit 0 fails the outcome assertion.

## Compare two files

In this repository, open **Actions → BreakCheck → Run workflow**. Select a
branch and enter paths relative to the root of that branch for both inputs.

| Input | Example |
| --- | --- |
| `baseline` | `samples/users-v1.json` |
| `spec` | `samples/users-v2.json` |

The **Compare standalone specs** job runs the [standalone CLI](../README.md#compare-two-files-without-a-server)
with `--fail-on breaking` by default. Select `warning` to fail on warnings too. It needs no BreakCheck credentials and sends
neither file to the API. The sample rename prints one breaking change and
one safe change in the log, then fails the job. Enter the v1 path in both
fields for a passing run. Supplying only one path is a usage error.

Leave both fields empty to run the configured hosted check.

## Baseline sources

Use a file path or one of these values for the workflow's `baseline` input
or the first argument to `breakcheck compare`. The current spec stays local.

| Example | What BreakCheck reads |
| --- | --- |
| `git:main:samples/users-v1.json` | The committed file at a branch, tag or SHA. Use a repository-relative path and set `fetch-depth: 0` in `actions/checkout`. |
| `artifact:openapi` | The newest matching upload from a successful non-PR run on the default branch of this repository. Set `run-id` (CLI `--run-id`) to select a specific run instead. |
| `release:openapi.json` | The named asset on this repository's latest published full release. |
| `url:https://api.example.com/openapi.json` | A public HTTPS spec. Use a URL without secrets. |

```sh
npx --offline breakcheck compare git:HEAD:samples/users-v1.json samples/users-v1.json
```

Expect zero changes on a clean checkout. For GitHub downloads, the workflow
passes the built-in `github.token` as `GITHUB_TOKEN`. Locally, set
`GITHUB_REPOSITORY` to `owner/repo` and supply `GITHUB_TOKEN` through the
environment. Use `actions: read` for artifacts and `contents: read` for
release assets. No token is sent to a `url:` source or forwarded on redirects.

Downloads have a 20-second deadline and a 2 MB spec limit. BreakCheck
checks the destination before connecting and after each of up to three
redirects. It rejects HTTP, embedded credentials and hosts resolving to
non-public addresses, including loopback, private and link-local IPs.

By default, `on-missing-baseline: fail` returns exit code 2 for a missing
file, absent or expired artifact, missing release or asset, or HTTP 404/410
from a URL. For the first run, select `notice` (CLI
`--on-missing-baseline notice`) to report a skipped comparison and exit 0.
Switch back to `fail` after publishing the baseline. Unknown Git refs,
invalid inputs, permission errors and network failures still fail the check.

### Upload a spec on push to main

Save this workflow as `.github/workflows/publish-spec.yml` in the repository
that runs the check. For generated specs, run your build before the upload
and change `path` to the generated file. Include exactly one JSON or YAML
spec in the artifact.

```yaml
name: Publish OpenAPI spec
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: openapi
          path: samples/users-v1.json
          if-no-files-found: error
          retention-days: 30
```

After the first successful push, select `artifact:openapi` as the baseline.
If your default branch has another name, change the push filter to match.
Artifacts expire. Upload a fresh spec or adjust retention for future uploads.

## Job summaries and annotations

Open the workflow run to see the BreakCheck summary. Both comparison modes
write a Markdown table to `GITHUB_STEP_SUMMARY`. The first 20 changes appear
in priority order, with policy failures first and safe changes last. The
hosted summary also shows up to 10 affected apps with their owners. Each
limit includes an omitted count when exceeded. Counts and exit codes always
cover the complete comparison.

GitHub displays up to 10 annotations on the proposed spec. Errors mark policy
failures. Non-blocking warnings and unmatched breaks under the hosted
`affected` policy get warning annotations. Safe changes appear only in the table. The annotation
points to the current operation or its path in JSON or YAML. If the endpoint
is gone or the location is ambiguous, the annotation names the file only.

To produce the same output locally, run the following from a checkout with
the CLI installed. The sample returns exit code 1 and points to line 9.

```sh
npx --offline breakcheck compare samples/users-v1.json samples/users-v2.json --format github
```

## Required API compatibility check

The **API compatibility** job uses the trusted base commit for its code
and the pull request head for the candidate file. It accepts a regular,
tracked spec. The proposed revision supplies no scripts or dependencies.

| Configuration | Pull request behavior |
| --- | --- |
| `BREAKCHECK_SPEC_PATH` only | Compare the file at that path on the base and head commits using the standalone CLI. |
| `BREAKCHECK_URL` on a same-repository PR | Send the spec to `/api/ci/check` and apply the configured policy to the project baseline and registered usage. |
| Fork or Dependabot PR with either variable set | Compare the base and head files locally without passing an API key or comment token. |
| Neither variable set | Skip **API compatibility**. The separate **CI** workflow still runs. |

Standalone PR comparisons default to the same path on the base commit.
Set `BREAKCHECK_BASELINE` to a repository-relative file on the trusted base
commit (for example, `baselines/api.yaml`) or use one of the four
[baseline sources](#baseline-sources). To allow a missing
baseline temporarily, set `BREAKCHECK_ON_MISSING_BASELINE` to `notice`.
The proposed file is always required. Standalone checks use `breaking` by
default, support `warning` and cannot check the hosted registry. A hosted
`affected` or `review` setting falls back to `breaking` on standalone PRs.

Hosted runs fail on missing credentials, invalid responses
or service failures. Protect access to the configuration variables because
a skipped job does not enforce compatibility.

### Optional PR comment

Set `BREAKCHECK_PR_COMMENT=true` in repository variables and allow
`pull-requests: write` to update one bot comment on each push. Hosted checks
can also set `BREAKCHECK_DASHBOARD_URL` to the HTTPS dashboard origin. This
opts into saving the result with `save_report: true` and linking to it for
signed-in project members. Candidate specs are never stored. Leave this
unset to keep CI checks transient.

For standalone and fork PRs, include `standalone-comment.yml`. This optional
workflow uses `workflow_run` after the BreakCheck PR workflow completes. It
requires one open PR matching the exact head SHA and repository. It runs the
default branch's bundle, reads the candidate spec as data and uses the built-in
token without project secrets. It never executes contributor scripts or
downloads PR artifacts. Both workflows must be on the default branch. The regular PR check enforces policy even if comments are disabled.

## Configure the consuming repository

1. Deploy BreakCheck with HTTPS and create a project, baseline spec, and client
   field usage. The service must be reachable from GitHub-hosted runners.
2. Create a project API key using the owner JWT (see `server/API_KEYS.md`).
3. Under **Settings → Secrets and variables → Actions**, set:
   - Secret `BREAKCHECK_API_KEY`: the returned project key.
   - Variable `BREAKCHECK_URL`: the HTTPS origin, such as `https://breakcheck-api.onrender.com`.
   - Variable `BREAKCHECK_SPEC_PATH`: the repository-relative OpenAPI JSON or YAML path;
     use a `.yaml` or `.yml` extension for YAML. The default is `openapi.json`.
     Use a normal file in the repository.
   - Optional variable `BREAKCHECK_FROM`: the saved baseline spec ID. Without it,
     CI uses the project’s explicitly selected baseline. Select it on the project
     page with **Use as CI baseline**. A new upload does not change it.
   - Optional variable `BREAKCHECK_FAIL_ON` sets the threshold to `breaking`
     (default), `warning`, `affected` or `review` for the hosted check.
4. Keep the workflow, `scripts/check-api.mjs`, `packages/`, and the root
   npm manifests on the trusted base branch. The hosted runner imports
   `packages/engine/src/openapi.mjs` and `packages/cli/src/github.mjs`.
   Standalone comparisons need the CLI workspace and its locked dependencies.
   Verify these files exist on the base branch before requiring the check.
5. Run the workflow once with valid configuration so its check is discoverable.
6. Under **Settings → Rules → Rulesets** (or branch protection), require the
   **API compatibility** status check for your base branch and require pull
   requests. Select the exact check shown by the first workflow run. Do not
   configure bypass permissions if all changes must pass this check.

No repository secret, hosted URL, spec selection, or branch rule is created by
committing this workflow. Those require your deployed project and repository
settings. Protect workflow/script changes with reviews. Existing authorization
to commit directly to `main` does not imply enabling a rule that forbids it.

## Policy and exit codes

The CI threshold controls which changes fail a valid comparison. Set it with
`fail-on` in the action, `--fail-on` on the CLI or `BREAKCHECK_FAIL_ON` in
the PR workflow.

| Policy | Failure condition |
| --- | --- |
| `breaking` (default) | Any breaking change, including unmatched changes. |
| `warning` | Any warning or breaking change. |
| `affected` | A breaking change matches a registered client. Requires a connected project or [offline usage](USAGE.md). |
| `review` | A breaking change matches a client or coverage is incomplete. Requires the same setup as `affected`. |
| `never` (standalone CLI and action only) | No change blocks the job. Invalid inputs still fail. |

**Upgrading hosted checks** — If you previously relied on the default
`affected` policy, set `BREAKCHECK_FAIL_ON=affected` explicitly to keep it.
An incomplete registry can miss actual usage under this policy.

Changing the threshold leaves the report intact. `summary.warning` and
the action's `warning-count` count warnings even when CI blocks them.
A warning can match registered clients without triggering owner webhooks.
An older report without a warning count is accepted only if it contains no
warning changes.

To test the two thresholds in **Run workflow**, compare
`samples/status-v1.yaml` with `samples/status-v2.yaml`. The additional
`202` response passes at `breaking` and fails at `warning`.

- `0`: the report passes the selected policy.
- `1`: the report fails the selected policy.
- `2`: missing configuration, invalid policy/spec/report, oversized request, auth
  error, network timeout, redirect, or other check failure. Errors never pass silently.

The API request allows 90 seconds for a cold start. The job allows five minutes. API keys
are sent only to the configured HTTPS origin, never through redirects. Loopback
HTTP is allowed for local tests. The full JSON request limit is 2 MB.

The workflow uses `pull_request` for PRs. It installs only the trusted CLI
workspace with install scripts disabled for local comparisons. Rerun checks
after changing the base revision or hosted baseline.

## Local verification

From the repository root with Node.js 22:

```sh
npm ci --workspace @breakcheck/cli --ignore-scripts
node --test scripts/check-api.test.mjs packages/cli/test/github.test.js packages/cli/test/baselines.test.js
```

Expect passing tests for exit codes, summaries, annotations, permissions and
HTTP uploads. The baseline tests use a temporary Git repository and mocked
network responses, including a compressed YAML artifact. To check your own spec, set `BREAKCHECK_API_KEY`,
`BREAKCHECK_URL`, `BREAKCHECK_SPEC` (a local JSON or YAML path), and optionally
`BREAKCHECK_FROM` in your environment, then run:

```sh
node scripts/check-api.mjs
# Block warnings and breaking changes
node scripts/check-api.mjs --fail-on warning
```

Set `BREAKCHECK_FAIL_ON=warning` as an alternative to the CLI option. The
`--fail-on` argument takes precedence over the environment variable. Omitting
both defaults to `breaking`. Invalid values (including an explicitly empty local
value) exit with code 2 before an HTTP request. The workflow uses `breaking` when
the repository variable is unset or empty.

`GITHUB_STEP_SUMMARY` is supplied by Actions; locally, the summary prints to the
terminal. A missing API key fails the hosted check with exit code 2.

## Verify merge blocking

After deployment/configuration and enabling the required check, open a PR that
removes a field registered to a client. Expect **API compatibility** to fail and
the merge button to be blocked by the required check. Restore the field and
rerun: expect success if no other changes affect clients. Check the job summary
for the affected app and owner. With `BREAKCHECK_FAIL_ON=breaking`, also remove
a field with no registered usage: the check must fail and show that unmatched
breaking change. Local script tests cannot verify GitHub branch
rule enforcement; this must be checked in the configured repository.

Candidate specs must use Swagger 2.0 or OpenAPI `3.0.x` or `3.1.x` (numeric patch version).
Other versions and prerelease suffixes are rejected locally before
an HTTP request. The server and CI script use the same validator.

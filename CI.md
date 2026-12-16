# Continuous integration

## Protect BreakCheck's main branch

The [CI workflow](.github/workflows/ci.yml) reports **Tests and Docker builds**.
It runs on pull requests without a deployed BreakCheck service. The separate
**API compatibility** job below is optional and can be skipped.

To configure `Suganth46/Breakcheck`, use Node.js 22.12+ and GitHub CLI with
repository administration write access. Run the first command to preview
the changes and the second to apply them and read back the active rules.

```sh
node scripts/configure-repository.mjs
node scripts/configure-repository.mjs --apply
```

The command adds missing topics, fills a blank description and requires
**Tests and Docker builds** from GitHub Actions on `main`. It leaves other
rules in place. Once active, the rule can also reject direct pushes that
have no passing check. Use a pull request for those changes.

For the hosted demo, follow [the deployment guide](docs/DEPLOY.md#connect-github-actions)
to publish the [dashboard](https://breakcheck.netlify.app) as the repository
homepage, connect the live API and verify the release. The demo checks
`samples/users-v1.json` against its pinned v1 baseline. The v2 sample is the
deliberately breaking test case.

## Compare two files

In this repository, open **Actions → BreakCheck → Run workflow**. Select a
branch and enter paths relative to the root of that branch for both inputs.

| Input | Example |
| --- | --- |
| `baseline` | `samples/users-v1.json` |
| `spec` | `samples/users-v2.json` |

The **Compare local specs** job runs the [standalone CLI](README.md#compare-two-files-without-a-server)
with `--fail-on breaking`. It needs no BreakCheck credentials and sends
neither file to the API. The sample rename prints one breaking change and
one safe change in the log, then fails the job. Enter the v1 path in both
fields for a passing run. Supplying only one path is a usage error.

Leave both fields empty to run the configured hosted check. Pull requests
continue to use the hosted check.

## Required API compatibility check

The `BreakCheck` workflow is triggered on pull requests and can also be started
manually. Its **API compatibility** job runs only when the repository variable
`BREAKCHECK_URL` is non-empty. It reads the proposed OpenAPI JSON or YAML, sends it to `/api/ci/check`, and
prints affected apps, owners, contacts, and breaking changes in the job summary.
It does not install or execute application code from the pull request.
For pull requests, it also creates or updates one bot comment with the report;
manual runs only write the job summary. The compatibility job grants
`contents: read` for checkout and `pull-requests: write` only for maintaining
that comment.

When `BREAKCHECK_URL` is unset or empty, the job is skipped cleanly, including
manual runs. This lets this repository accept PRs without a deployed service,
API key, or default `openapi.json`. The separate `CI` workflow still runs
`scripts/*.test.mjs`, including the sample-spec comparison self-test.

Setting `BREAKCHECK_URL` opts into the hosted check. It then fails closed for
missing/invalid keys, missing specs, invalid URLs, and service failures; those
conditions do not skip the job. Protect access to repository variables: clearing
`BREAKCHECK_URL` disables the check, and a skipped job does not enforce API
compatibility even if its status is required by branch protection.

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
   - Optional variable `BREAKCHECK_FAIL_ON`: `affected` (default) or `breaking`.
     Choose `breaking` to reject breaking changes even with no matched client usage.
4. Keep `.github/workflows/breakcheck.yml`, `scripts/check-api.mjs`, and
   `packages/engine/src/openapi.mjs` on the base branch. To use this in a different
   API repository, copy all three files there with the same directory layout.
   The first PR adding the workflow may fail until the trusted script exists
   on its base branch. This repository does not include a default API spec.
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

The `fail-on` policy controls which valid reports fail:

| Policy | Failure condition |
| --- | --- |
| `affected` (default) | A breaking change affects a registered client. |
| `breaking` | Any breaking change, including changes with no matched client usage. |

Both policies pass safe-only reports and reports with no changes. With `affected`,
unmatched breaking changes pass with a warning; this is not proof of compatibility.
Keep the registry complete, or use `breaking` if registry coverage is uncertain.
The job summary names the policy and lists the breaking changes that caused failure.
The API still returns the same report; the script applies the policy locally.

- `0`: the report passes the selected policy.
- `1`: the report fails the selected policy.
- `2`: missing configuration, invalid policy/spec/report, oversized request, auth
  error, network timeout, redirect, or other check failure. Errors never pass silently.

The API request allows 90 seconds for a cold start. The job allows five minutes. API keys
are sent only to the configured HTTPS origin, never through redirects. Loopback
HTTP is allowed for local tests. The full JSON request limit is 2 MB.

Fork and Dependabot PRs normally cannot access repository secrets. This workflow
therefore fails closed for those runs when `BREAKCHECK_URL` is configured; it does not use `pull_request_target` or
expose a key to fork code. A maintainer can review and bring a trusted spec change
to a same-repository branch for testing. Do not weaken secret protections merely
to get a green status.

The proposed spec is read from the PR head, while the executable check script is
read from the trusted base commit. No candidate dependencies or scripts run.
Checks against a newer base/baseline should be rerun when needed. Enable GitHub's
up-to-date-branch requirement if required by your merge policy.

## Local verification

From the repository root with Node.js 22:

```sh
node --test scripts/check-api.test.mjs
```

Expected: seven passing tests, including child-process checks of exit codes and
HTTP upload/summary handling. To check your own spec, set `BREAKCHECK_API_KEY`,
`BREAKCHECK_URL`, `BREAKCHECK_SPEC` (a local JSON or YAML path), and optionally
`BREAKCHECK_FROM` in your environment, then run:

```sh
node scripts/check-api.mjs
# Strict mode, even when no registered client matches:
node scripts/check-api.mjs --fail-on breaking
```

Set `BREAKCHECK_FAIL_ON=breaking` as an alternative to the CLI option. The
`--fail-on` argument takes precedence over the environment variable. Omitting
both defaults to `affected`; invalid values (including an explicitly empty local
value) exit with code 2 before an HTTP request. The workflow uses `affected` when
the repository variable is unset or empty.

`GITHUB_STEP_SUMMARY` is supplied by Actions; locally, the summary prints to the
terminal. A missing key fails with exit code 2.

## Verify merge blocking

After deployment/configuration and enabling the required check, open a PR that
removes a field registered to a client. Expect **API compatibility** to fail and
the merge button to be blocked by the required check. Restore the field and
rerun: expect success if no other changes affect clients. Check the job summary
for the affected app and owner. With `BREAKCHECK_FAIL_ON=breaking`, also remove
a field with no registered usage: the check must fail and show that unmatched
breaking change. Local script tests cannot verify GitHub branch
rule enforcement; this must be checked in the configured repository.

Candidate specs must use OpenAPI `3.0.x` or `3.1.x` (numeric patch version).
Swagger 2.0, other versions, and prerelease suffixes are rejected locally before
an HTTP request. The server and CI script use the same validator.

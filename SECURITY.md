# Reporting a security vulnerability

Email the address listed on [the maintainer’s GitHub profile](https://github.com/Suganth46)
with the subject **BreakCheck security report**. Keep the details private.
Do not post them in a public issue, pull request or workflow log.

Include what you can safely share.

- The affected commit or version, deployment method and component.
- The permissions needed, what happened and what data or users could be affected.
- Minimal steps to reproduce with test accounts and a synthetic OpenAPI document.
- A way to contact you privately for follow-up.

Use only systems you own or have permission to test. Remove passwords, JWTs,
API keys, cookies, webhook secrets and personal information from any example.
Avoid sending raw HAR files, database dumps or private API specifications.
If a credential has already been exposed, revoke or rotate it immediately.

Please coordinate public disclosure with the maintainer so affected users
have time to apply a fix.

## GitHub Action data handling

The standalone Action reads the current spec and the selected baseline on
the runner. With a local file or Git baseline, BreakCheck makes no network
requests. It reads the checked-out Git history locally and does not upload
specs, send telemetry or contact the BreakCheck API.

- Selecting `artifact:` or `release:` downloads metadata and the baseline
  from the calling repository on GitHub. Use a read-only token with
  `actions: read` for artifacts or `contents: read` for private releases.
  The Action sends that token only to `api.github.com` and drops it on redirects.
- Selecting `url:` makes an HTTPS request to the specified public host and
  may follow redirects. No GitHub token is sent. Use a trusted URL without
  credentials or sensitive query parameters.
- The full JSON report stays in a temporary directory on the runner unless
  another step publishes it. GitHub receives logs, annotations, step outputs
  and a job summary. These can reveal paths, field names, enum values and
  other schema details to people with access to workflow runs.

Use `pull_request` with read-only permissions for untrusted changes. Keep
tokens out of spec files and inputs other than `github-token`. Pin the Action
to a reviewed full commit SHA if you require a fixed version. The separate
[hosted check](docs/CI.md) sends the candidate spec to the configured API for
client impact analysis.

The Action compares files locally by default. Connected mode sends the candidate
and project key to the configured HTTPS API origin. Only supply `api-key` and
`api-url` together on trusted runs. Never expose secrets to a forked PR.

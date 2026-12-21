# Offline client usage

A version 1 manifest is a UTF-8 JSON or YAML file up to 2 MB without aliases.
See [the two-client example](../samples/usage.yaml). Unknown fields are rejected.

| Key | Required value |
| --- | --- |
| version | Integer 1 |
| clients | Nonempty list of applications |
| clients[].name | Unique name ignoring case and surrounding spaces |
| clients[].owner | Team label suitable for a PR |
| clients[].usage | Nonempty list of unique method, path, location and field combinations |
| method | Uppercase OpenAPI operation such as GET |
| path | Operation template beginning with /, with no host, query or fragment |
| location | request or response |
| field | Field path such as id, users[].name, header:x-total or $ for the whole payload |

Optional response body selectors `status: "404"` and `mediaType: application/json`
scope a field to a particular variant. Either may be omitted. Quote exact
status codes in YAML. A status range such as `2XX` overlaps any 2xx response.
An omitted selector, `default` status or unknown variant keeps potential matches.
Use a concrete media type without parameters. Request fields and header
registrations do not accept selectors. Older declarations still cover all variants.

Use single-line text up to 300 characters. Keep private contact data out of public files.

For both the comparison and the test recorder below, use Node.js 22.12+
and install the CLI dependencies once from the BreakCheck repository root.

```sh
npm ci --workspace @breakcheck/cli --ignore-scripts
```

Run the comparison from the same directory.

```sh
node packages/cli/bin/breakcheck.js compare samples/users-v1.json samples/users-v2.json \
  --usage samples/usage.yaml --fail-on affected --format markdown
```

This exits 1. Mobile reads id and Admin reads name. The default policy still
blocks all breaking changes. An explicit affected policy can pass unmatched
breaks, so maintain the file alongside your consumer code.

Commit the usage file to the base branch before enabling this check. Treat
the PR checkout as data only. Never run PR code with secrets. This example
assumes the trusted base of the BreakCheck repository contains the bundled
Action and checks it out separately at the exact base SHA. In another
repository, pin the Action to a reviewed BreakCheck commit that supports usage.

```yaml
on: pull_request
permissions:
  contents: read
jobs:
  impact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          path: trusted-action
          persist-credentials: false
      - uses: ./trusted-action
        with:
          baseline: git:${{ github.event.pull_request.base.sha }}:samples/users-v1.json
          spec: samples/users-v2.json
          usage: samples/usage.yaml
          fail-on: affected
```

The CLI and Action validate the proposed file, flag edits separately, and
enforce the copy at the pull request's base SHA. A missing or invalid usage
file produces an input error even when a missing baseline would otherwise be skipped.

## Capture explicit test reads

After installing the CLI dependencies above, run
`node examples/consumer.mjs > observed.json` from the repository root.
Review the proposed additions and unobserved declarations printed
on stderr. Merge selected rows manually. A test missing a read cannot safely
remove a declaration. Use one recorder per test and operation.

Call `read(payload, "users", 0, "id")` to record `users[].id`. Supply static
labels and path templates only. The helper turns `/users/:id` into
`/users/{id}`. The optional usage row property `source` holds the test name,
repository-relative file, positive line, optional GitHub repository and full
tested commit. Providing both repository and commit enables a pinned link.
Without either, the summary retains the file and line as text. This is evidence
from that test run, independent of which version has reached production.

## Coverage and review policy

Each client may include a review, for example
`review: { revision: "mobile-1.4", verified_at: "2026-01-31T00:00:00Z" }`.
Use the actual reviewed client version or commit and its UTC verification time.
A generated test record alone does not assert a complete review. In the
dashboard enter the reviewed client version when saving the selected usage.
Saving without verification clears that review.

Reports snapshot each registered client as matched, reviewed without a match
or unknown. A nonempty registration reviewed within the previous 30 days
(inclusive) is fresh. Older, future or missing reviews are unverified.
Matches remain visible even when stale. Public shares omit the coverage roster.
Previously saved reports retain their original evidence.

Choose `--fail-on review`, Action `fail-on: review`, or hosted
`BREAKCHECK_FAIL_ON=review` to block breaking changes with matches or
incomplete coverage. An empty registry and reports without coverage fall back
to blocking all breaks. The default breaking policy is unchanged. None of
these checks can identify every unregistered consumer.

## Rehearse a response field change

Open `/rollout` and confirm the example rename. The original, transition
and final specs must show the removal and addition on the same operation,
status and media type. Select the stage to inspect its complete comparison.
Only the final stage excludes the versions you mark as retired.

Set the optional client `version` string to represent concurrently active
releases with distinct usage. Each displayed name including version must be
unique. The removal checklist is a simulation. Verify deployment and coverage
with the owners before making a real change. The 2 MB request limit includes
all three specs and the usage file.

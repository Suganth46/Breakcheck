# Test a response change offline

From the checkout root on Node 22.12+, run `node examples/replay.mjs`. Mobile
passes on the original user and fails when `id` disappears. Admin and the
fallback reader pass twice. A pass only describes these fixtures. It cannot
override a contract change or a registered match.

Import `replay` from `packages/cli/src/replay.js` in your own test process.
Follow the sample with two synthetic JSON values, public static labels, an
operation template and a synchronous or async assertion. Return false, throw
or reject to fail. Each run gets a deep copy. Missing fixtures and failing
baselines are inconclusive. Use independent assertions without shared state.
The output includes the identifiers and outcomes only. Keep secrets and
actual URLs out of labels. Never run untrusted tests with privileged credentials.

## Generate a response the old contract would reject

Install the [CLI dependencies](USAGE.md). From the repository root, make
`id` optional while keeping its type. Run the three commands independently.
The comparison returns 1 for the breaking change and still writes the report.

```sh
node -e "const s=require('./samples/users-v1.json'); s.components.schemas.User.required=['name']; console.log(JSON.stringify(s))" > optional.json
node packages/cli/bin/breakcheck.js compare samples/users-v1.json optional.json --examples --format json > report.json
node examples/replay-example.mjs report.json
```

Mobile passes with the generated integer id and fails when it is omitted.
This is a permitted response, not a production observation. The generator
handles one newly optional top-level property in an exact JSON response.
Use a flat object with string, number, integer or boolean properties, inline
or via a direct local component reference. It ignores annotations and never
uses defaults or examples. Other constraints, ambiguous variants, nested
schemas and objects over 64 fields return `example.reason` alongside the diff.

## Include a replay in the PR summary

Use the [trusted Action checkout](USAGE.md) from a revision containing this
feature. Add `replay: replay.json` alongside `usage` in its inputs. Never run
a PR's test script in a privileged workflow. Run the consumer assertions in
the consumer's own environment and pass only the JSON evidence as data.

For a local simulation on a trusted checkout, use a POSIX shell at the
repository root. The last command exits 1 because Mobile still matches.

```sh
GITHUB_SHA=$(git rev-parse HEAD) GITHUB_REPOSITORY=Suganth46/Breakcheck node examples/replay-pr.mjs > simulation.json
node -e "const s=require('./simulation.json'); console.log(JSON.stringify(s.manifest))" > usage.json
node -e "const s=require('./simulation.json'); console.log(JSON.stringify(s.evidence))" > replay.json
node packages/cli/bin/breakcheck.js compare samples/users-v1.json samples/users-v2.json --usage usage.json --replay replay.json --fail-on affected
```

Use `replayDocument` with both original spec files as bytes and an array of
version 1 results. Its SHA-256 digests cover even whitespace changes.
Supply a relative, non-symlink JSON file up to 64 KiB with at most 100
distinct results. Commit reviewed usage to the base separately. Each test
must match the registered client, operation, exact response status and
concrete media type on both specs, plus the usage source test name and
full consumer commit. A source repository enables a pinned link.

Mobile shows a new failure, Admin passes twice and Web has no test. A
failing baseline or missing run is inconclusive. Unrelated evidence is
ignored. Malformed input exits 2. All supplied outcomes are unverified,
including passing results with matching digests. They never weaken policy,
refresh usage or erase a static match. Connected projects continue to use
their own registry and do not accept replay uploads.

# Test a response change offline

From the checkout root on Node 22.12+, run `node samples/replay.mjs`. Mobile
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
node samples/replay-example.mjs report.json
```

Mobile passes with the generated integer id and fails when it is omitted.
This is a permitted response, not a production observation. The generator
handles one newly optional top-level property in an exact JSON response.
Use a flat object with string, number, integer or boolean properties, inline
or via a direct local component reference. It ignores annotations and never
uses defaults or examples. Other constraints, ambiguous variants, nested
schemas and objects over 64 fields return `example.reason` alongside the diff.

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

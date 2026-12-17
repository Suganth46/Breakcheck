# @breakcheck/engine

This private ES module compares OpenAPI 3.0.x and 3.1.x documents and identifies
affected clients. It has no runtime dependencies. Callers supply parsed objects
and handle file access, YAML decoding, size limits and storage.

Run `npm ci` at the repository root to link the package. From the same directory,
run this example with Node.js 22.12 or newer.

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { addImpactReport, compareSpecs } from '@breakcheck/engine';

const readSpec = version => JSON.parse(readFileSync(`samples/users-v${version}.json`, 'utf8'));
const report = compareSpecs(readSpec(1), readSpec(2));
const result = addImpactReport(report, [{
  id: 1,
  name: 'Mobile App',
  owner_name: 'Alex',
  owner_contact: 'alex@example.test',
  field_usage: [
    { method: 'GET', path: '/users/{id}', location: 'response', field: 'id' },
  ],
}]);

console.log(result.summary); // { total: 2, breaking: 1, warning: 0, safe: 1 }
console.log(result.impact.affected_clients); // 1
JS
```

## Public API

All functions are synchronous. Invalid input detected during validation or
parsing throws an `Error` with `status: 400` and `expose: true`.

- `validateOpenApi(document)` checks the OpenAPI version and the shape of
  `paths`, then returns the original document. This is a basic format check.
- `parseOpenApi(document)` returns `{ endpoints, schemas }`. Endpoints include
  the method, path, parameters, request body and responses. Schema IDs index
  the `schemas` array, so recursive schemas can refer back to an earlier ID.
  References must be local JSON Pointers. External references are rejected.
- `compareSpecs(before, after)` takes two documents and returns
  `{ changes, summary }`. Each change includes a type, severity (`breaking`, `warning` or
  `safe`), method, path, field and message. A rename appears as a removal and
  an addition. The summary counts `total`, `breaking`, `warning` and `safe`.
  An additional success status on an operation with an explicit success
  code warns because clients might only handle the original status. A prior
  `2XX` range already covers specific success codes.
- `addImpactReport(report, clients)` returns a new report with `affected_clients`
  on each change. The `impact` object counts distinct `affected_clients` across
  warnings and breaks, `warning_changes` and `unmatched_breaking_changes`. Use the client shape above with uppercase methods,
  exact path templates and a location of `request` or `response`. Use `$` for
  a whole body, `user.id` for a nested field and `items[].id` for an array field.

### Enum changes

`enum_value_added` and `enum_value_removed` include the changed JSON value
in `enumValue`. The comparison ignores order and duplicates and distinguishes
numbers, strings, booleans and null. Object member order is immaterial.
The first enum on an existing schema produces `enum_restricted`. Removing
the entire restriction produces `enum_unrestricted`. Both carry the finite
list in `enumValues`.

Narrowing a request is breaking. Widening a response is a warning.
The opposite changes are safe. The same rules apply to parameters and to
matching response headers. The field picker uses `header:x-state` for a
response header named `X-State`. Request headers use the existing parameter
name, `x-state`. Header names are case-insensitive.

Local references and `allOf` intersect declared enums. The schema view
combines the values of `anyOf` and `oneOf` when every alternative supplies
an enum. This compares declared values and does not evaluate all JSON
Schema constraints or check exclusivity between overlapping alternatives.

### Schema helpers

- `schemaExpression(id)` converts a schema ID to an expression, or returns
  `null` for a missing ID.
- `describeSchema(schemas, expression, cache?)` resolves an expression into
  a view with sets of types and required names, a map of property expressions,
  and child expressions such as `items`. A missing expression returns `null`.
  Reuse a `Map` cache only within the same parsed document.
- `typeNames(view)` returns normalized type names, including `any` for an
  unrestricted view and `never` for an empty set of types.

## Tests

Run `npm test --workspace @breakcheck/engine` from the repository root.
The engine suite runs even before installing server dependencies. It includes
the [public API fixtures](test/fixtures/public/README.md), their reference
checks, a two-second limit per comparison and a reviewed GitHub API snapshot.
To run only those tests, use `node --test packages/engine/test/publicApis.test.js`.

For the optional independent cross-check, install `oasdiff` on your PATH or set
`OASDIFF_BIN`, then run `npm run test:oasdiff --workspace @breakcheck/engine`.

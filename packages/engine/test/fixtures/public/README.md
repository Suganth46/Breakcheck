# Public OpenAPI fixtures

The engine tests read these local JSON files without downloading anything.
From the repository root, run `node --test packages/engine/test/publicApis.test.js`.
CI runs the same tests as part of `npm test --workspace @breakcheck/engine`.

## Sources and licences

| Fixture | Pinned source | Licence |
| --- | --- | --- |
| `petstore.json` | [Swagger Petstore 1.0.30-SNAPSHOT](https://github.com/swagger-api/swagger-petstore/blob/5cb909fc7780bc708151bce0014939acba8b212a/src/main/resources/openapi.yaml) | [Apache 2.0](petstore.LICENSE) |
| `github-2022-11-28.json` | [GitHub REST API 2022-11-28](https://github.com/github/rest-api-description/blob/fddae8c95c0817701db0f59f0dcfdc90a7a0fab9/descriptions/api.github.com/api.github.com.2022-11-28.json) | [MIT, GitHub](github.LICENSE) |
| `github-2026-03-10.json` | [GitHub REST API 2026-03-10](https://github.com/github/rest-api-description/blob/fddae8c95c0817701db0f59f0dcfdc90a7a0fab9/descriptions/api.github.com/api.github.com.2026-03-10.json) | [MIT, GitHub](github.LICENSE) |

BreakCheck converted the full Petstore YAML to JSON and added a conversion
notice. The fixture retains all 19 operations.

The GitHub filenames identify the REST API versions. Both upstream files
use `1.1.4` for the description version. We kept the same eight operations
across five paths in both versions. The [trimmer](../../../scripts/trim-github.js)
keeps referenced components, including references inside other components.
It omits examples, external documentation and operation-specific GitHub
extensions. To reproduce a slice, download its pinned source and run
the following command with the corresponding date.

```sh
node packages/engine/scripts/trim-github.js api.github.com.2022-11-28.json > github-2022-11-28.json
```

## Add a fixture

1. Choose a public, permissively licensed OpenAPI 3.0.x or 3.1.x document.
   Add a commit link above, include the upstream licence and any required
   notices, and describe any edits. Check for private data and credentials.
2. Save a small JSON copy here. Keep real operations with referenced schemas.
   Include every referenced component, even headers. The corpus checks
   `#/components/<group>/<name>` links. Bundle any external references first.
3. Run the corpus. It discovers every `.json` file in this directory and
   compares two independent reads of each document. The expected result is
   zero changes. Each comparison runs in a child process with a two-second
   deadline, including startup and parsing. This catches synchronous hangs.
4. For a new version pair, add a test in [publicApis.test.js](../../publicApis.test.js)
   and store the expected report under [snapshots](../../snapshots/).
   Check every change against the source before accepting a snapshot.

## Review a snapshot change

Generate a candidate outside the snapshot directory and inspect the diff.

```sh
node packages/engine/scripts/compare-public.js github-2022-11-28.json github-2026-03-10.json > candidate.json
git diff --no-index packages/engine/test/snapshots/github-2022-to-2026.json candidate.json
```

The current report has six breaking and two safe changes. For example,
`GET /gists/public` loses three response fields and the workflow dispatch
endpoint loses its 204 response. Update the checked-in report only after
verifying the differences and explaining the rule or source change in the PR.

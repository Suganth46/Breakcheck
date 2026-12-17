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

Use single-line text up to 300 characters. Keep private contact data out of public files.

```sh
node packages/cli/bin/breakcheck.js compare samples/users-v1.json samples/users-v2.json \
  --usage samples/usage.yaml --fail-on affected --format markdown
```

This exits 1. Mobile reads id and Admin reads name. The default policy still
blocks all breaking changes. An explicit affected policy can pass unmatched
breaks, so maintain the file alongside your consumer code.

For a repository with BreakCheck checked out at the root, use the bundled
Action after committing the usage file to the base branch. In a separate
consumer repository replace the local Action path with the reviewed BreakCheck
commit that includes this feature.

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
      - uses: ./
        with:
          baseline: git:${{ github.event.pull_request.base.sha }}:samples/users-v1.json
          spec: samples/users-v2.json
          usage: samples/usage.yaml
          fail-on: affected
```

Use a pinned, trusted Action revision in protected workflows. Never execute an
unreviewed PR checkout with secrets. The CLI and Action validate the proposed
file, flag edits separately, and enforce the copy at the pull request's base
SHA. A missing or invalid usage file produces an input error even when a
missing baseline would otherwise be skipped.

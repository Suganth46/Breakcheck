import { readFileSync } from 'node:fs';

// Use the same paths for both GitHub API versions.
const selected = [
  '/gists/public',
  '/orgs/{org}/dependabot/secrets/{secret_name}',
  '/orgs/{org}/members/{username}',
  '/rate_limit',
  '/repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches',
];

const source = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const paths = {};
const components = {};
const references = new Set();

function copy(value) {
  return JSON.parse(JSON.stringify(value, (key, item) => {
    if (['example', 'examples', 'externalDocs', 'x-github', 'x-github-internal'].includes(key)) return;
    if (key === '$ref') references.add(item);
    return item;
  }));
}

for (const path of selected) {
  if (!source.paths[path]) throw new Error(`Missing path: ${path}`);
  paths[path] = copy(source.paths[path]);
}

// Set iteration also visits references found while copying other components.
for (const ref of references) {
  const match = /^#\/components\/([\w.-]+)\/([\w.-]+)$/.exec(ref);
  if (!match) throw new Error(`Unexpected GitHub reference: ${ref}`);
  const [, group, name] = match;
  components[group] ??= {};
  components[group][name] = copy(source.components[group][name]);
}

const result = { openapi: source.openapi, info: source.info, paths, components };
console.log(JSON.stringify(result, null, 2));

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configure } from './configure-repository.mjs';

function fixture() {
  const repo = { description: 'Existing description', topics: ['other', 'api'] };
  const job = { name: 'Tests and Docker builds', app: { slug: 'github-actions', id: 15368 } };
  const rulesets = [];
  const writes = [];
  function api(path, method = 'GET', body) {
    if (method === 'GET') {
      if (path === '') return repo;
      if (path === '/commits/main/check-runs') return { check_runs: [job] };
      if (path === '/rules/branches/main') return rulesets.flatMap(set => set.rules);
      if (path === '/rulesets') return rulesets;
    }
    writes.push([path, method]);
    if (path === '/topics') repo.topics = body.names;
    else if (path === '/rulesets') rulesets.push(body);
    else if (path === '') Object.assign(repo, body);
    else assert.fail(`Unexpected request to ${path}`);
  }
  return { api, repo, job, rulesets, writes };
}

test('preview preserves existing topics and targets only main and the CI job', () => {
  const { api, writes } = fixture();
  const [topics, rules] = configure(api, false);
  assert.deepEqual(writes, []);
  assert.deepEqual(topics[2].names, [
    'other', 'api', 'openapi', 'breaking-changes', 'nodejs', 'express',
    'postgresql', 'react', 'docker', 'github-actions',
  ]);
  const set = rules[2];
  assert.equal(set.enforcement, 'active');
  assert.deepEqual(set.conditions.ref_name, { include: ['refs/heads/main'], exclude: [] });
  assert.deepEqual(set.rules[0].parameters.required_status_checks, [
    { context: 'Tests and Docker builds', integration_id: 15368 },
  ]);
});

test('apply verifies the settings and a second run makes no more writes', () => {
  const { api, writes, repo } = fixture();
  repo.description = '';
  assert.deepEqual(configure(api, true), []);
  assert.deepEqual(configure(api, true), []);
  assert.deepEqual(writes, [['', 'PATCH'], ['/topics', 'PUT'], ['/rulesets', 'POST']]);
  assert.match(repo.description, /OpenAPI/);
});

test('missing trusted CI or conflicting rules stop all writes', () => {
  const { api, job, rulesets, writes } = fixture();
  job.app.slug = 'other';
  assert.throws(() => configure(api, true), /Missing GitHub Actions/);
  job.app.slug = 'github-actions';
  rulesets.push({ name: 'Require CI on main', rules: [] });
  assert.throws(() => configure(api, true), /Review the existing/);
  assert.deepEqual(writes, []);
});

test('permission errors and unapplied writes cannot report success', () => {
  const { api } = fixture();
  assert.throws(() => configure((path, method) => {
    if (method) throw new Error('HTTP 403');
    return api(path);
  }, true), /403/);
  assert.throws(() => configure((path, method) => method ? {} : api(path), true), /still pending/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { addImpactReport, compareSpecs } from '@breakcheck/engine';

const usage = { method: 'GET', path: '/users', location: 'response', field: 'user.id' };
const client = { id: 1, name: 'Web', owner_name: 'Alice', owner_contact: 'alice@example.com', field_usage: [usage] };
const removed = { type: 'field_removed', severity: 'breaking', method: 'GET', path: '/users', location: 'response', field: 'user.id', message: 'User ID was removed' };
function report(changes = [removed], clients = [client]) {
  return addImpactReport({ changes, summary: { total: changes.length } }, clients);
}

test('names the affected app, owner and reason when a used field is removed', () => {
  const result = report();
  assert.deepEqual(result.changes[0].affected_clients, [{ ...client, reason: removed.message }]);
  assert.deepEqual(result.impact, { affected_clients: 1, warning_changes: 0, unmatched_breaking_changes: 0 });
});

test('safe and unused changes preserve severity with empty affected lists', () => {
  const result = report([{ ...removed, severity: 'safe' }, { ...removed, field: 'unused' }]);
  assert.deepEqual(result.changes.map(change => change.affected_clients), [[], []]);
  assert.equal(result.impact.unmatched_breaking_changes, 1);
  assert.equal(report([removed], []).impact.affected_clients, 0);
});

for (const patch of [{ method: 'POST' }, { path: '/other' }, { location: 'request' }, { field: 'user.identifier' }]) {
  test(`isolates usage ${JSON.stringify(patch)}`, () => {
    assert.equal(report([removed], [{ ...client, field_usage: [{ ...usage, ...patch }] }]).impact.affected_clients, 0);
  });
}

test('matches parent objects, nested arrays, and whole response changes', () => {
  for (const field of ['user', '$']) assert.equal(report([{ ...removed, field }]).impact.affected_clients, 1);
  assert.equal(report([removed], [{ ...client, field_usage: [{ ...usage, field: 'user' }] }]).impact.affected_clients, 1);
  assert.equal(report([{ ...removed, field: 'users[]' }], [{ ...client, field_usage: [{ ...usage, field: 'users[].id' }] }]).impact.affected_clients, 1);
});

test('endpoint removals and new required inputs affect callers in either location', () => {
  assert.equal(report([{ ...removed, type: 'endpoint_removed', location: undefined, field: null }]).impact.affected_clients, 1);
  for (const type of ['input_required', 'parameter_added', 'request_body_added', 'field_added']) {
    assert.equal(report([{ ...removed, type, location: 'request', field: 'tenant' }]).impact.affected_clients, 1);
  }
});

test('deduplicates apps across usage and changes and does not mutate inputs', () => {
  const clients = [{ ...client, field_usage: [usage, { ...usage, field: 'user' }] }];
  const before = JSON.stringify(clients);
  const result = report([removed, removed], clients);
  assert.equal(result.impact.affected_clients, 1);
  assert.equal(result.changes[0].affected_clients.length, 1);
  assert.equal(result.changes[0].affected_clients[0].field_usage.length, 2);
  assert.equal(JSON.stringify(clients), before);
});

test('works with actual comparison output for a removed used field', () => {
  const from = { openapi: '3.0.3', paths: { '/users': { get: { responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { user: { type: 'object', properties: { id: { type: 'integer' } } } } } } } } } } } } };
  const to = structuredClone(from);
  delete to.paths['/users'].get.responses[200].content['application/json'].schema.properties.user.properties.id;
  const result = addImpactReport(compareSpecs(from, to), [client]);
  assert.equal(result.changes[0].affected_clients[0].name, 'Web');
  assert.equal(result.summary.breaking, 1);
});

test('warnings match usage, deduplicate apps and stay separate from unmatched breaking changes', () => {
  const warning = { ...removed, severity: 'warning', type: 'response_added', field: '$', message: 'New status' };
  const result = report([warning, { ...warning, path: '/other' }, removed]);
  assert.equal(result.summary.warning, 2);
  assert.deepEqual(result.impact, { affected_clients: 1, warning_changes: 2, unmatched_breaking_changes: 0 });
  assert.equal(result.changes[0].affected_clients[0].name, client.name);
  assert.deepEqual(result.changes[1].affected_clients, []);
});

test('snapshot reviewed, unknown and stale matched usage at comparison time', () => {
  const now = Date.parse('2026-02-01T00:00:00Z');
  const review = { revision:'v1', verified_at:'2026-01-31T00:00:00Z' };
  const nonmatch = { ...client, field_usage: [{ ...usage, field: 'name' }] };
  const apps = [
    { ...client, review:{ ...review, verified_at:'2025-01-01T00:00:00Z' } },
    { ...nonmatch, id:2, review }, { ...nonmatch, id:3 },
    { ...nonmatch, id:4, review:{...review, verified_at:'2026-03-01T00:00:00Z'} },
  ];
  const base = { changes:[removed], summary:{ total:1, breaking:1 } };
  const result = addImpactReport(base, apps, now);
  review.revision = 'v2';
  assert.equal(result.coverage[1].revision, 'v1');
  assert.deepEqual(result.coverage.map(r => [r.state,r.fresh]),
    [['matched',false],['reviewed',true],['unknown',false],['unknown',false]]);
  assert.deepEqual(addImpactReport(base, [], now).coverage, []);
  assert.equal(result.impact.affected_clients, 1);
});

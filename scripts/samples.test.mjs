import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { compareSpecs } from '../server/src/services/compareSpecs.js';
import { addImpactReport } from '../server/src/services/impactReport.js';

test('sample rename removes id, adds userId, and affects the registered mobile app', async () => {
  const specs = await Promise.all([1, 2].map(async version => JSON.parse(await readFile(new URL(`../samples/users-v${version}.json`, import.meta.url), 'utf8'))));
  const result = addImpactReport(compareSpecs(...specs), [{ id: 1, name: 'Mobile App', owner_name: 'Alex Chen', owner_contact: 'alex@example.test', field_usage: [{ method: 'GET', path: '/users/{id}', location: 'response', field: 'id' }] }]);
  assert.deepEqual(result.summary, { total: 2, breaking: 1, safe: 1 });
  assert.equal(result.impact.affected_clients, 1);
  assert.ok(result.changes.some(change => change.field === 'id' && change.type === 'field_removed' && change.affected_clients.length === 1));
  assert.ok(result.changes.some(change => change.field === 'userId' && change.type === 'field_added' && change.severity === 'safe'));
});

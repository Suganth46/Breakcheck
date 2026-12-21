import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { addImpactReport, compareSpecs } from '@breakcheck/engine';
import { parseOpenApiInput } from '@breakcheck/input';

test('sample rename removes id, adds userId, and affects the registered mobile app', async () => {
  const specs = await Promise.all([1, 2].map(async version => JSON.parse(await readFile(new URL(`../../samples/users-v${version}.json`, import.meta.url), 'utf8'))));
  const result = addImpactReport(compareSpecs(...specs), [{ id: 1, name: 'Mobile App', owner_name: 'Alex Chen', owner_contact: 'alex@example.test', field_usage: [{ method: 'GET', path: '/users/{id}', location: 'response', field: 'id' }] }]);
  assert.deepEqual(result.summary, { total: 2, breaking: 1, warning: 0, safe: 1 });
  assert.equal(result.impact.affected_clients, 1);
  assert.ok(result.changes.some(change => change.field === 'id' && change.type === 'field_removed' && change.affected_clients.length === 1));
  assert.ok(result.changes.some(change => change.field === 'userId' && change.type === 'field_added' && change.severity === 'safe'));
});

test('order enum sample matches only the apps using the changed side of the contract', async () => {
  const [from, to] = await Promise.all([1, 2].map(async version => {
    const file = new URL(`../../samples/enum-v${version}.yaml`, import.meta.url);
    return parseOpenApiInput(await readFile(file, 'utf8'));
  }));
  const app = (id, location, field) => ({
    id, name: `App ${id}`, owner_name: 'Alex', owner_contact: 'alex@example.test',
    field_usage: [{ method: 'POST', path: '/orders', location, field }],
  });
  const result = addImpactReport(compareSpecs(from, to), [
    app(1, 'request', 'state'), app(2, 'response', 'state'), app(3, 'request', 'id'),
  ]);
  assert.deepEqual(result.summary, { total: 4, breaking: 1, warning: 1, safe: 2 });
  assert.deepEqual(result.impact, { affected_clients: 2, warning_changes: 1, unmatched_breaking_changes: 0 });
  assert.deepEqual(result.changes.map(c => [c.location, c.type, c.enumValue, c.severity, c.affected_clients.map(a => a.id)]), [
    ['request', 'enum_value_removed', 'pending', 'breaking', [1]],
    ['request', 'enum_value_added', 'scheduled', 'safe', []],
    ['response', 'enum_value_removed', 'pending', 'safe', []],
    ['response', 'enum_value_added', 'scheduled', 'warning', [2]],
  ]);
});

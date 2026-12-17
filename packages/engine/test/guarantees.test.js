import assert from 'node:assert/strict';
import test from 'node:test';
import { addImpactReport, compareSpecs } from '@breakcheck/engine';

function spec(response) {
  return { openapi: '3.1.0', paths: { '/users': { get: { responses: { 200: response } } } } };
}
function compare(a, b, field) {
  const clients = [field, 'name'].map((field, id) => ({
    id: id + 1, field_usage: [{ method: 'GET', path: '/users', location: 'response', field }],
  }));
  return addImpactReport(compareSpecs(a, b), clients).changes;
}

test('a response guarantee can disappear inside a referenced array item', () => {
  const schema = { type: 'array', items: { $ref: '#/components/schemas/User' } };
  const a = spec({ content: { 'application/json': { schema } } });
  a.components = { schemas: { User: { type: 'object', required: ['id', 'secret'],
    properties: { id: { type: 'integer' }, secret: { type: 'string', writeOnly: true } } } } };
  const b = structuredClone(a);
  delete b.components.schemas.User.required;
  const changes = compare(a, b, '[].id');
  assert.equal(changes.length, 1);
  const [change] = changes;
  assert.deepEqual([change.field, change.status, change.mediaType, change.severity],
    ['[].id', '200', 'application/json', 'breaking']);
  assert.deepEqual(change.affected_clients.map(app => app.id), [1]);
  assert.equal(compare(b, a, '[].id')[0].severity, 'safe');
  assert.deepEqual(compare(a, a, '[].id'), []);
});

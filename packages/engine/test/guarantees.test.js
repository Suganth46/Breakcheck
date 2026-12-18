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

test('match response headers by status and case-insensitive name', () => {
  const a = spec({ headers: { 'X-Total': { $ref: '#/components/headers/Count' } } });
  a.components = { headers: { Count: { schema: { type: 'integer' } } } };
  const header = type => spec({ headers: { 'x-total': { schema: { type } } } });
  for (const b of [spec({}), header('string')]) {
    const changes = compare(a, b, 'header:X-Total');
    assert.equal(changes.length, 1);
    assert.deepEqual([changes[0].status, changes[0].field, changes[0].severity], ['200','header:x-total','breaking']);
    assert.deepEqual(changes[0].affected_clients.map(c => c.id), [1]);
  }
  assert.equal(compare(spec({}), a, 'header:x-total')[0].severity, 'safe');
  assert.deepEqual(compare(a, header('integer'), 'header:x-total'), []);
  const removed = spec({});
  removed.paths['/users'].get.responses = {};
  assert.deepEqual(compare(a, removed, 'header:x-total').map(c => c.type), ['response_removed']);
});

for (const openapi of ['3.0.3', '3.1.0']) {
  test(openapi + ' nullable scalar guarantees follow sender direction', () => {
    function document(nullable) {
      const id = openapi === '3.0.3' ? { type: 'string', nullable } : { type: nullable ? ['string','null'] : 'string' };
      const body = { content: { 'application/json': { schema: { type: 'object', properties: { id } } } } };
      const doc = spec(body);
      doc.openapi = openapi;
      doc.paths['/users'].get.requestBody = body;
      return doc;
    }
    const a = document(false);
    const b = document(true);
    const widen = compare(a,b,'id');
    assert.deepEqual(widen.map(c => c.severity), ['safe','breaking']);
    assert.deepEqual(widen.map(c => c.affected_clients.length), [0,1]);
    assert.deepEqual(compare(b,a,'id').map(c => c.severity), ['breaking','safe']);
  });
}

test('Swagger 2.0 header types are declared directly on the header', () => {
  const legacy = type => ({ swagger:'2.0', paths:spec({ headers:{ 'X-Total':{ type } } }).paths });
  const [change] = compare(legacy('integer'), legacy('string'), 'header:x-total');
  assert.equal(change.severity, 'breaking');
  assert.equal(change.affected_clients.length, 1);
});

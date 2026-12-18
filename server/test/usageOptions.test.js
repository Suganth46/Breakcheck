import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildUsageOptions } from '../src/services/usageOptions.js';

function spec(schema) {
  return { openapi: '3.0.3', paths: { '/users': { get: { responses: { 200: {
    content: { 'application/json': { schema } },
  } } } } } };
}
test('picker uses comparison field notation and resolves references and cycles', () => {
  const document = spec({ $ref: '#/components/schemas/User' });
  document.components = { schemas: { User: { type: 'object', properties: {
    id: { type: 'integer' }, 'full.name': { type: 'string' },
    tags: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' } } } },
    parent: { $ref: '#/components/schemas/User' }, password: { type: 'string', writeOnly: true },
  } } } };
  const original = structuredClone(document);
  const [endpoint] = buildUsageOptions(document);
  assert.equal(endpoint.method, 'GET');
  const fields = endpoint.fields.map(item => item.field);
  for (const field of ['$', 'id', '["full.name"]', 'tags[]', 'tags[].name', 'parent']) assert.ok(fields.includes(field), field);
  assert.ok(!fields.includes('password'));
  assert.ok(!fields.includes('parent.parent'));
  assert.deepEqual(document, original);
});
test('picker includes inherited parameters and request fields, excluding readOnly', () => {
  const document = spec({ type: 'string' });
  document.paths['/users'].parameters = [{ in: 'query', name: 'limit', schema: { type: 'integer' } }];
  document.paths['/users'].get.requestBody = { content: { 'application/json': { schema: {
    allOf: [{ type: 'object', properties: { name: { type: 'string' }, id: { type: 'integer', readOnly: true } } }],
  } } } };
  const fields = buildUsageOptions(document)[0].fields.filter(item => item.location === 'request').map(item => item.field);
  assert.deepEqual(fields, ['$', 'limit', 'name']);
});
test('schema-free endpoints remain selectable and external references are rejected', () => {
  assert.deepEqual(buildUsageOptions({ openapi: '3.0.3', paths: { '/ping': { get: {} } } })[0].fields,
    [{ location: 'response', field: '$' }]);
  assert.throws(() => buildUsageOptions(spec({ $ref: 'https://example.test/schema' })), /Only local/);
});

test('picker exposes response headers separately from body fields and request headers', () => {
  const document = spec({ properties: { state: { type: 'string' } } });
  const get = document.paths['/users'].get;
  get.parameters = [{ name: 'X-State', in: 'header', schema: { enum: ['draft'] } }];
  get.responses[200].headers = { 'X-State': { $ref: '#/components/headers/State' } };
  get.responses[201] = { headers: { 'x-state': { schema: { enum: ['submitted'] } } } };
  document.components = { headers: { State: { schema: { enum: ['draft', 'submitted'] } } } };
  const [endpoint] = buildUsageOptions(document);
  assert.deepEqual(endpoint.fields, [
    { location: 'request', field: 'x-state' },
    { location: 'response', field: '$' },
    { location: 'response', field: 'header:x-state' },
    { location: 'response', field: 'state' },
  ]);
});

test('field picker keeps generic entries and identifies exact variants', () => {
  const document = spec({type:'object', properties:{id:{type:'integer'}}});
  const responses = document.paths['/users'].get.responses;
  responses[404] = responses[200];
  const [endpoint] = buildUsageOptions(document);
  assert.equal(endpoint.fields.filter(row => row.field === 'id').length, 1);
  assert.deepEqual(endpoint.scopedFields.filter(row => row.field === 'id'), ['200','404'].map(status => ({
    location:'response', field:'id', status, mediaType:'application/json',
  })));
});

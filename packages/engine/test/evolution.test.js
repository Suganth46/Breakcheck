import assert from 'node:assert/strict';
import test from 'node:test';
import { addImpactReport, compareSpecs } from '@breakcheck/engine';

function api(operation, root = {}) {
  return { openapi: '3.1.0', paths: { '/items': { post: operation } }, ...root };
}
function spec(field) {
  const body = { content: { json: { schema: { properties: { id: field } } } } };
  return api({ requestBody: body, responses: { 200: body } });
}
const diff = (a, b) => compareSpecs(a, b).changes;

test('Swagger definitions, body and response media types', () => {
  const legacy = type => {
    const schema = { $ref: '#/definitions/Item' };
    return { swagger: '2.0', definitions: { Item: { properties: { id: { type } } } },
      consumes: ['application/json'], produces: ['application/xml'],
      paths: { '/items': { post: { parameters: [{ in: 'body', name: 'item', schema }],
        responses: { 200: { schema } } } } } };
  };
  assert.deepEqual(diff(legacy('string'), legacy('integer')).map(c => [c.field, c.mediaType]),
    [['id', 'application/json'], ['id', 'application/xml']]);
});
test('3.1 type unions and constants ignore examples and webhooks', () => {
  const a = spec({ type: ['string', 'null'], const: 'x' });
  const b = spec({ type: ['null', 'string'], const: 'x', examples: ['x'] });
  b.webhooks = {};
  assert.deepEqual(diff(a,b), []);
  assert.equal(diff(a, spec({ type: 'string', const: 'y' })).length, 6);
});

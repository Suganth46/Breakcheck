import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOpenApi } from '@breakcheck/engine';

function documentFor(schema, openapi = '3.0.3') {
  return { openapi, paths: { '/users': {
    get: { responses: { 200: { content: { 'application/json': { schema } } } } },
  } } };
}

function responseSchema(model) {
  return model.schemas[model.endpoints[0].responses[0].content[0].schema];
}

function field(model, schema, name) {
  return model.schemas[schema.properties.find(property => property.name === name).schema];
}

test('produces the expected endpoint and field model', () => {
  const spec = documentFor({ type: 'object', required: ['id'], properties: {
    name: { type: 'string' }, id: { type: 'integer' },
  } });
  assert.deepEqual(parseOpenApi(spec), {
    endpoints: [{ method: 'GET', path: '/users', parameters: [], requestBody: null,
      responses: [{ status: '200', headers: [], content: [{ mediaType: 'application/json', schema: 0 }] }],
    }],
    schemas: [
      { types: ['object'], required: ['id'], properties: [{ name: 'id', schema: 1 }, { name: 'name', schema: 2 }], readOnly: false, writeOnly: false },
      { types: ['integer'], required: [], properties: [], readOnly: false, writeOnly: false },
      { types: ['string'], required: [], properties: [], readOnly: false, writeOnly: false },
    ],
  });
});

test('collects HTTP methods and ignores path metadata and extensions', () => {
  const methods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
  const pathItem = { summary: 'Users', description: 'API', 'x-internal': {} };
  for (const method of methods) pathItem[method] = { responses: { 204: { description: 'Empty' } } };
  const model = parseOpenApi({ openapi: '3.1.0', paths: { '/z': {}, 'x-metadata': {}, '/a': pathItem } });
  assert.deepEqual(model.endpoints.map(({ method, path }) => [method, path]), methods.map(method => [method.toUpperCase(), '/a']));
  assert.deepEqual(model.endpoints[0].responses, [{ status: '204', headers: [], content: [] }]);
});

test('inherits parameters and overrides them by location and name', () => {
  const spec = { openapi: '3.0.3', components: { parameters: {
    Id: { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
  } }, paths: { '/users/{id}': {
    parameters: [
      { $ref: '#/components/parameters/Id' },
      { name: 'limit', in: 'query', schema: { type: 'string' } },
      { name: 'X-Client', in: 'header', schema: { type: 'string' } },
    ],
    get: { parameters: [
      { name: 'limit', in: 'query', required: true, schema: { type: 'integer' } },
      { name: 'id', in: 'query', schema: { type: 'string' } },
      { name: 'x-client', in: 'header', required: true, schema: { type: 'string' } },
      { name: 'session', in: 'cookie', content: { 'application/json': { schema: { type: 'string' } } } },
    ] },
  } } };
  const model = parseOpenApi(spec);
  const parameters = model.endpoints[0].parameters;
  assert.equal(parameters.length, 5);
  const limit = parameters.find(p => p.in === 'query' && p.name === 'limit');
  assert.equal(limit.required, true);
  assert.deepEqual(model.schemas[limit.schema].types, ['integer']);
  assert.equal(parameters.find(p => p.in === 'path').required, true);
  assert.equal(parameters.find(p => p.in === 'header').required, true);
  assert.equal(parameters.find(p => p.in === 'cookie').content[0].mediaType, 'application/json');
});

test('resolves path, request body, response and schema reference chains', () => {
  const spec = { openapi: '3.0.3', paths: { '/users': { $ref: '#/components/pathItems/Users' } }, components: {
    pathItems: { Users: { post: {
      requestBody: { $ref: '#/components/requestBodies/Create' },
      responses: { 201: { $ref: '#/components/responses/Created' }, default: { description: 'Error' } },
    } } },
    requestBodies: { Create: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Alias' } } } } },
    responses: { Created: { content: {
      'application/json': { schema: { $ref: '#/components/schemas/User' } },
      'text/plain': { schema: { type: 'string' } },
    } } },
    schemas: {
      Alias: { $ref: '#/components/schemas/User' },
      User: { type: 'object', required: ['name'], properties: {
        name: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } },
      } },
    },
  } };
  const model = parseOpenApi(spec);
  const endpoint = model.endpoints[0];
  assert.equal(endpoint.requestBody.required, true);
  const requestRef = model.schemas[endpoint.requestBody.content[0].schema];
  const alias = model.schemas[requestRef.ref];
  const user = model.schemas[alias.ref];
  assert.deepEqual(user.required, ['name']);
  assert.deepEqual(field(model, user, 'name').types, ['string']);
  assert.deepEqual(model.schemas[field(model, user, 'tags').items].types, ['string']);
  assert.equal(model.schemas[endpoint.responses[0].content[0].schema].ref, alias.ref);
  assert.equal(endpoint.responses[0].content.length, 2);
  assert.equal(endpoint.responses[1].status, 'default');
});

test('represents direct, mutual and alias-only cycles as finite schema graphs', () => {
  const spec = documentFor({ $ref: '#/components/schemas/Node' });
  spec.components = { schemas: {
    Node: { type: 'object', properties: {
      next: { $ref: '#/components/schemas/Node' }, other: { $ref: '#/components/schemas/Other' },
    } },
    Other: { type: 'array', items: { $ref: '#/components/schemas/Node' } },
  } };
  const model = parseOpenApi(spec);
  const nodeId = responseSchema(model).ref;
  const node = model.schemas[nodeId];
  assert.equal(field(model, node, 'next').ref, nodeId);
  const other = model.schemas[field(model, node, 'other').ref];
  assert.equal(model.schemas[other.items].ref, nodeId);
  assert.equal(model.schemas.length, 6);
  assert.doesNotThrow(() => JSON.stringify(model));
  spec.components.schemas.Node = { $ref: '#/components/schemas/Other' };
  spec.components.schemas.Other = { $ref: '#/components/schemas/Node' };
  const aliases = parseOpenApi(spec);
  const first = responseSchema(aliases).ref;
  assert.equal(aliases.schemas[aliases.schemas[first].ref].ref, first);
  assert.equal(aliases.schemas.length, 3);
});

test('preserves composition, nullable types and read/write visibility', () => {
  const spec = documentFor({
    allOf: [{ type: 'object', required: ['secret'], properties: {
      id: { type: 'integer', readOnly: true }, secret: { type: 'string', writeOnly: true },
    } }],
    oneOf: [{ type: 'string' }, { type: 'integer' }],
    anyOf: [{ type: 'number', nullable: true }, { type: 'boolean' }],
    additionalProperties: { type: 'string' },
  });
  const model = parseOpenApi(spec);
  const root = responseSchema(model);
  const base = model.schemas[root.allOf[0]];
  assert.equal(field(model, base, 'id').readOnly, true);
  assert.equal(field(model, base, 'secret').writeOnly, true);
  assert.deepEqual(model.schemas[root.anyOf[0]].types, ['null', 'number']);
  assert.deepEqual(root.oneOf.map(id => model.schemas[id].types), [['string'], ['integer']]);
  assert.deepEqual(model.schemas[root.additionalProperties].types, ['string']);
});

test('preserves 3.1 ref siblings, type unions and boolean schemas', () => {
  const spec = documentFor({
    $ref: '#/components/schemas/Base', type: ['string', 'null'],
    properties: { arbitrary: true, forbidden: false },
    prefixItems: [{ type: 'string' }], items: false,
    if: { type: 'string' }, then: true, else: false, not: { type: 'integer' },
  }, '3.1.0');
  spec.components = { schemas: { Base: { type: 'string' } } };
  const model = parseOpenApi(spec);
  const root = responseSchema(model);
  assert.deepEqual(root.types, ['null', 'string']);
  assert.deepEqual(model.schemas[root.ref].types, ['string']);
  assert.deepEqual(field(model, root, 'arbitrary'), { allowed: true });
  assert.deepEqual(model.schemas[root.items], { allowed: false });
  assert.deepEqual(model.schemas[root.prefixItems[0]].types, ['string']);
  assert.equal(model.schemas[root.then].allowed, true);
  assert.equal(model.schemas[root.else].allowed, false);
  spec.openapi = '3.0.3';
  assert.deepEqual(Object.keys(responseSchema(parseOpenApi(spec))), ['ref']);
});

test('decodes JSON Pointers and safely handles own prototype-named properties', () => {
  const spec = documentFor({ $ref: '#/components/schemas/a~1b~0c%20d' });
  spec.components = { schemas: { 'a/b~c d': { type: 'string' } } };
  let model = parseOpenApi(spec);
  assert.deepEqual(model.schemas[responseSchema(model).ref].types, ['string']);
  spec.components.schemas = JSON.parse('{"__proto__":{"type":"integer"}}');
  spec.paths['/users'].get.responses[200].content['application/json'].schema.$ref = '#/components/schemas/__proto__';
  model = parseOpenApi(spec);
  assert.deepEqual(model.schemas[responseSchema(model).ref].types, ['integer']);
  assert.equal(Object.prototype.type, undefined);
});

for (const reference of [
  'https://example.com/spec.json#/User', './other.json#/User', '#anchor',
  '#/missing', '#/constructor/prototype', '#/paths/__proto__', '#/bad~2escape', '#/%ZZ', 123,
]) {
  test(`rejects unsupported or invalid reference ${reference}`, () => {
    assert.throws(() => parseOpenApi(documentFor({ $ref: reference })), { status: 400 });
  });
}

test('rejects non-schema reference cycles and malformed structures', () => {
  assert.throws(() => parseOpenApi({ openapi: '3.0.3', paths: { '/users': { $ref: '#/paths/~1users' } } }), { status: 400 });
  for (const schema of [null, [], { type: 'invalid' }, { properties: [] }, { required: [3] }, { allOf: {} }]) {
    assert.throws(() => parseOpenApi(documentFor(schema)), { status: 400 });
  }
});

test('is repeatable, does not mutate input, and handles deep schemas iteratively', () => {
  const spec = documentFor({ type: 'string' });
  const before = JSON.stringify(spec);
  assert.deepEqual(parseOpenApi(spec), parseOpenApi(spec));
  assert.equal(JSON.stringify(spec), before);
  let schema = { type: 'string' };
  for (let depth = 0; depth < 12000; depth += 1) schema = { type: 'array', items: schema };
  const model = parseOpenApi(documentFor(schema));
  assert.equal(model.schemas.length, 12001);
  assert.doesNotThrow(() => JSON.stringify(model));
});

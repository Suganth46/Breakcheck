import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSpecs } from '@breakcheck/engine';

function specFor(schema, location = 'response') {
  const operation = { responses: {} };
  const content = { 'application/json': { schema } };
  if (location === 'request') operation.requestBody = { content };
  else operation.responses[200] = { content };
  return { openapi: '3.0.3', paths: { '/users': { post: operation } } };
}

function objectSchema(properties = {}, required = []) {
  return { type: 'object', properties, required };
}

function changeSummary(report) {
  return report.changes.map(({ type, field, severity }) => ({ type, field, severity }));
}

test('identical specs are unchanged and inputs are not mutated', () => {
  const spec = specFor(objectSchema({ id: { type: 'integer' } }));
  const original = JSON.stringify(spec);
  assert.deepEqual(compareSpecs(spec, structuredClone(spec)), {
    changes: [], summary: { total: 0, breaking: 0, warning: 0, safe: 0 },
  });
  assert.equal(JSON.stringify(spec), original);
});

test('removes endpoints by method and path and labels additions safe', () => {
  const from = { openapi: '3.0.3', paths: { '/users': { get: {}, post: {} } } };
  const to = { openapi: '3.0.3', paths: { '/users': { get: {} }, '/teams': { get: {} } } };
  const report = compareSpecs(from, to);
  assert.equal(report.summary.breaking, 1);
  assert.equal(report.summary.safe, 1);
  const removed = report.changes.find(change => change.type === 'endpoint_removed');
  assert.equal(removed.method, 'POST');
  assert.equal(removed.path, '/users');
  assert.equal(removed.severity, 'breaking');
});

test('a response field rename is a breaking removal and safe addition', () => {
  const report = compareSpecs(
    specFor(objectSchema({ oldName: { type: 'string' } })),
    specFor(objectSchema({ newName: { type: 'string' } })),
  );
  assert.deepEqual(changeSummary(report), [
    { type: 'field_added', field: 'newName', severity: 'safe' },
    { type: 'field_removed', field: 'oldName', severity: 'breaking' },
  ]);
  assert.equal(report.changes[1].location, 'response');
  assert.equal(report.changes[1].status, '200');
  assert.equal(report.changes[1].mediaType, 'application/json');
  assert.match(report.changes[1].message, /oldName.*removed/);
});

for (const location of ['request', 'response']) {
  test(`detects nested ${location} field and array item type changes`, () => {
    const from = specFor(objectSchema({ users: { type: 'array', items: objectSchema({ id: { type: 'integer' } }) } }), location);
    const to = structuredClone(from);
    const operation = to.paths['/users'].post;
    const content = location === 'request' ? operation.requestBody.content : operation.responses[200].content;
    content['application/json'].schema.properties.users.items.properties.id.type = 'string';
    const report = compareSpecs(from, to);
    assert.deepEqual(changeSummary(report), [{ type: 'type_changed', field: 'users[].id', severity: 'breaking' }]);
    assert.deepEqual(report.changes[0].before, ['integer']);
    assert.deepEqual(report.changes[0].after, ['string']);
  });
}

test('new required fields and existing optional inputs made required are breaking', () => {
  const from = specFor(objectSchema({ email: { type: 'string' } }), 'request');
  const to = specFor(objectSchema({ email: { type: 'string' }, name: { type: 'string' } }, ['email', 'name']), 'request');
  assert.deepEqual(changeSummary(compareSpecs(from, to)), [
    { type: 'input_required', field: 'email', severity: 'breaking' },
    { type: 'field_added', field: 'name', severity: 'breaking' },
  ]);
  const optional = compareSpecs(to, from);
  assert.equal(optional.summary.breaking, 0);
  assert.equal(optional.summary.safe, 2);
});

test('new optional request objects do not require their nested fields', () => {
  const from = specFor(objectSchema(), 'request');
  const to = specFor(objectSchema({ address: objectSchema({ city: { type: 'string' } }, ['city']) }), 'request');
  assert.deepEqual(changeSummary(compareSpecs(from, to)), [
    { type: 'field_added', field: 'address', severity: 'safe' },
  ]);
  const existing = specFor(objectSchema({ address: objectSchema({ city: { type: 'string' } }) }), 'request');
  assert.deepEqual(changeSummary(compareSpecs(existing, to)), [
    { type: 'input_required', field: 'address.city', severity: 'breaking' },
  ]);
});

test('detects new required parameters and required/type changes on inherited parameters', () => {
  const from = specFor(objectSchema());
  from.paths['/users'].parameters = [{ name: 'limit', in: 'query', schema: { type: 'integer' } }];
  const to = structuredClone(from);
  to.paths['/users'].post.parameters = [
    { name: 'limit', in: 'query', required: true, schema: { type: 'string' } },
    { name: 'token', in: 'header', required: true, schema: { type: 'string' } },
    { name: 'cursor', in: 'query', schema: { type: 'string' } },
  ];
  const report = compareSpecs(from, to);
  assert.equal(report.summary.breaking, 3);
  assert.equal(report.summary.safe, 1);
  assert.ok(report.changes.some(change => change.type === 'parameter_added' && change.field === 'token' && change.parameterIn === 'header'));
  assert.ok(report.changes.some(change => change.type === 'input_required' && change.field === 'limit'));
});

test('detects required request bodies and keeps optional new bodies safe', () => {
  const from = specFor(objectSchema());
  const to = structuredClone(from);
  to.paths['/users'].post.requestBody = { content: { 'application/json': { schema: objectSchema({ name: { type: 'string' } }, ['name']) } } };
  assert.equal(compareSpecs(from, to).summary.breaking, 0);
  const required = structuredClone(to);
  required.paths['/users'].post.requestBody.required = true;
  assert.equal(compareSpecs(from, required).summary.breaking, 1);
  assert.deepEqual(changeSummary(compareSpecs(to, required)), [{ type: 'input_required', field: '$', severity: 'breaking' }]);
});

test('uses method, response status and media type to isolate changes', () => {
  const from = specFor(objectSchema({ id: { type: 'integer' } }));
  from.paths['/users'].post.responses[400] = { content: { 'application/json': { schema: objectSchema({ error: { type: 'string' } }) } } };
  from.paths['/users'].post.responses[200].content['text/plain'] = { schema: { type: 'string' } };
  const to = structuredClone(from);
  delete to.paths['/users'].post.responses[400];
  delete to.paths['/users'].post.responses[200].content['text/plain'];
  const report = compareSpecs(from, to);
  assert.equal(report.summary.breaking, 2);
  assert.ok(report.changes.some(change => change.type === 'response_removed' && change.status === '400'));
  assert.ok(report.changes.some(change => change.type === 'media_type_removed' && change.mediaType === 'text/plain'));
});

test('inline and referenced schemas produce equivalent comparisons', () => {
  const schema = objectSchema({ id: { type: 'integer' } });
  const from = specFor(schema);
  const to = specFor({ $ref: '#/components/schemas/Alias' });
  to.components = { schemas: { Alias: { $ref: '#/components/schemas/User' }, User: schema } };
  assert.equal(compareSpecs(from, to).summary.total, 0);
});

test('compares recursive and shared schemas without losing usage paths', () => {
  const from = specFor(objectSchema({ billing: { $ref: '#/components/schemas/Node' }, shipping: { $ref: '#/components/schemas/Node' } }));
  from.components = { schemas: { Node: objectSchema({ name: { type: 'string' }, next: { $ref: '#/components/schemas/Node' } }) } };
  const to = structuredClone(from);
  to.components.schemas.Node.properties.name.type = 'integer';
  assert.deepEqual(compareSpecs(from, from).summary, { total: 0, breaking: 0, warning: 0, safe: 0 });
  const report = compareSpecs(from, to);
  assert.deepEqual(report.changes.map(change => change.field), ['billing.name', 'shipping.name']);
  assert.equal(report.summary.breaking, 2);
});

test('merges allOf properties and required lists without depending on branch order', () => {
  const from = specFor({ allOf: [objectSchema({ email: { type: 'string' } }), objectSchema({ id: { type: 'integer' } })] }, 'request');
  const reordered = structuredClone(from);
  reordered.paths['/users'].post.requestBody.content['application/json'].schema.allOf.reverse();
  assert.equal(compareSpecs(from, reordered).summary.total, 0);
  const to = structuredClone(from);
  to.paths['/users'].post.requestBody.content['application/json'].schema.allOf.push({ required: ['email'] });
  assert.deepEqual(changeSummary(compareSpecs(from, to)), [{ type: 'input_required', field: 'email', severity: 'breaking' }]);
});

test('unions ignore variant order and detect changed field types', () => {
  const from = specFor({ oneOf: [objectSchema({ value: { type: 'string' } }), objectSchema({ value: { type: 'integer' } })] });
  const to = structuredClone(from);
  to.paths['/users'].post.responses[200].content['application/json'].schema.oneOf.reverse();
  assert.equal(compareSpecs(from, to).summary.total, 0);
  to.paths['/users'].post.responses[200].content['application/json'].schema.oneOf[0].properties.value.type = 'boolean';
  assert.equal(compareSpecs(from, to).summary.breaking, 1);
});

test('respects readOnly and writeOnly fields in their request/response locations', () => {
  const schema = objectSchema({ id: { type: 'integer', readOnly: true }, secret: { type: 'string', writeOnly: true } });
  const empty = objectSchema();
  assert.deepEqual(compareSpecs(specFor(schema), specFor(empty)).changes.map(change => change.field), ['id']);
  const request = specFor(objectSchema({ id: { type: 'integer', readOnly: true } }, ['id']), 'request');
  assert.equal(compareSpecs(specFor(empty, 'request'), request).summary.total, 0);
});

test('handles nullability, primitive arrays, dictionaries and literal field punctuation', () => {
  const from = specFor(objectSchema({
    'a.b': { type: 'string' }, values: { type: 'array', items: { type: 'integer' } },
    labels: { type: 'object', additionalProperties: { type: 'string' } },
  }));
  const to = structuredClone(from);
  const properties = to.paths['/users'].post.responses[200].content['application/json'].schema.properties;
  properties['a.b'].nullable = true;
  properties.values.items.type = 'number';
  properties.labels.additionalProperties.type = 'integer';
  assert.deepEqual(compareSpecs(from, to).changes.map(change => change.field), ['["a.b"]', 'labels.*', 'values[]']);
});

test('handles unknown schemas and 3.1 booleans without mutating inputs', () => {
  const from = specFor(true);
  from.openapi = '3.1.0';
  const to = specFor(false);
  to.openapi = '3.1.0';
  assert.equal(compareSpecs(from, to).summary.breaking, 1);
  const schemaLess = structuredClone(from);
  delete schemaLess.paths['/users'].post.responses[200].content['application/json'].schema;
  assert.equal(compareSpecs(schemaLess, schemaLess).summary.total, 0);
});

test('deep schema comparison and repeated allOf references terminate', () => {
  let schema = { type: 'string' };
  for (let depth = 0; depth < 1500; depth += 1) schema = { type: 'array', items: schema };
  const deep = specFor(schema);
  assert.equal(compareSpecs(deep, deep).summary.total, 0);
  const repeated = specFor({ $ref: '#/components/schemas/Level25' });
  repeated.components = { schemas: { Level0: objectSchema({ id: { type: 'integer' } }) } };
  for (let level = 1; level <= 25; level += 1) {
    const previous = { $ref: '#/components/schemas/Level' + (level - 1) };
    repeated.components.schemas['Level' + level] = { allOf: [previous, structuredClone(previous)] };
  }
  assert.equal(compareSpecs(repeated, repeated).summary.total, 0);
});

test('reports required-field changes inside conditional schema branches', () => {
  const from = specFor({
    type: 'object', properties: { email: { type: 'string' } },
    if: { properties: { subscribed: { type: 'boolean' } } },
    then: objectSchema({ email: { type: 'string' } }),
    else: objectSchema({ name: { type: 'string' } }),
  }, 'request');
  from.openapi = '3.1.0';
  const to = structuredClone(from);
  const schema = to.paths['/users'].post.requestBody.content['application/json'].schema;
  schema.then.required = ['email'];
  schema.else.required = ['name'];
  const report = compareSpecs(from, to);
  assert.equal(report.summary.breaking, 2);
  assert.deepEqual(report.changes.map(change => [change.type, change.schemaBranch, change.field]), [
    ['input_required', 'else', 'name'], ['input_required', 'then', 'email'],
  ]);
  assert.equal(compareSpecs(from, structuredClone(from)).summary.total, 0);
});

test('another success status warns while removals still break and error additions stay safe', () => {
  const previous = specFor(objectSchema());
  const current = structuredClone(previous);
  const responses = current.paths['/users'].post.responses;
  responses[202] = { description: 'Accepted' };
  const warning = compareSpecs(previous, current);
  assert.deepEqual(warning.summary, { total: 1, breaking: 0, warning: 1, safe: 0 });
  assert.equal(warning.changes[0].severity, 'warning');
  assert.equal(warning.changes[0].status, '202');
  assert.equal(compareSpecs(current, previous).summary.breaking, 1);
  responses[400] = { description: 'Bad request' };
  delete responses[200];
  assert.deepEqual(compareSpecs(previous, current).summary, { total: 3, breaking: 1, warning: 1, safe: 1 });
});

test('declaring an already covered success status does not warn', () => {
  const previous = specFor(objectSchema());
  previous.paths['/users'].post.responses['2XX'] = { description: 'Success' };
  const current = structuredClone(previous);
  current.paths['/users'].post.responses[202] = { description: 'Accepted' };
  assert.deepEqual(compareSpecs(previous, current).summary, { total: 1, breaking: 0, warning: 0, safe: 1 });
});

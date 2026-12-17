import assert from 'node:assert/strict';
import test from 'node:test';
import { addImpactReport, compareSpecs, parseOpenApi } from '@breakcheck/engine';

function operation(post) {
  return { openapi: '3.1.0', paths: { '/orders': { post } } };
}

function spec(schema, location) {
  const body = { content: { 'application/json': { schema } } };
  return operation(location === 'request' ? { requestBody: body } : { responses: { 200: body } });
}

for (const [location, removed, added] of [
  ['request', 'breaking', 'safe'],
  ['response', 'safe', 'warning'],
]) {
  test(`${location} enum changes on a referenced field in a nested array`, () => {
    const from = spec({ type: 'array', items: { $ref: '#/components/schemas/Order' } }, location);
    from.components = { schemas: {
      Order: { type: 'object', properties: {
        state: { $ref: '#/components/schemas/State' },
        parent: { $ref: '#/components/schemas/Order' },
      } },
      State: { type: 'string', enum: ['pending', 'confirmed'] },
    } };
    const to = structuredClone(from);
    to.components.schemas.State.enum = ['confirmed', 'scheduled'];
    const original = structuredClone([from, to]);
    const { changes } = compareSpecs(from, to);
    assert.deepEqual(changes.map(c => [c.type, c.severity, c.field, c.enumValue]), [
      ['enum_value_removed', removed, '[].state', 'pending'],
      ['enum_value_added', added, '[].state', 'scheduled'],
    ]);
    assert.match(changes[0].message, /"pending"/);
    assert.match(changes[1].message, /"scheduled"/);
    assert.deepEqual([from, to], original);
  });

  test(`${location} distinguishes imposing and lifting an enum from adding individual values`, () => {
    const open = spec({ type: 'string' }, location);
    const limited = spec({ type: 'string', enum: ['new', 'old'] }, location);
    const restrict = compareSpecs(open, limited).changes;
    const lift = compareSpecs(limited, open).changes;
    assert.deepEqual(restrict.map(c => [c.type, c.severity]), [['enum_restricted', removed]]);
    assert.deepEqual(lift.map(c => [c.type, c.severity]), [['enum_unrestricted', added]]);
    assert.deepEqual(lift[0].enumValues, ['new', 'old']);
  });
}

test('enum membership ignores order, duplicates and object key order but preserves JSON types', () => {
  const values = list => spec({ enum: list }, 'request');
  const from = values([1, '1', true, null, { z: [1, 2], a: 'b' }]);
  const reordered = values([{ a: 'b', z: [1, 2] }, null, true, 1, '1', true]);
  assert.equal(compareSpecs(from, reordered).summary.total, 0);
  const to = values(['1', 'true', 'null', { a: 'b', z: [1, 2] }]);
  const { changes } = compareSpecs(from, to);
  assert.deepEqual(changes.filter(c => c.severity === 'breaking').map(c => c.enumValue), [1, null, true]);
  assert.deepEqual(changes.filter(c => c.severity === 'safe').map(c => c.enumValue), ['null', 'true']);
});

test('allOf intersects allowed values and alternatives combine finite enum branches', () => {
  const before = spec({ allOf: [{ enum: [1, 2, 3] }, { enum: [2, 3, 4] }] }, 'response');
  const same = spec({ anyOf: [{ enum: [2] }, { enum: [3] }] }, 'response');
  assert.equal(compareSpecs(before, same).summary.total, 0);
  const next = spec({ oneOf: [{ enum: [2, 3] }, { enum: [4] }] }, 'response');
  assert.deepEqual(compareSpecs(same, next).changes.map(c => [c.enumValue, c.severity]), [[4, 'warning']]);
});

test('query, path, cookie and header parameters respect request rules and operation overrides', () => {
  for (const kind of ['query', 'path', 'cookie', 'header']) {
    const from = operation({});
    from.paths['/orders'].parameters = [{ $ref: '#/components/parameters/State' }];
    from.components = { parameters: { State: { name: 'Mode', in: kind, schema: { enum: ['a', 'b'] } } } };
    const to = structuredClone(from);
    to.paths['/orders'].post.parameters = [{
      name: kind === 'header' ? 'MODE' : 'Mode', in: kind, schema: { enum: ['b', 'c'] },
    }];
    const field = kind === 'header' ? 'mode' : 'Mode';
    const { changes } = compareSpecs(from, to);
    assert.deepEqual(changes.map(c => [c.parameterIn, c.field, c.enumValue, c.severity]), [
      [kind, field, 'a', 'breaking'], [kind, field, 'c', 'safe'],
    ]);
  }
});

test('response header references resolve case-insensitively with matching status and usage', () => {
  const from = operation({ responses: { 200: { $ref: '#/components/responses/Order' } } });
  from.components = {
    responses: { Order: { headers: { 'X-State': { $ref: '#/components/headers/State' } } } },
    headers: { State: { schema: { $ref: '#/components/schemas/State' } } },
    schemas: { State: { enum: ['old', 'active'] } },
  };
  const to = structuredClone(from);
  to.components.responses.Order.headers = { 'x-state': { schema: { enum: ['active', 'new'] } } };
  const usage = { method: 'POST', path: '/orders', location: 'response', field: 'header:X-State' };
  const clients = ['header:X-State', 'state', 'other'].map((field, index) => ({
    id: index + 1, field_usage: [{ ...usage, field }],
  }));
  const result = addImpactReport(compareSpecs(from, to), clients);
  assert.deepEqual(result.changes.map(c => [c.status, c.field, c.enumValue, c.severity]), [
    ['200', 'header:x-state', 'old', 'safe'], ['200', 'header:x-state', 'new', 'warning'],
  ]);
  assert.deepEqual(result.changes[0].affected_clients, []);
  assert.deepEqual(result.changes[1].affected_clients.map(c => c.id), [1]);
});

test('media type schemas on header objects and parameters use the correct direction', () => {
  const document = value => {
    const content = { 'application/json': { schema: { enum: [value] } } };
    return operation({
      parameters: [{ name: 'x-state', in: 'header', content }],
      responses: { 201: { headers: { 'X-State': { content } } } },
    });
  };
  const comparison = compareSpecs(document(false), document(true));
  assert.deepEqual(comparison.summary, { total: 4, breaking: 1, warning: 1, safe: 2 });
  assert.ok(comparison.changes.every(c => c.mediaType === 'application/json'));
});

test('hidden fields and missing properties do not generate extra enum changes', () => {
  const document = (location, value) => spec({ properties: {
    hidden: { readOnly: location === 'request', writeOnly: location === 'response', enum: [value] },
  } }, location);
  for (const location of ['request', 'response']) {
    assert.equal(compareSpecs(document(location, 1), document(location, 2)).summary.total, 0);
    const withField = spec({ properties: { state: { enum: [1] } } }, location);
    assert.deepEqual(compareSpecs(spec({}, location), withField).changes.map(c => c.type), ['field_added']);
  }
});

test('invalid enum and non-local or circular header references are rejected', () => {
  assert.throws(() => parseOpenApi(spec({ enum: 'invalid' }, 'request')), { status: 400 });
  const header = ref => operation({ responses: { 200: { headers: { Mode: { $ref: ref } } } } });
  assert.throws(() => parseOpenApi(header('https://example.test/header')), /Only local/);
  assert.throws(() => parseOpenApi(header('#/paths/~1orders/post/responses/200/headers/Mode')), /Circular reference/);
});

test('request header matching ignores header casing but preserves nested field casing', () => {
  const header = states => operation({ parameters: [{
    in: 'header', name: 'X.App', schema: { properties: { State: { enum: states } } },
  }] });
  const usage = { method: 'POST', path: '/orders', location: 'request' };
  const clients = ['X.App.State', 'X.App.state'].map((field, index) => ({
    id: index + 1, field_usage: [{ ...usage, field }],
  }));
  const report = addImpactReport(compareSpecs(header([1, 2]), header([1])), clients);
  assert.deepEqual(report.changes[0].affected_clients.map(c => c.id), [1]);
});

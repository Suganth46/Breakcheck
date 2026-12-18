import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSpecs, responseExample } from '@breakcheck/engine';

function spec(required) {
  const schema = { type: 'object', required, properties: {
    nickname: { type: 'string' }, // Optional in both versions. Omit it from both fixtures.
    id: { type: 'integer', example: 9876 }, name: { type: 'string', default: 'private', examples: ['secret'] },
  } };
  return { openapi: '3.1.0', paths: { '/users': { get: { responses: {
    200: { content: { 'application/json': { schema } } },
  } } } } };
}
const shape = doc => doc.paths['/users'].get.responses[200].content['application/json'].schema;
const before = spec(['id', 'name']);
const after = spec(['name']);
const [change] = compareSpecs(before, after).changes;

test('the generated pair isolates the lost guarantee using only synthetic values', () => {
  const example = responseExample(before, after, change);
  const valid = (doc, body) => shape(doc).required.every(key => Object.hasOwn(body, key))
    && Object.entries(body).every(([key, value]) => {
      const type = shape(doc).properties[key].type;
      return type === 'integer' ? Number.isInteger(value) : typeof value === type;
    });
  assert.ok(valid(before, example.baseline));
  assert.ok(valid(after, example.candidate));
  assert.ok(!valid(before, example.candidate));
  assert.deepEqual(example.candidate, {name:'sample'});
  assert.deepEqual(example.baseline, {id:42, ...example.candidate});
  assert.doesNotMatch(JSON.stringify(example), /private|secret|9876/);
  assert.deepEqual(responseExample(before, after, change), example);
});

test('ambiguous, recursive, constrained and oversized examples decline explicitly', () => {
  for (const patch of [{status:'2XX'}, {mediaType:'text/plain'}, {schemaBranch:'anyOf'}]) {
    assert.ok(responseExample(before, after, {...change, ...patch}).reason);
  }
  for (const field of [{type:'integer', minimum:100}, {$ref:'#/components/schemas/User'}]) {
    const doc = structuredClone(after);
    shape(doc).properties.id = field;
    assert.ok(responseExample(before, doc, change).reason);
  }
  const many = structuredClone(after);
  shape(many).properties['a'.repeat(101)] = {type:'integer'};
  assert.match(responseExample(before, many, change).reason, /exceeds/);
});

test('quoted top-level paths omit the actual property and keep report notation', () => {
  for (const key of ['user-id', 'user.id', 'a"b', 'items[0]']) {
    const from = spec([key, 'name']);
    shape(from).properties[key] = {type:'integer'};
    const to = structuredClone(from);
    shape(to).required = ['name'];
    const [loss] = compareSpecs(from, to).changes;
    const example = responseExample(from, to, loss);
    assert.equal(example.field, `[${JSON.stringify(key)}]`);
    assert.deepEqual(example.baseline, { [key]:42, name:'sample' });
    assert.deepEqual(example.candidate, { name:'sample' });
  }
});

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

for (const key of ['minimum','maximum','minLength','maxLength','minItems','maxItems',
  'exclusiveMinimum','exclusiveMaximum','pattern','format']) {
  test(key + ' in both directions on inputs and outputs', () => {
    const text = ['format','pattern'].includes(key);
    const a = spec(text ? {} : { [key]: /max/i.test(key) ? 10 : 1 });
    const b = spec({ [key]: text ? 'date' : 5 });
    const severity = changes => changes.map(c => c.severity);
    assert.deepEqual(severity(diff(a,b)), ['breaking','safe']);
    assert.deepEqual(severity(diff(b,a)), ['safe','warning']);
    if (text) assert.deepEqual(severity(diff(b,spec({ [key]: 'date-time' }))), ['breaking','warning']);
    assert.match(diff(a,b)[0].message, /from .+ to .+/);
  });
}
test('exclusive bounds normalize across versions', () => {
  const a = { ...spec({ minimum: 0, exclusiveMinimum: true }), openapi: '3.0.3' };
  assert.deepEqual(diff(a, spec({ exclusiveMinimum: 0 })), []);
});

test('deprecated operations, parameters and fields include registered consumers and removal history', () => {
  const old = api({ deprecated: true, parameters: [{name:'id', in:'query', deprecated:true}] });
  const usage = {method:'POST',path:'/items',location:'request',field:'id'};
  const { changes } = addImpactReport(compareSpecs(api({}), old), [{id:1,field_usage:[usage]}]);
  assert.equal(changes.filter(c=>c.type==='deprecated' && c.affected_clients.length).length,2);
  assert.match(diff(old, api({}))[0].message, /previously deprecated/);
  assert.match(diff(old, api({}, {paths:{}}))[0].message, /previously deprecated/);
  assert.deepEqual(diff(spec({}),spec({deprecated:true})).map(c=>c.severity),['warning','warning']);
});

test('security overrides, new scopes, alternatives, and changed scheme definitions', () => {
  const secured = (security, name = 'key') => api({}, {
    paths: { '/public': { get: { security: [] } }, '/private': { post: {} } },
    security, components:{ securitySchemes:{ key:{ type:'apiKey',in:'header',name } } },
  });
  const key = secured([{key:[]}]);
  const scoped = secured([{key:[],oauth:['read']}]);
  assert.deepEqual(diff(secured([]),key).map(c => c.path), ['/private']);
  assert.equal(diff(key,scoped)[0].severity,'breaking');
  assert.equal(diff(scoped,key)[0].severity,'safe');
  assert.equal(diff(key,secured([{key:[]},{}]))[0].severity,'safe');
  assert.equal(diff(key,secured([{key:[]}], 'X-Token'))[0].severity,'breaking');
  assert.equal(diff(scoped,secured([{oauth:['write','read'],key:[]}]))[0].severity,'breaking');
});

test('only length and item minima default to zero', () => {
  for (const key of ['minItems', 'minLength']) {
    const zero = spec({ [key]: 0 });
    assert.deepEqual(diff(spec({}), zero), []);
    assert.deepEqual(diff(zero, spec({})), []);
    const one = spec({ [key]: 1 });
    assert.deepEqual(diff(zero, one).map(c => c.severity), ['breaking','safe']);
    assert.deepEqual(diff(one, zero).map(c => c.severity), ['safe','warning']);
  }
  for (const key of ['minimum', 'maxLength', 'maxItems']) {
    assert.equal(diff(spec({}), spec({ [key]: 0 }))[0].severity, 'breaking');
  }
});

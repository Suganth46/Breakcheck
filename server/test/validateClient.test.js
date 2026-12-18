import assert from 'node:assert/strict';
import test from 'node:test';
import { validateClient } from '../src/services/validateClient.js';

const client = {
  name: ' Web App ', owner_name: ' Alice ', owner_contact: ' #frontend ',
  field_usage: [{ method: ' get ', path: ' /users ', location: 'response', field: ' users[].id ' }],
};

test('normalizes client details and usage without accepting ownership fields or mutating input', () => {
  const input = { ...structuredClone(client), project_id: 999, user_id: 999 };
  input.field_usage[0].client_id = 999;
  const original = structuredClone(input);
  assert.deepEqual(validateClient(input), {
    name: 'Web App', owner_name: 'Alice', owner_contact: '#frontend',
    field_usage: [{ method: 'GET', path: '/users', location: 'response', field: 'users[].id' }],
  });
  assert.deepEqual(input, original);
});

test('creation defaults to empty usage while replacement requires an explicit usage array', () => {
  const { field_usage, ...details } = client;
  assert.deepEqual(validateClient(details).field_usage, []);
  assert.throws(() => validateClient(details, true), { status: 400 });
  assert.deepEqual(validateClient({ ...details, field_usage: [] }, true).field_usage, []);
});

const invalidClients = {
  'missing body': undefined,
  'null body': null,
  'array body': [],
  'empty name': { ...client, name: ' ' },
  'wrong name type': { ...client, name: 123 },
  'long name': { ...client, name: 'a'.repeat(101) },
  'missing owner': { ...client, owner_name: undefined },
  'long owner': { ...client, owner_name: 'a'.repeat(101) },
  'missing contact': { ...client, owner_contact: '' },
  'long contact': { ...client, owner_contact: 'a'.repeat(501) },
  'null usage': { ...client, field_usage: null },
  'non-array usage': { ...client, field_usage: {} },
  'invalid usage entry': { ...client, field_usage: [null] },
};
for (const [name, value] of Object.entries(invalidClients)) {
  test(`rejects ${name}`, () => assert.throws(() => validateClient(value), { status: 400 }));
}

for (const [name, patch] of Object.entries({
  'missing field': { field: undefined },
  'empty field': { field: ' ' },
  'invalid method': { method: 'EXEC' },
  'wrong method type': { method: [] },
  'invalid location': { location: 'body' },
  'invalid path': { path: 'users' },
  'null character': { field: 'id\u0000' },
  'unpaired surrogate': { field: '\ud800' },
})) {
  test(`rejects usage with ${name}`, () => {
    assert.throws(() => validateClient({ ...client, field_usage: [{ ...client.field_usage[0], ...patch }] }), { status: 400 });
  });
}

test('rejects normalized duplicates but allows distinct request/response usage', () => {
  const first = client.field_usage[0];
  const duplicate = { ...first, method: 'GET', path: '/users', field: 'users[].id' };
  assert.throws(() => validateClient({ ...client, field_usage: [first, duplicate] }), { status: 400 });
  const different = { ...duplicate, location: 'request' };
  assert.equal(validateClient({ ...client, field_usage: [first, different] }).field_usage.length, 2);
});

test('accepts boundaries, Unicode and field names used by comparison reports', () => {
  const input = {
    ...client, name: 'a'.repeat(100), owner_name: 'a'.repeat(100), owner_contact: 'a'.repeat(500),
    field_usage: ['$', '["a.b"]', 'labels.*', 'users[].id', '名字😀'].map(field => ({ ...client.field_usage[0], field })),
  };
  assert.equal(validateClient(input).field_usage.length, 5);
});

test('hosted usage rejects ambiguous selectors on requests and invalid responses', () => {
  const usage = {method:'GET',path:'/users',location:'response',field:'id',status:'200'};
  for (const patch of [{location:'request'}, {status:'600'}, {mediaType:'bad'}]) {
    assert.throws(() => validateClient({name:'App',owner_name:'Team',owner_contact:'contact',
      field_usage:[{...usage,...patch}]}), /response/);
  }
});

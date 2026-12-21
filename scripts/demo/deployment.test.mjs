import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connect, smoke } from './smoke.mjs';
import { configureDemo } from './configure-demo.mjs';

function fixture() {
  const calls = [];
  const writes = [];
  const result = {
    summary: { breaking: 1, safe: 1 }, impact: { affected_clients: 1 },
    changes: [{ type: 'field_removed', field: 'id', affected_clients: [{ name: 'Mobile App' }] }],
  };
  const settings = { variable: [], secret: [], homepage: '' };
  function gh(args, input) {
    const [type, action, name] = args;
    if (action === 'list') return JSON.stringify(settings[type]);
    if (action === 'view') return settings.homepage;
    writes.push({ args, input });
    if (type === 'repo') settings.homepage = args.at(-1);
    else settings[type].push({ name, value: args.at(-1) });
  }
  async function request(path, options = {}) {
    calls.push({ path, ...options });
    if (path === '/health') return { status: 'ok', database: 'connected' };
    if (path === '/auth/login') return { token: 'session' };
    if (path === '/projects') return { project: { id: 7 } };
    if (path.endsWith('/specs')) return { spec: { id: calls.length } };
    if (path.endsWith('/keys')) return { key: 'opaque', id: 9 };
    if (path.endsWith('/comparisons')) return options.method === 'POST'
      ? { comparison: { id: 1 } } : { comparisons: [{ id: 1, result }] };
  }
  return { gh, request, calls, result, writes, settings };
}

test('smoke accepts HTTPS and loopback HTTP and rejects unsafe origins', () => {
  for (const origin of ['https://api.example.test', 'http://localhost:8080/', 'http://[::1]']) {
    assert.equal(typeof connect(origin), 'function');
  }
  for (const origin of [undefined, 'http://api.example.test', 'https://name:pass@example.test',
    'https://example.test/api', 'https://example.test/?token=abc', 'file:///']) {
    assert.throws(() => connect(origin), /HTTPS/);
  }
});

test('smoke checks saved impact and cleans up only its own login on failure', async () => {
  const { request, calls, result } = fixture();
  result.impact.affected_clients = 0;
  await assert.rejects(smoke(request), /Mobile App/);
  assert.deepEqual(calls.slice(0, 3).map(call => call.path), ['/health', '/auth/register', '/auth/login']);
  assert.deepEqual(calls.filter(call => call.path.endsWith('/specs')).map(call => call.body.version),
    ['1.0.0', '2.0.0']);
  assert.equal(calls.at(-1).path, '/auth/account');
  assert.equal(calls.at(-1).method, 'DELETE');
  assert.equal(calls.at(-1).body.current_password, calls[1].body.password);
  assert.equal(calls.at(-1).token, 'session');
});

test('smoke stops before registration on unhealthy responses and never deletes on conflicts', async () => {
  const { request, calls } = fixture();
  await assert.rejects(smoke(async () => ({ status: 'ok', database: 'disconnected' })), /unavailable/);
  await assert.rejects(smoke(async path => {
    if (path === '/auth/register') throw new Error('conflict');
    return request(path);
  }), /conflict/);
  assert.deepEqual(calls.map(call => call.path), ['/health']);
});

test('setup sets the candidate and secret before enabling the URL and preserves an existing key', async () => {
  const { gh, request, writes, settings } = fixture();
  const verify = async key => assert.equal(key, 'opaque');
  await configureDemo(gh, request, login => assert.ok(login.password), verify);
  assert.equal(settings.homepage, 'https://breakcheck.netlify.app');
  assert.equal(writes[1].args.at(-1), 'samples/users-v1.json');
  assert.deepEqual(writes[2], { args: ['secret', 'set', 'BREAKCHECK_API_KEY'], input: 'opaque' });
  assert.deepEqual(writes[3].args, ['variable', 'set', 'BREAKCHECK_URL', '--body', 'https://breakcheck-api.onrender.com']);
  await configureDemo(gh, request, assert.fail, assert.fail);
  assert.equal(writes.length, 4);
});

test('setup stops before provisioning on a permissions error or a conflicting setting', async () => {
  const { gh, request, calls, settings, writes } = fixture();
  await assert.rejects(configureDemo(() => { throw new Error('403'); }, request), /403/);
  settings.variable.push({ name: 'BREAKCHECK_URL', value: 'https://other.example.test' });
  await assert.rejects(configureDemo(gh, request), /Review/);
  assert.deepEqual(calls, []);
  assert.deepEqual(writes, []);
});

test('failed secret upload revokes the new key and leaves the check disabled', async () => {
  const { gh, request, calls, settings } = fixture();
  await assert.rejects(configureDemo((args, input) => {
    if (input) throw new Error('403');
    return gh(args);
  }, request, () => {}, async () => {}), /403/);
  assert.deepEqual(calls.at(-1), {
    path: '/projects/7/keys', token: 'session', method: 'DELETE', body: { key_id: 9 },
  });
  assert.ok(!settings.variable.some(item => item.name === 'BREAKCHECK_URL'));
});

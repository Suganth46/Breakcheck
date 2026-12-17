import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
const { pool } = await import('../src/config/db.js');
const { createApiKey, revokeApiKey, findApiKey, hashApiKey } = await import('../src/services/apiKeys.js');
const { authenticateApiKey } = await import('../src/middleware/apiKey.js');
const { checkSpec } = await import('../src/services/ci.js');
const query = pool.query;
afterEach(() => { pool.query = query; });

test('creates distinct high entropy keys and stores only their hashes', async () => {
  const hashes = [];
  pool.query = async (sql, values) => {
    assert.match(sql, /user_id = \$2/);
    assert.deepEqual(values.slice(0, 2), [7, 8]);
    hashes.push(values[2]);
    return { rows: [{ id: 1, project_id: 7 }] };
  };
  const first = await createApiKey(7, 8);
  const second = await createApiKey(7, 8);
  assert.match(first.key, /^bc_[a-f0-9]{64}$/);
  assert.notEqual(first.key, second.key);
  assert.equal(hashes[0], hashApiKey(first.key));
  assert.notEqual(hashes[0], first.key);
  assert.equal(first.key_hash, undefined);
});

test('malformed keys never query the database', async () => {
  pool.query = async () => { throw new Error('Unexpected query'); };
  for (const value of ['', 'jwt', 'bc_invalid', 'bc_' + 'g'.repeat(64)]) assert.equal(await findApiKey(value), null);
});

test('authentication uses the key identity and only accepts active keys', async () => {
  pool.query = async (sql, values) => {
    assert.match(sql, /revoked_at IS NULL/);
    assert.equal(values[0], hashApiKey('bc_' + 'a'.repeat(64)));
    return { rows: [{ id: 1, project_id: 7, user_id: 8 }] };
  };
  const req = { get: () => 'Bearer bc_' + 'a'.repeat(64), body: { project_id: 999, user_id: 999 } };
  let called = false;
  await authenticateApiKey(req, {}, () => { called = true; });
  assert.equal(called, true);
  assert.equal(req.apiKey.project_id, 7);
  pool.query = async () => ({ rows: [] });
  await assert.rejects(authenticateApiKey(req, {}, () => {}), { status: 401 });
  await assert.rejects(authenticateApiKey({ get: () => undefined }, {}, () => {}), { status: 401 });
});

test('revocation is scoped to the owner and project and unknown IDs return 404', async () => {
  pool.query = async (sql, values) => {
    assert.deepEqual(values, [7, 8, 9]);
    assert.match(sql, /p.user_id = \$2/);
    assert.match(sql, /COALESCE/);
    return { rows: [] };
  };
  await assert.rejects(revokeApiKey(7, 8, 9), { status: 404 });
});

test('CI rejects invalid baseline IDs and missing candidate specs', async () => {
  pool.query = async () => { throw new Error('Unexpected query'); };
  for (const from of [0, -1, '1', 1.5, null]) await assert.rejects(checkSpec({}, { from, content: {} }), { status: 400 });
  await assert.rejects(checkSpec({}, {}), { status: 400 });
});

test('CI reads a scoped baseline and returns impact without writing', async () => {
  const before = { openapi: '3.0.3', paths: { '/users': { get: {} } } };
  let calls = 0;
  pool.query = async (sql, values) => {
    assert.match(sql.trim(), /^SELECT/);
    calls++;
    if (calls === 1) {
      assert.deepEqual(values, [7, 8, 2]);
      return { rows: [{ id: 2, version: '1.0', content: before }] };
    }
    return { rows: [{ id: 3, name: 'Mobile', owner_name: 'Alex', owner_contact: 'alex@example.test', field_usage: [{ method: 'GET', path: '/users', location: 'response', field: '$' }] }] };
  };
  const report = await checkSpec({ project_id: 7, user_id: 8 }, { from: 2, content: { openapi: '3.0.3', paths: {} }, project_id: 999 });
  assert.equal(report.result.summary.breaking, 1);
  assert.equal(report.result.impact.affected_clients, 1);
  assert.equal(calls, 2);
});

test('CI defaults to the pinned project baseline and reports when it is unset', async () => {
  pool.query = async (sql, values) => {
    assert.equal(values[2], null);
    assert.match(sql, /s.id = COALESCE\(\$3::integer, p.baseline_spec_id\)/);
    assert.doesNotMatch(sql, /ORDER BY/);
    return { rows: [] };
  };
  await assert.rejects(checkSpec({ project_id: 7, user_id: 8 }, { content: { openapi: '3.0.3', paths: {} } }), { status: 404 });
});

test('key listing selects only owner-scoped public metadata', async () => {
  const { listApiKeys } = await import('../src/services/apiKeys.js');
  const metadata = { id: 1, label: 'CI', created_at: '2026-12-02', revoked_at: null, last_used_at: null };
  pool.query = async (sql, values) => {
    assert.doesNotMatch(sql.split('FROM')[0], /key_hash|\*/);
    assert.match(sql, /p.id = \$1 AND p.user_id = \$2/);
    assert.deepEqual(values, [7, 8]);
    return { rows: [metadata] };
  };
  assert.deepEqual(await listApiKeys(7, 8), [metadata]);
});

test('key creation normalizes an optional label and sets no-store', async () => {
  const { issueKey } = await import('../src/controllers/apiKeys.js');
  pool.query = async (sql, values) => {
    assert.equal(values[3], 'CI production');
    return { rows: [{ id: 1, label: values[3] }] };
  };
  let output;
  const res = { set(name, value) { assert.deepEqual([name, value], ['Cache-Control', 'no-store']); },
    status(code) { assert.equal(code, 201); return this; }, json(value) { output = value; } };
  await issueKey({ project: { id: 7 }, user: { id: 8 }, body: { label: ' CI production ' } }, res);
  assert.equal(output.label, 'CI production');
  assert.match(output.key, /^bc_[a-f0-9]{64}$/);
});

test('invalid key labels are rejected before persistence', async () => {
  const { issueKey } = await import('../src/controllers/apiKeys.js');
  pool.query = async () => { throw new Error('Unexpected query'); };
  for (const label of [42, [], {}, 'a'.repeat(101), 'bad\u0000label', '\ud800']) {
    await assert.rejects(issueKey({ body: { label } }, {}), { status: 400 });
  }
});

test('authentication updates last-used time only for an active key', async () => {
  pool.query = async sql => {
    assert.match(sql, /UPDATE api_keys k SET last_used_at = CURRENT_TIMESTAMP/);
    assert.match(sql, /k.revoked_at IS NULL/);
    assert.match(sql, /p.id = k.project_id/);
    return { rows: [] };
  };
  assert.equal(await findApiKey('bc_' + 'a'.repeat(64)), null);
});

test('CI returns warning counts and the registered apps that consume the response', async () => {
  const before = { openapi: '3.0.3', paths: { '/users': { get: { responses: { 200: {} } } } } };
  const content = structuredClone(before);
  content.paths['/users'].get.responses[202] = {};
  const client = { id: 3, name: 'Mobile', field_usage: [{ method: 'GET', path: '/users', location: 'response', field: 'id' }] };
  pool.query = async sql => ({ rows: sql.includes('FROM specs') ? [{ id: 2, content: before }] : [client] });
  const { result } = await checkSpec({ project_id: 7, user_id: 8 }, { content });
  assert.deepEqual(result.summary, { total: 1, breaking: 0, warning: 1, safe: 0 });
  assert.equal(result.impact.warning_changes, 1);
  assert.equal(result.changes[0].affected_clients[0].name, 'Mobile');
});

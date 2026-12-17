import assert from 'node:assert/strict';
import test from 'node:test';
process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
const { pool } = await import('../src/config/db.js');
const { compareVersions } = await import('../src/controllers/comparisons.js');
const { checkSpec } = await import('../src/services/ci.js');
const { uploadSpec } = await import('../src/controllers/specs.js');

test('same-spec comparison returns 400 without accessing the database', async t => {
  const connect = t.mock.method(pool, 'connect', async () => { throw new Error('Unexpected database call'); });
  await assert.rejects(compareVersions({ body: { from: 7, to: 7 } }, {}), {
    status: 400, message: 'from and to must be different spec IDs', expose: true,
  });
  assert.equal(connect.mock.callCount(), 0);
});

test('uploads and CI reject unsupported OpenAPI versions before database access', async t => {
  const query = t.mock.method(pool, 'query', async () => { throw new Error('Unexpected database call'); });
  for (const content of [
    { openapi: 'banana', paths: {} },
    { swagger: '1.2', paths: {} },
    { openapi: '3.2.0', paths: {} },
    'openapi: 3.2.0\npaths: {}',
  ]) {
    const req = { body: { version: '1.0', content }, project: { id: 7 }, user: { id: 8 } };
    await assert.rejects(uploadSpec(req, {}), { status: 400, expose: true });
    await assert.rejects(checkSpec({ project_id: 7, user_id: 8 }, { content }), { status: 400, expose: true });
  }
  assert.equal(query.mock.callCount(), 0);
});

test('history gives old reports zero warnings without inventing missing impact data', async t => {
  const { findComparisonsByProject } = await import('../src/services/comparisons.js');
  const summary = { total: 1, breaking: 1, safe: 0 };
  const impact = { affected_clients: 2, unmatched_breaking_changes: 0 };
  t.mock.method(pool, 'query', async () => ({ rows: [{ result: { summary, impact } }, { result: { summary } }] }));
  const rows = await findComparisonsByProject(1, 2);
  assert.deepEqual(rows[0].result.summary, { ...summary, warning: 0 });
  assert.deepEqual(rows[0].result.impact, { ...impact, warning_changes: 0 });
  assert.equal(rows[1].result.summary.warning, 0);
  assert.equal(rows[1].result.impact, undefined);
});

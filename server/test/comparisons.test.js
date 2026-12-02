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
    { swagger: '2.0', paths: {} },
    { openapi: '3.2.0', paths: {} },
    'openapi: 3.2.0\npaths: {}',
  ]) {
    const req = { body: { version: '1.0', content }, project: { id: 7 }, user: { id: 8 } };
    await assert.rejects(uploadSpec(req, {}), { status: 400, expose: true });
    await assert.rejects(checkSpec({ project_id: 7, user_id: 8 }, { content }), { status: 400, expose: true });
  }
  assert.equal(query.mock.callCount(), 0);
});

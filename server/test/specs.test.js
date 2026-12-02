import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
const { pool } = await import('../src/config/db.js');
const { findSpecsByProject, findSpecById } = await import('../src/services/specs.js');
const { getSpec, listSpecs } = await import('../src/controllers/specs.js');
const metadata = { id: 4, project_id: 7, version: '1.0', created_at: '2026-12-02T00:00:00Z' };
const fullSpec = { ...metadata, content: { openapi: '3.0.3', paths: {} } };

test('spec list selects only metadata for project members in history order', async t => {
  t.mock.method(pool, 'query', async (sql, values) => {
    const selected = sql.split('FROM')[0];
    assert.doesNotMatch(selected, /content|\*/);
    for (const field of ['s.id', 's.project_id', 's.version', 's.created_at']) assert.ok(selected.includes(field));
    assert.match(sql, /p.user_id = \$2/);
    assert.match(sql, /project_members pm/);
    assert.match(sql, /ORDER BY s.created_at DESC, s.id DESC/);
    assert.deepEqual(values, [7, 8]);
    return { rows: [metadata] };
  });
  assert.deepEqual(await findSpecsByProject(7, 8), [metadata]);
  let body;
  await listSpecs({ project: { id: 7 }, user: { id: 8 } }, { json: value => { body = value; } });
  assert.deepEqual(body, { specs: [metadata] });
  assert.equal(Object.hasOwn(body.specs[0], 'content'), false);
});

test('full-spec lookup is parameterized and scoped to project membership and spec', async t => {
  t.mock.method(pool, 'query', async (sql, values) => {
    assert.match(sql, /s.content/);
    assert.match(sql, /p.id = \$1 AND \(p.user_id = \$2 OR EXISTS/);
    assert.match(sql, /project_members pm/);
    assert.match(sql, /\) AND s.id = \$3/);
    assert.deepEqual(values, [7, 8, 4]);
    return { rows: [fullSpec] };
  });
  assert.deepEqual(await findSpecById(7, 8, 4), fullSpec);
  let body;
  await getSpec({ params: { specId: '4' }, project: { id: 7 }, user: { id: 8 } }, { json: value => { body = value; } });
  assert.deepEqual(body, { spec: fullSpec });
});

test('unknown or foreign specs return 404', async t => {
  t.mock.method(pool, 'query', async () => ({ rows: [] }));
  await assert.rejects(getSpec({ params: { specId: '99' }, project: { id: 7 }, user: { id: 8 } }, {}), { status: 404 });
});

test('invalid spec IDs are rejected before a lookup', async t => {
  const query = t.mock.method(pool, 'query', async () => { throw new Error('Unexpected lookup'); });
  for (const specId of ['0', '-1', '1.5', '1e2', '01', 'abc', '2147483648', '1 OR 1=1']) {
    await assert.rejects(getSpec({ params: { specId } }, {}), { status: 400, message: 'Invalid spec ID' });
  }
  assert.equal(query.mock.callCount(), 0);
});

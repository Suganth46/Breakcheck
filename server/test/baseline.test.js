import assert from 'node:assert/strict';
import test from 'node:test';
process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
const { pool } = await import('../src/config/db.js');
const { setProjectBaseline } = await import('../src/services/projects.js');
const { updateBaseline } = await import('../src/controllers/projects.js');
const { checkSpec } = await import('../src/services/ci.js');

test('baseline update is scoped to project editors and a spec in the same project', async t => {
  t.mock.method(pool, 'query', async (sql, values) => {
    assert.deepEqual(values, [7, 8, 9]);
    assert.match(sql, /p.user_id = \$2/);
    assert.match(sql, /pm.role = 'editor'/);
    assert.match(sql, /s.project_id = p.id AND s.id = \$3/);
    return { rows: [{ id: 7, baseline_spec_id: 9 }] };
  });
  let result;
  await updateBaseline({ project: { id: 7 }, user: { id: 8 }, body: { spec_id: 9, user_id: 999 } }, { json: value => { result = value; } });
  assert.deepEqual(result, { project: { id: 7, baseline_spec_id: 9 } });
});

test('baseline update rejects invalid IDs without accessing the database', async t => {
  const query = t.mock.method(pool, 'query', async () => { throw new Error('Unexpected query'); });
  for (const spec_id of [undefined, null, 0, -1, '1', 1.5, 2147483648]) {
    await assert.rejects(updateBaseline({ body: { spec_id } }, {}), { status: 400 });
  }
  assert.equal(query.mock.callCount(), 0);
});

test('missing or foreign specs and a deleted spec return 404', async t => {
  t.mock.method(pool, 'query', async () => ({ rows: [] }));
  await assert.rejects(setProjectBaseline(7, 8, 9), { status: 404 });
  t.mock.method(pool, 'query', async () => { throw Object.assign(new Error('Foreign key'), { code: '23503', constraint: 'projects_baseline_spec_fkey' }); });
  await assert.rejects(setProjectBaseline(7, 8, 9), { status: 404 });
});

test('CI requires a selected baseline when from is omitted', async t => {
  t.mock.method(pool, 'query', async (sql, values) => {
    assert.deepEqual(values, [7, 8, null]);
    assert.match(sql, /COALESCE\(\$3::integer, p.baseline_spec_id\)/);
    return { rows: [] };
  });
  await assert.rejects(checkSpec({ project_id: 7, user_id: 8 }, { content: { openapi: '3.1.0', paths: {} } }), {
    status: 404, message: 'No CI baseline is set. Select a project baseline or provide from.',
  });
});

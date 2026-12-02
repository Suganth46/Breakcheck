import assert from 'node:assert/strict';
import test from 'node:test';
process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
const { pool } = await import('../src/config/db.js');
const { updateProject, deleteProject } = await import('../src/controllers/projects.js');
const { updateSpec, deleteSpec } = await import('../src/controllers/specs.js');
const req = { project: { id: 7 }, user: { id: 8 }, params: { specId: '9' } };
function response() {
  return { code: 200, body: undefined, ended: false,
    json(body) { this.body = body; }, status(code) { this.code = code; return this; }, end() { this.ended = true; } };
}

test('PATCH project trims the name, scopes the owner and returns the project', async t => {
  t.mock.method(pool, 'query', async (sql, values) => {
    assert.match(sql, /WHERE id = \$1 AND user_id = \$2/);
    assert.deepEqual(values, [7, 8, 'New name']);
    return { rows: [{ id: 7, name: 'New name', baseline_spec_id: 9 }] };
  });
  const res = response();
  await updateProject({ ...req, body: { name: ' New name ', user_id: 99 } }, res);
  assert.equal(res.body.project.name, 'New name');
});

test('DELETE project scopes ownership and returns 204', async t => {
  t.mock.method(pool, 'query', async (sql, values) => {
    assert.match(sql, /DELETE FROM projects WHERE id = \$1 AND user_id = \$2/);
    assert.deepEqual(values, [7, 8]);
    return { rows: [{ id: 7 }] };
  });
  const res = response();
  await deleteProject(req, res);
  assert.equal(res.code, 204);
  assert.equal(res.ended, true);
});

test('PATCH spec changes only the label and requires project editor access', async t => {
  t.mock.method(pool, 'query', async (sql, values) => {
    assert.match(sql, /UPDATE specs s SET version = \$4 FROM projects p/);
    assert.match(sql, /s.project_id = p.id AND p.id = \$1 AND \(p.user_id = \$2 OR EXISTS/);
    assert.match(sql, /pm.role = 'editor'/);
    assert.match(sql, /\) AND s.id = \$3/);
    assert.deepEqual(values, [7, 8, 9, 'v2']);
    return { rows: [{ id: 9, project_id: 7, version: 'v2' }] };
  });
  const res = response();
  await updateSpec({ ...req, body: { version: ' v2 ', content: { overwrite: true } } }, res);
  assert.equal(res.body.spec.version, 'v2');
});

test('DELETE spec requires project editor access and returns 204', async t => {
  t.mock.method(pool, 'query', async (sql, values) => {
    assert.match(sql, /DELETE FROM specs s USING projects p/);
    assert.match(sql, /s.project_id = p.id AND p.id = \$1 AND \(p.user_id = \$2 OR EXISTS/);
    assert.match(sql, /pm.role = 'editor'/);
    assert.match(sql, /\) AND s.id = \$3/);
    assert.deepEqual(values, [7, 8, 9]);
    return { rows: [{ id: 9 }] };
  });
  const res = response();
  await deleteSpec(req, res);
  assert.equal(res.code, 204);
});

test('all mutations return 404 when a resource is missing or not owned', async t => {
  t.mock.method(pool, 'query', async () => ({ rows: [] }));
  for (const action of [updateProject, deleteProject, updateSpec, deleteSpec]) {
    await assert.rejects(action({ ...req, body: { name: 'New', version: 'New' } }, response()), { status: 404 });
  }
});

test('duplicate version names return 409', async t => {
  t.mock.method(pool, 'query', async () => { throw { code: '23505', constraint: 'specs_project_id_version_key' }; });
  await assert.rejects(updateSpec({ ...req, body: { version: 'exists' } }, response()), { status: 409, message: 'Version already exists in this project' });
});

test('invalid names and spec IDs never reach SQL', async t => {
  const query = t.mock.method(pool, 'query', async () => { throw new Error('Unexpected query'); });
  for (const value of [undefined, null, '', ' ', 42, 'a'.repeat(101), 'bad\u0000name']) {
    await assert.rejects(updateProject({ ...req, body: { name: value } }, response()), { status: 400 });
    await assert.rejects(updateSpec({ ...req, body: { version: value } }, response()), { status: 400 });
  }
  for (const specId of ['0', '-1', '1.5', '1e2', 'bad', '2147483648']) {
    for (const action of [updateSpec, deleteSpec]) {
      await assert.rejects(action({ ...req, params: { specId }, body: { version: 'valid' } }, response()), { status: 400 });
    }
  }
  assert.equal(query.mock.callCount(), 0);
});

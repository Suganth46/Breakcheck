import assert from 'node:assert/strict';
import test from 'node:test';
process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
const { requireProjectRole } = await import('../src/middleware/project.js');

function runRoleGuard(role, minimumRole) {
  let continued = false;
  requireProjectRole(minimumRole)(
    { project: { role } },
    {},
    () => { continued = true; },
  );
  return continued;
}

test('project roles enforce viewer, editor, and owner privilege levels', () => {
  for (const [role, minimumRole] of [
    ['viewer', 'viewer'],
    ['editor', 'viewer'],
    ['editor', 'editor'],
    ['owner', 'viewer'],
    ['owner', 'editor'],
    ['owner', 'owner'],
  ]) {
    assert.equal(runRoleGuard(role, minimumRole), true);
  }
  for (const [role, minimumRole] of [
    ['viewer', 'editor'],
    ['viewer', 'owner'],
    ['editor', 'owner'],
  ]) {
    assert.throws(() => runRoleGuard(role, minimumRole), { status: 403 });
  }
});

test('missing or unknown project roles are denied', () => {
  assert.throws(() => requireProjectRole('editor')({}, {}, () => {}), { status: 403 });
  assert.throws(() => runRoleGuard('unknown', 'viewer'), { status: 403 });
});

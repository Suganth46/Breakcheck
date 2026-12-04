import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcrypt';

process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
const { pool } = await import('../src/config/db.js');
const { authenticateUser } = await import('../src/services/users.js');
const knownHash = await bcrypt.hash('test-password', 12);
const user = {
  id: 7, name: 'Alex', email: 'alex@example.test', password_hash: knownHash,
  created_at: '2026-12-02T00:00:00Z',
};

for (const known of [true, false]) {
  test(`failed login for ${known ? 'known' : 'unknown'} email calls bcrypt once and returns the same error`, async t => {
    t.mock.method(pool, 'query', async (sql, values) => {
      assert.match(sql, /WHERE email = \$1/);
      assert.deepEqual(values, ['alex@example.test']);
      return { rows: known ? [user] : [] };
    });
    const compare = t.mock.method(bcrypt, 'compare', async () => false);
    await assert.rejects(authenticateUser('alex@example.test', 'wrong-password'), {
      message: 'Invalid email or password', status: 401, expose: true,
    });
    assert.equal(compare.mock.callCount(), 1);
    const [password, hash] = compare.mock.calls[0].arguments;
    assert.equal(password, 'wrong-password');
    assert.equal(bcrypt.getRounds(hash), 12);
    if (known) assert.equal(hash, knownHash);
    else assert.notEqual(hash, knownHash);
  });
}

test('unknown accounts reuse a fixed dummy hash and cannot authenticate even if it matches', async t => {
  t.mock.method(pool, 'query', async () => ({ rows: [] }));
  const compare = t.mock.method(bcrypt, 'compare', async () => true);
  for (const email of ['first@example.test', 'second@example.test']) {
    await assert.rejects(authenticateUser(email, 'any-password'), { status: 401 });
  }
  assert.equal(compare.mock.callCount(), 2);
  const firstHash = compare.mock.calls[0].arguments[1];
  assert.equal(firstHash, compare.mock.calls[1].arguments[1]);
  assert.equal(bcrypt.getRounds(firstHash), 12);
});

test('valid login still returns user details without the hash', async t => {
  t.mock.method(pool, 'query', async () => ({ rows: [user] }));
  assert.deepEqual(await authenticateUser(user.email, 'test-password'), {
    id: user.id, name: user.name, email: user.email, created_at: user.created_at, token_version: 0,
  });
});

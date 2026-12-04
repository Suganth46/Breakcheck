import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
const { authenticate } = await import('../src/middleware/auth.js');
const { pool } = await import('../src/config/db.js');
const secret = process.env.JWT_SECRET;

async function runMiddleware(authorization) {
  const req = {
    get: () => authorization,
    body: { user_id: 999 },
  };
  let error;
  let calls = 0;
  await authenticate(req, {}, (value) => {
    error = value;
    calls += 1;
  });
  assert.equal(calls, 1);
  return { req, error };
}

test('uses the verified subject as the user ID', async t => {
  t.mock.method(pool, 'query', async () => ({ rows: [{ id: 42, token_version: 0 }] }));
  const token = jwt.sign({}, secret, { subject: '42', expiresIn: '1h' });
  const { req, error } = await runMiddleware(`Bearer ${token}`);
  assert.equal(error, undefined);
  assert.deepEqual(req.user, { id: 42 });
  assert.equal((await runMiddleware(`bearer ${token}`)).error, undefined);
});

const validToken = jwt.sign({}, secret, { subject: '42', expiresIn: '1h' });
const invalidHeaders = {
  missing: undefined,
  empty: '',
  'wrong scheme': `Basic ${validToken}`,
  'empty bearer': 'Bearer ',
  'extra token': `Bearer ${validToken} extra`,
  malformed: 'Bearer invalid',
  'wrong signature': `Bearer ${jwt.sign({}, randomBytes(32), { subject: '42', expiresIn: '1h' })}`,
  expired: `Bearer ${jwt.sign({}, secret, { subject: '42', expiresIn: -1 })}`,
  'no expiry': `Bearer ${jwt.sign({}, secret, { subject: '42' })}`,
  'no subject': `Bearer ${jwt.sign({}, secret, { expiresIn: '1h' })}`,
  'invalid subject': `Bearer ${jwt.sign({}, secret, { subject: '0', expiresIn: '1h' })}`,
  'unsafe subject': `Bearer ${jwt.sign({}, secret, { subject: '9007199254740992', expiresIn: '1h' })}`,
  'wrong algorithm': `Bearer ${jwt.sign({}, secret, { subject: '42', expiresIn: '1h', algorithm: 'HS384' })}`,
  'unsigned token': `Bearer ${jwt.sign({}, null, { subject: '42', expiresIn: '1h', algorithm: 'none' })}`,
  'not active yet': `Bearer ${jwt.sign({}, secret, { subject: '42', expiresIn: '1h', notBefore: '1h' })}`,
};

for (const [name, header] of Object.entries(invalidHeaders)) {
  test(`rejects ${name} with 401`, async () => {
    const { req, error } = await runMiddleware(header);
    assert.equal(error.status, 401);
    assert.equal(req.user, undefined);
  });
}

test('deleted users and revoked token versions cannot authenticate', async t => {
  let rows = [];
  t.mock.method(pool, 'query', async () => ({ rows }));
  assert.equal((await runMiddleware(`Bearer ${validToken}`)).error.status, 401);
  rows = [{ id: 42, token_version: 1 }];
  assert.equal((await runMiddleware(`Bearer ${validToken}`)).error.status, 401);
  const updated = jwt.sign({ ver: 1 }, secret, { subject: '42', expiresIn: '1h' });
  assert.equal((await runMiddleware(`Bearer ${updated}`)).error, undefined);
});

test('renewed tokens keep the absolute session deadline and hide internal fields', async () => {
  const { createSession, sessionLifetime } = await import('../src/services/sessions.js');
  const start = Math.floor(Date.now() / 1000) - sessionLifetime + 120;
  const result = createSession({ id: 42, email: 'user@example.test', token_version: 3, password_hash: 'hidden' }, start);
  const claims = jwt.verify(result.token, secret);
  assert.equal(claims.session_started_at, start);
  assert.equal(claims.exp, start + sessionLifetime);
  assert.equal(claims.ver, 3);
  assert.equal(result.user.token_version, undefined);
  assert.equal(result.user.password_hash, undefined);
  assert.throws(() => createSession({ id: 42 }, start - 121), { status: 401 });
  const pastLimit = jwt.sign({ session_started_at: start - 121 }, secret, { subject: '42', expiresIn: '1h' });
  assert.equal((await runMiddleware(`Bearer ${pastLimit}`)).error.status, 401);
});

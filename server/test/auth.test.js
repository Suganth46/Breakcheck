import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = randomBytes(32).toString('hex');
const { authenticate } = await import('../src/middleware/auth.js');
const secret = process.env.JWT_SECRET;

function runMiddleware(authorization) {
  const req = {
    get: () => authorization,
    body: { user_id: 999 },
  };
  let error;
  let calls = 0;
  authenticate(req, {}, (value) => {
    error = value;
    calls += 1;
  });
  assert.equal(calls, 1);
  return { req, error };
}

test('uses the verified subject as the user ID', () => {
  const token = jwt.sign({}, secret, { subject: '42', expiresIn: '1h' });
  const { req, error } = runMiddleware(`Bearer ${token}`);
  assert.equal(error, undefined);
  assert.deepEqual(req.user, { id: 42 });
  assert.equal(runMiddleware(`bearer ${token}`).error, undefined);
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
  test(`rejects ${name} with 401`, () => {
    const { req, error } = runMiddleware(header);
    assert.equal(error.status, 401);
    assert.equal(req.user, undefined);
  });
}

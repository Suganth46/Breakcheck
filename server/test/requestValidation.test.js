import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import bcrypt from 'bcrypt';

process.env.DATABASE_URL = 'postgresql://localhost/breakcheck_unit_test';
process.env.JWT_SECRET = 'test-secret-for-security-middleware';
process.env.TRUST_PROXY_HOPS = '1';
const { pool } = await import('../src/config/db.js');
const { app } = await import('../src/app.js');

test('security headers are set and failed login attempts are rate limited', async t => {
  assert.equal(app.get('trust proxy'), 1);
  const query = t.mock.method(pool, 'query', async (_sql, values) => {
    assert.deepEqual(values, ['missing@example.test']);
    return { rows: [] };
  });
  const compare = t.mock.method(bcrypt, 'compare', async () => false);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());

  const origin = `http://127.0.0.1:${server.address().port}`;
  let response;
  for (let attempt = 0; attempt < 11; attempt += 1) {
    response = await fetch(`${origin}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.10',
      },
      body: JSON.stringify({ email: 'missing@example.test', password: 'wrong-password' }),
    });
    if (attempt === 0) {
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(response.headers.has('content-security-policy'));
      assert.equal(response.status, 401);
    }
  }
  assert.equal(response.status, 429);
  assert.equal(query.mock.callCount(), 10);
  assert.equal(compare.mock.callCount(), 10);
  const seconds = Number(response.headers.get('retry-after'));
  assert.ok(Number.isInteger(seconds) && seconds > 0 && seconds <= 900);
  assert.deepEqual(await response.json(), {
    error: `Too many authentication attempts. Please try again in ${seconds} seconds.`,
    retry_after_seconds: seconds,
  });

  response = await fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '198.51.100.11',
    },
    body: JSON.stringify({ email: 'missing@example.test', password: 'wrong-password' }),
  });
  assert.equal(response.status, 401);
  assert.equal(query.mock.callCount(), 11);
});

test('successful logins preserve both budgets and registration has its own limit', async t => {
  t.mock.method(pool, 'query', async (_sql, [email]) => ({ rows: [{ id: 1, name: 'User', email, password_hash: 'hash' }] }));
  t.mock.method(bcrypt, 'compare', async password => password === 'correct-password');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  async function send(path, body, ip = '198.51.100.20') {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
      body: JSON.stringify(body),
    });
    await response.json();
    return response;
  }
  const login = (email, password = 'correct-password', ip) => send('login', { email, password }, ip);
  // Exceed both old limits and the new IP ceiling without consuming the budget.
  for (let i = 0; i < 105; i++) assert.equal((await login('shared@example.test')).status, 200);
  for (let i = 0; i < 10; i++) {
    assert.equal((await login(i % 2 ? ' SHARED@EXAMPLE.TEST ' : 'shared@example.test', 'wrong')).status, 401);
  }
  const blocked = await login('shared@example.test');
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal((await login('shared@example.test', 'correct-password', '198.51.100.21')).status, 200);
  assert.equal((await login('another@example.test')).status, 200);

  for (let i = 0; i < 10; i++) {
    assert.equal((await send('register', { name: '', email: 'new@example.test', password: 'password' })).status, 400);
  }
  assert.equal((await send('register', {})).status, 429);
  assert.equal((await login('another@example.test')).status, 200);
});

test('IP ceiling limits failures spread across different email addresses', async t => {
  const query = t.mock.method(pool, 'query', async () => ({ rows: [] }));
  t.mock.method(bcrypt, 'compare', async () => false);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  for (let i = 0; i <= 100; i++) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.30' },
      body: JSON.stringify({ email: `spray${i}@example.test`, password: 'wrong' }),
    });
    await response.json();
    assert.equal(response.status, i < 100 ? 401 : 429);
  }
  assert.equal(query.mock.callCount(), 100);
});

test('request body schemas reject missing and invalid field types', async () => {
  const { validateBody } = await import('../src/middleware/validateBody.js');
  for (const body of [null, [], {}, { content: null }, { content: [] }]) {
    let error;
    validateBody({ properties: { content: 'object' }, required: ['content'] })(
      { body }, {}, value => { error = value; },
    );
    assert.equal(error.status, 400);
  }

  let called = false;
  validateBody({ properties: { field_usage: 'array' }, required: ['field_usage'] })(
    { body: { field_usage: [] } }, {}, error => {
      assert.equal(error, undefined);
      called = true;
    },
  );
  assert.equal(called, true);

  called = false;
  validateBody({ properties: { content: ['object', 'string'] }, required: ['content'] })(
    { body: { content: 'openapi: 3.0.3\npaths: {}' } }, {}, error => {
      assert.equal(error, undefined);
      called = true;
    },
  );
  assert.equal(called, true);
});

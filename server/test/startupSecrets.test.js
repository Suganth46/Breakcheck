import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const publicDefault = 'breakcheck-local-development-secret-change-me';
function check(secret, mode = 'production') {
  return spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./src/config/auth.js')"], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8',
    env: { ...process.env, NODE_ENV: mode, JWT_SECRET: secret },
  });
}

test('production refuses empty, short and known public JWT secrets at startup', () => {
  for (const value of ['', 'short', publicDefault, ` ${publicDefault} `]) {
    const child = check(value);
    assert.equal(child.status, 1);
    assert.match(child.stderr, /JWT_SECRET/);
  }
});

test('production accepts a generated secret and development allows its explicit local default', () => {
  assert.equal(check(randomBytes(32).toString('hex')).status, 0);
  assert.equal(check(publicDefault, 'development').status, 0);
});

test('database configuration accepts separate PG variables and rejects missing credentials', () => {
  const env = { ...process.env, DATABASE_URL: '', PGHOST: 'localhost', PGDATABASE: 'test', PGUSER: 'test', PGPASSWORD: randomBytes(32).toString('base64') };
  const run = variables => spawnSync(process.execPath, ['--input-type=module', '-e', "const { pool } = await import('./src/config/db.js'); await pool.end()"], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8', env: variables,
  });
  assert.equal(run(env).status, 0);
  const missing = run({ ...env, PGPASSWORD: '' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /PGPASSWORD/);
});

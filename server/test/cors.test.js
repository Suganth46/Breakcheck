import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import express from 'express';
import cors from 'cors';
import { createCorsOptions } from '../src/config/cors.js';

function allowed(env, origin) {
  let result;
  createCorsOptions(env).origin(origin, (error, value) => {
    assert.equal(error, null);
    result = value;
  });
  return result;
}

test('CORS defaults closed and only explicit development enables the Vite origin', () => {
  for (const NODE_ENV of [undefined, 'test', 'production']) {
    assert.equal(allowed({ NODE_ENV }, 'http://localhost:5173'), false);
  }
  assert.equal(allowed({ NODE_ENV: 'development' }, 'http://localhost:5173'), 'http://localhost:5173');
  assert.equal(allowed({ NODE_ENV: 'development' }, 'http://localhost:5174'), false);
  assert.equal(allowed({ NODE_ENV: 'development', CORS_ORIGINS: '' }, 'http://localhost:5173'), false);
  assert.equal(allowed({ NODE_ENV: 'development', CORS_ORIGINS: 'https://app.example.test' }, 'http://localhost:5173'), false);
  assert.equal(allowed({ CORS_ORIGINS: 'https://app.example.test' }, undefined), false);
  assert.equal(allowed({ CORS_ORIGINS: ' https://app.example.test, http://localhost:5174 ' }, 'http://localhost:5174'), 'http://localhost:5174');
});

test('invalid origin configuration prevents application startup', () => {
  for (const CORS_ORIGINS of ['*', 'null', 'https://*.example.test', 'not-a-url', 'ftp://example.test',
    'https://example.test/', 'https://example.test/path', 'https://user:password@example.test',
    'https://example.test?query', 'https://example.test#hash', ',https://example.test', 'https://example.test,']) {
    assert.throws(() => createCorsOptions({ CORS_ORIGINS }), /CORS_ORIGINS/);
  }
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./src/app.js')"], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8',
    env: { ...process.env, CORS_ORIGINS: '*', DATABASE_URL: 'postgresql://localhost/test',
      JWT_SECRET: 'test-only-cors-startup-secret-32-bytes' },
  });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /CORS_ORIGINS/);
});

test('allowed origins get exact CORS headers; unknown origins and preflights get none', async () => {
  const app = express();
  app.use(cors(createCorsOptions({ CORS_ORIGINS: 'https://app.example.test,http://localhost:5173' })));
  app.all('/resource', (req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/resource`;
    for (const origin of [undefined, 'null', 'https://evil.example.test', 'https://app.example.test.evil.test', 'https://app.example.test:444', 'https://app.example.test', 'http://localhost:5173']) {
      for (const method of ['GET', 'OPTIONS']) {
        const response = await fetch(url, { method, headers: {
          ...(origin ? { Origin: origin } : {}),
          ...(method === 'OPTIONS' ? { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } : {}),
        } });
        const isAllowed = ['https://app.example.test', 'http://localhost:5173'].includes(origin);
        assert.equal(response.headers.get('access-control-allow-origin'), isAllowed ? origin : null);
        if (isAllowed) {
          assert.match(response.headers.get('vary'), /Origin/);
          if (method === 'OPTIONS') {
            assert.equal(response.status, 204);
            assert.match(response.headers.get('access-control-allow-headers'), /authorization/);
          }
        } else {
          assert.equal([...response.headers.keys()].some(key => key.startsWith('access-control-')), false);
          assert.equal(response.status, 200);
        }
        await response.text();
      }
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parse } from 'yaml';

const blueprint = parse(await readFile(new URL('../../render.yaml', import.meta.url), 'utf8'));
const web = blueprint.services.find(service => service.type === 'web');
const env = Object.fromEntries(web.envVars.map(({ key, ...config }) => [key, config]));

test('Render uses the server Dockerfile and a private database in the same region', () => {
  const db = blueprint.databases.find(item => item.name === env.DATABASE_URL.fromDatabase.name);
  assert.equal(env.DATABASE_URL.fromDatabase.property, 'connectionString');
  assert.equal(web.runtime, 'docker');
  assert.equal(web.rootDir, '.');
  assert.equal(web.dockerfilePath, './server/Dockerfile');
  assert.equal(web.dockerContext, '.');
  assert.equal(web.healthCheckPath, '/health');
  assert.equal(web.plan, 'free');
  assert.equal(db.plan, 'free');
  assert.ok(web.region);
  assert.equal(db.region, web.region);
  assert.deepEqual(db.ipAllowList, []);
  assert.equal(web.disk, undefined);
});

test('Render generates the signing key and asks for the exact dashboard origin', () => {
  assert.deepEqual(env.JWT_SECRET, { generateValue: true });
  assert.deepEqual(env.CORS_ORIGINS, { sync: false });
  assert.equal(env.NODE_ENV.value, 'production');
  assert.equal(env.BREAKCHECK_INIT_SCHEMA.value, 'true');
  assert.equal(env.TRUST_PROXY_HOPS.value, '1');
  assert.equal(env.BREAKCHECK_OWNER_WEBHOOK_URL, undefined);
  assert.equal(env.BREAKCHECK_WEBHOOK_SECRET, undefined);
});

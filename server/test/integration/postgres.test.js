import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import pg from 'pg';
import { prepareSchema } from '../../src/config/schema.js';

// Never fall back to the application's DATABASE_URL or a local .env file.
const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required; use a disposable PostgreSQL test database.');

test('API and SQL work against PostgreSQL', { timeout: 60000 }, async t => {
  const schema = `breakcheck_test_${randomBytes(12).toString('hex')}`;
  const identifier = pg.escapeIdentifier(schema);
  const admin = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 });
  let pool;
  let server;
  let created = false;
  try {
    await admin.connect();
    // Identifiers cannot be SQL parameters. This name is generated and quoted.
    await admin.query(`CREATE SCHEMA ${identifier}`);
    created = true;
    const url = new URL(databaseUrl);
    url.searchParams.set('options', `-c search_path=${schema}`);
    process.env.DATABASE_URL = url.toString();
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.BREAKCHECK_OWNER_WEBHOOK_URL = '';
    process.env.TRUST_PROXY_HOPS = '1';
    ({ pool } = await import('../../src/config/db.js'));
    await prepareSchema(pool);
    const { app } = await import('../../src/app.js');
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    async function request(method, path, token, body, expected = 200, headers = {}) {
      const response = await fetch(origin + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const result = response.status === 204 ? null : await response.json();
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
      return result;
    }
    const specs = await Promise.all([1, 2].map(async version => JSON.parse(
      await readFile(new URL(`../../../samples/users-v${version}.json`, import.meta.url), 'utf8'),
    )));
    const password = randomBytes(16).toString('hex');
    const usage = field => ({ method: 'GET', path: '/users/{id}', location: 'response', field });
    const details = { name: 'Mobile', owner_name: 'Alex', owner_contact: 'alex@example.test', field_usage: [usage('id')] };
    let alice, bob, carol, dave, project, otherProject, from, to, otherSpec, client, comparison, key;
    let base;

    await t.test('fresh database startup connects before health checks pass', async () => {
      const health = await request('GET', '/health');
      assert.deepEqual(health, { status: 'ok', database: 'connected' });
      assert.deepEqual(await request('GET', '/api/health'), health);
      assert.equal((await pool.query('SELECT id FROM users')).rowCount, 0);
    });

    await t.test('sandbox compares without authentication or storage', async () => {
      const [from,to] = specs.map(s => JSON.stringify(s));
      const {result} = await request('POST','/api/sandbox',null,{from,to});
      assert.equal(result.summary.breaking,1);
      assert.equal((await pool.query('SELECT id FROM specs')).rowCount,0);
      await request('POST','/api/sandbox',null,{from,to:'bad'},400);
      await request('POST','/api/sandbox',null,{from,to:'x'.repeat(2097152)},413);
    });

    await t.test('register/login persist users and enforce unique email', async () => {
      for (const name of ['Alice', 'Bob', 'Carol', 'Dave']) {
        const email = `${name.toLowerCase()}@example.test`;
        const { user } = await request('POST', '/api/auth/register', null, { name, email, password }, 201);
        assert.equal(user.email, email);
        assert.equal(user.password_hash, undefined);
        const login = await request('POST', '/api/auth/login', null, { email, password });
        assert.equal(login.user.id, user.id);
        if (name === 'Alice') alice = login;
        else if (name === 'Bob') bob = login;
        else if (name === 'Carol') carol = login;
        else dave = login;
      }
      await request('POST', '/api/auth/register', null, { name: 'Duplicate', email: 'ALICE@example.test', password }, 409);
      await request('POST', '/api/auth/login', null, { email: 'alice@example.test', password: 'wrong-password' }, 401);
      const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [alice.user.id]);
      assert.notEqual(rows[0].password_hash, password);
      assert.match(rows[0].password_hash, /^\$2[ab]\$/);
    });

    await t.test('upgrade a pre-review schema and preserve registered users on restart', async () => {
      // This test uses a dedicated disposable schema.
      await pool.query('ALTER TABLE clients DROP COLUMN review');
      await pool.query('ALTER TABLE field_usage DROP COLUMN status, DROP COLUMN media_type');
      await prepareSchema(pool);
      await pool.query('SELECT review FROM clients LIMIT 0');
      await pool.query('SELECT status, media_type FROM field_usage LIMIT 0');
      await pool.query(await readFile(new URL('../../migrations/139_response_variants.sql', import.meta.url), 'utf8'));
      await prepareSchema(pool);
      const { rows } = await pool.query('SELECT email FROM users WHERE id = $1', [alice.user.id]);
      assert.equal(rows[0].email, 'alice@example.test');
    });

    await t.test('successful logins preserve the budget while repeated email failures are limited', async () => {
      for (let i = 0; i < 12; i++) {
        await request('POST', '/api/auth/login', null, { email: 'bob@example.test', password });
      }
      for (let i = 0; i < 10; i++) {
        await request('POST', '/api/auth/login', null, {
          email: i % 2 ? ' BOB@EXAMPLE.TEST ' : 'bob@example.test', password: 'wrong-password',
        }, 401);
      }
      await request('POST', '/api/auth/login', null, { email: 'bob@example.test', password }, 429);
      const owner = await request('POST', '/api/auth/login', null, { email: 'bob@example.test', password },
        200, { 'X-Forwarded-For': '192.0.2.47' });
      assert.equal(owner.user.id, bob.user.id);
      await request('POST', '/api/auth/login', null, { email: 'alice@example.test', password });
    });

    await t.test('projects use the JWT owner and specs enforce unique project/version', async () => {
      ({ project } = await request('POST', '/api/projects', alice.token, { name: 'API', user_id: bob.user.id }, 201));
      assert.equal(project.user_id, alice.user.id);
      assert.equal(project.role, 'owner');
      ({ project: otherProject } = await request('POST', '/api/projects', bob.token, { name: 'Other API' }, 201));
      base = `/api/projects/${project.id}`;
      assert.deepEqual((await request('GET', '/api/projects', bob.token)).projects.map(p => p.id), [otherProject.id]);
      const empty = (await request('GET', '/api/projects', alice.token)).projects[0];
      assert.equal(empty.version_count, 0);
      assert.equal(empty.client_count, 0);
      assert.equal(empty.latest_comparison, null);
      assert.equal(empty.baseline_spec_id, null);
      ({ spec: from } = await request('POST', `${base}/specs`, alice.token, { version: 'v1', content: specs[0] }, 201));
      ({ spec: to } = await request('POST', `${base}/specs`, alice.token, { version: 'v2', content: specs[1] }, 201));
      await request('POST', `${base}/specs`, alice.token, { version: 'v1', content: specs[1] }, 409);
      ({ spec: otherSpec } = await request('POST', `/api/projects/${otherProject.id}/specs`, bob.token, { version: 'v1', content: specs[0] }, 201));
      assert.equal((await request('GET', `${base}/specs`, alice.token)).specs.length, 2);
      assert.deepEqual((await request('GET', `${base}/specs/${from.id}`, alice.token)).spec.content, specs[0]);
      await request('PUT', `${base}/baseline`, alice.token, { spec_id: from.id });
      await request('PUT', `${base}/baseline`, alice.token, { spec_id: otherSpec.id }, 404);
    });

    await t.test('comparison saves JSONB with registered client impact', async () => {
      ({ client } = await request('POST', `${base}/clients`, alice.token, { ...details, reviewed_version: "1.0" }, 201));
      ({ comparison } = await request('POST', `${base}/comparisons`, alice.token, { from: from.id, to: to.id }, 201));
      assert.equal(comparison.result.coverage[0].revision, '1.0');
      assert.equal(comparison.result.coverage[0].fresh, true);
      assert.equal(comparison.from_version, 'v1');
      assert.equal(comparison.to_version, 'v2');
      assert.deepEqual(comparison.result.summary, { total: 2, breaking: 1, warning: 0, safe: 1 });
      assert.equal(comparison.result.impact.affected_clients, 1);
      assert.equal(comparison.result.changes.find(c => c.type === 'field_removed').affected_clients[0].id, client.id);
      assert.deepEqual((await request('GET', `${base}/comparisons`, alice.token)).comparisons, [comparison]);
      await request('POST', `${base}/comparisons`, alice.token, { from: from.id, to: otherSpec.id }, 404);
      assert.equal((await request('GET', `${base}/comparisons`, alice.token)).comparisons.length, 1);
      // Exercise the composite FK independently of the service's ownership checks.
      await assert.rejects(pool.query(
        'INSERT INTO comparisons (project_id, from_spec_id, to_spec_id, result, from_version, to_version) VALUES ($1, $2, $3, $4, $5, $6)',
        [project.id, from.id, otherSpec.id, '{}', 'v1', 'v1'],
      ), { code: '23503' });
      key = await request('POST', `${base}/keys`, alice.token, { label: 'Integration' }, 201);
    });

    await t.test('sharing is owner-controlled, report-specific and immediately revocable', async () => {
      const path = `${base}/comparisons/${comparison.id}/share`;
      await request('POST', path, bob.token, {}, 404);
      const body = await request('POST', path, alice.token, {}, 201);
      const url = '/api/shared/' + comparison.id;
      const shared = await request('POST', url, null, body);
      assert.equal(shared.comparison.project_id, undefined);
      const { coverage, ...publicResult } = comparison.result;
      assert.ok(coverage);
      assert.deepEqual(shared.comparison.result, publicResult);
      await request('POST', url + '0', null, body, 404);
      await request('DELETE', path, alice.token, undefined, 204);
      await request('POST', url, null, body, 404);
    });

    await t.test('project summaries count independently and select the latest saved comparison', async () => {
      const summary = async () => (await request('GET', '/api/projects', alice.token)).projects[0];
      const first = await summary();
      assert.equal(first.version_count, 2);
      assert.equal(first.client_count, 1);
      assert.equal(first.baseline_spec_id, from.id);
      assert.deepEqual(first.latest_comparison, {
        id: comparison.id, created_at: first.latest_comparison.created_at,
        breaking: 1, warning: 0, affected_clients: 1,
      });
      assert.equal(new Date(first.latest_comparison.created_at).toISOString(), comparison.created_at);
      const { client: extraClient } = await request('POST', `${base}/clients`, alice.token, { ...details, name: 'Web' }, 201);
      const extraIds = [];
      try {
        for (const [createdAt, result] of [
          [null, { summary: { breaking: 0 }, impact: { affected_clients: 0 } }],
          ['2000-01-01T00:00:00Z', { summary: { breaking: 99 }, impact: { affected_clients: 99 } }],
        ]) {
          const { rows } = await pool.query(
            `INSERT INTO comparisons (project_id, from_version, to_version, result, created_at)
             VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz,
               (SELECT created_at FROM comparisons WHERE id = $6))) RETURNING id`,
            [project.id, 'old', 'new', result, createdAt, comparison.id],
          );
          extraIds.push(rows[0].id);
        }
        const latest = await summary();
        assert.equal(latest.version_count, 2);
        assert.equal(latest.client_count, 2);
        assert.equal(latest.latest_comparison.id, extraIds[0]);
        assert.equal(latest.latest_comparison.breaking, 0);
        assert.equal(latest.latest_comparison.warning, 0);
        assert.equal(latest.latest_comparison.affected_clients, 0);
        // Older saved reports must not imply zero affected apps when impact is absent.
        await pool.query('UPDATE comparisons SET result = $1 WHERE id = $2',
          [{ summary: { breaking: 2 } }, extraIds[0]]);
        assert.equal((await summary()).latest_comparison.affected_clients, null);
        const foreign = (await request('GET', '/api/projects', bob.token)).projects;
        assert.equal(foreign.length, 1);
        assert.equal(foreign[0].id, otherProject.id);
        assert.equal(foreign[0].version_count, 1);
        assert.equal(foreign[0].client_count, 0);
        assert.equal(foreign[0].latest_comparison, null);
      } finally {
        await pool.query('DELETE FROM comparisons WHERE id = ANY($1::int[])', [extraIds]);
        await request('DELETE', `${base}/clients/${extraClient.id}`, alice.token, undefined, 204);
      }
    });

    await t.test('project roles share data and block unauthorized changes', async () => {
      const { member: editor } = await request('POST', `${base}/members`, alice.token, {
        email: carol.user.email, role: 'editor',
      }, 201);
      const { member: viewer } = await request('POST', `${base}/members`, alice.token, {
        email: dave.user.email, role: 'viewer',
      }, 201);
      assert.equal(editor.id, carol.user.id);
      assert.equal(viewer.id, dave.user.id);

      const { projects } = await request('GET', '/api/projects', carol.token);
      assert.equal(projects.find(item => item.id === project.id).role, 'editor');
      for (const user of [carol, dave]) {
        const shared = (await request('GET', '/api/projects', user.token)).projects;
        assert.equal(shared.length, 1);
        assert.equal(shared[0].version_count, 2);
        assert.equal(shared[0].client_count, 1);
        assert.equal(shared[0].latest_comparison.breaking, 1);
        assert.equal(shared[0].latest_comparison.affected_clients, 1);
      }
      assert.equal((await request('GET', `${base}/specs`, carol.token)).specs.length, 2);
      assert.equal((await request('GET', `${base}/specs/${from.id}`, dave.token)).spec.content.openapi, '3.0.3');
      assert.equal((await request('GET', `${base}/comparisons`, dave.token)).comparisons.length, 1);
      await request('GET', `${base}/keys`, dave.token, undefined, 403);
      const { members } = await request('GET', `${base}/members`, dave.token);
      assert.deepEqual(members.map(item => item.role).sort(), ['editor', 'owner', 'viewer']);

      const { spec: temporarySpec } = await request('POST', `${base}/specs`, carol.token, {
        version: 'team-temp', content: specs[1],
      }, 201);
      await request('DELETE', `${base}/specs/${temporarySpec.id}`, carol.token, undefined, 204);
      const temporaryClient = await request('POST', `${base}/clients`, carol.token, {
        ...details, name: 'Temporary editor client',
      }, 201);
      await request('DELETE', `${base}/clients/${temporaryClient.client.id}`, carol.token, undefined, 204);

      const viewerWrites = [
        ['POST', '/specs', { version: 'blocked', content: specs[0] }],
        ['PATCH', `/specs/${from.id}`, { version: 'blocked' }],
        ['DELETE', `/specs/${from.id}`],
        ['POST', '/comparisons', { from: from.id, to: to.id }],
        ['POST', '/clients', details],
        ['PUT', `/clients/${client.id}`, details],
        ['DELETE', `/clients/${client.id}`],
        ['PUT', '/baseline', { spec_id: to.id }],
        ['PATCH', '', { name: 'Blocked' }],
        ['DELETE', ''],
        ['POST', '/keys', { label: 'Blocked' }],
        ['DELETE', '/keys', { key_id: key.id }],
        ['POST', '/members', { email: bob.user.email, role: 'editor' }],
        ['PATCH', `/members/${editor.id}`, { role: 'viewer' }],
        ['DELETE', `/members/${editor.id}`],
      ];
      for (const [method, path, body] of viewerWrites) {
        await request(method, `${base}${path}`, dave.token, body, 403);
      }

      for (const [method, path, body] of [
        ['GET', '/keys'],
        ['POST', '/keys', { label: 'Blocked' }],
        ['PATCH', '', { name: 'Blocked' }],
        ['DELETE', ''],
        ['POST', '/members', { email: bob.user.email, role: 'viewer' }],
        ['PATCH', `/members/${viewer.id}`, { role: 'editor' }],
        ['DELETE', `/members/${viewer.id}`],
      ]) {
        await request(method, `${base}${path}`, carol.token, body, 403);
      }

      await request('GET', `${base}/keys`, carol.token, undefined, 403);
      await request('POST', `${base}/members`, alice.token, {
        email: 'unknown@example.test', role: 'viewer',
      }, 404);
      await request('POST', `${base}/members`, alice.token, {
        email: alice.user.email, role: 'viewer',
      }, 400);
      await request('POST', `${base}/members`, alice.token, {
        email: carol.user.email, role: 'viewer',
      }, 409);
      await request('PATCH', `${base}/members/not-an-id`, alice.token, { role: 'editor' }, 400);
      await request('PATCH', `${base}/members/${viewer.id}`, alice.token, { role: 'editor' });
      assert.equal((await request('GET', `${base}/members`, alice.token)).members
        .find(item => item.id === viewer.id).role, 'editor');
      await request('DELETE', `${base}/members/${viewer.id}`, alice.token, undefined, 204);
      assert.deepEqual((await request('GET', '/api/projects', dave.token)).projects, []);
      await request('GET', `${base}/specs`, dave.token, undefined, 404);
    });

    await t.test('another user cannot read or mutate project resources', async () => {
      const cases = [
        ['GET', '/specs'], ['GET', `/specs/${from.id}`],
        ['POST', '/specs', { version: 'v3', content: specs[0] }],
        ['PATCH', `/specs/${from.id}`, { version: 'stolen' }], ['DELETE', `/specs/${from.id}`],
        ['GET', '/comparisons'], ['POST', '/comparisons', { from: from.id, to: to.id }],
        ['GET', '/members'],
        ['GET', '/clients'], ['GET', `/clients/${client.id}`], ['GET', '/clients/usage-options'],
        ['POST', '/clients', details], ['PUT', `/clients/${client.id}`, details], ['DELETE', `/clients/${client.id}`],
        ['GET', '/keys'], ['POST', '/keys', {}], ['DELETE', '/keys', { key_id: key.id }],
        ['PUT', '/baseline', { spec_id: from.id }], ['PATCH', '', { name: 'stolen' }], ['DELETE', ''],
      ];
      for (const [method, path, body] of cases) await request(method, base + path, bob.token, body, 404);
      await request('GET', `${base}/specs`, null, undefined, 401);
      await request('GET', `/api/projects/${otherProject.id}/specs/${from.id}`, bob.token, undefined, 404);
      await request('PUT', `/api/projects/${otherProject.id}/clients/${client.id}`, bob.token, details, 404);
      await request('DELETE', `/api/projects/${otherProject.id}/keys`, bob.token, { key_id: key.id }, 404);
    });

    await t.test('client updates replace usage and SQL failures roll back the whole update', async () => {
      const updated = { ...details, name: 'Mobile v2', field_usage: [usage('userId'), usage('name')] };
      await request('PUT', `${base}/clients/${client.id}`, alice.token, updated);
      const saved = (await request('GET', `${base}/clients/${client.id}`, alice.token)).client;
      assert.deepEqual(saved.field_usage.map(u => u.field), ['userId', 'name']);
      assert.equal(saved.name, 'Mobile v2');
      assert.equal(saved.review, null);
      const { saveClient } = await import('../../src/services/clients.js');
      // Bypass HTTP validation to force a real constraint error after UPDATE/DELETE.
      await assert.rejects(saveClient(project.id, alice.user.id, {
        ...updated, name: 'Must roll back', field_usage: [{ ...usage('id'), method: 'INVALID' }],
      }, client.id), { code: '23514' });
      assert.deepEqual((await request('GET', `${base}/clients/${client.id}`, alice.token)).client, saved);
      assert.deepEqual((await request('GET', `${base}/comparisons`, alice.token)).comparisons, [comparison]);
      await request('PUT', `${base}/clients/${client.id}`, alice.token, { ...updated, field_usage: [] });
      assert.deepEqual((await request('GET', `${base}/clients/${client.id}`, alice.token)).client.field_usage, []);
      await request('PUT', `${base}/clients/${client.id}`, alice.token, details);
    });

    await t.test('hosted and offline checks agree on scoped usage without rewriting history', async () => {
      const { parseUsage } = await import('@breakcheck/input/usage');
      const { compareSpecs, addImpactReport } = await import('@breakcheck/engine');
      const rows = [
        { ...usage('id'), status: '404', mediaType: 'application/json' },
        { ...usage('id'), status: '200', mediaType: 'application/xml' },
        { ...usage('id'), status: '200', mediaType: 'application/json' },
      ];
      const url = `${base}/clients/${client.id}`;
      await request('PUT', url, alice.token, { ...details, field_usage: rows });
      const saved = (await request('GET', url, alice.token)).client;
      assert.deepEqual(saved.field_usage.map(({id,client_id,...row}) => row), rows);
      const manifest = { version:1, clients:[{name:details.name,owner:details.owner_name,usage:rows}] };
      const offline = addImpactReport(compareSpecs(...specs), parseUsage(JSON.stringify(manifest)));
      const { result } = await request('POST', '/api/ci/check', key.key, { content:specs[1] });
      const matched = data => data.changes.find(c => c.type === 'field_removed').affected_clients[0].field_usage
        .map(({id,client_id,...row}) => row);
      assert.deepEqual(matched(result), [rows[2]]);
      assert.deepEqual(matched(result), matched(offline));
      assert.deepEqual((await request('GET', `${base}/comparisons`, alice.token)).comparisons, [comparison]);
      await request('PUT', url, alice.token, details);
    });

    await t.test('a warning-only CI response identifies registered usage without saving a report', async () => {
      const content = structuredClone(specs[0]);
      content.paths['/users/{id}'].get.responses[202] = { description: 'Accepted' };
      const { result } = await request('POST', '/api/ci/check', key.key, { content });
      assert.deepEqual(result.summary, { total: 1, breaking: 0, warning: 1, safe: 0 });
      assert.equal(result.impact.warning_changes, 1);
      assert.equal(result.changes[0].affected_clients[0].id, client.id);
      assert.deepEqual((await request('GET', `${base}/comparisons`, alice.token)).comparisons, [comparison]);
    });

    await t.test('API key authenticates CI, records usage, and stops working after revoke', async () => {
      const report = await request('POST', '/api/ci/check', key.key, { content: specs[1] });
      assert.equal(report.result.summary.breaking, 1);
      const { keys } = await request('GET', `${base}/keys`, alice.token);
      assert.ok(keys[0].last_used_at);
      assert.equal(keys[0].key, undefined);
      assert.equal(keys[0].key_hash, undefined);
      assert.equal((await request('GET', `${base}/specs`, alice.token)).specs.length, 2);
      assert.equal((await request('GET', `${base}/comparisons`, alice.token)).comparisons.length, 1);
      const saved = await request('POST', '/api/ci/check', key.key, { content: specs[1], save_report: true });
      const history = await request('GET', `${base}/comparisons`, alice.token);
      const entry = history.comparisons.find(row => row.id === saved.comparison_id);
      assert.equal(entry.to_spec_id, null);
      assert.deepEqual(entry.result, report.result);
      assert.equal((await request('GET', `${base}/specs`, alice.token)).specs.length, 2);
      await pool.query('DELETE FROM comparisons WHERE id = $1', [saved.comparison_id]);
      await request('DELETE', `${base}/keys`, alice.token, { key_id: key.id }, 204);
      await request('POST', '/api/ci/check', key.key, { content: specs[1] }, 401);
      assert.ok((await request('GET', `${base}/keys`, alice.token)).keys[0].revoked_at);
    });

    await t.test('spec and project deletion enforce baseline and dependent-row cascades', async () => {
      await request('DELETE', `${base}/specs/${from.id}`, carol.token, undefined, 204);
      assert.equal((await request('GET', '/api/projects', alice.token)).projects[0].baseline_spec_id, null);
      assert.deepEqual((await request('GET', `${base}/comparisons`, alice.token)).comparisons,
        [{ ...comparison, from_spec_id: null }]);
      await request('PATCH', `${base}/specs/${to.id}`, alice.token, { version: 'renamed' });
      await request('DELETE', `${base}/specs/${to.id}`, alice.token, undefined, 204);
      assert.deepEqual((await request('GET', `${base}/comparisons`, alice.token)).comparisons,
        [{ ...comparison, from_spec_id: null, to_spec_id: null }]);
      await request('DELETE', base, alice.token, undefined, 204);
      const { rows } = await pool.query(`SELECT
        (SELECT count(*)::int FROM comparisons WHERE project_id = $1) AS comparisons,
        (SELECT count(*)::int FROM specs WHERE project_id = $1) AS specs,
        (SELECT count(*)::int FROM clients WHERE project_id = $1) AS clients,
        (SELECT count(*)::int FROM field_usage WHERE client_id = $2) AS usage,
        (SELECT count(*)::int FROM api_keys WHERE project_id = $1) AS keys,
        (SELECT count(*)::int FROM project_members WHERE project_id = $1) AS members`, [project.id, client.id]);
      assert.deepEqual(rows[0], { comparisons: 0, specs: 0, clients: 0, usage: 0, keys: 0, members: 0 });
      assert.equal((await request('GET', `/api/projects/${otherProject.id}/specs`, bob.token)).specs.length, 1);
    });
    await t.test('account changes revoke sessions and deletion removes only owned projects', async () => {
      const email = 'account@example.test';
      await request('POST', '/api/auth/register', null, { name: 'Account', email, password }, 201);
      const first = await request('POST', '/api/auth/login', null, { email, password });
      const second = await request('POST', '/api/auth/login', null, { email, password });
      const renewed = await request('POST', '/api/auth/refresh', first.token, {});
      assert.equal(renewed.user.id, first.user.id);
      assert.equal(renewed.user.token_version, undefined);
      await request('PATCH', '/api/auth/password', first.token, { current_password: 'wrong', new_password: password }, 400);
      await request('PATCH', '/api/auth/password', first.token, { current_password: password, new_password: 'short' }, 400);
      const replacement = randomBytes(16).toString('hex');
      await request('PATCH', '/api/auth/password', first.token, {
        current_password: password, new_password: replacement, user_id: bob.user.id,
      }, 204);
      for (const token of [first.token, second.token, renewed.token]) {
        await request('GET', '/api/projects', token, undefined, 401);
        await request('POST', '/api/auth/refresh', token, {}, 401);
      }
      await request('POST', '/api/auth/login', null, { email, password }, 401);
      const fresh = await request('POST', '/api/auth/login', null, { email, password: replacement });
      const { project: owned } = await request('POST', '/api/projects', fresh.token, { name: 'To delete' }, 201);
      await request('POST', `/api/projects/${owned.id}/specs`, fresh.token, { version: 'v1', content: specs[0] }, 201);
      const apiKey = await request('POST', `/api/projects/${owned.id}/keys`, fresh.token, {}, 201);
      await request('POST', `/api/projects/${otherProject.id}/members`, bob.token, { email, role: 'editor' }, 201);
      await request('DELETE', '/api/auth/account', fresh.token, { current_password: replacement }, 400);
      await request('DELETE', '/api/auth/account', fresh.token, { current_password: 'wrong', delete_owned_projects: true }, 400);
      await request('DELETE', '/api/auth/account', fresh.token, {
        current_password: replacement, delete_owned_projects: true, user_id: bob.user.id,
      }, 204);
      await request('GET', '/api/projects', fresh.token, undefined, 401);
      await request('POST', '/api/auth/refresh', fresh.token, {}, 401);
      await request('POST', '/api/auth/login', null, { email, password: replacement }, 401);
      await request('POST', '/api/ci/check', apiKey.key, { content: specs[0] }, 401);
      const remaining = await pool.query(`SELECT
        (SELECT count(*)::int FROM users WHERE id = $1) AS users,
        (SELECT count(*)::int FROM projects WHERE id = $2) AS projects,
        (SELECT count(*)::int FROM specs WHERE project_id = $2) AS specs,
        (SELECT count(*)::int FROM project_members WHERE user_id = $1) AS memberships`, [first.user.id, owned.id]);
      assert.deepEqual(remaining.rows[0], { users: 0, projects: 0, specs: 0, memberships: 0 });
      assert.equal((await request('GET', `/api/projects/${otherProject.id}/specs`, bob.token)).specs.length, 1);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    try {
      if (pool) await pool.end();
    } finally {
      try {
        if (created) await admin.query(`DROP SCHEMA ${identifier} CASCADE`);
      } finally {
        await admin.end();
      }
    }
  }
});

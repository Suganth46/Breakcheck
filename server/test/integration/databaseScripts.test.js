import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import bcrypt from 'bcrypt';
import pg from 'pg';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required');

async function setup(t) {
  const schema = `breakcheck_setup_${randomBytes(12).toString('hex')}`;
  const identifier = pg.escapeIdentifier(schema);
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  t.after(async () => {
    try {
      await db.query(`DROP SCHEMA IF EXISTS ${identifier} CASCADE`);
    } finally {
      await db.end();
    }
  });
  await db.query(`CREATE SCHEMA ${identifier}`);
  await db.query('SELECT set_config($1, $2, false)', ['search_path', schema]);
  const url = new URL(databaseUrl);
  url.searchParams.set('options', `-c search_path=${schema}`);

  function run(command, { production = false, force = false, status = 0 } = {}) {
    const args = ['scripts/database.js', command];
    if (force) args.push('--force');
    const result = spawnSync(process.execPath, args, {
      cwd: new URL('../../', import.meta.url),
      env: { ...process.env, DATABASE_URL: url.href, NODE_ENV: production ? 'production' : 'test' },
      encoding: 'utf8', timeout: 20000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    return status === 0 ? result.stdout : result.stderr;
  }
  return { db, run };
}

test('init refuses even an unrelated table and leaves the schema intact', async t => {
  const { db, run } = await setup(t);
  await db.query('CREATE TABLE existing (id integer)');
  assert.match(run('init', { status: 1 }), /tables already exist/i);
  assert.match(run('seed-demo', { status: 1 }), /incomplete/i);
  const tables = await db.query('SELECT tablename FROM pg_tables WHERE schemaname = current_schema()');
  assert.deepEqual(tables.rows, [{ tablename: 'existing' }]);
});

test('one seed command creates a working demo and reruns preserve it', async t => {
  const { db, run } = await setup(t);
  const output = run('seed-demo');
  const password = output.match(/Password: (\S+)/)?.[1];
  assert.ok(password);
  assert.match(output, /Email: demo@example\.test/);
  assert.match(run('init', { status: 1 }), /tables already exist/i);
  const repeat = run('seed-demo');
  assert.match(repeat, /no changes/i);
  assert.doesNotMatch(repeat, /Password:/);

  const users = await db.query('SELECT * FROM users');
  assert.equal(users.rowCount, 1);
  const [user] = users.rows;
  assert.equal(user.email, 'demo@example.test');
  assert.ok(await bcrypt.compare(password, user.password_hash));
  const projects = await db.query('SELECT * FROM projects');
  assert.equal(projects.rowCount, 1);
  const [project] = projects.rows;
  assert.equal(project.user_id, user.id);
  const specs = await db.query('SELECT * FROM specs ORDER BY version');
  assert.equal(specs.rowCount, 2);
  assert.equal(project.baseline_spec_id, specs.rows[0].id);
  for (const [index, spec] of specs.rows.entries()) {
    const file = new URL(`../../../samples/users-v${index + 1}.json`, import.meta.url);
    assert.deepEqual(spec.content, JSON.parse(await readFile(file, 'utf8')));
    assert.equal(spec.version, spec.content.info.version);
  }

  const apps = await db.query(
    'SELECT c.name, u.field FROM clients c LEFT JOIN field_usage u ON u.client_id = c.id ORDER BY c.name',
  );
  assert.deepEqual(apps.rows, [{ name: 'Mobile App', field: 'id' }, { name: 'Web App', field: 'name' }]);
  const reports = await db.query('SELECT * FROM comparisons');
  assert.equal(reports.rowCount, 1);
  const [report] = reports.rows;
  assert.equal(report.from_spec_id, specs.rows[0].id);
  assert.equal(report.to_spec_id, specs.rows[1].id);
  assert.deepEqual(report.result.summary, { total: 2, breaking: 1, warning: 0, safe: 1 });
  assert.equal(report.result.impact.affected_clients, 1);
  const removed = report.result.changes.find(change => change.type === 'field_removed');
  assert.equal(removed.affected_clients[0].name, 'Mobile App');
});

test('production guard runs before initialization and force preserves existing logins', async t => {
  const { db, run } = await setup(t);
  assert.match(run('seed-demo', { production: true, status: 1 }), /--force/);
  assert.match(run('init'), /initialized/);
  const options = { production: true, force: true };
  assert.match(run('seed-demo', options), /Demo ready/);
  await db.query('DELETE FROM projects');
  assert.match(run('seed-demo', options), /no changes/i);
  assert.equal((await db.query('SELECT id FROM projects')).rowCount, 0);
});

test('a failed comparison rolls back all demo rows and allows a retry', async t => {
  const { db, run } = await setup(t);
  run('init');
  await db.query('ALTER TABLE comparisons ADD CONSTRAINT block_demo CHECK (false)');
  assert.match(run('seed-demo', { status: 1 }), /23514/);
  assert.equal((await db.query('SELECT id FROM users')).rowCount, 0);
  await db.query('ALTER TABLE comparisons DROP CONSTRAINT block_demo');
  assert.match(run('seed-demo'), /Demo ready/);
});

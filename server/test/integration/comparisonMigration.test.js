import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is required');

test('migration backfills existing reports and preserves them after spec deletion', async () => {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  const schema = pg.escapeIdentifier(`breakcheck_migration_${randomBytes(12).toString('hex')}`);
  await db.connect();
  try {
    await db.query(`CREATE SCHEMA ${schema}`);
    await db.query('SELECT set_config($1, $2, false)', ['search_path', schema]);
    // Minimal pre-comparison schema; the actual historical migration creates reports.
    await db.query(`CREATE TABLE projects (id INTEGER PRIMARY KEY);
      CREATE TABLE specs (id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id), version TEXT NOT NULL);
      INSERT INTO projects VALUES (1), (2);
      INSERT INTO specs VALUES (1, 1, 'original'), (2, 1, 'proposed'), (3, 2, 'foreign');`);
    await db.query(await readFile(new URL('../../migrations/009_add_comparisons.sql', import.meta.url), 'utf8'));
    const result = { summary: { total: 0, breaking: 0, safe: 0 }, changes: [] };
    await db.query('INSERT INTO comparisons (project_id, from_spec_id, to_spec_id, result) VALUES ($1, $2, $3, $4)',
      [1, 1, 2, JSON.stringify(result)]);
    await db.query(await readFile(new URL('../../migrations/039_preserve_comparison_history.sql', import.meta.url), 'utf8'));
    const saved = (await db.query('SELECT * FROM comparisons')).rows[0];
    assert.equal(saved.from_version, 'original');
    assert.equal(saved.to_version, 'proposed');
    await assert.rejects(db.query('UPDATE comparisons SET to_spec_id = $1 WHERE id = $2', [3, saved.id]), { code: '23503' });
    await db.query('UPDATE specs SET version = $1 WHERE id = $2', ['renamed', 1]);
    await db.query('DELETE FROM specs WHERE project_id = $1', [1]);
    assert.deepEqual((await db.query('SELECT * FROM comparisons')).rows,
      [{ ...saved, from_spec_id: null, to_spec_id: null }]);
    assert.deepEqual(saved.result, result);
    await db.query('DELETE FROM projects WHERE id = $1', [1]);
    assert.deepEqual((await db.query('SELECT * FROM comparisons')).rows, []);
  } finally {
    await db.query('ROLLBACK');
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await db.end();
  }
});

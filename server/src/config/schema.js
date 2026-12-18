import { readFile } from 'node:fs/promises';

export class SetupError extends Error {}

export async function prepareSchema(db, { requireEmpty = false } = {}) {
  const { rows } = await db.query(
    'SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = current_schema()',
  );
  if (!rows.length) {
    // schema.sql already wraps its DDL in a transaction.
    const sql = await readFile(new URL('../../schema.sql', import.meta.url), 'utf8');
    await db.query(sql);
    console.log('BreakCheck schema initialized.');
    return;
  }
  if (requireEmpty) {
    throw new SetupError('Tables already exist. Use server/migrations/ for upgrades.');
  }

  const tables = new Set(rows.map(row => row.tablename));
  const required = ['users', 'projects', 'project_members', 'specs', 'clients', 'field_usage', 'comparisons', 'api_keys'];
  if (!required.every(name => tables.has(name))) {
    throw new SetupError('Incomplete BreakCheck schema. Check DATABASE_URL and server/migrations/ before continuing.');
  }
  // Additive upgrades for existing Render databases. Avoid locks once installed.
  const { rows: columns } = await db.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND (table_name, column_name) IN (('projects','spec_url'), ('comparisons','share_hash'), ('clients','review'), ('field_usage','status'), ('field_usage','media_type'))");
  if (columns.length < 5) {
    await db.query('ALTER TABLE field_usage ADD COLUMN IF NOT EXISTS status TEXT, ADD COLUMN IF NOT EXISTS media_type TEXT');
    await db.query('ALTER TABLE clients ADD COLUMN IF NOT EXISTS review JSONB');
    await db.query('ALTER TABLE projects ADD COLUMN IF NOT EXISTS spec_url TEXT');
    await db.query('ALTER TABLE comparisons ADD COLUMN IF NOT EXISTS share_hash TEXT');
  }
  // An older users table can accept inserts but cannot authenticate sessions.
  await db.query('SELECT token_version FROM users LIMIT 0');
}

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
  // An older users table can accept inserts but cannot authenticate sessions.
  await db.query('SELECT token_version FROM users LIMIT 0');
}

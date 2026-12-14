import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { seedDemo } from './seed-demo.js';

class SetupError extends Error {}

async function prepareSchema(db, command) {
  const { rows } = await db.query(
    'SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = current_schema()',
  );
  if (!rows.length) {
    // schema.sql already wraps its DDL in a transaction.
    const sql = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
    await db.query(sql);
    console.log('BreakCheck schema initialized.');
    return;
  }
  if (command === 'init') {
    throw new SetupError('Tables already exist. Use server/migrations/ for upgrades.');
  }

  const tables = new Set(rows.map(row => row.tablename));
  const required = ['users', 'projects', 'project_members', 'specs', 'clients', 'field_usage', 'comparisons', 'api_keys'];
  if (!required.every(name => tables.has(name))) {
    throw new SetupError('Incomplete BreakCheck schema. Check DATABASE_URL and server/migrations/ before seeding.');
  }
  // An older users table can accept inserts but cannot authenticate sessions.
  await db.query('SELECT token_version FROM users LIMIT 0');
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'seed-demo' && process.env.NODE_ENV === 'production' && !args.includes('--force')) {
    throw new SetupError('Refusing to seed in production. To explicitly allow demo data, run npm run db:seed-demo -- --force.');
  }
  if (command !== 'init' && command !== 'seed-demo') throw new SetupError('Expected init or seed-demo.');

  const connectionString = process.env.DATABASE_URL;
  const url = URL.parse(connectionString);
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || url.pathname.length < 2) {
    throw new SetupError('Set DATABASE_URL to a PostgreSQL URL including the database name.');
  }

  // Pass the whole URL to pg so SSL settings and other connection options survive.
  const db = new pg.Client({ connectionString, connectionTimeoutMillis: 10000 });
  try {
    await db.connect();
    await prepareSchema(db, command);
    if (command === 'seed-demo') {
      const login = await seedDemo(db);
      if (login) {
        console.log(`Demo ready. Open /projects/${login.projectId} after signing in.`);
        console.log(`Email: ${login.email}\nPassword: ${login.password}`);
      } else {
        console.log('Demo email already registered. No changes made. Use the existing login.');
      }
    }
  } finally {
    await db.end();
  }
}

main().catch(error => {
  // Connection and database errors may contain credentials or row data.
  const message = error instanceof SetupError ? error.message
    : `Database setup failed (${error.code || 'unknown error'}). Check DATABASE_URL, SSL, permissions and migrations.`;
  console.error(message);
  process.exitCode = 1;
});

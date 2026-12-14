import 'dotenv/config';
import pg from 'pg';
import { prepareSchema, SetupError } from '../src/config/schema.js';
import { seedDemo } from './seed-demo.js';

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
    await prepareSchema(db, { requireEmpty: command === 'init' });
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

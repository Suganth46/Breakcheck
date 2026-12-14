import { app } from './app.js';
import { pool } from './config/db.js';
import { prepareSchema, SetupError } from './config/schema.js';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

// Render's free plan has no pre-deploy command. Finish setup before accepting traffic.
if (process.env.BREAKCHECK_INIT_SCHEMA === 'true') {
  try {
    await prepareSchema(pool);
  } catch (error) {
    const reason = error instanceof SetupError ? error.message : error.code || 'Check database access and migrations.';
    console.error('Database startup check failed:', reason);
    await pool.end();
    process.exit(1);
  }
}

app.listen(port, (error) => {
  if (error) {
    console.error('Could not start BreakCheck:', error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`BreakCheck listening on port ${port}`);
});

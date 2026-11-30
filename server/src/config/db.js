import 'dotenv/config';
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required');
}

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 3000,
  query_timeout: 3000,
});

// PostgreSQL can drop an idle connection between requests.
pool.on('error', (error) => {
  console.error('Idle PostgreSQL connection failed:', error.message);
});

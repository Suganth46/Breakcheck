import 'dotenv/config';

export function createCorsOptions(env = process.env) {
  const configured = env.CORS_ORIGINS;
  const values = configured === undefined
    ? (env.NODE_ENV === 'development' ? ['http://localhost:5173'] : [])
    : (configured.trim() ? configured.split(',').map(value => value.trim()) : []);
  const origins = new Set();
  for (const value of values) {
    let url;
    try { url = new URL(value); } catch { /* Report the configuration key, not its value. */ }
    if (!url || value.includes('*') || !['http:', 'https:'].includes(url.protocol) || value !== url.origin) {
      throw new Error('CORS_ORIGINS must be a comma-separated list of HTTP(S) origins without paths, credentials, queries, fragments, or wildcards.');
    }
    origins.add(value);
  }
  return {
    exposedHeaders: ['X-Request-Id'],
    origin: (origin, callback) => callback(null, origins.has(origin) ? origin : false),
  };
}

export const corsOptions = createCorsOptions();

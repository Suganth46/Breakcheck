import 'dotenv/config';

export const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret || Buffer.byteLength(jwtSecret.trim(), 'utf8') < 32) {
  throw new Error('JWT_SECRET must contain at least 32 bytes');
}


if (process.env.NODE_ENV === 'production'
    && jwtSecret.trim() === 'breakcheck-local-development-secret-change-me') {
  throw new Error('JWT_SECRET must not use the public development default in production');
}

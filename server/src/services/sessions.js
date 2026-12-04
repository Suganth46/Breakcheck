import jwt from 'jsonwebtoken';
import { jwtSecret } from '../config/auth.js';

export const sessionLifetime = 7 * 24 * 60 * 60;

export function createSession(user, startedAt = Math.floor(Date.now() / 1000)) {
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = Math.min(3600, startedAt + sessionLifetime - now);
  if (expiresIn <= 0) throw Object.assign(new Error('Session expired'), { status: 401 });
  const token = jwt.sign({ ver: user.token_version ?? 0, session_started_at: startedAt }, jwtSecret, {
    algorithm: 'HS256', subject: String(user.id), expiresIn,
  });
  return { token, user: { id: user.id, name: user.name, email: user.email, created_at: user.created_at } };
}

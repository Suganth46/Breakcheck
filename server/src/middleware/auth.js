import jwt from 'jsonwebtoken';
import { jwtSecret } from '../config/auth.js';
import { pool } from '../config/db.js';
import { sessionLifetime } from '../services/sessions.js';

export async function authenticate(req, res, next) {
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') ?? '');

  let payload, userId, startedAt;
  try {
    if (!match) throw new Error('Missing Bearer token');

    payload = jwt.verify(match[1], jwtSecret, { algorithms: ['HS256'] });
    userId = Number(payload.sub);

    // Require the identity and expiry that our login endpoint issues.
    if (typeof payload.sub !== 'string' || !/^[1-9]\d*$/.test(payload.sub)
        || !Number.isSafeInteger(userId)
        || !Number.isInteger(payload.exp)) {
      throw new Error('Invalid token claims');
    }

    startedAt = payload.session_started_at ?? payload.iat;
    if (!Number.isInteger(startedAt) || startedAt > Math.floor(Date.now() / 1000)
        || startedAt + sessionLifetime <= Math.floor(Date.now() / 1000)
        || !Number.isInteger(payload.ver ?? 0) || (payload.ver ?? 0) < 0) {
      throw new Error('Invalid session claims');
    }
  } catch {
    const error = new Error('Unauthorized');
    error.status = 401;
    return next(error);
  }

  try {
    const { rows } = await pool.query('SELECT id, name, email, created_at, token_version FROM users WHERE id = $1', [userId]);
    if (!rows[0] || rows[0].token_version !== (payload.ver ?? 0)) {
      return next(Object.assign(new Error('Unauthorized'), { status: 401 }));
    }
    req.user = { id: userId };
    req.authUser = rows[0];
    req.sessionStartedAt = startedAt;
  } catch (error) { return next(error); }
  next();
}

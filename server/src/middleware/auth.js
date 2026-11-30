import jwt from 'jsonwebtoken';
import { jwtSecret } from '../config/auth.js';

export function authenticate(req, res, next) {
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') ?? '');

  try {
    if (!match) throw new Error('Missing Bearer token');

    const payload = jwt.verify(match[1], jwtSecret, { algorithms: ['HS256'] });
    const userId = Number(payload.sub);

    // Require the identity and expiry that our login endpoint issues.
    if (typeof payload.sub !== 'string' || !/^[1-9]\d*$/.test(payload.sub)
        || !Number.isSafeInteger(userId)
        || !Number.isInteger(payload.exp)) {
      throw new Error('Invalid token claims');
    }

    req.user = { id: userId };
  } catch {
    const error = new Error('Unauthorized');
    error.status = 401;
    return next(error);
  }

  next();
}

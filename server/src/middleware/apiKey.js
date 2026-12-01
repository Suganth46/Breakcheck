import { findApiKey } from '../services/apiKeys.js';

export async function authenticateApiKey(req, res, next) {
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') ?? '');
  const key = match ? await findApiKey(match[1]) : null;
  if (!key) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  // The key determines both project and owner, never the request body.
  req.apiKey = key;
  next();
}

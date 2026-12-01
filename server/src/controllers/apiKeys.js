import { createApiKey, revokeApiKey } from '../services/apiKeys.js';

export async function issueKey(req, res) {
  const key = await createApiKey(req.project.id, req.user.id);
  res.set('Cache-Control', 'no-store');
  res.status(201).json(key);
}

export async function revokeKey(req, res) {
  const { key_id: keyId } = req.body ?? {};
  if (!Number.isInteger(keyId) || keyId < 1 || keyId > 2147483647) {
    throw Object.assign(new Error('key_id must be a positive integer'), { status: 400, expose: true });
  }
  await revokeApiKey(req.project.id, req.user.id, keyId);
  res.status(204).end();
}

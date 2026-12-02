import { listApiKeys, createApiKey, revokeApiKey } from '../services/apiKeys.js';

export async function issueKey(req, res) {
  const label = req.body?.label;
  if (label != null && (typeof label !== 'string' || label.trim().length > 100
      || label.includes('\u0000') || Buffer.from(label, 'utf8').toString('utf8') !== label)) {
    throw Object.assign(new Error('Key label must be valid text of at most 100 characters'), { status: 400, expose: true });
  }
  const key = await createApiKey(req.project.id, req.user.id, label?.trim() || null);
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

export async function getKeys(req, res) {
  const keys = await listApiKeys(req.project.id, req.user.id);
  res.set('Cache-Control', 'no-store');
  res.json({ keys });
}

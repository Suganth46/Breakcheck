import { randomBytes, createHash } from 'node:crypto';
import { pool } from '../config/db.js';

export function hashApiKey(key) {
  return createHash('sha256').update(key).digest('hex');
}

export async function createApiKey(projectId, userId, label = null) {
  // 256 random bits make a fast hash appropriate; this is not a password.
  const key = `bc_${randomBytes(32).toString('hex')}`;
  const result = await pool.query(
    `INSERT INTO api_keys (project_id, key_hash, label)
     SELECT id, $3, $4 FROM projects WHERE id = $1 AND user_id = $2
     RETURNING id, project_id, label, created_at, revoked_at, last_used_at`,
    [projectId, userId, hashApiKey(key), label],
  );
  if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
  return { ...result.rows[0], key };
}

export async function revokeApiKey(projectId, userId, keyId) {
  const result = await pool.query(
    `UPDATE api_keys k SET revoked_at = COALESCE(k.revoked_at, CURRENT_TIMESTAMP)
     FROM projects p WHERE k.project_id = p.id
     AND p.id = $1 AND p.user_id = $2 AND k.id = $3 RETURNING k.id`,
    [projectId, userId, keyId],
  );
  if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
}

export async function findApiKey(key) {
  if (!/^bc_[a-f0-9]{64}$/.test(key)) return null;
  const result = await pool.query(
    `UPDATE api_keys k SET last_used_at = CURRENT_TIMESTAMP FROM projects p
     WHERE p.id = k.project_id AND k.key_hash = $1 AND k.revoked_at IS NULL
     RETURNING k.id, k.project_id, p.user_id`,
    [hashApiKey(key)],
  );
  return result.rows[0] ?? null;
}

export async function listApiKeys(projectId, userId) {
  const result = await pool.query(
    `SELECT k.id, k.label, k.created_at, k.revoked_at, k.last_used_at
     FROM api_keys k JOIN projects p ON p.id = k.project_id
     WHERE p.id = $1 AND p.user_id = $2
     ORDER BY k.created_at DESC, k.id DESC`,
    [projectId, userId],
  );
  return result.rows;
}

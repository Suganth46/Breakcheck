import { createHash, randomBytes } from 'node:crypto';
import { pool } from '../config/db.js';

const hash = token => createHash('sha256').update(token).digest('hex');
function reportId(req) {
  const id = Number(req.params.report);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw Object.assign(new Error(), {status:404});
  return id;
}

export async function changeShare(req, res) {
  const token = req.method === 'POST' ? randomBytes(32).toString('base64url') : null;
  const updated = await pool.query(
    `UPDATE comparisons c SET share_hash = $1 FROM projects p
     WHERE c.id = $2 AND c.project_id = $3 AND p.id = c.project_id AND p.user_id = $4`,
    [token && hash(token), reportId(req), req.project.id, req.user.id]);
  if (!updated.rowCount) throw Object.assign(new Error(), { status: 404 });
  res.set('Cache-Control','no-store');
  if (!token) return res.sendStatus(204);
  res.status(201).json({ token });
}

export async function readShare(req, res) {
  res.set({'X-Robots-Tag':'noindex', 'Cache-Control':'no-store'});
  const token = req.body?.token;
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) return res.status(404).json({error:'Not Found'});
  const { rows } = await pool.query(
    'SELECT from_version, to_version, result, created_at FROM comparisons WHERE id = $1 AND share_hash = $2',
    [reportId(req), hash(token)]);
  if (!rows.length) return res.status(404).json({error:'Not Found'});
  // A shared report should not enumerate unrelated project members or apps.
  const result = rows[0].result;
  if (result.coverage) delete result.coverage;
  res.json({comparison:rows[0]});
}

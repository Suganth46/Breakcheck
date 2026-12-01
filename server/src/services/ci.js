import { pool } from '../config/db.js';
import { validateOpenApi } from './openapi.js';
import { compareSpecs } from './compareSpecs.js';
import { addImpactReport } from './impactReport.js';
import { findClients } from './clients.js';

export async function checkSpec(apiKey, body) {
  const { from, content } = body ?? {};
  if (from !== undefined && (!Number.isInteger(from) || from < 1 || from > 2147483647)) {
    throw Object.assign(new Error('from must be a positive integer spec ID'), { status: 400, expose: true });
  }
  const candidate = validateOpenApi(content);
  const result = await pool.query(
    `SELECT s.id, s.version, s.content FROM specs s
     JOIN projects p ON p.id = s.project_id
     WHERE p.id = $1 AND p.user_id = $2 AND ($3::integer IS NULL OR s.id = $3)
     ORDER BY s.created_at DESC, s.id DESC LIMIT 1`,
    [apiKey.project_id, apiKey.user_id, from ?? null],
  );
  const baseline = result.rows[0];
  if (!baseline) throw Object.assign(new Error('Baseline spec not found in this project'), { status: 404, expose: true });
  const clients = await findClients(apiKey.project_id, apiKey.user_id);
  return {
    project_id: apiKey.project_id,
    baseline: { id: baseline.id, version: baseline.version },
    result: addImpactReport(compareSpecs(baseline.content, candidate), clients),
  };
}

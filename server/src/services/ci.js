import { addImpactReport, compareSpecs } from '@breakcheck/engine';
import { parseOpenApiInput } from '@breakcheck/input';
import { pool } from '../config/db.js';
import { findClients } from './clients.js';

export async function checkSpec(apiKey, body) {
  const { from, content } = body ?? {};
  if (from !== undefined && (!Number.isInteger(from) || from < 1 || from > 2147483647)) {
    throw Object.assign(new Error('from must be a positive integer spec ID'), { status: 400, expose: true });
  }
  const candidate = parseOpenApiInput(content);
  const result = await pool.query(
    `SELECT s.id, s.version, s.content FROM specs s
     JOIN projects p ON p.id = s.project_id
     WHERE p.id = $1 AND p.user_id = $2 AND s.id = COALESCE($3::integer, p.baseline_spec_id)`,
    [apiKey.project_id, apiKey.user_id, from ?? null],
  );
  const baseline = result.rows[0];
  if (!baseline) {
    const message = from === undefined
      ? 'No CI baseline is set. Select a project baseline or provide from.'
      : 'Baseline spec not found in this project';
    throw Object.assign(new Error(message), { status: 404, expose: true });
  }
  const clients = await findClients(apiKey.project_id, apiKey.user_id);
  const report = {
    project_id: apiKey.project_id,
    baseline: { id: baseline.id, version: baseline.version },
    result: addImpactReport(compareSpecs(baseline.content, candidate), clients, Date.now()),
  };
  if (body.save_report === true) {
    const { rows } = await pool.query(
      `INSERT INTO comparisons (project_id, from_spec_id, from_version, to_version, result)
       VALUES ($1, $2, $3, 'CI candidate', $4) RETURNING id`,
      [apiKey.project_id, baseline.id, baseline.version, report.result],
    );
    report.comparison_id = rows[0].id;
  }
  return report;
}

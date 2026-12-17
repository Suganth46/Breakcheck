import { addImpactReport, compareSpecs } from '@breakcheck/engine';
import { pool } from '../config/db.js';
import { findClients } from './clients.js';

export async function createComparison(projectId, userId, fromSpecId, toSpecId) {
  const client = await pool.connect();
  let discardClient = false;
  try {
    await client.query('BEGIN');
    // Keep project access and both source versions stable until the report is saved.
    const specs = await client.query(
      `SELECT s.id, s.version, s.content FROM specs s
       JOIN projects p ON p.id = s.project_id
       WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
         SELECT 1 FROM project_members pm
         WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.role = 'editor'
       )) AND s.id = ANY($3::integer[])
       ORDER BY s.id
       FOR SHARE OF s, p`,
      [projectId, userId, [fromSpecId, toSpecId]],
    );
    const from = specs.rows.find(spec => spec.id === fromSpecId);
    const to = specs.rows.find(spec => spec.id === toSpecId);
    if (!from || !to) throw Object.assign(new Error('Not Found'), { status: 404 });

    const clients = await findClients(projectId, userId, null, client);
    const result = addImpactReport(compareSpecs(from.content, to.content), clients, Date.now());
    const saved = await client.query(
      `INSERT INTO comparisons (project_id, from_spec_id, to_spec_id, result, from_version, to_version)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       RETURNING id, project_id, from_spec_id, to_spec_id, from_version, to_version, result, created_at`,
      [projectId, fromSpecId, toSpecId, JSON.stringify(result), from.version, to.version],
    );
    await client.query('COMMIT');
    return saved.rows[0];
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discardClient = true;
    }
    throw error;
  } finally {
    client.release(discardClient);
  }
}

export async function findComparisonsByProject(projectId, userId) {
  const result = await pool.query(
    `SELECT c.id, c.project_id, c.from_spec_id, c.to_spec_id, c.from_version, c.to_version, c.result, c.created_at
     FROM comparisons c JOIN projects p ON p.id = c.project_id
    WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
      SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $2
    ))
     ORDER BY c.created_at DESC, c.id DESC`,
    [projectId, userId],
  );
  // Older snapshots predate warnings. Preserve their original app matches.
  return result.rows.map(row => {
    const { summary, impact } = row.result;
    if (summary?.warning != null) return row;
    return {
      ...row,
      result: {
        ...row.result,
        summary: { ...summary, warning: 0 },
        ...(impact && { impact: { ...impact, warning_changes: 0 } }),
      },
    };
  });
}

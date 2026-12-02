import { pool } from '../config/db.js';

export async function findProjectByOwner(projectId, userId) {
  const result = await pool.query(
    'SELECT id, user_id, name, baseline_spec_id, created_at FROM projects WHERE id = $1 AND user_id = $2',
    [projectId, userId],
  );
  return result.rows[0];
}

export async function insertProject(userId, name) {
  const result = await pool.query(
    `INSERT INTO projects (user_id, name)
     VALUES ($1, $2)
     RETURNING id, user_id, name, baseline_spec_id, created_at`,
    [userId, name],
  );
  return result.rows[0];
}

export async function findProjectsByUser(userId) {
  const result = await pool.query(
    `SELECT id, user_id, name, baseline_spec_id, created_at FROM projects
     WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [userId],
  );
  return result.rows;
}

export async function setProjectBaseline(projectId, userId, specId) {
  try {
    const result = await pool.query(
      `UPDATE projects p SET baseline_spec_id = s.id
       FROM specs s WHERE p.id = $1 AND p.user_id = $2
       AND s.project_id = p.id AND s.id = $3
       RETURNING p.id, p.user_id, p.name, p.baseline_spec_id, p.created_at`,
      [projectId, userId, specId],
    );
    if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
    return result.rows[0];
  } catch (error) {
    if (error.code === '23503' && error.constraint === 'projects_baseline_spec_fkey') {
      throw Object.assign(new Error('Not Found'), { status: 404 });
    }
    throw error;
  }
}

export async function renameProject(projectId, userId, name) {
  const result = await pool.query(
    `UPDATE projects SET name = $3 WHERE id = $1 AND user_id = $2
     RETURNING id, user_id, name, baseline_spec_id, created_at`,
    [projectId, userId, name],
  );
  if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
  return result.rows[0];
}

export async function removeProject(projectId, userId) {
  const result = await pool.query('DELETE FROM projects WHERE id = $1 AND user_id = $2 RETURNING id', [projectId, userId]);
  if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
}

import { pool } from '../config/db.js';

export async function findProjectByOwner(projectId, userId) {
  const result = await pool.query(
    'SELECT id, user_id, name, created_at FROM projects WHERE id = $1 AND user_id = $2',
    [projectId, userId],
  );
  return result.rows[0];
}

export async function insertProject(userId, name) {
  const result = await pool.query(
    `INSERT INTO projects (user_id, name)
     VALUES ($1, $2)
     RETURNING id, user_id, name, created_at`,
    [userId, name],
  );
  return result.rows[0];
}

export async function findProjectsByUser(userId) {
  const result = await pool.query(
    `SELECT id, user_id, name, created_at FROM projects
     WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [userId],
  );
  return result.rows;
}

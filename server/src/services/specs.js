import { pool } from '../config/db.js';

export async function insertSpec(projectId, userId, version, content) {
  try {
    const result = await pool.query(
      `INSERT INTO specs (project_id, version, content)
       SELECT p.id, $3, $4::jsonb FROM projects p
       WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
         SELECT 1 FROM project_members pm
         WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.role = 'editor'
       ))
       RETURNING id, project_id, version, content, created_at`,
      [projectId, userId, version, JSON.stringify(content)],
    );
    if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
    return result.rows[0];
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'specs_project_id_version_key') {
      throw Object.assign(new Error('Version already exists in this project'), {
        status: 409,
        expose: true,
      });
    }
    if (error.code === '23503' && error.constraint === 'specs_project_id_fkey') {
      throw Object.assign(new Error('Not Found'), { status: 404 });
    }
    // JSONB cannot store null characters or unpaired Unicode surrogates.
    if (['22P05', '22P02', '22021'].includes(error.code)) {
      throw Object.assign(new Error('Spec contains text that PostgreSQL cannot store'), {
        status: 400,
        expose: true,
      });
    }
    throw error;
  }
}

export async function findSpecsByProject(projectId, userId) {
  const result = await pool.query(
    `SELECT s.id, s.project_id, s.version, s.created_at
     FROM specs s JOIN projects p ON p.id = s.project_id
    WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
      SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $2
    ))
     ORDER BY s.created_at DESC, s.id DESC`,
    [projectId, userId],
  );
  return result.rows;
}

export async function findLatestSpec(projectId, userId) {
  const result = await pool.query(
    `SELECT s.id, s.version, s.content FROM specs s
     JOIN projects p ON p.id = s.project_id
    WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
      SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $2
    ))
     ORDER BY s.created_at DESC, s.id DESC LIMIT 1`,
    [projectId, userId],
  );
  return result.rows[0];
}

export async function findSpecById(projectId, userId, specId) {
  const result = await pool.query(
    `SELECT s.id, s.project_id, s.version, s.content, s.created_at
     FROM specs s JOIN projects p ON p.id = s.project_id
    WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
      SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $2
    )) AND s.id = $3`,
    [projectId, userId, specId],
  );
  return result.rows[0];
}

export async function renameSpec(projectId, userId, specId, version) {
  try {
    const result = await pool.query(
      `UPDATE specs s SET version = $4 FROM projects p
       WHERE s.project_id = p.id AND p.id = $1 AND (p.user_id = $2 OR EXISTS (
        SELECT 1 FROM project_members pm
        WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.role = 'editor'
       )) AND s.id = $3
       RETURNING s.id, s.project_id, s.version, s.created_at`,
      [projectId, userId, specId, version],
    );
    if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
    return result.rows[0];
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'specs_project_id_version_key') {
      throw Object.assign(new Error('Version already exists in this project'), { status: 409, expose: true });
    }
    throw error;
  }
}

export async function removeSpec(projectId, userId, specId) {
  const result = await pool.query(
    `DELETE FROM specs s USING projects p
     WHERE s.project_id = p.id AND p.id = $1 AND (p.user_id = $2 OR EXISTS (
       SELECT 1 FROM project_members pm
       WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.role = 'editor'
     )) AND s.id = $3 RETURNING s.id`,
    [projectId, userId, specId],
  );
  if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
}

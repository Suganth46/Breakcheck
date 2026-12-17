import { pool } from '../config/db.js';

export async function findProjectAccess(projectId, userId) {
  const result = await pool.query(
    `SELECT p.id, p.user_id, p.name, p.baseline_spec_id, p.created_at,
       CASE WHEN p.user_id = $2 THEN 'owner' ELSE pm.role END AS role
     FROM projects p LEFT JOIN project_members pm
       ON pm.project_id = p.id AND pm.user_id = $2
     WHERE p.id = $1 AND (p.user_id = $2 OR pm.user_id = $2)`,
    [projectId, userId],
  );
  return result.rows[0];
}

export async function insertProject(userId, name) {
  const result = await pool.query(
    `INSERT INTO projects (user_id, name)
     VALUES ($1, $2)
     RETURNING id, user_id, name, baseline_spec_id, created_at, 'owner'::text AS role`,
    [userId, name],
  );
  return result.rows[0];
}

export async function findProjectsByUser(userId) {
  const result = await pool.query(
    `SELECT p.id, p.user_id, p.name, p.baseline_spec_id, p.spec_url, p.created_at,
       CASE WHEN p.user_id = $1 THEN 'owner' ELSE pm.role END AS role,
       (SELECT count(*)::int FROM specs s WHERE s.project_id = p.id) AS version_count,
       (SELECT count(*)::int FROM clients c WHERE c.project_id = p.id) AS client_count,
       (SELECT jsonb_build_object(
          'id', c.id, 'created_at', c.created_at,
          'breaking', c.result #> '{summary,breaking}',
          'warning', COALESCE(c.result #> '{summary,warning}', '0'::jsonb),
          'affected_clients', c.result #> '{impact,affected_clients}'
        ) FROM comparisons c WHERE c.project_id = p.id
        ORDER BY c.created_at DESC, c.id DESC LIMIT 1) AS latest_comparison
     FROM projects p LEFT JOIN project_members pm
       ON pm.project_id = p.id AND pm.user_id = $1
     WHERE p.user_id = $1 OR pm.user_id = $1
     ORDER BY p.created_at DESC, p.id DESC`,
    [userId],
  );
  return result.rows;
}

export async function setProjectBaseline(projectId, userId, specId) {
  try {
    const result = await pool.query(
      `UPDATE projects p SET baseline_spec_id = s.id
       FROM specs s WHERE p.id = $1
       AND (p.user_id = $2 OR EXISTS (
         SELECT 1 FROM project_members pm
         WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.role = 'editor'
       ))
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

export async function findProjectMembers(projectId, userId) {
  const result = await pool.query(
    `SELECT u.id, u.name, u.email, 'owner'::text AS role, p.created_at
     FROM projects p JOIN users u ON u.id = p.user_id
     WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
       SELECT 1 FROM project_members access
       WHERE access.project_id = p.id AND access.user_id = $2
     ))
     UNION ALL
     SELECT u.id, u.name, u.email, pm.role, pm.created_at
     FROM project_members pm
     JOIN projects p ON p.id = pm.project_id
     JOIN users u ON u.id = pm.user_id
     WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
       SELECT 1 FROM project_members access
       WHERE access.project_id = p.id AND access.user_id = $2
     ))
     ORDER BY role, name`,
    [projectId, userId],
  );
  return result.rows;
}

export async function addProjectMember(projectId, ownerId, email, role) {
  const userResult = await pool.query(
    'SELECT id, name, email FROM users WHERE email = $1',
    [email],
  );
  const user = userResult.rows[0];
  if (!user) throw Object.assign(new Error('User not found'), { status: 404, expose: true });
  if (user.id === ownerId) {
    throw Object.assign(new Error('The project owner already has owner access'), {
      status: 400, expose: true,
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO project_members (project_id, user_id, role)
       SELECT p.id, $3, $4 FROM projects p
       WHERE p.id = $1 AND p.user_id = $2
       RETURNING project_id, user_id, role, created_at`,
      [projectId, ownerId, user.id, role],
    );
    if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
    return {
      id: user.id,
      role: result.rows[0].role,
      created_at: result.rows[0].created_at,
      name: user.name,
      email: user.email,
    };
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'project_members_pkey') {
      throw Object.assign(new Error('User already has access to this project'), {
        status: 409, expose: true,
      });
    }
    throw error;
  }
}

export async function updateProjectMember(projectId, ownerId, memberId, role) {
  const result = await pool.query(
    `UPDATE project_members pm SET role = $4
     FROM projects p
     WHERE pm.project_id = p.id AND p.id = $1 AND p.user_id = $2 AND pm.user_id = $3
     RETURNING pm.user_id, pm.role, pm.created_at`,
    [projectId, ownerId, memberId, role],
  );
  if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
  const userResult = await pool.query(
    'SELECT name, email FROM users WHERE id = $1',
    [memberId],
  );
  if (!userResult.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
  return {
    id: result.rows[0].user_id,
    role: result.rows[0].role,
    created_at: result.rows[0].created_at,
    ...userResult.rows[0],
  };
}

export async function removeProjectMember(projectId, ownerId, memberId) {
  const result = await pool.query(
    `DELETE FROM project_members pm USING projects p
     WHERE pm.project_id = p.id AND p.id = $1 AND p.user_id = $2 AND pm.user_id = $3
     RETURNING pm.user_id`,
    [projectId, ownerId, memberId],
  );
  if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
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

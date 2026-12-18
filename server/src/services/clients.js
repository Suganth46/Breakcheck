import { pool } from '../config/db.js';

export async function saveClient(projectId, userId, details, clientId = null) {
  const connection = await pool.connect();
  let discardConnection = false;
  try {
    await connection.query('BEGIN');
    const project = await connection.query(
      `SELECT p.id FROM projects p
       WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
         SELECT 1 FROM project_members pm
         WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.role = 'editor'
       )) FOR SHARE`,
      [projectId, userId],
    );
    if (!project.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });

    let saved;
    if (clientId === null) {
      saved = await connection.query(
        `INSERT INTO clients (project_id, name, owner_name, owner_contact, review)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, project_id, name, owner_name, owner_contact, review`,
        [projectId, details.name, details.owner_name, details.owner_contact, details.review ?? null],
      );
    } else {
      // UPDATE locks this client until its entire usage list is replaced.
      saved = await connection.query(
        `UPDATE clients SET name = $3, owner_name = $4, owner_contact = $5, review = $6
         WHERE id = $1 AND project_id = $2
         RETURNING id, project_id, name, owner_name, owner_contact, review`,
        [clientId, projectId, details.name, details.owner_name, details.owner_contact, details.review ?? null],
      );
      if (!saved.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
      await connection.query('DELETE FROM field_usage WHERE client_id = $1', [clientId]);
    }

    const client = saved.rows[0];
    const usage = await connection.query(
      `INSERT INTO field_usage (client_id, method, path, location, field, status, media_type)
       SELECT $1, usage.method, usage.path, usage.location, usage.field, usage.status, usage."mediaType"
       FROM jsonb_to_recordset($2::jsonb) AS usage(method text, path text, location text, field text, status text, "mediaType" text)
       RETURNING id, client_id, method, path, location, field, status, media_type AS "mediaType"`,
      [client.id, JSON.stringify(details.field_usage)],
    );
    await connection.query('COMMIT');
    return { ...client, field_usage: usage.rows.map(({status, mediaType, ...entry}) =>
      ({ ...entry, ...(status && {status}), ...(mediaType && {mediaType}) })) };
  } catch (error) {
    try {
      await connection.query('ROLLBACK');
    } catch {
      discardConnection = true;
    }
    throw error;
  } finally {
    connection.release(discardConnection);
  }
}

export async function findClients(projectId, userId, clientId = null, connection = pool) {
  const result = await connection.query(
    `SELECT c.id, c.project_id, c.name, c.owner_name, c.owner_contact, c.review,
       COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
         'id', u.id, 'client_id', u.client_id, 'method', u.method,
         'path', u.path, 'location', u.location, 'field', u.field,
         'status', u.status, 'mediaType', u.media_type
       )) ORDER BY u.id) FILTER (WHERE u.id IS NOT NULL), '[]'::jsonb) AS field_usage
     FROM clients c JOIN projects p ON p.id = c.project_id
     LEFT JOIN field_usage u ON u.client_id = c.id
     WHERE p.id = $1 AND (p.user_id = $2 OR EXISTS (
       SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $2
     )) AND ($3::integer IS NULL OR c.id = $3)
     GROUP BY c.id ORDER BY c.id DESC`,
    [projectId, userId, clientId],
  );
  return result.rows;
}

export async function removeClient(projectId, userId, clientId) {
  const result = await pool.query(
    `DELETE FROM clients c USING projects p
     WHERE c.project_id = p.id AND p.id = $1 AND (p.user_id = $2 OR EXISTS (
       SELECT 1 FROM project_members pm
       WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.role = 'editor'
     )) AND c.id = $3
     RETURNING c.id`,
    [projectId, userId, clientId],
  );
  if (!result.rows[0]) throw Object.assign(new Error('Not Found'), { status: 404 });
}

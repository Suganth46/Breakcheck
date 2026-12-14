import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import bcrypt from 'bcrypt';
import { compareSpecs } from '../src/services/compareSpecs.js';
import { addImpactReport } from '../src/services/impactReport.js';

async function addSpec(db, projectId, filename) {
  const file = new URL(`../../samples/${filename}`, import.meta.url);
  const content = JSON.parse(await readFile(file, 'utf8'));
  const { rows } = await db.query(
    `INSERT INTO specs (project_id, version, content) VALUES ($1, $2, $3)
     RETURNING id, version, content`,
    [projectId, content.info.version, content],
  );
  return rows[0];
}

async function addClient(db, projectId, name, owner, contact, field) {
  const { rows: [app] } = await db.query(
    `INSERT INTO clients (project_id, name, owner_name, owner_contact)
     VALUES ($1, $2, $3, $4) RETURNING id, name, owner_name, owner_contact`,
    [projectId, name, owner, contact],
  );
  const usage = await db.query(
    `INSERT INTO field_usage (client_id, method, path, location, field)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [app.id, 'GET', '/users/{id}', 'response', field],
  );
  return { ...app, field_usage: usage.rows };
}

export async function seedDemo(db) {
  const email = 'demo@example.test';
  const existing = await db.query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rowCount) return null;

  const password = randomBytes(18).toString('base64url');
  const hash = await bcrypt.hash(password, 12);

  await db.query('BEGIN');
  try {
    // Never reset a password or attach a project to an existing account.
    const user = await db.query(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      ['Demo Developer', email, hash],
    );
    if (!user.rowCount) {
      await db.query('ROLLBACK');
      return null;
    }

    const { rows: [project] } = await db.query(
      'INSERT INTO projects (user_id, name) VALUES ($1, $2) RETURNING id',
      [user.rows[0].id, 'Users API'],
    );
    const from = await addSpec(db, project.id, 'users-v1.json');
    const to = await addSpec(db, project.id, 'users-v2.json');
    await db.query('UPDATE projects SET baseline_spec_id = $1 WHERE id = $2', [from.id, project.id]);

    const apps = [
      await addClient(db, project.id, 'Mobile App', 'Alex Chen', 'alex@example.test', 'id'),
      await addClient(db, project.id, 'Web App', 'Sam Lee', 'sam@example.test', 'name'),
    ];
    const result = addImpactReport(compareSpecs(from.content, to.content), apps);
    await db.query(
      `INSERT INTO comparisons (project_id, from_spec_id, to_spec_id, from_version, to_version, result)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [project.id, from.id, to.id, from.version, to.version, result],
    );
    await db.query('COMMIT');
    return { email, password, projectId: project.id };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

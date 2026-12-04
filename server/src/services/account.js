import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';

export async function manageAccount(userId, currentPassword, newPassword = null) {
  const db = await pool.connect();
  let discard = false;
  try {
    await db.query('BEGIN');
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (!rows[0]) throw Object.assign(new Error('Unauthorized'), { status: 401 });
    if (!await bcrypt.compare(currentPassword, rows[0].password_hash)) {
      throw Object.assign(new Error('Current password is incorrect'), { status: 400, expose: true });
    }
    if (newPassword !== null) {
      const hash = await bcrypt.hash(newPassword, 12);
      await db.query('UPDATE users SET password_hash = $2, token_version = token_version + 1 WHERE id = $1', [userId, hash]);
    } else {
      // Owned projects and memberships cascade; other owners' projects remain.
      await db.query('DELETE FROM users WHERE id = $1', [userId]);
    }
    await db.query('COMMIT');
  } catch (error) {
    try { await db.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    db.release(discard);
  }
}

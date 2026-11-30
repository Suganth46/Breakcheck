import { pool } from '../config/db.js';

export async function getHealth(req, res) {
  res.set('Cache-Control', 'no-store');

  try {
    await pool.query('SELECT 1');
  } catch {
    return res.status(503).json({ status: 'error', database: 'disconnected' });
  }

  return res.json({ status: 'ok', database: 'connected' });
}

import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';

export async function createUser(name, email, password) {
  const passwordHash = await bcrypt.hash(password, 12);

  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, created_at`,
      [name, email, passwordHash],
    );
    return result.rows[0];
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'users_email_key') {
      throw Object.assign(new Error('Email is already registered'), {
        status: 409,
        expose: true,
      });
    }
    throw error;
  }
}

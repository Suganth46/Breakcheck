import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';

// Public dummy hash, not a credential; cost 12 matches registration.
const dummyPasswordHash = '$2b$12$oRckXOOOXzA/kSU8hjdbxOhq1va4IiZwAu7MjiQHdgHvSRHfDBRDa';

export async function authenticateUser(email, password) {
  const result = await pool.query(
    'SELECT id, name, email, password_hash, token_version, created_at FROM users WHERE email = $1',
    [email],
  );
  const user = result.rows[0];

  const passwordMatches = await bcrypt.compare(password, user?.password_hash ?? dummyPasswordHash);

  if (!user || !passwordMatches) {
    throw Object.assign(new Error('Invalid email or password'), {
      status: 401,
      expose: true,
    });
  }

  return { id: user.id, name: user.name, email: user.email, created_at: user.created_at, token_version: user.token_version ?? 0 };
}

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

import { createUser } from '../services/users.js';

export async function register(req, res) {
  const { name, email, password } = req.body ?? {};

  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    throw Object.assign(new Error('Name must contain 1 to 100 characters'), {
      status: 400,
      expose: true,
    });
  }

  if (typeof email !== 'string' || email.trim().length > 254
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw Object.assign(new Error('A valid email address is required'), {
      status: 400,
      expose: true,
    });
  }

  // bcrypt only uses the first 72 bytes of a password.
  if (typeof password !== 'string' || [...password].length < 8
      || Buffer.byteLength(password, 'utf8') > 72) {
    throw Object.assign(new Error('Password must have at least 8 characters and at most 72 bytes'), {
      status: 400,
      expose: true,
    });
  }

  const user = await createUser(name.trim(), email.trim().toLowerCase(), password);
  res.status(201).json({ user });
}

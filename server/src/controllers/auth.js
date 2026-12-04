import { createSession } from '../services/sessions.js';
import { manageAccount } from '../services/account.js';
import { authenticateUser, createUser } from '../services/users.js';

export async function login(req, res) {
  const { email, password } = req.body ?? {};

  if (typeof email !== 'string' || email.trim().length > 254
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      || typeof password !== 'string' || !password
      || Buffer.byteLength(password, 'utf8') > 72) {
    throw Object.assign(new Error('A valid email and password are required'), {
      status: 400,
      expose: true,
    });
  }

  const user = await authenticateUser(email.trim().toLowerCase(), password);
  res.set('Cache-Control', 'no-store');
  res.json(createSession(user));
}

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


export function refresh(req, res) {
  res.set('Cache-Control', 'no-store');
  res.json(createSession(req.authUser, req.sessionStartedAt));
}

function currentPassword(body) {
  if (typeof body?.current_password !== 'string' || !body.current_password
      || Buffer.byteLength(body.current_password) > 72) {
    throw Object.assign(new Error('Current password is required (at most 72 UTF-8 bytes)'), { status: 400, expose: true });
  }
  return body.current_password;
}

export async function changePassword(req, res) {
  const current = currentPassword(req.body);
  const password = req.body?.new_password;
  if (typeof password !== 'string' || [...password].length < 8 || Buffer.byteLength(password) > 72) {
    throw Object.assign(new Error('New password must have at least 8 characters and at most 72 UTF-8 bytes'), { status: 400, expose: true });
  }
  await manageAccount(req.user.id, current, password);
  res.set('Cache-Control', 'no-store');
  res.status(204).end();
}

export async function deleteAccount(req, res) {
  const current = currentPassword(req.body);
  if (req.body?.delete_owned_projects !== true) {
    throw Object.assign(new Error('Confirm deletion of your account and all owned projects'), { status: 400, expose: true });
  }
  await manageAccount(req.user.id, current);
  res.set('Cache-Control', 'no-store');
  res.status(204).end();
}

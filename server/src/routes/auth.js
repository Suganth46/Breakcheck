import { Router } from 'express';
import { registerRateLimit, loginIpRateLimit, loginEmailRateLimit } from '../middleware/authRateLimits.js';
import { login, register } from '../controllers/auth.js';
import { validateBody } from '../middleware/validateBody.js';

export const authRouter = Router();
authRouter.post('/register', registerRateLimit,
  validateBody({ properties: { name: 'string', email: 'string', password: 'string' },
    required: ['name', 'email', 'password'] }), register);
authRouter.post('/login', loginIpRateLimit,
  validateBody({ properties: { email: 'string', password: 'string' },
    required: ['email', 'password'] }), loginEmailRateLimit, login);

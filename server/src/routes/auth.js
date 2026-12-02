import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { login, register } from '../controllers/auth.js';
import { validateBody } from '../middleware/validateBody.js';

export const authRouter = Router();
const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({
    error: 'Too many authentication attempts. Please try again later.',
  }),
});

authRouter.post('/register', authRateLimit,
  validateBody({ properties: { name: 'string', email: 'string', password: 'string' },
    required: ['name', 'email', 'password'] }), register);
authRouter.post('/login', authRateLimit,
  validateBody({ properties: { email: 'string', password: 'string' },
    required: ['email', 'password'] }), login);

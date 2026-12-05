import { authenticate } from '../middleware/auth.js';
import { rateLimit } from 'express-rate-limit';
import { Router } from 'express';
import { registerRateLimit, loginIpRateLimit, loginEmailIpRateLimit } from '../middleware/authRateLimits.js';
import { login, register, refresh, changePassword, deleteAccount } from '../controllers/auth.js';
import { validateBody } from '../middleware/validateBody.js';

export const authRouter = Router();
authRouter.post('/register', registerRateLimit,
  validateBody({ properties: { name: 'string', email: 'string', password: 'string' },
    required: ['name', 'email', 'password'] }), register);
authRouter.post('/login', loginIpRateLimit,
  validateBody({ properties: { email: 'string', password: 'string' },
    required: ['email', 'password'] }), loginEmailIpRateLimit, login);


const accountLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10,
  keyGenerator: req => String(req.user.id), skipSuccessfulRequests: true,
  standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many account attempts. Please try again later.' },
});
authRouter.post('/refresh', authenticate, refresh);
authRouter.patch('/password', authenticate, accountLimit, changePassword);
authRouter.delete('/account', authenticate, accountLimit, deleteAccount);

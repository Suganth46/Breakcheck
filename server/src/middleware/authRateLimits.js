import { createHash } from 'node:crypto';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

const options = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    const seconds = Number(res.get('Retry-After'));
    return res.status(429).json({
      error: `Too many authentication attempts. Please try again in ${seconds} seconds.`,
      retry_after_seconds: seconds,
    });
  },
};

export const registerRateLimit = rateLimit({ ...options, limit: 10 });

// A higher IP ceiling accommodates users behind the same office/college router.
export const loginIpRateLimit = rateLimit({
  ...options, limit: 100, skipSuccessfulRequests: true,
});

export const loginEmailIpRateLimit = rateLimit({
  ...options, limit: 10, skipSuccessfulRequests: true,
  // Invalid addresses are still covered by the IP limiter and input validation.
  skip: req => typeof req.body?.email !== 'string' || req.body.email.trim().length > 254
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.email.trim()),
  // Match login normalization; hash to avoid retaining raw emails in the store.
  keyGenerator: req => {
    const emailHash = createHash('sha256').update(req.body.email.trim().toLowerCase()).digest('hex');
    return `${ipKeyGenerator(req.ip)}:${emailHash}`;
  },
});

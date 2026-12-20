import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

function createAuthRateLimiter({ max, message, windowMs = env.authRateLimitWindowMs }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message,
        },
      });
    },
  });
}

export const loginRateLimiter = createAuthRateLimiter({
  max: env.loginRateLimitMax,
  message: 'Too many login attempts. Please wait before trying again.',
});

export const registerRateLimiter = createAuthRateLimiter({
  max: env.registerRateLimitMax,
  message: 'Too many registration attempts. Please wait before trying again.',
});

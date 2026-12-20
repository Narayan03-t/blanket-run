import crypto from 'node:crypto';
import { env } from './env.js';

export function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashSessionToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function safeEqualStrings(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') {
    return false;
  }
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

export function getSessionCookieOptions(expiresAt) {
  const allowedSameSite = ['lax', 'strict', 'none'];
  const sameSite = allowedSameSite.includes(env.cookieSameSite) ? env.cookieSameSite : 'lax';

  return {
    httpOnly: true,
    secure: sameSite === 'none' ? true : env.cookieSecure,
    sameSite,
    path: '/api',
    expires: expiresAt,
  };
}

export function getClearSessionCookieOptions() {
  const allowedSameSite = ['lax', 'strict', 'none'];
  const sameSite = allowedSameSite.includes(env.cookieSameSite) ? env.cookieSameSite : 'lax';

  return {
    httpOnly: true,
    secure: sameSite === 'none' ? true : env.cookieSecure,
    sameSite,
    path: '/api',
  };
}

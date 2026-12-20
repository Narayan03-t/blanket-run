import { env } from '../config/env.js';
import {
  getClearSessionCookieOptions,
  hashSessionToken,
  safeEqualStrings,
} from '../config/security.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { AppError } from './errorHandler.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function requireAuth(req, res, next) {
  try {
    const rawToken = req.cookies?.[env.sessionCookieName];
    if (!rawToken || typeof rawToken !== 'string') {
      const error = new AppError('Authentication is required to access this resource.', 401);
      error.code = 'AUTH_REQUIRED';
      return next(error);
    }

    const tokenHash = hashSessionToken(rawToken);
    const session = await Session.findOne({ tokenHash });

    if (!session || session.expiresAt <= new Date()) {
      if (session) {
        await Session.deleteOne({ _id: session._id });
      }
      res.clearCookie(env.sessionCookieName, getClearSessionCookieOptions());
      const error = new AppError('Your session is invalid or has expired. Please sign in again.', 401);
      error.code = 'INVALID_SESSION';
      return next(error);
    }

    const user = await User.findById(session.user);
    if (!user || !user.isActive) {
      await Session.deleteOne({ _id: session._id });
      res.clearCookie(env.sessionCookieName, getClearSessionCookieOptions());
      const error = new AppError('Account is unavailable or disabled.', 401);
      error.code = 'INVALID_SESSION';
      return next(error);
    }

    req.session = session;
    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireCsrf(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const providedToken = req.get('x-csrf-token');
  const expectedToken = req.session?.csrfToken;

  if (!providedToken || !expectedToken || !safeEqualStrings(providedToken, expectedToken)) {
    const error = new AppError('Invalid or missing CSRF token.', 403);
    error.code = 'CSRF_INVALID';
    return next(error);
  }

  return next();
}

export function authorizeRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      const error = new AppError('Authentication is required.', 401);
      error.code = 'AUTH_REQUIRED';
      return next(error);
    }

    if (!allowedRoles.includes(req.user.role)) {
      const error = new AppError('You do not have permission to perform this action.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    return next();
  };
}

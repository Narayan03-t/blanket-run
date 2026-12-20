import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import {
  generateOpaqueToken,
  getClearSessionCookieOptions,
  getSessionCookieOptions,
  hashSessionToken,
} from '../config/security.js';
import { AppError } from '../middleware/errorHandler.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { validateLoginInput, validateRegisterInput } from '../validators/authValidators.js';

// Pre-generated non-secret hash used to equalize login timing when email is not found.
const TIMING_EQUALIZATION_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu/0w1bB5R9e1C9W2B0E4U7I8O9P0Q1Ra';

async function createSessionForUser(user, req, res) {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashSessionToken(rawToken);
  const csrfToken = generateOpaqueToken(24);
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 60 * 60 * 1000);

  await Session.create({
    tokenHash,
    user: user._id,
    csrfToken,
    expiresAt,
    userAgent: String(req.get('user-agent') || '').slice(0, 300),
    ipAddress: String(req.ip || '').slice(0, 100),
  });

  res.cookie(env.sessionCookieName, rawToken, getSessionCookieOptions(expiresAt));

  return { csrfToken, expiresAt };
}

export async function register(req, res, next) {
  try {
    const validation = validateRegisterInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for registration details.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { name, email, password, role } = validation.data;

    const existingUser = await User.findOne({ email }).select('_id');
    if (existingUser) {
      const error = new AppError('An account with this email address already exists.', 409);
      error.code = 'EMAIL_IN_USE';
      return next(error);
    }

    const passwordHash = await bcrypt.hash(password, env.bcryptSaltRounds);

    // Public registration permits only validated public roles (donor or shelter_manager);
    // admin and volunteer can never be self-assigned.
    const user = await User.create({
      name,
      email,
      passwordHash,
      role,
      isActive: true,
    });

    const { csrfToken, expiresAt } = await createSessionForUser(user, req, res);

    return res.status(201).json({
      user: user.toSafeJSON(),
      csrfToken,
      sessionExpiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    if (error.code === 11000) {
      const conflictError = new AppError('An account with this email address already exists.', 409);
      conflictError.code = 'EMAIL_IN_USE';
      return next(conflictError);
    }
    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    const validation = validateLoginInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Invalid email or password.', 401);
      error.code = 'INVALID_CREDENTIALS';
      return next(error);
    }

    const { email, password } = validation.data;
    const user = await User.findOne({ email }).select('+passwordHash');

    if (!user) {
      await bcrypt.compare(password, TIMING_EQUALIZATION_HASH);
      const error = new AppError('Invalid email or password.', 401);
      error.code = 'INVALID_CREDENTIALS';
      return next(error);
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches || !user.isActive) {
      const error = new AppError('Invalid email or password.', 401);
      error.code = 'INVALID_CREDENTIALS';
      return next(error);
    }

    const { csrfToken, expiresAt } = await createSessionForUser(user, req, res);

    return res.status(200).json({
      user: user.toSafeJSON(),
      csrfToken,
      sessionExpiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function logout(req, res, next) {
  try {
    if (req.session?._id) {
      await Session.deleteOne({ _id: req.session._id });
    }
    res.clearCookie(env.sessionCookieName, getClearSessionCookieOptions());

    return res.status(200).json({
      message: 'Signed out successfully.',
    });
  } catch (error) {
    return next(error);
  }
}

export async function getCurrentUser(req, res) {
  return res.status(200).json({
    user: req.user.toSafeJSON(),
    csrfToken: req.session.csrfToken,
    sessionExpiresAt: req.session.expiresAt.toISOString(),
  });
}

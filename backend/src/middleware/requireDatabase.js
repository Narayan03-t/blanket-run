import mongoose from 'mongoose';
import { AppError } from './errorHandler.js';

/**
 * Ensures MongoDB is connected before executing database-backed routes.
 * /api/health remains completely independent of this middleware.
 */
export function requireDatabase(_req, _res, next) {
  if (mongoose.connection.readyState !== 1) {
    const error = new AppError(
      'Database is currently unavailable. Configure MONGODB_URI and ensure Blanket Run MongoDB is running.',
      503
    );
    error.code = 'DATABASE_UNAVAILABLE';
    return next(error);
  }
  return next();
}

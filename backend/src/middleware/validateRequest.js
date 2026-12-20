import { AppError } from './errorHandler.js';

/**
 * Basic request validation convention for future endpoints.
 * Ensures required body fields exist and are non-empty strings when strings are provided.
 *
 * Usage:
 *   router.post('/example', requireBodyFields(['title', 'quantity']), handler);
 */
export function requireBodyFields(fields) {
  return (req, _res, next) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const missing = fields.filter((field) => {
      const value = body[field];
      if (value === undefined || value === null) return true;
      if (typeof value === 'string' && value.trim() === '') return true;
      return false;
    });

    if (missing.length > 0) {
      const error = new AppError('Validation failed for request body.', 400, {
        missingFields: missing,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    return next();
  };
}

/**
 * Validates that req.body is a plain JSON object.
 */
export function requireJsonObjectBody(req, _res, next) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    const error = new AppError('Request body must be a JSON object.', 400);
    error.code = 'INVALID_BODY';
    return next(error);
  }
  return next();
}

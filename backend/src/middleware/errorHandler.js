export class AppError extends Error {
  constructor(message, statusCode = 500, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, AppError);
  }
}

export function errorHandler(err, _req, res, _next) {
  // Handle malformed JSON request bodies produced by express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Request body contains invalid JSON.',
      },
    });
  }

  // Handle Mongoose validation errors
  if (err.name === 'ValidationError' && err.errors) {
    const fieldErrors = Object.fromEntries(
      Object.entries(err.errors).map(([field, detail]) => [field, detail.message])
    );
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed for one or more fields.',
        details: { fieldErrors },
      },
    });
  }

  // Handle invalid MongoDB ObjectId casts
  if (err.name === 'CastError' && err.kind === 'ObjectId') {
    return res.status(400).json({
      error: {
        code: 'INVALID_ID',
        message: 'The provided identifier is invalid.',
      },
    });
  }

  // Handle MongoDB duplicate key errors without leaking internal metadata
  if (err.code === 11000) {
    return res.status(409).json({
      error: {
        code: 'CONFLICT',
        message: 'A record with that unique value already exists.',
      },
    });
  }

  // Handle MongoDB connectivity loss mid-request
  if (err.name === 'MongooseServerSelectionError' || err.name === 'MongoNetworkError') {
    return res.status(503).json({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database is currently unavailable. Please try again later.',
      },
    });
  }

  const statusCode =
    Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;

  const isProduction = process.env.NODE_ENV === 'production';

  if (statusCode >= 500 && !err.isOperational) {
    console.error('[API Error]', err);
  }

  const payload = {
    error: {
      code: err.code || (statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR'),
      message:
        statusCode >= 500 && isProduction && !err.isOperational
          ? 'An unexpected error occurred.'
          : err.message || 'Request failed.',
    },
  };

  if (err.details !== undefined) {
    payload.error.details = err.details;
  }

  if (!isProduction && err.stack && statusCode >= 500 && !err.isOperational) {
    payload.error.stack = err.stack;
  }

  return res.status(statusCode).json(payload);
}

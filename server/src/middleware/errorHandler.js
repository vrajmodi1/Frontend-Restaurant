import { Prisma } from '../../generated/postgresql/index.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

export function notFoundHandler(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'));
}

// Express 5 error-handling middleware (4 args required)
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  let statusCode = err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.isOperational ? err.message : 'An unexpected server error occurred.';

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      statusCode = 409;
      code = 'DUPLICATE_ENTRY';
      message = 'A record with this unique value already exists.';
    } else if (err.code === 'P2025') {
      statusCode = 404;
      code = 'RECORD_NOT_FOUND';
      message = 'Requested record was not found.';
    } else if (err.code === 'P2003') {
      statusCode = 409;
      code = 'FOREIGN_KEY_CONSTRAINT';
      message = 'Operation violates a database relationship constraint.';
    } else if (err.code === 'P2028') {
      statusCode = 503;
      code = 'TRANSACTION_TIMEOUT';
      message = 'The request took too long to complete and was safely rolled back. Please try again.';
    } else {
      statusCode = 400;
      code = err.code;
      message = 'Database request could not be completed.';
    }
  } else if (err instanceof Prisma.PrismaClientValidationError) {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Invalid data supplied to database query.';
  } else if (err.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Request body contains invalid JSON.';
  }

  if (env.nodeEnv !== 'test') {
    console.error(`[error] ${statusCode} ${code}:`, err.message);
  }

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(env.nodeEnv === 'development' && statusCode >= 500 ? { details: err.message } : {}),
    },
  });
}


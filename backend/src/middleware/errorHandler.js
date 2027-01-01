class AppError extends Error {
  constructor(code, message, statusCode = 500) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    Error.captureStackTrace(this, this.constructor);
  }
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const isAppError = error instanceof AppError;
  const statusCode = isAppError
    ? error.statusCode
    : Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500;
  const code = isAppError ? error.code : statusCode < 500 ? 'BAD_REQUEST' : 'INTERNAL_SERVER_ERROR';
  const message = isAppError
    ? error.message
    : statusCode < 500
      ? error.message
      : 'An unexpected error occurred';

  if (statusCode >= 500) {
    console.error('Request failed:', error);
  }

  return res.status(statusCode).json({
    success: false,
    error: { code, message },
  });
}

module.exports = { AppError, errorHandler };

const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { AppError } = require('./errorHandler');

const USER_ROLES = ['self_tracker', 'reviewer', 'admin'];

function authenticate(req, res, next) {
  const authorization = req.get('authorization');
  const match = authorization && /^Bearer\s+([^\s]+)$/i.exec(authorization);

  if (!match) {
    return next(new AppError('UNAUTHORIZED', 'A valid bearer token is required', 401));
  }

  let payload;
  try {
    payload = jwt.verify(match[1], env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return next(new AppError('UNAUTHORIZED', 'The access token is invalid or expired', 401));
  }

  if (
    !payload ||
    typeof payload === 'string' ||
    payload.tokenType !== 'access' ||
    typeof payload.sub !== 'string' ||
    typeof payload.email !== 'string' ||
    !USER_ROLES.includes(payload.role)
  ) {
    return next(new AppError('UNAUTHORIZED', 'The access token is invalid or expired', 401));
  }

  req.user = {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
  };
  return next();
}

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('UNAUTHORIZED', 'Authentication is required', 401));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('FORBIDDEN', 'You are not allowed to access this resource', 403));
    }

    return next();
  };
}

module.exports = { authenticate, authorize };

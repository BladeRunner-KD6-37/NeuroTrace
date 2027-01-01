const { createHash, randomUUID, timingSafeEqual } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/mongo/User');
const { AppError } = require('../middleware/errorHandler');

const SALT_ROUNDS = 10;
const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL = '7d';
const ACCESS_TOKEN_EXPIRES_IN = 15 * 60;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REGISTRATION_ROLES = ['self_tracker', 'reviewer'];

function hashRefreshToken(refreshToken) {
  return createHash('sha256').update(refreshToken).digest('hex');
}

function matchesRefreshToken(refreshToken, storedHash) {
  if (typeof storedHash !== 'string' || !/^[a-f\d]{64}$/i.test(storedHash)) {
    return false;
  }

  const tokenHash = Buffer.from(hashRefreshToken(refreshToken), 'hex');
  const expectedHash = Buffer.from(storedHash, 'hex');
  return timingSafeEqual(tokenHash, expectedHash);
}

function validateEmail(email) {
  if (typeof email !== 'string' || !EMAIL_PATTERN.test(email.trim())) {
    throw new AppError('INVALID_EMAIL', 'A valid email address is required', 400);
  }
  return email.trim().toLowerCase();
}

function publicUser(user) {
  return {
    id: user.id || String(user._id),
    email: user.email,
    role: user.role,
  };
}

function createTokenPair(user) {
  const identity = {
    subject: String(user._id),
    email: user.email,
    role: user.role,
  };

  const accessToken = jwt.sign(
    {
      tokenType: 'access',
      email: identity.email,
      role: identity.role,
      jti: randomUUID(),
    },
    env.JWT_SECRET,
    { subject: identity.subject, expiresIn: ACCESS_TOKEN_TTL, algorithm: 'HS256' },
  );
  const refreshToken = jwt.sign(
    { tokenType: 'refresh', jti: randomUUID() },
    env.JWT_REFRESH_SECRET,
    { subject: identity.subject, expiresIn: REFRESH_TOKEN_TTL, algorithm: 'HS256' },
  );

  return { accessToken, refreshToken };
}

async function saveRefreshToken(user, refreshToken) {
  user.refreshTokenHash = hashRefreshToken(refreshToken);
  await user.save();
}

async function register(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('INVALID_INPUT', 'Registration details are required', 400);
  }

  const email = validateEmail(input.email);
  if (typeof input.password !== 'string' || input.password.length < 8) {
    throw new AppError('WEAK_PASSWORD', 'Password must be at least 8 characters long', 400);
  }

  const role = input.role === undefined ? 'self_tracker' : input.role;
  if (!REGISTRATION_ROLES.includes(role)) {
    throw new AppError('INVALID_ROLE', 'Public registration is limited to self_tracker or reviewer', 400);
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);
  const user = new User({ email, passwordHash, role });
  const tokens = createTokenPair(user);

  try {
    await saveRefreshToken(user, tokens.refreshToken);
  } catch (error) {
    if (error.code === 11000) {
      throw new AppError('EMAIL_ALREADY_REGISTERED', 'An account with this email already exists', 409);
    }
    throw error;
  }

  return { user: publicUser(user), ...tokens, expiresIn: ACCESS_TOKEN_EXPIRES_IN };
}

async function login(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('INVALID_INPUT', 'Email and password are required', 400);
  }

  const email = validateEmail(input.email);
  if (typeof input.password !== 'string' || input.password.length === 0) {
    throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
  }

  const user = await User.findOne({ email }).select('+passwordHash +refreshTokenHash');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
  }

  const tokens = createTokenPair(user);
  await saveRefreshToken(user, tokens.refreshToken);

  return { user: publicUser(user), ...tokens, expiresIn: ACCESS_TOKEN_EXPIRES_IN };
}

function verifyRefreshToken(refreshToken) {
  try {
    const payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
    if (
      !payload ||
      typeof payload === 'string' ||
      payload.tokenType !== 'refresh' ||
      typeof payload.sub !== 'string'
    ) {
      throw new Error('Invalid refresh token claims');
    }
    return payload;
  } catch {
    throw new AppError('INVALID_REFRESH_TOKEN', 'The refresh token is invalid or expired', 401);
  }
}

async function refresh(input = {}) {
  const refreshToken = input && input.refreshToken;
  if (typeof refreshToken !== 'string' || refreshToken.length === 0) {
    throw new AppError('INVALID_REFRESH_TOKEN', 'A refresh token is required', 401);
  }

  const payload = verifyRefreshToken(refreshToken);
  const user = await User.findById(payload.sub).select('+refreshTokenHash');
  if (!user || !matchesRefreshToken(refreshToken, user.refreshTokenHash)) {
    throw new AppError('INVALID_REFRESH_TOKEN', 'The refresh token is invalid or expired', 401);
  }

  const tokens = createTokenPair(user);
  const refreshTokenHash = hashRefreshToken(tokens.refreshToken);
  const rotatedUser = await User.findOneAndUpdate(
    { _id: user._id, refreshTokenHash: user.refreshTokenHash },
    { $set: { refreshTokenHash } },
    { runValidators: true },
  );

  if (!rotatedUser) {
    throw new AppError('INVALID_REFRESH_TOKEN', 'The refresh token has already been used', 401);
  }

  return { user: publicUser(user), ...tokens, expiresIn: ACCESS_TOKEN_EXPIRES_IN };
}

async function logout(userId) {
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { refreshTokenHash: null } },
    { runValidators: true },
  );

  if (!user) {
    throw new AppError('USER_NOT_FOUND', 'User account was not found', 404);
  }
}

module.exports = { login, logout, refresh, register };

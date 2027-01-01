const scoringService = require('../services/scoringService');
const { AppError } = require('../middleware/errorHandler');
const { sendSuccess } = require('../utils/response');

function resolveRequestedUser(requestingUser, requestedUserId) {
  if (requestedUserId === undefined) {
    return requestingUser.id;
  }

  if (
    typeof requestedUserId !== 'string' ||
    (requestingUser.role === 'self_tracker' &&
      requestedUserId.toLowerCase() !== requestingUser.id.toLowerCase())
  ) {
    throw new AppError('FORBIDDEN', 'You can only access your own scores', 403);
  }
  return requestedUserId.toLowerCase();
}

async function list(req, res) {
  const requestedUserId = resolveRequestedUser(req.user, req.query.userId);
  const result = await scoringService.getScoresForUser(requestedUserId, req.query.category);
  return sendSuccess(res, result);
}

async function compute(req, res) {
  const body = req.body || {};
  const allowedFields = new Set(['userId', 'category']);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('INVALID_INPUT', 'Request body must be an object', 400);
  }
  const unsupportedField = Object.keys(body).find((field) => !allowedFields.has(field));
  if (unsupportedField) {
    throw new AppError('INVALID_INPUT', `Unsupported field: ${unsupportedField}`, 400);
  }

  const requestedUserId = resolveRequestedUser(req.user, body.userId);
  const scores = await scoringService.computeScoresForUser(requestedUserId, body.category);
  return sendSuccess(res, { scores });
}

module.exports = { compute, list };

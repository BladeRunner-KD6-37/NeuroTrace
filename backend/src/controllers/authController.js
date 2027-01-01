const authService = require('../services/authService');
const { sendSuccess } = require('../utils/response');

async function register(req, res) {
  const result = await authService.register(req.body);
  return sendSuccess(res, result, 201);
}

async function login(req, res) {
  const result = await authService.login(req.body);
  return sendSuccess(res, result);
}

async function refresh(req, res) {
  const result = await authService.refresh(req.body);
  return sendSuccess(res, result);
}

async function logout(req, res) {
  await authService.logout(req.user.id);
  return sendSuccess(res, { message: 'Logged out successfully' });
}

function me(req, res) {
  return sendSuccess(res, {
    id: req.user.id,
    email: req.user.email,
    role: req.user.role,
  });
}

module.exports = { login, logout, me, refresh, register };

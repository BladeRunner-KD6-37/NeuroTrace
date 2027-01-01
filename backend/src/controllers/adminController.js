const seedService = require('../services/seedService');
const { sendSuccess } = require('../utils/response');

async function seed(req, res) {
  const result = await seedService.seedDemoData();
  return sendSuccess(res, result);
}

async function reset(req, res) {
  seedService.validateResetRequest(req.body && req.body.confirmation);
  const result = await seedService.resetDemoData();
  return sendSuccess(res, result);
}

module.exports = { reset, seed };

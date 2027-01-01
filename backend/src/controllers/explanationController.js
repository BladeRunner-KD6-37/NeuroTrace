const explanationService = require('../services/explanationService');
const { sendSuccess } = require('../utils/response');

async function get(req, res) {
  const result = await explanationService.getOrGenerateExplanation(req.params.riskScoreId, req.user);
  return sendSuccess(res, result);
}

module.exports = { get };

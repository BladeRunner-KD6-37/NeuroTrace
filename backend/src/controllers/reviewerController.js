const reviewerService = require('../services/reviewerService');
const { sendSuccess } = require('../utils/response');

async function listTrackers(req, res) {
  const trackers = await reviewerService.listTrackers();
  return sendSuccess(res, { trackers });
}

async function getSummary(req, res) {
  const summary = await reviewerService.getTrackerSummary(req.params.userId);
  return sendSuccess(res, summary);
}

module.exports = { getSummary, listTrackers };

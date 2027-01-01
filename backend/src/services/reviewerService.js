const mongoose = require('mongoose');
const { Op } = require('sequelize');
const env = require('../config/env');
const User = require('../models/mongo/User');
const SymptomEntry = require('../models/mongo/SymptomEntry');
const { Explanation, RiskScore } = require('../models/postgres');
const { AppError } = require('../middleware/errorHandler');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function validateUserId(userId) {
  if (typeof userId !== 'string' || !OBJECT_ID_PATTERN.test(userId)) {
    throw new AppError('INVALID_USER_ID', 'userId must be a valid ID', 400);
  }
}

async function listTrackers() {
  const users = await User.find({ role: 'self_tracker' })
    .select('_id email createdAt')
    .sort({ createdAt: -1 })
    .lean();
  return users.map((user) => ({
    id: String(user._id),
    email: user.email,
    createdAt: user.createdAt,
  }));
}

async function getTrackerSummary(userId) {
  validateUserId(userId);
  const tracker = await User.findOne({
    _id: new mongoose.Types.ObjectId(userId),
    role: 'self_tracker',
  }).select('_id email role createdAt').lean();

  if (!tracker) {
    throw new AppError('TRACKER_NOT_FOUND', 'Tracker was not found', 404);
  }

  const [entries, scoreRecords] = await Promise.all([
    SymptomEntry.find({ userId: tracker._id }).sort({ occurredAt: -1 }).lean(),
    RiskScore.findAll({
      where: { userId: String(tracker._id) },
      order: [['computedAt', 'DESC']],
    }),
  ]);

  const latestByCategory = new Map();
  for (const record of scoreRecords) {
    const score = typeof record.toJSON === 'function' ? record.toJSON() : record;
    if (!latestByCategory.has(score.category)) {
      latestByCategory.set(score.category, score);
    }
  }
  const latestScores = [...latestByCategory.values()];
  const scoreIds = latestScores.map((score) => score.id);
  const explanations = scoreIds.length === 0
    ? []
    : await Explanation.findAll({
      where: { riskScoreId: { [Op.in]: scoreIds } },
      order: [['generatedAt', 'DESC']],
    });
  const explanationByScoreId = new Map();
  for (const explanationRecord of explanations) {
    const explanation = typeof explanationRecord.toJSON === 'function'
      ? explanationRecord.toJSON()
      : explanationRecord;
    if (!explanationByScoreId.has(explanation.riskScoreId)) {
      explanationByScoreId.set(explanation.riskScoreId, explanation);
    }
  }

  const latestExplanation = explanations[0] &&
    (typeof explanations[0].toJSON === 'function' ? explanations[0].toJSON() : explanations[0]);
  return {
    tracker: {
      id: String(tracker._id),
      email: tracker.email,
      createdAt: tracker.createdAt,
    },
    entries,
    scoresWithExplanations: latestScores.map((score) => ({
      ...score,
      explanation: explanationByScoreId.get(score.id) || null,
    })),
    metadata: {
      scoringVersion: latestScores[0]?.scoringVersion || env.SCORING_VERSION,
      llmModel: latestExplanation?.llmModel || env.LLM_MODEL,
      generatedAt: new Date(),
    },
  };
}

module.exports = { getTrackerSummary, listTrackers };

const env = require('../config/env');
const SymptomEntry = require('../models/mongo/SymptomEntry');
const { AuditLog, RiskScore } = require('../models/postgres');
const { AppError } = require('../middleware/errorHandler');

const CATEGORIES = ['tremor', 'memory', 'speech', 'sleep', 'mood', 'motor', 'other'];
const CATEGORY_SET = new Set(CATEGORIES);
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;
const FREQUENCY_DAYS = 14;
const MINIMUM_ENTRIES = 2;
const WEIGHTS = Object.freeze({ severity: 0.5, trend: 0.3, frequency: 0.2 });

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function calculateScore(inputEntries, referenceDate = new Date()) {
  if (!Array.isArray(inputEntries) || !(referenceDate instanceof Date) || Number.isNaN(referenceDate.getTime())) {
    throw new TypeError('Entries and a valid reference date are required');
  }

  const windowStart = referenceDate.getTime() - WINDOW_DAYS * DAY_IN_MILLISECONDS;
  const entries = inputEntries
    .filter((entry) => (
      entry &&
      Number.isInteger(entry.severity) &&
      entry.severity >= 1 &&
      entry.severity <= 5 &&
      entry.occurredAt instanceof Date &&
      !Number.isNaN(entry.occurredAt.getTime()) &&
      entry.occurredAt.getTime() >= windowStart &&
      entry.occurredAt.getTime() <= referenceDate.getTime()
    ))
    .sort((left, right) => left.occurredAt - right.occurredAt);

  if (entries.length < MINIMUM_ENTRIES) {
    return null;
  }

  const recentEntries = entries.slice(-5);
  const recentSeverityAvg = mean(recentEntries.map((entry) => entry.severity));
  // Map severity 1..5 linearly to 0..100.
  const recentSeverityScore = ((recentSeverityAvg - 1) / 4) * 100;

  const splitAt = Math.floor(entries.length / 2);
  const olderHalfMean = mean(entries.slice(0, splitAt).map((entry) => entry.severity));
  const recentHalfMean = mean(entries.slice(splitAt).map((entry) => entry.severity));
  const severityDelta = recentHalfMean - olderHalfMean;
  // A maximum +/-4 severity delta maps to 0..100, with no change centered at 50.
  const rateOfChangeScore = clamp(50 + severityDelta * 12.5, 0, 100);

  const frequencyStart = referenceDate.getTime() - FREQUENCY_DAYS * DAY_IN_MILLISECONDS;
  const recentFrequencyCount = entries.filter(
    (entry) => entry.occurredAt.getTime() >= frequencyStart,
  ).length;
  // Ten or more entries in 14 days saturate the frequency component.
  const frequencyScore = clamp(recentFrequencyCount * 10, 0, 100);

  const score = Math.round(clamp(
    recentSeverityScore * WEIGHTS.severity +
    rateOfChangeScore * WEIGHTS.trend +
    frequencyScore * WEIGHTS.frequency,
    0,
    100,
  ));
  const trend = severityDelta >= 0.4
    ? 'rising'
    : severityDelta <= -0.4
      ? 'falling'
      : 'stable';
  const contributingEntryIds = entries
    .slice(-10)
    .reverse()
    .map((entry) => String(entry._id));

  return {
    score,
    trend,
    contributingEntryIds,
    contributingFactors: {
      recentSeverityAvg,
      severityDelta,
      recentFrequencyCount,
      weights: WEIGHTS,
    },
  };
}

function validateUserId(userId) {
  if (typeof userId !== 'string' || !OBJECT_ID_PATTERN.test(userId)) {
    throw new AppError('INVALID_USER_ID', 'userId must be a valid ID', 400);
  }
}

function validateCategory(category) {
  if (category !== undefined && (typeof category !== 'string' || !CATEGORY_SET.has(category))) {
    throw new AppError('INVALID_CATEGORY', 'Category must be one of the supported symptom categories', 400);
  }
}

async function computeCategoryScore(userId, category, referenceDate) {
  const windowStart = new Date(referenceDate.getTime() - WINDOW_DAYS * DAY_IN_MILLISECONDS);
  const entries = await SymptomEntry.find({
    userId,
    category,
    occurredAt: { $gte: windowStart, $lte: referenceDate },
  }).sort({ occurredAt: 1 });
  const calculation = calculateScore(entries, referenceDate);

  if (!calculation) {
    return null;
  }

  const riskScore = await RiskScore.create({
    userId,
    category,
    ...calculation,
    scoringVersion: env.SCORING_VERSION,
    computedAt: referenceDate,
  });
  await AuditLog.create({
    userId,
    action: 'score_computed',
    metadata: {
      riskScoreId: String(riskScore.id),
      category,
      score: riskScore.score,
      trend: riskScore.trend,
      scoringVersion: env.SCORING_VERSION,
      computedAt: referenceDate.toISOString(),
    },
  });

  return riskScore;
}

async function computeScoresForUser(userId, category) {
  validateUserId(userId);
  validateCategory(category);
  const referenceDate = new Date();

  const categories = category
    ? [category]
    : await SymptomEntry.distinct('category', {
      userId,
      occurredAt: {
        $gte: new Date(referenceDate.getTime() - WINDOW_DAYS * DAY_IN_MILLISECONDS),
        $lte: referenceDate,
      },
    });

  const unsupportedCategory = categories.find((value) => !CATEGORY_SET.has(value));
  if (unsupportedCategory) {
    throw new AppError('INVALID_CATEGORY', 'Entries contain an unsupported category', 400);
  }

  const scores = await Promise.all(
    categories.map((currentCategory) => computeCategoryScore(userId, currentCategory, referenceDate)),
  );
  return scores.filter(Boolean);
}

async function getScoresForUser(userId, category) {
  validateUserId(userId);
  validateCategory(category);

  const where = { userId };
  if (category) {
    where.category = category;
  }

  const history = await RiskScore.findAll({
    where,
    order: [['computedAt', 'DESC']],
    limit: 100,
  });

  const latest = category
    ? history.slice(0, 1)
    : (await Promise.all(CATEGORIES.map((currentCategory) => (
      RiskScore.findOne({
        where: { userId, category: currentCategory },
        order: [['computedAt', 'DESC']],
      })
    )))).filter(Boolean);

  return { latest, history };
}

module.exports = { calculateScore, computeScoresForUser, getScoresForUser };

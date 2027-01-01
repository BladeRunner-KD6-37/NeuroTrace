const env = require('../config/env');
const SymptomEntry = require('../models/mongo/SymptomEntry');
const { AuditLog, Explanation, RiskScore } = require('../models/postgres');
const { AppError } = require('../middleware/errorHandler');
const { chatCompletion } = require('./llmClient');

const UUID_PATTERN = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const ALLOWED_ROLES = new Set(['self_tracker', 'reviewer', 'admin']);
const SYSTEM_PROMPT = [
  'Explain the provided deterministic risk score and trend using ONLY the given data.',
  'Do not introduce new risk claims, probabilities, or diagnoses.',
  'Reference entries by date, not by ID.',
  'Write in plain, calm, non-alarming language suitable for a general audience.',
].join(' ');

function validateRequest(riskScoreId, requestingUser) {
  if (typeof riskScoreId !== 'string' || !UUID_PATTERN.test(riskScoreId)) {
    throw new AppError('INVALID_RISK_SCORE_ID', 'riskScoreId must be a valid ID', 400);
  }
  if (
    !requestingUser ||
    typeof requestingUser.id !== 'string' ||
    !ALLOWED_ROLES.has(requestingUser.role)
  ) {
    throw new AppError('UNAUTHORIZED', 'Authentication is required', 401);
  }
}

function toPlain(record) {
  return record && typeof record.toJSON === 'function' ? record.toJSON() : record;
}

function sanitizeNoteSnippet(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

function stripHtml(value) {
  return value.replace(/<[^>]*>/g, '').trim();
}

function formatEntry(entry) {
  return {
    date: new Date(entry.occurredAt).toISOString().slice(0, 10),
    category: entry.category,
    severity: entry.severity,
    note: sanitizeNoteSnippet(entry.rawNote),
  };
}

function formatDelta(value) {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
}

function buildFallbackExplanation(riskScore) {
  const factors = riskScore.contributingFactors || {};
  const recentSeverityAvg = Number.isFinite(Number(factors.recentSeverityAvg))
    ? Number(factors.recentSeverityAvg)
    : null;
  const severityDelta = Number.isFinite(Number(factors.severityDelta))
    ? Number(factors.severityDelta)
    : null;
  const recentFrequencyCount = Number.isInteger(Number(factors.recentFrequencyCount))
    ? Number(factors.recentFrequencyCount)
    : null;

  const details = [];
  if (recentSeverityAvg !== null) {
    details.push(`the recent average severity was ${recentSeverityAvg.toFixed(1)} out of 5`);
  }
  if (severityDelta !== null) {
    details.push(`the change between the older and recent groups was ${formatDelta(severityDelta)}`);
  }
  if (recentFrequencyCount !== null) {
    details.push(`${recentFrequencyCount} entries were logged in the recent 14-day period`);
  }

  const scoreSummary = `The deterministic ${riskScore.category} score is ${riskScore.score} out of 100, with a ${riskScore.trend} trend.`;
  if (details.length === 0) {
    return `${scoreSummary} An AI-generated explanation is currently unavailable.`;
  }
  return `${scoreSummary} The recorded factors were ${details.join('; ')}. An AI-generated explanation is currently unavailable.`;
}

function explanationResponse(explanation, { cached, fallback = false }) {
  return {
    explanation: {
      riskScoreId: explanation.riskScoreId,
      explanationText: explanation.explanationText,
      llmModel: explanation.llmModel,
      generatedAt: explanation.generatedAt,
    },
    cached,
    fallback,
  };
}

async function getOrGenerateExplanation(riskScoreId, requestingUser) {
  validateRequest(riskScoreId, requestingUser);
  const riskScoreRecord = await RiskScore.findByPk(riskScoreId);
  if (!riskScoreRecord) {
    throw new AppError('RISK_SCORE_NOT_FOUND', 'Risk score was not found', 404);
  }

  const riskScore = toPlain(riskScoreRecord);
  if (
    requestingUser.role === 'self_tracker' &&
    String(riskScore.userId).toLowerCase() !== requestingUser.id.toLowerCase()
  ) {
    throw new AppError('FORBIDDEN', 'You can only view explanations for your own scores', 403);
  }

  const cached = await Explanation.findOne({ where: { riskScoreId } });
  if (cached) {
    return explanationResponse(toPlain(cached), { cached: true });
  }

  const contributingEntryIds = Array.isArray(riskScore.contributingEntryIds)
    ? riskScore.contributingEntryIds
    : [];
  const entries = contributingEntryIds.length === 0
    ? []
    : await SymptomEntry.find({
      _id: { $in: contributingEntryIds },
      userId: riskScore.userId,
    });
  const formattedEntries = entries.map(formatEntry);
  const promptData = {
    score: riskScore.score,
    trend: riskScore.trend,
    category: riskScore.category,
    contributingFactors: riskScore.contributingFactors || {},
    entries: formattedEntries,
  };

  let explanationText;
  let fallback = false;
  try {
    const response = await chatCompletion({
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(promptData) },
      ],
      responseFormat: null,
    });
    explanationText = stripHtml(response);
    if (!explanationText) {
      throw new Error('LLM returned an empty explanation');
    }
  } catch (error) {
    console.error('Explanation generation unavailable:', error.message);
    explanationText = buildFallbackExplanation(riskScore);
    fallback = true;
  }

  const generatedAt = new Date();
  if (fallback) {
    return explanationResponse({
      riskScoreId,
      explanationText,
      llmModel: env.LLM_MODEL,
      generatedAt,
    }, { cached: false, fallback: true });
  }

  const explanation = await Explanation.create({
    riskScoreId,
    explanationText,
    llmModel: env.LLM_MODEL,
    generatedAt,
  });
  try {
    await AuditLog.create({
      userId: String(riskScore.userId),
      action: 'explanation_generated',
      metadata: {
        riskScoreId,
        llmModel: env.LLM_MODEL,
        generatedAt: generatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Could not write explanation_generated audit log:', error.message);
  }

  return explanationResponse(toPlain(explanation), { cached: false });
}

module.exports = {
  SYSTEM_PROMPT,
  buildFallbackExplanation,
  getOrGenerateExplanation,
};

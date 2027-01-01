const test = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/neurotrace-test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:test@localhost:5432/neurotrace_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || '0123456789abcdef0123456789abcdef';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'fedcba9876543210fedcba9876543210';
process.env.LLM_API_KEY = 'test-api-key';
process.env.LLM_BASE_URL = 'http://llm.test/v1';
process.env.LLM_MODEL = 'test-model';

const SymptomEntry = require('../src/models/mongo/SymptomEntry');
const { AuditLog, Explanation, RiskScore } = require('../src/models/postgres');
const { getOrGenerateExplanation } = require('../src/services/explanationService');

const riskScoreId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ownUserId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const otherUserId = 'cccccccccccccccccccccccc';
const contributingEntryId = 'dddddddddddddddddddddddd';
const requester = { id: ownUserId, role: 'self_tracker', email: 'demo@example.com' };
const original = {
  findRiskScore: RiskScore.findByPk,
  findExplanation: Explanation.findOne,
  createExplanation: Explanation.create,
  findEntries: SymptomEntry.find,
  createAudit: AuditLog.create,
  fetch: global.fetch,
};

function scoreRecord(overrides = {}) {
  return {
    id: riskScoreId,
    userId: ownUserId,
    category: 'tremor',
    score: 72,
    trend: 'rising',
    contributingEntryIds: [contributingEntryId],
    contributingFactors: {
      recentSeverityAvg: 4.2,
      severityDelta: 1.5,
      recentFrequencyCount: 6,
      weights: { severity: 0.5, trend: 0.3, frequency: 0.2 },
    },
    ...overrides,
  };
}

function setup({ score = scoreRecord(), cached = null, entries = [] } = {}) {
  const calls = { entriesFilter: null, explanationToCreate: null, audits: [] };
  RiskScore.findByPk = async () => score;
  Explanation.findOne = async () => cached;
  Explanation.create = async (value) => {
    calls.explanationToCreate = value;
    return value;
  };
  SymptomEntry.find = async (filter) => {
    calls.entriesFilter = filter;
    return entries;
  };
  AuditLog.create = async (value) => calls.audits.push(value);
  return calls;
}

test.afterEach(() => {
  RiskScore.findByPk = original.findRiskScore;
  Explanation.findOne = original.findExplanation;
  Explanation.create = original.createExplanation;
  SymptomEntry.find = original.findEntries;
  AuditLog.create = original.createAudit;
  global.fetch = original.fetch;
});

test('generates, sanitizes, caches, and audits an explanation without including internal entry IDs', async () => {
  const calls = setup({
    entries: [{
      _id: contributingEntryId,
      userId: ownUserId,
      occurredAt: new Date('2026-12-30T22:00:00.000Z'),
      category: 'tremor',
      severity: 4,
      rawNote: 'Hands shook <script>alert(1)</script>\u0000 after coffee',
    }],
  });
  let promptData;
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    promptData = { url, body };
    return new Response(JSON.stringify({
      choices: [{ message: { content: '<p>Recent entries show a higher recorded severity.</p>' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const result = await getOrGenerateExplanation(riskScoreId, requester);
  const userPrompt = promptData.body.messages[1].content;

  assert.equal(result.cached, false);
  assert.equal(result.fallback, false);
  assert.equal(result.explanation.explanationText, 'Recent entries show a higher recorded severity.');
  assert.equal(result.explanation.llmModel, 'test-model');
  assert.ok(result.explanation.generatedAt instanceof Date);
  assert.equal(calls.explanationToCreate.explanationText, result.explanation.explanationText);
  assert.equal(calls.audits[0].action, 'explanation_generated');
  assert.equal(promptData.url, 'http://llm.test/v1/chat/completions');
  assert.equal('response_format' in promptData.body, false);
  assert.equal(userPrompt.includes(contributingEntryId), false);
  assert.equal(userPrompt.includes('script'), false);
  assert.equal(userPrompt.includes('date":"2026-12-30'), true);
  assert.deepEqual(calls.entriesFilter._id.$in, [contributingEntryId]);
  assert.equal(calls.entriesFilter.userId, ownUserId);
});

test('returns cached explanations without looking up entries or calling the LLM', async () => {
  const cached = {
    riskScoreId,
    explanationText: 'Previously generated explanation.',
    llmModel: 'cached-model',
    generatedAt: new Date('2026-12-31T00:00:00.000Z'),
  };
  setup({ cached });
  global.fetch = async () => {
    throw new Error('LLM should not be called for a cached explanation');
  };

  const result = await getOrGenerateExplanation(riskScoreId, requester);
  assert.equal(result.cached, true);
  assert.equal(result.fallback, false);
  assert.equal(result.explanation.explanationText, cached.explanationText);
  assert.equal(result.explanation.llmModel, 'cached-model');
  assert.equal(result.explanation.generatedAt, cached.generatedAt);
});

test('returns a traceable deterministic fallback on LLM outage and does not cache it', async () => {
  const calls = setup();
  global.fetch = async () => {
    throw new Error('network unavailable');
  };

  const result = await getOrGenerateExplanation(riskScoreId, requester);
  assert.equal(result.fallback, true);
  assert.equal(result.cached, false);
  assert.match(result.explanation.explanationText, /72 out of 100/);
  assert.match(result.explanation.explanationText, /recent average severity was 4.2 out of 5/);
  assert.equal(result.explanation.llmModel, 'test-model');
  assert.ok(result.explanation.generatedAt instanceof Date);
  assert.equal(calls.explanationToCreate, null);
  assert.equal(calls.audits.length, 0);
});

test('rejects missing scores and prevents self-trackers from reading another user score', async () => {
  setup({ score: null });
  await assert.rejects(
    getOrGenerateExplanation(riskScoreId, requester),
    (error) => error.statusCode === 404,
  );

  setup({ score: scoreRecord({ userId: otherUserId }) });
  await assert.rejects(
    getOrGenerateExplanation(riskScoreId, requester),
    (error) => error.statusCode === 403,
  );
});

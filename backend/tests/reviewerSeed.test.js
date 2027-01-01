const test = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/neurotrace-test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:test@localhost:5432/neurotrace_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || '0123456789abcdef0123456789abcdef';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'fedcba9876543210fedcba9876543210';

const User = require('../src/models/mongo/User');
const SymptomEntry = require('../src/models/mongo/SymptomEntry');
const { AuditLog, Explanation, RiskScore } = require('../src/models/postgres');
const scoringService = require('../src/services/scoringService');
const reviewerService = require('../src/services/reviewerService');
const seedService = require('../src/services/seedService');

const original = {
  userFind: User.find,
  userFindOne: User.findOne,
  entryFind: SymptomEntry.find,
  riskFindAll: RiskScore.findAll,
  explanationFindAll: Explanation.findAll,
};

test.afterEach(() => {
  User.find = original.userFind;
  User.findOne = original.userFindOne;
  SymptomEntry.find = original.entryFind;
  RiskScore.findAll = original.riskFindAll;
  Explanation.findAll = original.explanationFindAll;
});

test('builds 24 confirmed synthetic entries across four weeks with expected trend directions', () => {
  const baseDate = new Date('2027-01-01T12:00:00.000Z');
  const entries = seedService.buildDemoEntries('aaaaaaaaaaaaaaaaaaaaaaaa', baseDate);
  const span = entries[entries.length - 1].occurredAt.getTime() -
    entries[0].occurredAt.getTime();
  const categories = new Set(entries.map((entry) => entry.category));
  const tremorScore = scoringService.calculateScore(
    entries.filter((entry) => entry.category === 'tremor'),
    baseDate,
  );
  const sleepScore = scoringService.calculateScore(
    entries.filter((entry) => entry.category === 'sleep'),
    baseDate,
  );

  assert.equal(entries.length, 24);
  assert.deepEqual([...categories].sort(), ['memory', 'mood', 'sleep', 'tremor']);
  assert.ok(span >= 27 * 24 * 60 * 60 * 1000);
  assert.ok(entries.every((entry) => (
    entry.rawNote.startsWith('Synthetic NeuroTrace demo entry ') &&
    entry.extractedTags.userConfirmed &&
    entry.extractedTags.extractionFailed === false
  )));
  assert.equal(tremorScore.trend, 'rising');
  assert.equal(sleepScore.trend, 'falling');
});

test('reviewer summary returns safe tracker data and the latest score per category with cached explanations', async () => {
  const trackerId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const tracker = {
    _id: trackerId,
    email: 'tracker@neurotrace.demo',
    role: 'self_tracker',
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
  };
  const makeQuery = (result) => ({
    select() { return this; },
    sort() { return this; },
    lean: async () => result,
  });
  const trackerRows = [{ _id: trackerId, email: tracker.email, createdAt: tracker.createdAt }];
  User.find = () => makeQuery(trackerRows);
  const trackers = await reviewerService.listTrackers();
  assert.deepEqual(trackers, [{
    id: trackerId,
    email: tracker.email,
    createdAt: tracker.createdAt,
  }]);
  User.findOne = () => makeQuery(tracker);
  const entry = { _id: 'synthetic-entry', category: 'tremor' };
  SymptomEntry.find = () => ({
    sort() { return this; },
    lean: async () => [entry],
  });

  const oldScore = {
    id: 'old-score',
    category: 'tremor',
    userId: trackerId,
    computedAt: new Date('2026-12-29T00:00:00.000Z'),
    toJSON() { return this; },
  };
  const latestScore = {
    id: 'latest-score',
    category: 'tremor',
    userId: trackerId,
    score: 72,
    trend: 'rising',
    scoringVersion: 'v1.0-rules',
    computedAt: new Date('2026-12-31T00:00:00.000Z'),
    toJSON() { return this; },
  };
  const sleepScore = {
    id: 'sleep-score',
    category: 'sleep',
    userId: trackerId,
    score: 32,
    trend: 'falling',
    scoringVersion: 'v1.0-rules',
    computedAt: new Date('2026-12-30T00:00:00.000Z'),
    toJSON() { return this; },
  };
  RiskScore.findAll = async () => [latestScore, oldScore, sleepScore];
  Explanation.findAll = async () => [{
    riskScoreId: 'latest-score',
    explanationText: 'Synthetic cached explanation',
    llmModel: 'synthetic-demo-seed',
    generatedAt: new Date('2026-12-31T01:00:00.000Z'),
    toJSON() { return this; },
  }];

  const result = await reviewerService.getTrackerSummary(trackerId);

  assert.equal(result.tracker.id, trackerId);
  assert.equal('passwordHash' in result.tracker, false);
  assert.deepEqual(result.entries, [entry]);
  assert.equal(result.scoresWithExplanations.length, 2);
  assert.equal(result.scoresWithExplanations[0].id, 'latest-score');
  assert.equal(result.scoresWithExplanations[0].explanation.llmModel, 'synthetic-demo-seed');
  assert.equal(result.scoresWithExplanations[1].explanation, null);
  assert.equal(result.metadata.scoringVersion, 'v1.0-rules');
  assert.equal(result.metadata.llmModel, 'synthetic-demo-seed');
  assert.ok(result.metadata.generatedAt instanceof Date);
});

test('demo seed is blocked in production and reset requires explicit confirmation', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  assert.throws(
    () => seedService.assertDemoSeedingAllowed(),
    (error) => error.code === 'DEMO_SEED_DISABLED' && error.statusCode === 403,
  );
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }

  assert.throws(
    () => seedService.validateResetRequest(''),
    (error) => error.code === 'RESET_CONFIRMATION_REQUIRED' && error.statusCode === 400,
  );
  assert.doesNotThrow(() => seedService.validateResetRequest('RESET_NEUROTRACE_DEMO'));
});

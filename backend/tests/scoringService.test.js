const test = require('node:test');
const assert = require('node:assert/strict');

process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/neurotrace-test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:test@localhost:5432/neurotrace_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || '0123456789abcdef0123456789abcdef';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'fedcba9876543210fedcba9876543210';

const { calculateScore } = require('../src/services/scoringService');

function makeEntries(severities, referenceDate) {
  const spacing = 24 * 60 * 60 * 1000;
  return severities.map((severity, index) => ({
    _id: `entry-${index}`,
    severity,
    occurredAt: new Date(referenceDate.getTime() - (severities.length - index) * spacing),
  }));
}

test('calculates rising, stable, and falling trends deterministically', () => {
  const referenceDate = new Date('2026-12-31T12:00:00.000Z');
  const rising = calculateScore(makeEntries([1, 1, 1, 5, 5, 5], referenceDate), referenceDate);
  const stable = calculateScore(makeEntries([3, 3, 3, 3, 3, 3], referenceDate), referenceDate);
  const falling = calculateScore(makeEntries([5, 5, 5, 1, 1, 1], referenceDate), referenceDate);

  assert.equal(rising.trend, 'rising');
  assert.equal(rising.contributingFactors.severityDelta, 4);
  assert.equal(rising.score, 72);

  assert.equal(stable.trend, 'stable');
  assert.equal(stable.contributingFactors.severityDelta, 0);
  assert.equal(stable.score, 52);

  assert.equal(falling.trend, 'falling');
  assert.equal(falling.contributingFactors.severityDelta, -4);
  assert.equal(falling.score, 32);
});

test('returns null below the minimum entry count and ignores entries outside the window', () => {
  const referenceDate = new Date('2026-12-31T12:00:00.000Z');
  assert.equal(calculateScore(makeEntries([4], referenceDate), referenceDate), null);
  assert.equal(
    calculateScore([
      ...makeEntries([2], referenceDate),
      { _id: 'old-entry', severity: 5, occurredAt: new Date('2026-10-01T00:00:00.000Z') },
    ], referenceDate),
    null,
  );
});

test('limits contributing IDs to the ten most recent entries', () => {
  const referenceDate = new Date('2026-12-31T12:00:00.000Z');
  const result = calculateScore(makeEntries(Array(12).fill(3), referenceDate), referenceDate);

  assert.equal(result.contributingEntryIds.length, 10);
  assert.deepEqual(result.contributingEntryIds, [
    'entry-11', 'entry-10', 'entry-9', 'entry-8', 'entry-7',
    'entry-6', 'entry-5', 'entry-4', 'entry-3', 'entry-2',
  ]);
});

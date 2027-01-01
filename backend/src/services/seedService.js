const bcrypt = require('bcryptjs');
const User = require('../models/mongo/User');
const SymptomEntry = require('../models/mongo/SymptomEntry');
const { AuditLog, Explanation, RiskScore } = require('../models/postgres');
const { Op } = require('sequelize');
const scoringService = require('./scoringService');
const { AppError } = require('../middleware/errorHandler');

const DEMO_USERS = [
  { email: 'tracker@neurotrace.demo', password: 'TrackerDemo123!', role: 'self_tracker' },
  { email: 'reviewer@neurotrace.demo', password: 'ReviewerDemo123!', role: 'reviewer' },
  { email: 'admin@neurotrace.demo', password: 'AdminDemo123!', role: 'admin' },
];
const ENTRY_COUNT = 24;
const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const SYNTHETIC_NOTES = {
  tremor: [
    'Mild hand shakiness noticed while writing.',
    'Hands felt a little unsteady while holding a cup.',
    'Some extra shakiness during a quiet afternoon.',
    'Noticed more hand movement while using utensils.',
    'Hands felt less steady during a routine task.',
    'More noticeable shakiness while writing today.',
  ],
  sleep: [
    'Slept well and woke up feeling rested.',
    'A mostly restful night with one brief wake-up.',
    'Sleep was a little interrupted overnight.',
    'Woke up once and took a while to fall asleep again.',
    'Rest was uneven, but the day felt manageable.',
    'Sleep was similar to the previous night.',
  ],
  memory: [
    'Remembered the usual daily plans.',
    'Needed a reminder for one routine item.',
    'Misplaced an everyday object and found it shortly after.',
    'Used a note to keep track of a small task.',
    'Remembered most plans with a written reminder.',
    'A routine detail came to mind after a short pause.',
  ],
  mood: [
    'Felt calm during the morning routine.',
    'Had a steady day with a few quiet moments.',
    'Felt a little tense before a routine task.',
    'Mood improved after taking a short break.',
    'Felt settled during the afternoon.',
    'A generally even day with no notable change.',
  ],
};
const SEVERITIES = {
  tremor: [1, 1, 2, 3, 4, 5],
  sleep: [5, 4, 4, 3, 3, 2],
  memory: [2, 2, 3, 2, 3, 3],
  mood: [2, 3, 2, 3, 2, 3],
};
const CATEGORIES = ['tremor', 'sleep', 'memory', 'mood'];

function assertDemoSeedingAllowed() {
  if (process.env.NODE_ENV === 'production') {
    throw new AppError('DEMO_SEED_DISABLED', 'Synthetic demo seeding is disabled in production', 403);
  }
}

function buildDemoEntries(userId, baseDate = new Date()) {
  return Array.from({ length: ENTRY_COUNT }, (_, index) => {
    const category = CATEGORIES[index % CATEGORIES.length];
    const occurrenceNumber = Math.floor(index / CATEGORIES.length);
    const dayOffset = 27 - Math.round((index * 27) / (ENTRY_COUNT - 1));
    const occurredAt = new Date(baseDate.getTime() - dayOffset * DAY_IN_MILLISECONDS);
    const severity = SEVERITIES[category][occurrenceNumber];
    const rawNote = `Synthetic NeuroTrace demo entry ${String(index + 1).padStart(2, '0')}: ${SYNTHETIC_NOTES[category][occurrenceNumber]}`;
    return {
      userId,
      category,
      severity,
      rawNote,
      occurredAt,
      editableUntil: new Date(occurredAt.getTime() + DAY_IN_MILLISECONDS),
      extractedTags: {
        categoriesMentioned: [category],
        severityModifier: 0,
        triggers: [],
        llmModel: 'synthetic-demo-seed',
        extractedAt: occurredAt,
        userConfirmed: true,
        extractionFailed: false,
      },
    };
  });
}

async function ensureDemoUsers() {
  const users = {};
  for (const account of DEMO_USERS) {
    let user = await User.findOne({ email: account.email });
    const passwordHash = await bcrypt.hash(account.password, 10);
    if (!user) {
      user = await User.create({
        email: account.email,
        passwordHash,
        role: account.role,
      });
    } else {
      user.role = account.role;
      user.passwordHash = passwordHash;
      user.refreshTokenHash = null;
      await user.save();
    }
    users[account.role] = user;
  }
  return users;
}

async function seedDemoData() {
  assertDemoSeedingAllowed();
  const users = await ensureDemoUsers();
  const tracker = users.self_tracker;
  const existingDemoEntries = await SymptomEntry.find({
    userId: tracker._id,
    rawNote: /^Synthetic NeuroTrace demo entry \d{2}:/,
  }).select('rawNote').lean();
  const existingNotes = new Set(existingDemoEntries.map((entry) => entry.rawNote));
  const candidates = buildDemoEntries(tracker._id);
  const missingEntries = candidates.filter((entry) => !existingNotes.has(entry.rawNote));
  if (missingEntries.length > 0) {
    await SymptomEntry.insertMany(missingEntries);
  }

  for (const category of CATEGORIES) {
    let score = await RiskScore.findOne({
      where: { userId: String(tracker._id), category },
      order: [['computedAt', 'DESC']],
    });
    if (!score || missingEntries.length > 0) {
      await scoringService.computeScoresForUser(String(tracker._id), category);
      score = await RiskScore.findOne({
        where: { userId: String(tracker._id), category },
        order: [['computedAt', 'DESC']],
      });
    }
    if (!score) {
      continue;
    }

    const existingExplanation = await Explanation.findOne({
      where: { riskScoreId: score.id },
    });
    if (!existingExplanation) {
      const generatedAt = new Date();
      await Explanation.create({
        riskScoreId: score.id,
        explanationText: `Synthetic demo explanation: the ${category} score is ${score.score} out of 100 with a ${score.trend} trend. This summary describes only the synthetic entries and deterministic scoring factors.`,
        llmModel: 'synthetic-demo-seed',
        generatedAt,
      });
      await AuditLog.create({
        userId: String(tracker._id),
        action: 'demo_explanation_seeded',
        metadata: { riskScoreId: score.id, category, generatedAt: generatedAt.toISOString() },
      });
    }
  }

  if (missingEntries.length > 0) {
    await AuditLog.create({
      userId: String(tracker._id),
      action: 'demo_seeded',
      metadata: { syntheticEntriesCreated: missingEntries.length },
    });
  }

  return {
    users: DEMO_USERS.map(({ email, role }) => ({ email, role })),
    syntheticEntriesCreated: missingEntries.length,
  };
}

async function resetDemoData() {
  assertDemoSeedingAllowed();
  const demoEmails = DEMO_USERS.map((user) => user.email);
  const demoUsers = await User.find({ email: { $in: demoEmails } }).select('_id').lean();
  const userIds = demoUsers.map((user) => String(user._id));

  if (userIds.length > 0) {
    await SymptomEntry.deleteMany({ userId: { $in: userIds } });
    const scores = await RiskScore.findAll({
      where: { userId: { [Op.in]: userIds } },
      attributes: ['id'],
    });
    const scoreIds = scores.map((score) => score.id);
    if (scoreIds.length > 0) {
      await Explanation.destroy({ where: { riskScoreId: { [Op.in]: scoreIds } } });
    }
    await RiskScore.destroy({ where: { userId: { [Op.in]: userIds } } });
    await AuditLog.destroy({ where: { userId: { [Op.in]: userIds } } });
    await User.deleteMany({ _id: { $in: demoUsers.map((user) => user._id) } });
  }

  return seedDemoData();
}

function validateResetRequest(confirmation) {
  if (confirmation !== 'RESET_NEUROTRACE_DEMO') {
    throw new AppError(
      'RESET_CONFIRMATION_REQUIRED',
      'Send confirmation: RESET_NEUROTRACE_DEMO',
      400,
    );
  }
}

module.exports = {
  buildDemoEntries,
  assertDemoSeedingAllowed,
  resetDemoData,
  seedDemoData,
  validateResetRequest,
};

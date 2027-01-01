const SymptomEntry = require('../models/mongo/SymptomEntry');
const { AppError } = require('../middleware/errorHandler');

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const CATEGORIES = new Set(['tremor', 'memory', 'speech', 'sleep', 'mood', 'motor', 'other']);
const EDITABLE_FIELDS = new Set(['category', 'severity', 'rawNote', 'occurredAt']);
const LIST_QUERY_FIELDS = new Set(['userId', 'category', 'startDate', 'endDate', 'page', 'limit']);
const ROLES = new Set(['self_tracker', 'reviewer', 'admin']);
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function assertPlainObject(value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('INVALID_INPUT', message, 400);
  }
}

function rejectUnknownFields(value, allowedFields, message) {
  const unexpected = Object.keys(value).find((field) => !allowedFields.has(field));
  if (unexpected) {
    throw new AppError('INVALID_INPUT', `${message}: ${unexpected}`, 400);
  }
}

function validateObjectId(value, fieldName) {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    throw new AppError('INVALID_ID', `${fieldName} must be a valid ID`, 400);
  }
}

function validateCategory(category) {
  if (typeof category !== 'string' || !CATEGORIES.has(category)) {
    throw new AppError('INVALID_CATEGORY', 'Category must be one of the supported symptom categories', 400);
  }
}

function validateSeverity(severity) {
  if (!Number.isInteger(severity) || severity < 1 || severity > 5) {
    throw new AppError('INVALID_SEVERITY', 'Severity must be an integer from 1 to 5', 400);
  }
}

function parseDate(value, fieldName) {
  if (!(value instanceof Date) && (typeof value !== 'string' || !value.trim())) {
    throw new AppError('INVALID_DATE', `${fieldName} must be a valid date`, 400);
  }

  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError('INVALID_DATE', `${fieldName} must be a valid date`, 400);
  }
  return date;
}

function validateRawNote(rawNote) {
  if (typeof rawNote !== 'string' || rawNote.length > 2000) {
    throw new AppError('INVALID_RAW_NOTE', 'rawNote must be a string of at most 2000 characters', 400);
  }
}

function validateEntryFields(fields, { required }) {
  if (required || Object.prototype.hasOwnProperty.call(fields, 'category')) {
    validateCategory(fields.category);
  }
  if (required || Object.prototype.hasOwnProperty.call(fields, 'severity')) {
    validateSeverity(fields.severity);
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'rawNote')) {
    validateRawNote(fields.rawNote);
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'occurredAt')) {
    fields.occurredAt = parseDate(fields.occurredAt, 'occurredAt');
  }
}

function parsePositiveInteger(value, fieldName, defaultValue, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) {
    return defaultValue;
  }

  const isIntegerString = typeof value === 'string' && /^\d+$/.test(value);
  const integer = isIntegerString ? Number(value) : value;
  if (!Number.isSafeInteger(integer) || integer < 1 || integer > maximum) {
    throw new AppError('INVALID_PAGINATION', `${fieldName} must be an integer from 1 to ${maximum}`, 400);
  }
  return integer;
}

function assertEditable(entry) {
  if (Date.now() > entry.editableUntil.getTime()) {
    throw new AppError('EDIT_WINDOW_EXPIRED', 'The 24-hour edit window has expired', 403);
  }
}

function assertOwner(entry, userId) {
  if (String(entry.userId).toLowerCase() !== userId.toLowerCase()) {
    throw new AppError('FORBIDDEN', 'You do not own this entry', 403);
  }
}

async function createEntry(userId, payload) {
  validateObjectId(userId, 'userId');
  assertPlainObject(payload, 'Entry details are required');
  rejectUnknownFields(payload, EDITABLE_FIELDS, 'Unsupported entry field');
  validateEntryFields(payload, { required: true });

  const entry = new SymptomEntry({
    userId,
    category: payload.category,
    severity: payload.severity,
    rawNote: payload.rawNote === undefined ? '' : payload.rawNote,
    occurredAt: payload.occurredAt,
    editableUntil: new Date(Date.now() + DAY_IN_MILLISECONDS),
  });
  await entry.save();
  return entry;
}

async function listEntries(requestingUser, query = {}) {
  assertPlainObject(requestingUser, 'An authenticated user is required');
  if (!ROLES.has(requestingUser.role)) {
    throw new AppError('FORBIDDEN', 'This role cannot list entries', 403);
  }
  validateObjectId(requestingUser.id, 'requesting user ID');
  const requesterId = requestingUser.id.toLowerCase();
  assertPlainObject(query, 'Query parameters must be an object');
  rejectUnknownFields(query, LIST_QUERY_FIELDS, 'Unsupported query parameter');

  const requestedUserId = query.userId === undefined ? requesterId : query.userId;
  validateObjectId(requestedUserId, 'userId');
  const normalizedUserId = requestedUserId.toLowerCase();
  if (requestingUser.role === 'self_tracker' && normalizedUserId !== requesterId) {
    throw new AppError('FORBIDDEN', 'You can only view your own entries', 403);
  }

  const filter = { userId: normalizedUserId };
  if (query.category !== undefined) {
    validateCategory(query.category);
    filter.category = query.category;
  }

  const occurredAt = {};
  if (query.startDate !== undefined) {
    occurredAt.$gte = parseDate(query.startDate, 'startDate');
  }
  if (query.endDate !== undefined) {
    occurredAt.$lte = parseDate(query.endDate, 'endDate');
  }
  if (occurredAt.$gte && occurredAt.$lte && occurredAt.$gte > occurredAt.$lte) {
    throw new AppError('INVALID_DATE_RANGE', 'startDate must be on or before endDate', 400);
  }
  if (Object.keys(occurredAt).length > 0) {
    filter.occurredAt = occurredAt;
  }

  const page = parsePositiveInteger(query.page, 'page', 1);
  const limit = parsePositiveInteger(query.limit, 'limit', 50, 100);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) {
    throw new AppError('INVALID_PAGINATION', 'page is too large', 400);
  }

  const [entries, total] = await Promise.all([
    SymptomEntry.find(filter).sort({ occurredAt: -1 }).skip(skip).limit(limit),
    SymptomEntry.countDocuments(filter),
  ]);

  return {
    entries,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function updateEntry(entryId, userId, updates) {
  validateObjectId(entryId, 'entryId');
  validateObjectId(userId, 'userId');
  assertPlainObject(updates, 'Entry updates are required');
  rejectUnknownFields(updates, EDITABLE_FIELDS, 'Unsupported entry field');
  if (Object.keys(updates).length === 0) {
    throw new AppError('INVALID_INPUT', 'Provide at least one entry field to update', 400);
  }
  validateEntryFields(updates, { required: false });

  const entry = await SymptomEntry.findById(entryId);
  if (!entry) {
    throw new AppError('ENTRY_NOT_FOUND', 'Entry was not found', 404);
  }
  assertOwner(entry, userId);
  assertEditable(entry);

  for (const field of EDITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(updates, field)) {
      entry[field] = updates[field];
    }
  }

  await entry.save();
  return entry;
}

async function deleteEntry(entryId, userId) {
  validateObjectId(entryId, 'entryId');
  validateObjectId(userId, 'userId');

  const entry = await SymptomEntry.findById(entryId);
  if (!entry) {
    throw new AppError('ENTRY_NOT_FOUND', 'Entry was not found', 404);
  }
  assertOwner(entry, userId);
  assertEditable(entry);

  await entry.deleteOne();
  return { id: String(entry._id) };
}

module.exports = { createEntry, deleteEntry, listEntries, updateEntry };

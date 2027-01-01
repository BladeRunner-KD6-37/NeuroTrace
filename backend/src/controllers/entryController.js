const entryService = require('../services/entryService');
const extractionService = require('../services/extractionService');
const { sendSuccess } = require('../utils/response');

async function create(req, res) {
  const entry = await entryService.createEntry(req.user.id, req.body);
  return sendSuccess(res, entry, 201);
}

async function list(req, res) {
  const result = await entryService.listEntries(req.user, req.query);
  return sendSuccess(res, result);
}

async function update(req, res) {
  const entry = await entryService.updateEntry(req.params.id, req.user.id, req.body);
  return sendSuccess(res, entry);
}

async function remove(req, res) {
  const result = await entryService.deleteEntry(req.params.id, req.user.id);
  return sendSuccess(res, { ...result, message: 'Entry deleted successfully' });
}

async function extract(req, res) {
  const result = await extractionService.extractEntry(req.params.id, req.user.id);
  return sendSuccess(res, result);
}

async function confirmExtraction(req, res) {
  const result = await extractionService.confirmExtraction(req.params.id, req.user.id, req.body);
  return sendSuccess(res, result);
}

module.exports = { confirmExtraction, create, extract, list, remove, update };

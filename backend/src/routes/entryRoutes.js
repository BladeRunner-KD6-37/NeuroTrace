const express = require('express');
const { ipKeyGenerator, rateLimit } = require('express-rate-limit');
const entryController = require('../controllers/entryController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => (
    req.user ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip)}`
  ),
});

router.post('/', entryController.create);
router.get('/', entryController.list);
router.patch('/:id', entryController.update);
router.delete('/:id', entryController.remove);
router.post('/:id/extract', aiLimiter, entryController.extract);
router.post('/:id/confirm-extraction', aiLimiter, entryController.confirmExtraction);

module.exports = router;

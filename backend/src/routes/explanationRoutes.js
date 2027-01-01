const express = require('express');
const { ipKeyGenerator, rateLimit } = require('express-rate-limit');
const explanationController = require('../controllers/explanationController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => (
    req.user ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip)}`
  ),
});

router.get('/:riskScoreId', authenticate, aiLimiter, explanationController.get);

module.exports = router;

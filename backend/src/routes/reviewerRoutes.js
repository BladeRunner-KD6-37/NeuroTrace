const express = require('express');
const reviewerController = require('../controllers/reviewerController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, authorize('reviewer', 'admin'));
router.get('/trackers', reviewerController.listTrackers);
router.get('/:userId/summary', reviewerController.getSummary);

module.exports = router;

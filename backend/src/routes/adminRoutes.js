const express = require('express');
const adminController = require('../controllers/adminController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, authorize('admin'));
router.post('/seed', adminController.seed);
router.post('/reset', adminController.reset);

module.exports = router;

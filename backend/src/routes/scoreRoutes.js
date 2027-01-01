const express = require('express');
const scoreController = require('../controllers/scoreController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);
router.get('/', scoreController.list);
router.post('/compute', scoreController.compute);

module.exports = router;

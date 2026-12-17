const express = require('express');
const intakeController = require('../controllers/intakeController');

const router = express.Router();

router.get('/meta', intakeController.getIntakeMeta);
router.post('/submit', intakeController.submitStudentIntake);

module.exports = router;

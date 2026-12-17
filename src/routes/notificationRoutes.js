const express = require('express');
const notificationController = require('../controllers/notificationController');
const { protect, blockStudents } = require('../middleware/auth');

const router = express.Router();

router.use(protect, blockStudents);

router.get('/', notificationController.getMyNotifications);
router.patch('/read-all', notificationController.markAllAsRead);
router.patch('/:id/read', notificationController.markAsRead);

module.exports = router;

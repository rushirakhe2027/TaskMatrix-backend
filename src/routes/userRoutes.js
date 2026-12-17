const express = require('express');
const userController = require('../controllers/userController');
const { protect, blockStudents } = require('../middleware/auth');

const { uploadUserPhoto } = require('../middleware/upload');

const router = express.Router();

router.use(protect, blockStudents); // All user routes are protected and blocked for students

router.get('/', userController.getAllUsers);
router.patch('/updateMe', uploadUserPhoto, userController.updateMe);

module.exports = router;

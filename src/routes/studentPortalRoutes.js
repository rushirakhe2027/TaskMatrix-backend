const express = require('express');
const studentPortalController = require('../controllers/studentPortalController');
const { protectStudent } = require('../middleware/studentAuth');
const { uploadStudentInstructionDocs } = require('../middleware/upload');

const router = express.Router();

router.post('/auth/request-otp', studentPortalController.requestStudentOtp);
router.post('/auth/verify-otp', studentPortalController.verifyStudentOtp);

router.get('/project', protectStudent, studentPortalController.getStudentProject);
router.post(
    '/instructions',
    protectStudent,
    (req, res, next) => {
        uploadStudentInstructionDocs(req, res, (err) => {
            if (err) {
                return res.status(400).json({
                    status: 'fail',
                    message: err.message || 'Invalid file upload.',
                });
            }
            return next();
        });
    },
    studentPortalController.submitStudentInstruction
);

module.exports = router;

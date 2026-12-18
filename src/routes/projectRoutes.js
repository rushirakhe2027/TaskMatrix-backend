const express = require('express');
const projectController = require('../controllers/projectController');
const { protect, blockStudents } = require('../middleware/auth');

const { uploadProjectAttachment } = require('../middleware/upload');

const router = express.Router();

router.use(protect, blockStudents);

router.route('/')
    .get(projectController.getAllProjects)
    .post(projectController.createProject);

router.route('/:id')
    .get(projectController.getProject)
    .patch(projectController.updateProject)
    .delete(projectController.deleteProject);

router.post('/:id/milestones', projectController.addMilestone);
router.patch('/:id/milestones/:milestoneId', projectController.updateMilestone);
router.post('/:id/attachments', uploadProjectAttachment, projectController.addAttachment);
router.post('/:id/student-updates', projectController.addStudentUpdate);
router.patch('/:id/student-requests/:requestId', projectController.updateStudentRequest);
router.patch('/:id/deliverables', projectController.updateDeliverables);

module.exports = router;

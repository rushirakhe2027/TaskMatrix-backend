const jwt = require('jsonwebtoken');
const Project = require('../models/Project');
const { normalizeEmail, normalizePhone } = require('../utils/studentHelpers');

const getJwtSecret = () => process.env.JWT_SECRET || 'fallback_secret_key';

const signStudentToken = ({ projectId, email, phoneNormalized, name }) =>
    jwt.sign(
        {
            type: 'student_portal',
            projectId: String(projectId),
            email: normalizeEmail(email),
            phone: normalizePhone(phoneNormalized),
            name: String(name || '').trim(),
        },
        getJwtSecret(),
        { expiresIn: '14d' }
    );

const protectStudent = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

        if (!token) {
            return res.status(401).json({ status: 'fail', message: 'Student login required.' });
        }

        const decoded = jwt.verify(token, getJwtSecret());
        if (decoded?.type !== 'student_portal' || !decoded.projectId || !decoded.email) {
            return res.status(401).json({ status: 'fail', message: 'Invalid student session token.' });
        }

        const project = await Project.findOne({
            _id: decoded.projectId,
            status: { $ne: 'deleted' },
        });

        if (!project) {
            return res.status(401).json({
                status: 'fail',
                message: 'Your registered project could not be found or is no longer active.',
            });
        }

        const matchedMember = (project.studentGroup || []).find(
            (m) =>
                normalizeEmail(m.email) === normalizeEmail(decoded.email) &&
                normalizePhone(m.phone) === normalizePhone(decoded.phone)
        );

        if (!matchedMember) {
            return res.status(401).json({
                status: 'fail',
                message: 'Your student account is no longer linked to this project.',
            });
        }

        req.studentProject = project;
        req.studentMember = {
            name: matchedMember.name,
            email: matchedMember.email,
            phone: matchedMember.phone,
        };
        next();
    } catch {
        return res.status(401).json({
            status: 'fail',
            message: 'Your student session has expired. Please log in again.',
        });
    }
};

module.exports = {
    signStudentToken,
    protectStudent,
};

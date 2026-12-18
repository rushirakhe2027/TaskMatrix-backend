const crypto = require('crypto');
const Project = require('../models/Project');
const Task = require('../models/Task');
const User = require('../models/User');
const Notification = require('../models/Notification');
const StudentOtp = require('../models/StudentOtp');
const { findMatchingDeveloperUser, nameMatchesDeveloper } = require('../constants/developers');
const { signStudentToken } = require('../middleware/studentAuth');
const {
  EMAIL_REGEX,
  PHONE_REGEX,
  normalizeEmail,
  normalizePhone,
  isValidHttpUrl,
  formatStudentProject,
  hashStudentOtp,
  verifyOtpTimingSafe,
} = require('../utils/studentHelpers');
const {
    sendStudentOtpEmail,
    sendStudentInstructionEmail,
} = require('../utils/mailer');

const OTP_EXPIRY_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const MAX_TOTAL_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const ALLOWED_REQUEST_CATEGORIES = new Set([
    'instruction',
    'revision',
    'review_slot',
    'payment_update',
]);

const findActiveProjectForStudent = async (email, phone) => {
    const emailNorm = normalizeEmail(email);
    const phoneNorm = normalizePhone(phone);

    const candidateProjects = await Project.find({
        status: { $ne: 'deleted' },
        'studentGroup.email': emailNorm,
    }).sort('-createdAt');

    for (const project of candidateProjects) {
        const member = (project.studentGroup || []).find(
            (m) =>
                normalizeEmail(m.email) === emailNorm &&
                normalizePhone(m.phone) === phoneNorm
        );
        if (member) {
            return { project, member };
        }
    }

    return null;
};

exports.requestStudentOtp = async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        const rawPhone = String(req.body.phone || '').trim();
        const phoneNormalized = normalizePhone(rawPhone);

        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({
                status: 'fail',
                message: 'Please enter a valid registered email address.',
            });
        }
        if (!PHONE_REGEX.test(rawPhone) || phoneNormalized.length < 7) {
            return res.status(400).json({
                status: 'fail',
                message: 'Please enter your valid registered phone number.',
            });
        }

        const match = await findActiveProjectForStudent(email, rawPhone);
        if (!match) {
            return res.status(404).json({
                status: 'fail',
                message:
                    'No active project matched this Email ID and Phone Number. Double-check the credentials you entered when registering.',
            });
        }

        const { project, member } = match;

        const existingOtp = await StudentOtp.findOne({
            purpose: 'login',
            email,
            projectId: project._id,
        }).sort('-createdAt');

        if (existingOtp) {
            const elapsedMs = Date.now() - new Date(existingOtp.createdAt).getTime();
            if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
                const retryAfterSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
                return res.status(429).json({
                    status: 'fail',
                    retryAfterSeconds,
                    message: `Please wait ${retryAfterSeconds}s before requesting another OTP.`,
                });
            }
        }

        const otp = String(crypto.randomInt(100000, 1000000));
        const otpHash = hashStudentOtp({ purpose: 'login', email, phoneNormalized, otp });

        await StudentOtp.deleteMany({ purpose: 'login', email, projectId: project._id });
        const otpRecord = await StudentOtp.create({
            purpose: 'login',
            email,
            phoneNormalized,
            projectId: project._id,
            otpHash,
            expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
        });

        let emailRes;
        try {
            emailRes = await sendStudentOtpEmail({
                email,
                studentName: member.name,
                projectTitle: project.name,
                referenceCode: project.referenceCode || `TM-${String(project._id).slice(-6).toUpperCase()}`,
                otp,
            });
        } catch (mailErr) {
            await StudentOtp.deleteOne({ _id: otpRecord._id });
            return res.status(502).json({
                status: 'fail',
                message: `Unable to send OTP email right now: ${mailErr.message}`,
            });
        }

        if (!emailRes.configured) {
            if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
                await StudentOtp.deleteOne({ _id: otpRecord._id });
                return res.status(503).json({
                    status: 'fail',
                    message:
                        'Email OTP service is not configured on the backend yet. Please contact R Tech Solutions (+91 7264002076).',
                });
            }
            console.log(`[DEV ONLY] Student Portal OTP for ${email}: ${otp}`);
        }

        return res.status(200).json({
            status: 'success',
            message: emailRes.configured
                ? `A 6-digit verification code has been sent to ${email}.`
                : `Development mode: check the backend console for the 6-digit OTP.`,
            data: {
                projectTitle: project.name,
                referenceCode: project.referenceCode || '',
                studentName: member.name,
                expiresInSeconds: Math.round(OTP_EXPIRY_MS / 1000),
                cooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
            },
        });
    } catch (err) {
        console.error('REQUEST STUDENT OTP ERROR:', err);
        return res.status(500).json({ status: 'error', message: err.message });
    }
};

exports.verifyStudentOtp = async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        const rawPhone = String(req.body.phone || '').trim();
        const phoneNormalized = normalizePhone(rawPhone);
        const otp = String(req.body.otp || '').trim();

        if (!EMAIL_REGEX.test(email) || phoneNormalized.length < 7) {
            return res.status(400).json({
                status: 'fail',
                message: 'Valid email and phone number are required.',
            });
        }

        if (!/^\d{6}$/.test(otp)) {
            return res.status(400).json({
                status: 'fail',
                message: 'Please enter the 6-digit numeric OTP sent to your email.',
            });
        }

        const match = await findActiveProjectForStudent(email, rawPhone);
        if (!match) {
            return res.status(404).json({
                status: 'fail',
                message: 'No active project found matching this Email ID and Phone Number.',
            });
        }

        const { project, member } = match;
        const otpRecord = await StudentOtp.findOne({
            purpose: 'login',
            email,
            phoneNormalized,
            projectId: project._id,
        }).sort('-createdAt');

        if (!otpRecord || new Date(otpRecord.expiresAt).getTime() < Date.now()) {
            return res.status(401).json({
                status: 'fail',
                message: 'OTP has expired or was not requested. Please request a new code.',
            });
        }

        if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
            await StudentOtp.deleteOne({ _id: otpRecord._id });
            return res.status(429).json({
                status: 'fail',
                message: 'Too many invalid OTP attempts. Please request a fresh code.',
            });
        }

        const isValid = verifyOtpTimingSafe({
            expectedHash: otpRecord.otpHash,
            purpose: 'login',
            email,
            phoneNormalized,
            otp,
        });

        if (!isValid) {
            otpRecord.attempts += 1;
            await otpRecord.save();
            const remainingAttempts = Math.max(0, MAX_OTP_ATTEMPTS - otpRecord.attempts);
            return res.status(401).json({
                status: 'fail',
                message:
                    remainingAttempts > 0
                        ? `Incorrect OTP. ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining.`
                        : 'Too many incorrect attempts. Please request a new OTP.',
            });
        }

        await StudentOtp.deleteMany({ purpose: 'login', email, projectId: project._id });

        const token = signStudentToken({
            projectId: project._id,
            email: member.email,
            phoneNormalized,
            name: member.name,
        });

        const tasks = await Task.find({ project: project._id }).select(
            'title status category updatedAt'
        );

        return res.status(200).json({
            status: 'success',
            token,
            data: {
                student: {
                    name: member.name,
                    email: member.email,
                    phone: member.phone,
                },
                project: formatStudentProject(project, tasks),
            },
        });
    } catch (err) {
        console.error('VERIFY STUDENT OTP ERROR:', err);
        return res.status(500).json({ status: 'error', message: err.message });
    }
};

exports.getStudentProject = async (req, res) => {
    try {
        const project = req.studentProject;
        const tasks = await Task.find({ project: project._id }).select(
            'title status category updatedAt'
        );

        return res.status(200).json({
            status: 'success',
            data: {
                student: req.studentMember,
                project: formatStudentProject(project, tasks),
            },
        });
    } catch (err) {
        console.error('GET STUDENT PROJECT ERROR:', err);
        return res.status(500).json({ status: 'error', message: err.message });
    }
};

exports.submitStudentInstruction = async (req, res) => {
    try {
        const project = req.studentProject;
        const student = req.studentMember;
        const files = Array.isArray(req.files) ? req.files : [];

        const totalFileBytes = files.reduce((sum, f) => sum + (f.size || f.buffer?.length || 0), 0);
        if (totalFileBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
            return res.status(400).json({
                status: 'fail',
                message:
                    'Total attachment size exceeds 4 MB. Please compress your files or share a Google Drive link instead.',
            });
        }

        const rawCategory = String(req.body.category || 'instruction').trim();
        const category = ALLOWED_REQUEST_CATEGORIES.has(rawCategory) ? rawCategory : 'instruction';
        const subject = String(req.body.subject || '').trim();
        const message = String(req.body.message || '').trim();
        const driveLink = String(req.body.driveLink || '').trim();
        const preferredSlot = String(req.body.preferredSlot || '').trim();
        const transactionRef = String(req.body.transactionRef || '').trim();
        const paidAmountClaimed = Number(req.body.paidAmountClaimed || 0);

        if (!subject) {
            return res.status(400).json({
                status: 'fail',
                message: 'Please provide a short subject for your instruction.',
            });
        }
        if (!message) {
            return res.status(400).json({
                status: 'fail',
                message: 'Please describe your instruction or requirement details.',
            });
        }
        if (!isValidHttpUrl(driveLink)) {
            return res.status(400).json({
                status: 'fail',
                message: 'External Drive / GitHub link must start with http:// or https://.',
            });
        }
        if (!Number.isFinite(paidAmountClaimed) || paidAmountClaimed < 0) {
            return res.status(400).json({
                status: 'fail',
                message: 'Paid amount must be a valid non-negative number.',
            });
        }

        const requestEntry = {
            category,
            subject,
            message,
            attachmentNames: files.map((f) => f.originalname),
            attachmentCount: files.length,
            driveLink,
            preferredSlot,
            transactionRef,
            paidAmountClaimed,
            submittedByName: student.name,
            submittedByEmail: student.email,
            status: 'pending',
        };

        // Resolve assigned developers + CEO email & TaskMatrix user IDs
        const workspaceUsers = await User.find({ role: { $ne: 'student' } }).select(
            '_id name email role'
        );
        const developerEmails = [];
        const recipientUserIds = new Set();

        (project.members || []).forEach((m) => {
            if (m.user) recipientUserIds.add(String(m.user));
        });

        (project.assignedDevelopers || []).forEach((dev) => {
            const matchedUser = findMatchingDeveloperUser(dev.name, workspaceUsers);
            if (matchedUser) {
                recipientUserIds.add(String(matchedUser._id));
                if (matchedUser.email) developerEmails.push(matchedUser.email);
            }
        });

        const adminNotifyEmail = (
            process.env.ADMIN_NOTIFY_EMAIL || 'rushirakhe0020@gmail.com'
        ).toLowerCase();
        const adminUser = workspaceUsers.find(
            (u) =>
                normalizeEmail(u.email) === adminNotifyEmail ||
                nameMatchesDeveloper(u.name, 'RUSHIKESH RAKHE')
        );
        if (adminUser) {
            recipientUserIds.add(String(adminUser._id));
        }

        let emailNotification = { configured: false, sentTo: [] };
        try {
            emailNotification = await sendStudentInstructionEmail({
                project,
                student,
                requestEntry,
                files,
                developerEmails,
            });
        } catch (mailErr) {
            console.error('INSTRUCTION MAIL ERROR:', mailErr.message);
            if (files.length > 0) {
                return res.status(502).json({
                    status: 'fail',
                    message: `Could not email your attached documents (${mailErr.message}). Because files are not saved on the server, please try again or paste a Drive link.`,
                });
            }
            emailNotification.error = mailErr.message;
        }

        if (files.length > 0 && !emailNotification.configured) {
            return res.status(503).json({
                status: 'fail',
                message:
                    'Email delivery is not configured on the backend yet, so uploaded documents cannot be forwarded without saving them on the website. Please paste a Google Drive link or contact R Tech Solutions.',
            });
        }

        project.studentRequests.push(requestEntry);
        await project.save();

        if (recipientUserIds.size > 0) {
            try {
                const fileNote =
                    files.length > 0 ? ` • ${files.length} file(s) emailed` : '';
                const notifications = [...recipientUserIds].map((recipientId) => ({
                    recipient: recipientId,
                    type: 'project_update',
                    title: `Student Request: ${project.name}`,
                    message: `${student.name} sent "${subject}"${fileNote}`,
                    relatedResource: { resourceId: project._id, resourceType: 'Project' },
                }));
                await Notification.insertMany(notifications);
            } catch (notifyErr) {
                console.error('Instruction notification error (non-fatal):', notifyErr.message);
            }
        }

        const tasks = await Task.find({ project: project._id }).select(
            'title status category updatedAt'
        );

        return res.status(201).json({
            status: 'success',
            message:
                files.length > 0
                    ? `Instruction logged and ${files.length} document(s) emailed directly to R Tech Solutions (not stored on the website).`
                    : 'Your instruction has been sent to your R Tech developer team.',
            data: {
                emailNotification,
                project: formatStudentProject(project, tasks),
            },
        });
    } catch (err) {
        console.error('SUBMIT STUDENT INSTRUCTION ERROR:', err);
        return res.status(400).json({ status: 'fail', message: err.message });
    }
};

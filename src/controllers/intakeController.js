const crypto = require('crypto');
const Project = require('../models/Project');
const Board = require('../models/Board');
const User = require('../models/User');
const Notification = require('../models/Notification');
const {
    DEVELOPERS,
    PROJECT_DOMAINS,
    ACADEMIC_BRANCHES,
    ACADEMIC_YEARS,
    PAYMENT_MODES,
    findMatchingDeveloperUser,
    nameMatchesDeveloper,
} = require('../constants/developers');
const { updateUserRevenue } = require('../utils/projectHelpers');
const { sendIntakeNotificationEmails } = require('../utils/mailer');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+\d\s()-]{7,20}$/;

exports.getIntakeMeta = (req, res) => {
    res.status(200).json({
        status: 'success',
        data: {
            developers: DEVELOPERS,
            domains: PROJECT_DOMAINS,
            branches: ACADEMIC_BRANCHES,
            academicYears: ACADEMIC_YEARS,
            paymentModes: PAYMENT_MODES,
        },
    });
};

exports.submitStudentIntake = async (req, res) => {
    try {
        const {
            projectTitle,
            selectedDevelopers,
            groupMembers,
            totalCost,
            advancePaid,
            paymentMode,
            transactionId,
            description,
            expectedOutcome,
            collegeName,
            branch,
            academicYear,
            category,
            techStack,
            deadline,
        } = req.body;

        const cleanTitle = String(projectTitle || '').trim();
        if (!cleanTitle) {
            return res.status(400).json({ status: 'fail', message: 'Project Title is required' });
        }

        const allowedDevNames = new Set(DEVELOPERS.map((d) => d.name));
        const normalizedDevs = Array.isArray(selectedDevelopers)
            ? [...new Set(selectedDevelopers.map((d) => String(d || '').trim().toUpperCase()))].filter((d) =>
                allowedDevNames.has(d)
            )
            : [];

        if (normalizedDevs.length === 0) {
            return res.status(400).json({
                status: 'fail',
                message: 'Please select at least one developer',
            });
        }

        if (!Array.isArray(groupMembers) || groupMembers.length === 0) {
            return res.status(400).json({
                status: 'fail',
                message: 'At least one student member is required in Group Details',
            });
        }

        const sanitizedGroup = [];
        for (let i = 0; i < groupMembers.length; i += 1) {
            const member = groupMembers[i] || {};
            const name = String(member.name || '').trim();
            const email = String(member.email || '').trim().toLowerCase();
            const phone = String(member.phone || '').trim();

            if (!name) {
                return res.status(400).json({
                    status: 'fail',
                    message: `Student #${i + 1}: Name is required`,
                });
            }
            if (!EMAIL_REGEX.test(email)) {
                return res.status(400).json({
                    status: 'fail',
                    message: `Student #${i + 1}: Please provide a valid email address`,
                });
            }
            if (!PHONE_REGEX.test(phone)) {
                return res.status(400).json({
                    status: 'fail',
                    message: `Student #${i + 1}: Please provide a valid phone number`,
                });
            }

            sanitizedGroup.push({ name, email, phone });
        }

        const parsedTotalCost = Number(totalCost);
        const parsedAdvancePaid = Number(advancePaid === '' || advancePaid === undefined ? 0 : advancePaid);

        if (!Number.isFinite(parsedTotalCost) || parsedTotalCost < 0) {
            return res.status(400).json({
                status: 'fail',
                message: 'Total Project Cost must be a valid non-negative number',
            });
        }
        if (!Number.isFinite(parsedAdvancePaid) || parsedAdvancePaid < 0) {
            return res.status(400).json({
                status: 'fail',
                message: 'Advance Paid must be a valid non-negative number',
            });
        }
        if (parsedAdvancePaid > parsedTotalCost) {
            return res.status(400).json({
                status: 'fail',
                message: 'Advance Paid cannot exceed Total Project Cost',
            });
        }

        const cleanDescription = String(description || '').trim();
        if (!cleanDescription) {
            return res.status(400).json({
                status: 'fail',
                message: 'Project Description / Abstract is required',
            });
        }

        const cleanOutcome = String(expectedOutcome || '').trim();
        const cleanMode = PAYMENT_MODES.includes(paymentMode) ? paymentMode : 'Pending';
        const cleanTransactionId = String(transactionId || '').trim();
        const cleanCategory = PROJECT_DOMAINS.includes(category) ? category : 'Other';

        let parsedDeadline;
        if (deadline) {
            const candidateDate = new Date(deadline);
            if (Number.isNaN(candidateDate.getTime())) {
                return res.status(400).json({
                    status: 'fail',
                    message: 'Please provide a valid deadline date',
                });
            }
            parsedDeadline = candidateDate;
        }

        // Match canonical developer names to existing developer accounts (non-student users)
        const workspaceUsers = await User.find({ role: { $ne: 'student' } }).select('_id name email role');

        const assignedDevelopers = [];
        const memberIdsSeen = new Set();
        const members = [];
        const developerEmails = [];

        normalizedDevs.forEach((devName, idx) => {
            const matchedUser = findMatchingDeveloperUser(devName, workspaceUsers);
            assignedDevelopers.push({
                name: devName,
                user: matchedUser ? matchedUser._id : undefined,
                isPrimary: idx === 0,
            });

            if (matchedUser && !memberIdsSeen.has(matchedUser._id.toString())) {
                memberIdsSeen.add(matchedUser._id.toString());
                members.push({
                    user: matchedUser._id,
                    role: 'admin',
                });
                if (matchedUser.email) {
                    developerEmails.push(matchedUser.email);
                }
            }
        });

        // Always notify CEO/Admin (Rushikesh) in-app in TaskMatrix as well
        const adminNotifyEmail = (process.env.ADMIN_NOTIFY_EMAIL || 'rushirakhe0020@gmail.com').toLowerCase();
        const adminUser = workspaceUsers.find(
            (u) =>
                String(u.email || '').toLowerCase() === adminNotifyEmail ||
                nameMatchesDeveloper(u.name, 'RUSHIKESH RAKHE')
        );
        const notificationRecipientIds = [...new Set([
            ...members.map((m) => m.user.toString()),
            ...(adminUser ? [adminUser._id.toString()] : []),
        ])];

        const primaryOwnerId = members.length > 0 ? members[0].user : undefined;
        const referenceCode = `TM-${new Date().getFullYear().toString().slice(-2)}-${crypto
            .randomBytes(3)
            .toString('hex')
            .toUpperCase()}`;

        const project = await Project.create({
            name: cleanTitle,
            description: cleanDescription,
            expectedOutcome: cleanOutcome,
            price: parsedTotalCost,
            paidAmount: parsedAdvancePaid,
            category: cleanCategory,
            techStack: String(techStack || '').trim(),
            deadline: parsedDeadline,
            owner: primaryOwnerId,
            members,
            source: 'student_intake',
            referenceCode,
            assignedDevelopers,
            studentGroup: sanitizedGroup,
            academicDetails: {
                collegeName: String(collegeName || '').trim(),
                branch: String(branch || '').trim(),
                academicYear: String(academicYear || '').trim(),
            },
            paymentDetails: {
                mode: cleanMode,
                transactionId: cleanTransactionId,
            },
        });

        if (primaryOwnerId) {
            await updateUserRevenue(primaryOwnerId);
        }

        await Board.create({
            name: 'Main Board',
            project: project._id,
            columns: [
                { title: 'To Do', order: 1 },
                { title: 'In Progress', order: 2 },
                { title: 'Done', order: 3 },
            ],
        });

        // Best-effort in-app developer & CEO notifications in TaskMatrix
        if (notificationRecipientIds.length > 0) {
            try {
                const notifications = notificationRecipientIds.map((recipientId) => ({
                    recipient: recipientId,
                    type: 'project_update',
                    title: `New Invoice INV-${referenceCode}`,
                    message: `${sanitizedGroup[0].name} submitted "${cleanTitle}" • Total ₹${parsedTotalCost.toLocaleString('en-IN')} / Advance ₹${parsedAdvancePaid.toLocaleString('en-IN')}`,
                    relatedResource: { resourceId: project._id, resourceType: 'Project' },
                }));
                await Notification.insertMany(notifications);
            } catch (notifyErr) {
                console.error('Intake notification error (non-fatal):', notifyErr.message);
            }
        }

        const remainingAmount = parsedTotalCost - parsedAdvancePaid;

        const receipt = {
            referenceCode: project.referenceCode,
            projectTitle: project.name,
            selectedDevelopers: assignedDevelopers.map((d) => ({
                name: d.name,
                isPrimary: d.isPrimary,
            })),
            studentGroup: project.studentGroup.map((s) => ({
                name: s.name,
                email: s.email,
                phone: s.phone,
            })),
            academicDetails: project.academicDetails,
            category: project.category,
            techStack: project.techStack,
            deadline: project.deadline,
            totalCost: project.price,
            advancePaid: project.paidAmount,
            remainingAmount,
            paymentDetails: project.paymentDetails,
            description: project.description,
            expectedOutcome: project.expectedOutcome,
            status: project.status,
            submittedAt: project.createdAt,
        };

        // Must await before sending response on Vercel Serverless
        let emailNotification = {
            configured: false,
            teamNotified: [],
            studentsNotified: [],
        };
        try {
            emailNotification = await sendIntakeNotificationEmails({
                project,
                receipt,
                developerEmails,
            });
        } catch (mailErr) {
            console.error('Intake email error (non-fatal):', mailErr.message);
            emailNotification.errors = [mailErr.message];
        }

        // Return sanitized receipt only (never expose internal workspace user IDs or internal project arrays)
        res.status(201).json({
            status: 'success',
            data: {
                receipt: {
                    ...receipt,
                    emailNotification,
                },
            },
        });
    } catch (err) {
        console.error('STUDENT INTAKE ERROR:', err);
        res.status(400).json({ status: 'fail', message: err.message });
    }
};

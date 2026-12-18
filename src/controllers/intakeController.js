const crypto = require('crypto');
const Project = require('../models/Project');
const Board = require('../models/Board');
const User = require('../models/User');
const Notification = require('../models/Notification');
const StudentOtp = require('../models/StudentOtp');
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
const { sendIntakeNotificationEmails, sendStudentOtpEmail } = require('../utils/mailer');
const { signStudentToken } = require('../middleware/studentAuth');
const {
    EMAIL_REGEX,
    PHONE_REGEX,
    normalizeEmail,
    normalizePhone,
    buildReceiptFromProject,
    formatStudentProject,
    hashStudentOtp,
    verifyOtpTimingSafe,
} = require('../utils/studentHelpers');

const OTP_EXPIRY_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
const MAX_OTP_ATTEMPTS = 5;

const fail = (statusCode, message, extra = {}) => ({
    error: { statusCode, message, extra },
});

const validateAndPrepareIntake = async (body) => {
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
            hodName,
            guideName,
            category,
            techStack,
            deadline,
        } = body || {};

    const cleanTitle = String(projectTitle || '').trim();
    if (!cleanTitle) {
        return fail(400, 'Project Title is required');
    }

    const allowedDevNames = new Set(DEVELOPERS.map((d) => d.name));
    const normalizedDevs = Array.isArray(selectedDevelopers)
        ? [...new Set(selectedDevelopers.map((d) => String(d || '').trim().toUpperCase()))].filter((d) =>
            allowedDevNames.has(d)
        )
        : [];

    if (normalizedDevs.length === 0) {
        return fail(400, 'Please select at least one developer');
    }

    if (!Array.isArray(groupMembers) || groupMembers.length === 0) {
        return fail(400, 'At least one student member is required in Group Details');
    }

    const sanitizedGroup = [];
    const seenEmails = new Set();
    const seenPhones = new Set();
    for (let i = 0; i < groupMembers.length; i += 1) {
        const member = groupMembers[i] || {};
        const name = String(member.name || '').trim();
        const email = normalizeEmail(member.email);
        const phone = String(member.phone || '').trim();
        const phoneNormalized = normalizePhone(phone);
        const prn = String(member.prn || '').trim();
        const rollNo = String(member.rollNo || '').trim();

        if (!name) {
            return fail(400, `Student #${i + 1}: Name is required`);
        }
        if (!EMAIL_REGEX.test(email)) {
            return fail(400, `Student #${i + 1}: Please provide a valid email address`);
        }
        if (!PHONE_REGEX.test(phone) || phoneNormalized.length < 7) {
            return fail(400, `Student #${i + 1}: Please provide a valid phone number`);
        }
        if (!prn) {
            return fail(400, `Student #${i + 1}: PRN Number is required`);
        }
        if (!rollNo) {
            return fail(400, `Student #${i + 1}: Roll Number is required`);
        }
        if (seenEmails.has(email) || seenPhones.has(phoneNormalized)) {
            return fail(400, `Student #${i + 1}: Duplicate email or phone number inside the same group form.`);
        }
        seenEmails.add(email);
        seenPhones.add(phoneNormalized);
        sanitizedGroup.push({ name, email, phone, prn, rollNo });
    }

    const activeIntakeProjects = await Project.find({
        status: { $ne: 'deleted' },
        'studentGroup.0': { $exists: true },
    }).select('name referenceCode studentGroup');

    for (const candidate of sanitizedGroup) {
        const candidateEmail = normalizeEmail(candidate.email);
        const candidatePhone = normalizePhone(candidate.phone);

        const conflictingProject = activeIntakeProjects.find((proj) =>
            (proj.studentGroup || []).some(
                (existingMember) =>
                    normalizeEmail(existingMember.email) === candidateEmail ||
                    (candidatePhone.length >= 7 &&
                        normalizePhone(existingMember.phone) === candidatePhone)
            )
        );

        if (conflictingProject) {
            return fail(
                409,
                `${candidate.name} (${candidate.email} / ${candidate.phone}) is already registered on project "${conflictingProject.name}" (${conflictingProject.referenceCode || 'Active'}). Only one project is allowed per person — please use Student Login to access your workspace.`,
                { code: 'ONE_PROJECT_PER_PERSON' }
            );
        }
    }

    const parsedTotalCost = Number(totalCost);
    const parsedAdvancePaid = Number(advancePaid === '' || advancePaid === undefined ? 0 : advancePaid);

    if (!Number.isFinite(parsedTotalCost) || parsedTotalCost < 0) {
        return fail(400, 'Total Project Cost must be a valid non-negative number');
    }
    if (!Number.isFinite(parsedAdvancePaid) || parsedAdvancePaid < 0) {
        return fail(400, 'Advance Paid must be a valid non-negative number');
    }
    if (parsedAdvancePaid > parsedTotalCost) {
        return fail(400, 'Advance Paid cannot exceed Total Project Cost');
    }

    const cleanDescription = String(description || '').trim();
    if (!cleanDescription) {
        return fail(400, 'Project Description / Abstract is required');
    }

    let parsedDeadline;
    if (deadline) {
        const candidateDate = new Date(deadline);
        if (Number.isNaN(candidateDate.getTime())) {
            return fail(400, 'Please provide a valid deadline date');
        }
        parsedDeadline = candidateDate;
    }

    const cleanHodName = String(hodName || '').trim();
    const cleanGuideName = String(guideName || '').trim();
    if (!cleanHodName) {
        return fail(400, 'HOD Name is required');
    }
    if (!cleanGuideName) {
        return fail(400, 'Project Guide Name is required');
    }

    return {
        data: {
            cleanTitle,
            normalizedDevs,
            sanitizedGroup,
            parsedTotalCost,
            parsedAdvancePaid,
            cleanDescription,
            cleanOutcome: String(expectedOutcome || '').trim(),
            cleanMode: PAYMENT_MODES.includes(paymentMode) ? paymentMode : 'Pending',
            cleanTransactionId: String(transactionId || '').trim(),
            cleanCategory: PROJECT_DOMAINS.includes(category) ? category : 'Other',
            parsedDeadline,
            techStack: String(techStack || '').trim(),
            academicDetails: {
                collegeName: String(collegeName || '').trim(),
                branch: String(branch || '').trim(),
                academicYear: String(academicYear || '').trim(),
                hodName: cleanHodName,
                guideName: cleanGuideName,
            },
        },
    };
};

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

exports.requestRegistrationOtp = async (req, res) => {
    try {
        const validation = await validateAndPrepareIntake(req.body);
        if (validation.error) {
            return res.status(validation.error.statusCode).json({
                status: 'fail',
                ...validation.error.extra,
                message: validation.error.message,
            });
        }

        const { cleanTitle, sanitizedGroup } = validation.data;
        const primaryStudent = sanitizedGroup[0];
        const email = normalizeEmail(primaryStudent.email);
        const phoneNormalized = normalizePhone(primaryStudent.phone);

        const existingOtp = await StudentOtp.findOne({
            purpose: 'register',
            email,
            phoneNormalized,
        }).sort('-createdAt');

        if (existingOtp) {
            const elapsedMs = Date.now() - new Date(existingOtp.createdAt).getTime();
            if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
                const retryAfterSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
                return res.status(429).json({
                    status: 'fail',
                    retryAfterSeconds,
                    message: `Please wait ${retryAfterSeconds}s before requesting another verification OTP.`,
                });
            }
        }

        const otp = String(crypto.randomInt(100000, 1000000));
        const otpHash = hashStudentOtp({ purpose: 'register', email, phoneNormalized, otp });

        await StudentOtp.deleteMany({ purpose: 'register', email });
        const otpRecord = await StudentOtp.create({
            purpose: 'register',
            email,
            phoneNormalized,
            otpHash,
            expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
        });

        let emailRes;
        try {
            emailRes = await sendStudentOtpEmail({
                email,
                studentName: primaryStudent.name,
                projectTitle: cleanTitle,
                otp,
                purpose: 'register',
            });
        } catch (mailErr) {
            await StudentOtp.deleteOne({ _id: otpRecord._id });
            return res.status(502).json({
                status: 'fail',
                message: `Unable to send registration OTP to ${email}: ${mailErr.message}`,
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
            console.log(`[DEV ONLY] Registration OTP for ${email}: ${otp}`);
        }

        return res.status(200).json({
            status: 'success',
            message: emailRes.configured
                ? `A 6-digit verification OTP has been sent to ${email}.`
                : 'Development mode: check backend console for your 6-digit registration OTP.',
            data: {
                email,
                phone: primaryStudent.phone,
                studentName: primaryStudent.name,
                projectTitle: cleanTitle,
                expiresInSeconds: Math.round(OTP_EXPIRY_MS / 1000),
                cooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
            },
        });
    } catch (err) {
        console.error('REQUEST REGISTRATION OTP ERROR:', err);
        return res.status(500).json({ status: 'error', message: err.message });
    }
};

exports.submitStudentIntake = async (req, res) => {
    try {
        const validation = await validateAndPrepareIntake(req.body);
        if (validation.error) {
            return res.status(validation.error.statusCode).json({
                status: 'fail',
                ...validation.error.extra,
                message: validation.error.message,
            });
        }

        const {
            cleanTitle,
            normalizedDevs,
            sanitizedGroup,
            parsedTotalCost,
            parsedAdvancePaid,
            cleanDescription,
            cleanOutcome,
            cleanMode,
            cleanTransactionId,
            cleanCategory,
            parsedDeadline,
            techStack,
            academicDetails,
        } = validation.data;

        const otp = String(req.body.otp || '').trim();
        if (!/^\d{6}$/.test(otp)) {
            return res.status(400).json({
                status: 'fail',
                message: 'A 6-digit email verification OTP is required to register your project.',
            });
        }

        const primaryStudent = sanitizedGroup[0];
        const primaryEmail = normalizeEmail(primaryStudent.email);
        const primaryPhoneNormalized = normalizePhone(primaryStudent.phone);

        const otpRecord = await StudentOtp.findOne({
            purpose: 'register',
            email: primaryEmail,
            phoneNormalized: primaryPhoneNormalized,
        }).sort('-createdAt');

        if (!otpRecord || new Date(otpRecord.expiresAt).getTime() < Date.now()) {
            return res.status(401).json({
                status: 'fail',
                message: 'Verification OTP has expired or was not requested. Please request a new OTP.',
            });
        }

        if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
            await StudentOtp.deleteOne({ _id: otpRecord._id });
            return res.status(429).json({
                status: 'fail',
                message: 'Too many invalid OTP attempts. Please request a fresh verification OTP.',
            });
        }

        const isOtpValid = verifyOtpTimingSafe({
            expectedHash: otpRecord.otpHash,
            purpose: 'register',
            email: primaryEmail,
            phoneNormalized: primaryPhoneNormalized,
            otp,
        });

        if (!isOtpValid) {
            otpRecord.attempts += 1;
            await otpRecord.save();
            const remainingAttempts = Math.max(0, MAX_OTP_ATTEMPTS - otpRecord.attempts);
            return res.status(401).json({
                status: 'fail',
                message:
                    remainingAttempts > 0
                        ? `Incorrect OTP. ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining.`
                        : 'Too many incorrect attempts. Please request a fresh verification OTP.',
            });
        }

        await StudentOtp.deleteMany({ purpose: 'register', email: primaryEmail });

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
            techStack,
            deadline: parsedDeadline,
            owner: primaryOwnerId,
            members,
            source: 'student_intake',
            referenceCode,
            assignedDevelopers,
            studentGroup: sanitizedGroup,
            academicDetails,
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

        const receipt = buildReceiptFromProject(project);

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

        const token = signStudentToken({
            projectId: project._id,
            email: primaryStudent.email,
            phoneNormalized: primaryPhoneNormalized,
            name: primaryStudent.name,
        });

        res.status(201).json({
            status: 'success',
            token,
            data: {
                receipt: {
                    ...receipt,
                    emailNotification,
                },
                student: primaryStudent,
                project: formatStudentProject(project, []),
            },
        });
    } catch (err) {
        console.error('STUDENT INTAKE ERROR:', err);
        res.status(400).json({ status: 'fail', message: err.message });
    }
};

const crypto = require('crypto');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+\d\s()-]{7,20}$/;

const ACADEMIC_STAGES = [
    { id: 'registered', label: 'Registered' },
    { id: 'abstract_review', label: 'Abstract & Setup' },
    { id: 'phase_1_demo', label: 'Phase 1 Demo' },
    { id: 'final_build', label: 'Final Build' },
    { id: 'docs_viva', label: 'Docs & Viva Prep' },
    { id: 'completed', label: 'Handover Complete' },
];

const normalizeEmail = (email = '') => String(email || '').trim().toLowerCase();

const normalizePhone = (phone = '') => {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) {
        return digits.slice(2);
    }
    if (digits.length === 11 && digits.startsWith('0')) {
        return digits.slice(1);
    }
    return digits;
};

const isValidHttpUrl = (value = '') => {
    if (!value) return true;
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
};

const buildReceiptFromProject = (project) => {
    const totalCost = Number(project?.price) || 0;
    const advancePaid = Number(project?.paidAmount) || 0;
    const remainingAmount = Math.max(0, totalCost - advancePaid);

    return {
        referenceCode: project.referenceCode || `LEGACY-${String(project._id).slice(-6).toUpperCase()}`,
        projectTitle: project.name,
        selectedDevelopers: (project.assignedDevelopers || []).map((d, idx) => ({
            name: d.name,
            isPrimary: Boolean(d.isPrimary ?? idx === 0),
        })),
        studentGroup: (project.studentGroup || []).map((s) => ({
            name: s.name,
            email: s.email,
            phone: s.phone,
            prn: s.prn || '',
            rollNo: s.rollNo || '',
        })),
        academicDetails: {
            collegeName: project.academicDetails?.collegeName || '',
            branch: project.academicDetails?.branch || '',
            academicYear: project.academicDetails?.academicYear || '',
            hodName: project.academicDetails?.hodName || '',
            guideName: project.academicDetails?.guideName || '',
        },
        category: project.category || 'Other',
        techStack: project.techStack || '',
        deadline: project.deadline || null,
        totalCost,
        advancePaid,
        remainingAmount,
        paymentDetails: {
            mode: project.paymentDetails?.mode || 'Pending',
            transactionId: project.paymentDetails?.transactionId || '',
        },
        description: project.description || '',
        expectedOutcome: project.expectedOutcome || '',
        status: project.status || 'active',
        submittedAt: project.createdAt,
    };
};

const formatStudentProject = (project, tasks = []) => {
    const receipt = buildReceiptFromProject(project);
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === 'done').length;
    const inProgressTasks = tasks.filter((t) => t.status === 'in-progress').length;
    const todoTasks = tasks.filter((t) => t.status === 'todo' || t.status === 'backlog').length;

    const unlockAfterFullPayment = project.deliverables?.unlockCodeAfterFullPayment !== false;
    const isBalanceCleared = receipt.remainingAmount === 0;
    const rawGithubUrl = project.deliverables?.githubUrl || '';
    const isGithubLocked = Boolean(rawGithubUrl && unlockAfterFullPayment && !isBalanceCleared);

    const effectiveStage =
        project.status === 'completed' ? 'completed' : project.academicStage || 'registered';

    return {
        referenceCode: receipt.referenceCode,
        projectTitle: project.name,
        status: project.status || 'active',
        academicStage: effectiveStage,
        stages: ACADEMIC_STAGES,
        category: receipt.category,
        techStack: receipt.techStack,
        deadline: receipt.deadline,
        description: receipt.description,
        expectedOutcome: receipt.expectedOutcome,
        selectedDevelopers: receipt.selectedDevelopers,
        studentGroup: receipt.studentGroup,
        academicDetails: receipt.academicDetails,
        totalCost: receipt.totalCost,
        advancePaid: receipt.advancePaid,
        remainingAmount: receipt.remainingAmount,
        paymentDetails: receipt.paymentDetails,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        progress: {
            totalTasks,
            completedTasks,
            inProgressTasks,
            todoTasks,
            taskCompletionPercent: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
            milestones: (project.milestones || []).map((m) => ({
                id: String(m._id),
                text: m.text,
                completed: Boolean(m.completed),
                createdAt: m.createdAt,
            })),
        },
        tasksSummary: tasks.map((t) => ({
            id: String(t._id),
            title: t.title,
            status: t.status,
            category: t.category || 'General',
            updatedAt: t.updatedAt,
        })),
        studentUpdates: [...(project.studentUpdates || [])]
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .map((u) => ({
                id: String(u._id),
                title: u.title,
                message: u.message,
                stage: u.stage || '',
                authorName: u.authorName || 'R Tech Team',
                createdAt: u.createdAt,
            })),
        studentRequests: [...(project.studentRequests || [])]
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .map((r) => ({
                id: String(r._id),
                category: r.category,
                subject: r.subject,
                message: r.message,
                attachmentNames: r.attachmentNames || [],
                attachmentCount: r.attachmentCount || 0,
                driveLink: r.driveLink || '',
                preferredSlot: r.preferredSlot || '',
                transactionRef: r.transactionRef || '',
                paidAmountClaimed: r.paidAmountClaimed || 0,
                submittedByName: r.submittedByName || '',
                submittedByEmail: r.submittedByEmail || '',
                status: r.status || 'pending',
                developerReply: r.developerReply || '',
                repliedByName: r.repliedByName || '',
                repliedAt: r.repliedAt || null,
                createdAt: r.createdAt,
            })),
        deliverables: {
            liveDemoUrl: project.deliverables?.liveDemoUrl || '',
            githubUrl: isGithubLocked ? '' : rawGithubUrl,
            githubLocked: isGithubLocked,
            hasGithubConfigured: Boolean(rawGithubUrl),
            docsUrl: project.deliverables?.docsUrl || '',
            videoUrl: project.deliverables?.videoUrl || '',
            unlockCodeAfterFullPayment: unlockAfterFullPayment,
        },
        receipt,
    };
};

const getOtpSecret = () => process.env.JWT_SECRET || 'fallback_secret_key';

const hashStudentOtp = ({ purpose = 'login', email, phoneNormalized, otp }) =>
    crypto
        .createHmac('sha256', getOtpSecret())
        .update(
            `${purpose}:${normalizeEmail(email)}:${normalizePhone(phoneNormalized)}:${String(otp).trim()}`
        )
        .digest('hex');

const verifyOtpTimingSafe = ({ expectedHash, purpose = 'login', email, phoneNormalized, otp }) => {
    const expectedBuf = Buffer.from(expectedHash || '', 'hex');
    const actualBuf = Buffer.from(
        hashStudentOtp({ purpose, email, phoneNormalized, otp }),
        'hex'
    );
    return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
};

module.exports = {
    EMAIL_REGEX,
    PHONE_REGEX,
    ACADEMIC_STAGES,
    normalizeEmail,
    normalizePhone,
    isValidHttpUrl,
    buildReceiptFromProject,
    formatStudentProject,
    hashStudentOtp,
    verifyOtpTimingSafe,
};

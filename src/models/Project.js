const mongoose = require('mongoose');

const projectSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Project name is required'],
        trim: true,
    },
    description: {
        type: String,
        trim: true,
    },
    owner: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: false,
    },
    members: [{
        user: {
            type: mongoose.Schema.ObjectId,
            ref: 'User',
        },
        role: {
            type: String,
            enum: ['admin', 'member', 'viewer'],
            default: 'member',
        },
    }],
    source: {
        type: String,
        enum: ['workspace', 'student_intake'],
        default: 'workspace',
    },
    referenceCode: {
        type: String,
        trim: true,
    },
    assignedDevelopers: [{
        name: {
            type: String,
            required: true,
            trim: true,
        },
        user: {
            type: mongoose.Schema.ObjectId,
            ref: 'User',
        },
        isPrimary: {
            type: Boolean,
            default: false,
        },
    }],
    studentGroup: [{
        name: {
            type: String,
            required: true,
            trim: true,
        },
        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        phone: {
            type: String,
            required: true,
            trim: true,
        },
        prn: {
            type: String,
            trim: true,
            default: '',
        },
        rollNo: {
            type: String,
            trim: true,
            default: '',
        },
    }],
    academicDetails: {
        collegeName: { type: String, trim: true, default: '' },
        branch: { type: String, trim: true, default: '' },
        academicYear: { type: String, trim: true, default: '' },
        hodName: { type: String, trim: true, default: '' },
        guideName: { type: String, trim: true, default: '' },
    },
    techStack: {
        type: String,
        trim: true,
        default: '',
    },
    expectedOutcome: {
        type: String,
        trim: true,
        default: '',
    },
    paymentDetails: {
        mode: {
            type: String,
            enum: ['UPI', 'Cash', 'Bank Transfer', 'Pending', 'Other'],
            default: 'Pending',
        },
        transactionId: {
            type: String,
            trim: true,
            default: '',
        },
    },
    price: {
        type: Number,
        default: 0,
    },
    paidAmount: {
        type: Number,
        default: 0,
    },
    category: {
        type: String,
        enum: [
            'Design',
            'Development',
            'Marketing',
            'Research',
            'Web Development',
            'AI / ML',
            'Mobile App',
            'IoT / Hardware',
            'Blockchain',
            'Cybersecurity',
            'Data Science',
            'Other',
        ],
        default: 'Other',
    },
    deadline: {
        type: Date,
    },
    status: {
        type: String,
        enum: ['active', 'archived', 'deleted', 'completed'],
        default: 'active',
    },
    milestones: [{
        text: String,
        completed: { type: Boolean, default: false },
        createdAt: { type: Date, default: Date.now }
    }],
    attachments: [{
        name: String,
        url: String,
        fileType: String,
        uploadedBy: { type: mongoose.Schema.ObjectId, ref: 'User' },
        createdAt: { type: Date, default: Date.now }
    }],
    academicStage: {
        type: String,
        enum: ['registered', 'abstract_review', 'phase_1_demo', 'final_build', 'docs_viva', 'completed'],
        default: 'registered',
    },
    studentUpdates: [{
        title: { type: String, required: true, trim: true },
        message: { type: String, required: true, trim: true },
        stage: { type: String, trim: true, default: '' },
        authorName: { type: String, trim: true, default: 'R Tech Team' },
        createdAt: { type: Date, default: Date.now },
    }],
    studentRequests: [{
        category: {
            type: String,
            enum: ['instruction', 'revision', 'review_slot', 'payment_update'],
            default: 'instruction',
        },
        subject: { type: String, required: true, trim: true },
        message: { type: String, required: true, trim: true },
        attachmentNames: [{ type: String, trim: true }],
        attachmentCount: { type: Number, default: 0 },
        driveLink: { type: String, trim: true, default: '' },
        preferredSlot: { type: String, trim: true, default: '' },
        transactionRef: { type: String, trim: true, default: '' },
        paidAmountClaimed: { type: Number, default: 0 },
        submittedByName: { type: String, trim: true, default: '' },
        submittedByEmail: { type: String, trim: true, lowercase: true, default: '' },
        status: {
            type: String,
            enum: ['pending', 'reviewed', 'in_progress', 'completed', 'extra_scope'],
            default: 'pending',
        },
        developerReply: { type: String, trim: true, default: '' },
        repliedByName: { type: String, trim: true, default: '' },
        repliedAt: { type: Date },
        createdAt: { type: Date, default: Date.now },
    }],
    deliverables: {
        liveDemoUrl: { type: String, trim: true, default: '' },
        githubUrl: { type: String, trim: true, default: '' },
        docsUrl: { type: String, trim: true, default: '' },
        videoUrl: { type: String, trim: true, default: '' },
        unlockCodeAfterFullPayment: { type: Boolean, default: true },
    },
}, {
    timestamps: true,
});

const Project = mongoose.model('Project', projectSchema);

module.exports = Project;

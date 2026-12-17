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
    }],
    academicDetails: {
        collegeName: { type: String, trim: true, default: '' },
        branch: { type: String, trim: true, default: '' },
        academicYear: { type: String, trim: true, default: '' },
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
}, {
    timestamps: true,
});

const Project = mongoose.model('Project', projectSchema);

module.exports = Project;

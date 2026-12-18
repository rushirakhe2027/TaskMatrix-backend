const mongoose = require('mongoose');

const studentOtpSchema = new mongoose.Schema({
    email: {
        type: String,
        required: true,
        lowercase: true,
        trim: true,
        index: true,
    },
    phoneNormalized: {
        type: String,
        required: true,
        trim: true,
    },
    purpose: {
        type: String,
        enum: ['login', 'register'],
        default: 'login',
        index: true,
    },
    projectId: {
        type: mongoose.Schema.ObjectId,
        ref: 'Project',
        required: false,
    },
    otpHash: {
        type: String,
        required: true,
    },
    attempts: {
        type: Number,
        default: 0,
    },
    expiresAt: {
        type: Date,
        required: true,
        index: { expires: 0 },
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

const StudentOtp = mongoose.model('StudentOtp', studentOtpSchema);

module.exports = StudentOtp;

const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Ensure directories exist
const ensureDir = (dir) => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
};

// Vercel Serverless File System is Read-Only.
// We must use MemoryStorage to prevent crashes.
// Note: Files will NOT be persisted in production without S3/Cloudinary.
const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
    if (req.baseUrl.includes('projects')) {
        cb(null, true); // Allow all for project attachments
    } else if (file.mimetype.startsWith('image')) {
        cb(null, true);
    } else {
        cb(new Error('Not an image! Please upload only images.'), false);
    }
};

const upload = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB Limit
});

const ALLOWED_STUDENT_DOC_EXTENSIONS = new Set([
    '.pdf',
    '.doc',
    '.docx',
    '.ppt',
    '.pptx',
    '.txt',
    '.md',
    '.csv',
    '.xls',
    '.xlsx',
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.zip',
]);

const studentDocumentFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ALLOWED_STUDENT_DOC_EXTENSIONS.has(ext)) {
        cb(null, true);
    } else {
        cb(
            new Error(
                'Unsupported file format. Allowed: PDF, DOC/DOCX, PPT/PPTX, TXT, CSV, XLS/XLSX, PNG/JPG/WEBP, ZIP.'
            ),
            false
        );
    }
};

const studentDocUpload = multer({
    storage: storage,
    fileFilter: studentDocumentFilter,
    limits: {
        fileSize: 4 * 1024 * 1024, // Stay under Vercel 4.5MB serverless payload cap
        files: 3,
    },
});

exports.uploadUserPhoto = upload.single('photo');
exports.uploadAvatar = upload.single('avatar');
exports.uploadMessageImage = upload.single('image');
exports.uploadProjectAttachment = upload.single('file');
exports.uploadStudentInstructionDocs = studentDocUpload.array('documents', 3);

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const compression = require('compression');

const app = express();

// Middleware
// app.use(helmet({
//     crossOriginResourcePolicy: false,
//     contentSecurityPolicy: false,
// }));
const globalCors = cors({
    origin: [
        process.env.CLIENT_URL,
        process.env.STUDENT_PORTAL_URL,
        'http://localhost:5173',
        'http://localhost:3000',
        'https://task-matrix-seven.vercel.app',
        'https://r-tech-student-portal-eight.vercel.app',
        'https://rtechstudentportal.online',
        'https://www.rtechstudentportal.online'
    ].filter(Boolean),
    credentials: true,
});

app.use((req, res, next) => {
    if (
        req.path.startsWith('/api/v1/intake') ||
        req.path.startsWith('/api/v1/student-portal')
    ) {
        return next();
    }
    return globalCors(req, res, next);
});

app.get('/', (req, res) => {
    res.status(200).send('TaskMatrix API is Running');
});
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
const path = require('path');

app.use(compression());
app.use(express.static(path.join(__dirname, '../public')));

const authRoutes = require('./routes/authRoutes');
const projectRoutes = require('./routes/projectRoutes');
const boardRoutes = require('./routes/boardRoutes');
const taskRoutes = require('./routes/taskRoutes');
const userRoutes = require('./routes/userRoutes');
const messageRoutes = require('./routes/messageRoutes');
const intakeRoutes = require('./routes/intakeRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const studentPortalRoutes = require('./routes/studentPortalRoutes');

// Routes
app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date() });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/intake', cors({ origin: '*', methods: ['GET', 'POST', 'OPTIONS'] }), intakeRoutes);
app.use(
    '/api/v1/student-portal',
    cors({
        origin: '*',
        methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
    }),
    studentPortalRoutes
);
app.use('/api/v1/projects', projectRoutes);
app.use('/api/v1/boards', boardRoutes);
app.use('/api/v1/tasks', taskRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/messages', messageRoutes);
app.use('/api/v1/notifications', notificationRoutes);

// Error Handling Middleware
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(err.status || 500).json({
        status: 'error',
        message: err.message || 'Internal Server Error',
    });
});

module.exports = app;

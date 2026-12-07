/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file app.js
 * @description Express application setup - middleware, CORS, and route registration (no DB or server listen)
 * @module app
 */

require('./config/secrets').loadEnvironment();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { isLocalEnvironment } = require('./utils/runtimeEnvironment');
const { handleErrors } = require('./middleware/errorHandlers');

const app = express();

// Trust first proxy (Render) so express-rate-limit reads real client IPs from X-Forwarded-For
app.set('trust proxy', 1);

/**
 * Security Response Headers (helmet)
 *
 * Applied before any route so every response — including errors — carries them.
 *
 * Deviations from helmet's defaults, and why:
 * - crossOriginResourcePolicy: 'cross-origin'
 *     helmet defaults to 'same-origin', which blocks the portal
 *     (portal.pawseapp.com) and the marketing site from reading responses off
 *     this API's origin. This is a deliberately cross-origin JSON API.
 * - contentSecurityPolicy: 'none' for every fetch directive
 *     This API returns JSON, never HTML that loads subresources. Locking the
 *     policy down to nothing is both correct and the strictest possible value;
 *     it hardens the error pages Express renders on unhandled throws.
 *
 * @note HSTS is emitted on all responses. Over plain HTTP browsers ignore it,
 *       so it is safe in local development; Render terminates TLS in production.
 */
app.use(helmet({
    contentSecurityPolicy: {
        useDefaults: false,
        directives: {
            'default-src': ["'none'"],
            'frame-ancestors': ["'none'"],
            'base-uri': ["'none'"],
            'form-action': ["'none'"]
        }
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: {
        maxAge: 15552000, // 180 days
        includeSubDomains: true
    }
}));

// Parse JSON request bodies and cookies.
// The raw body is retained on req.rawBody so webhook handlers can verify HMAC
// signatures over the exact bytes sent (re-serializing parsed JSON would not
// reproduce them byte-for-byte).
app.use(express.json({
    verify: (req, res, buf) => {
        req.rawBody = buf;
    }
}));
app.use(cookieParser());

// Refuse MongoDB operators smuggled in as JSON keys ({"token": {"$ne": null}}).
// Must sit after the body and cookie parsers and before every router.
const { rejectQueryOperators } = require('./middleware/rejectQueryOperators');
app.use(rejectQueryOperators);

/**
 * CORS Configuration
 *
 * Browsers may call this API only from the https production sites, plus any
 * origins listed in CORS_ALLOWED_ORIGINS (comma-separated). The localhost dev
 * ports are added only when NODE_ENV says this is a developer's machine, checked
 * per request. Plain-http copies of the production sites are not allowed: with
 * credentials on, an on-path attacker could otherwise serve a page as
 * http://portal.pawseapp.com and read the API's answers.
 *
 * Requests with no Origin header (the phone apps, curl) are not browser
 * cross-origin requests and pass. A refused origin gets a 403 from the error
 * handler.
 */
const productionOrigins = [
    'https://pawseapp.com',          // Marketing site (root domain)
    'https://www.pawseapp.com',      // Marketing site (www)
    'https://portal.pawseapp.com'    // Portal
];
const localDevOrigins = [
    'http://localhost:5173',   // Portal dev
    'http://localhost:5174',   // Website dev (if portal is on 5173)
    'http://localhost:5175'    // Fallback dev port
];
const envOrigins = process.env.CORS_ALLOWED_ORIGINS
    ? process.env.CORS_ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
    : [];

const corsOptions = {
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);

        const allowed = productionOrigins.includes(origin)
            || envOrigins.includes(origin)
            || (isLocalEnvironment() && localDevOrigins.includes(origin));
        if (!allowed) {
            const error = new Error('Origin not allowed by CORS policy');
            error.status = 403;
            return callback(error, false);
        }
        return callback(null, true);
    },
    credentials: true // Allow cookies/auth headers
};

app.use(cors(corsOptions));

/**
 * Global Request Logger (Conditional)
 *
 * Logs every incoming request with timestamp, method, URL, and auth header presence.
 * Useful for debugging API issues and monitoring traffic patterns.
 *
 * Only enabled when:
 * - NODE_ENV is 'development', OR
 * - DEBUG_REQUESTS environment variable is set to 'true'
 *
 * @note Disabled in production by default to reduce log noise and improve performance
 */
const requestLogger = require('./utils/logger')('Request');
app.use((req, res, next) => {
    requestLogger.debug(`${req.method} ${req.originalUrl}`, { auth: req.headers.authorization ? 'present' : 'missing' });
    next();
});

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================
//
// Routes are organized by user role and functionality.
// Most routes require authMiddleware (JWT validation) and roleMiddleware (RBAC).
//
// Route files are located in ./routes/ directory.
// ============================================================================

// ----------------------------------------------------------------------------
// Super Admin Routes
// ----------------------------------------------------------------------------
const superAdminRoutes = require('./routes/superAdminRoutes');
app.use('/api/super-admin', superAdminRoutes);

// ----------------------------------------------------------------------------
// Admin Routes (School-level administration)
// ----------------------------------------------------------------------------
const adminUserRoutes = require('./routes/adminUserRoutes');
app.use('/api/admin/users', adminUserRoutes);

const adminComplianceRoutes = require('./routes/adminComplianceRoutes');
app.use('/api/admin/compliance', adminComplianceRoutes);

const adminPolicyRoutes = require('./routes/adminPolicyRoutes');
app.use('/api/admin/policies', adminPolicyRoutes);

const adminCalendarRoutes = require('./routes/adminCalendarRoutes');
app.use('/api/admin/calendar', adminCalendarRoutes);

const adminSchoolRoutes = require('./routes/adminSchoolRoutes');
app.use('/api/admin/schools', adminSchoolRoutes);

const adminPeriodRoutes = require('./routes/adminPeriodRoutes');
app.use('/api/admin/periods', adminPeriodRoutes);

const adminSetupRoutes = require('./routes/adminSetupRoutes');
app.use('/api/admin/setup', adminSetupRoutes);

const adminReportingRoutes = require('./routes/adminReportingRoutes');
app.use('/api/reporting', adminReportingRoutes);

const adminSchoolSettingsRoutes = require('./routes/adminSchoolSettingsRoutes');
app.use('/api/admin/school-settings', adminSchoolSettingsRoutes);

const adminActionsRoutes = require('./routes/adminActionsRoutes');
app.use('/api/admin/actions', adminActionsRoutes);

// Legacy admin routes removed:
// - adminScheduleRoutes - Replaced by EdLink sessions/periods
// - adminAssignmentRoutes - Assignment model deleted (migrated to ClassInstance)
// - adminDayDetailRoutes - Legacy reporting view (unused)
// - adminTagsRoutes - Legacy tag-based period matching (replaced by direct policy assignment)

// ----------------------------------------------------------------------------
// EdLink Integration Routes
// ----------------------------------------------------------------------------
const edLinkRoutes = require('./routes/edLinkRoutes');
app.use('/api/edlink', edLinkRoutes);

const classInstanceRoutes = require('./routes/classInstanceRoutes');
app.use('/api/class-instances', classInstanceRoutes);

const enrollmentRoutes = require('./routes/enrollmentRoutes');
app.use('/api/enrollments', enrollmentRoutes);

// ----------------------------------------------------------------------------
// Teacher Routes
// ----------------------------------------------------------------------------
const teacherExceptionRoutes = require('./routes/teacherExceptionRoutes');
app.use('/api/teacher/exceptions', teacherExceptionRoutes);

const teacherStudentRoutes = require('./routes/teacherStudentRoutes');
app.use('/api/teacher/students', teacherStudentRoutes);

const teacherRoutes = require('./routes/teacherRoutes');

// Accommodation routes (IEP/504, medical, assistive tech - requires admin approval)
const accommodationRoutes = require('./routes/accommodationRoutes');
app.use('/api/accommodations', accommodationRoutes);
app.use('/api/teacher', teacherRoutes);

// Legacy teacher routes removed:
// - teacherRosterRoutes - Replaced by Enrollment endpoints

// ----------------------------------------------------------------------------
// Development & Debug Routes
// ----------------------------------------------------------------------------
// Registered only when NODE_ENV is explicitly development or test; an unset
// NODE_ENV used to mount them. See routes/developmentRoutes.js.
require('./routes/developmentRoutes').registerDevelopmentRoutes(app);

// ----------------------------------------------------------------------------
// General Routes (Auth, Users, Data Access)
// ----------------------------------------------------------------------------
const userRoutes = require('./routes/userRoutes');
app.use('/api/users', userRoutes);

const passkeyRoutes = require('./routes/passkeyRoutes');
app.use('/api/auth/passkey', passkeyRoutes);

const authRoutes = require('./routes/authRoutes');
app.use('/api/auth', authRoutes);

const complianceRoutes = require('./routes/complianceRoutes');
app.use('/api/compliance', complianceRoutes);

const attestRoutes = require('./routes/attestRoutes');
app.use('/api/attest', attestRoutes);

const deviceRoutes = require('./routes/deviceRoutes');
app.use('/api/devices', deviceRoutes);

const policyRoutes = require('./routes/policyRoutes');
app.use('/api/policy', policyRoutes);

const scheduleRoutes = require('./routes/scheduleRoutes');
app.use('/api/schedule', scheduleRoutes);

const timeRoutes = require('./routes/timeRoutes');
app.use('/api/time', timeRoutes);

const schoolRoutes = require('./routes/schoolRoutes');
app.use('/api/schools', schoolRoutes);

const feedbackRoutes = require('./routes/feedbackRoutes');
app.use('/api/feedback', feedbackRoutes);

const contactRoutes = require('./routes/contactRoutes');
app.use('/api/contact', contactRoutes);

const announcementRoutes = require('./routes/announcementRoutes');
app.use('/api/announcements', announcementRoutes);

// Other legacy routes removed:
// - Setup Wizard routes - EdLink-only onboarding
// - Bell Schedule Template routes - Direct period management only
// - classManagementRoutes - Assignment model deleted (migrated to ClassInstance)

/**
 * Health Check Endpoint
 *
 * GET /
 * Returns simple text response to verify server is running.
 * Does not require authentication.
 */
app.get('/', (req, res) => {
    res.send('API is running!');
});

// JSON 404 and the final error handler. Must stay last: anything registered
// after this is unreachable.
handleErrors(app);

module.exports = app;

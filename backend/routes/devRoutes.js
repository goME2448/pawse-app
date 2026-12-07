/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file devRoutes.js
 * @description Development-only endpoints - disabled in production
 * @route /api/dev
 */

const express = require('express');
const router = express.Router();
const edLinkService = require('../services/edLinkService');
const EdLinkIntegration = require('../models/EdLinkIntegration');
const User = require('../models/User');
const School = require('../models/School');
const bcrypt = require('bcrypt');
const { seedRecommendedPolicies } = require('../services/policyTemplates');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin, isSuperAdmin } = require('../middleware/roleMiddleware');
const logger = require('../utils/logger')('Dev');
const { readDevAdmin, devAdminEmail } = require('../utils/devAdmin');

// Safety check — this module is only ever required from app.js inside a
// `NODE_ENV !== 'production'` guard, so reaching it in production means the
// registration gate was bypassed.
//
// NOTE: this used to short-circuit here with a top-level `return`, which is
// legal only because Node wraps CommonJS modules in a function. Any ESM-aware
// parser rejects it, and once an ESM-first dependency (helmet) entered the tree
// Jest began parsing this file as ESM and whole suites failed with
// "'return' outside of function". The gate lives in app.js instead.
if (!require('../utils/runtimeEnvironment').isLocalEnvironment()) {
    logger.error('WARNING: Dev routes should only be loaded when NODE_ENV is development or test!');
}


/**
 * Refuse a dev tool aimed at a school other than the admin's own.
 *
 * @param {Object} req - Express request (authenticated admin)
 * @param {Object} res - Express response
 * @param {string} schoolId - School the request targets
 * @returns {boolean} True when a 403 was sent
 */
function refuseOtherSchool(req, res, schoolId) {
    if (String(schoolId) !== String(req.user.schoolMongoId)) {
        res.status(403).json({ message: 'You can only change your own school.' });
        return true;
    }
    return false;
}

/**
 * @route   POST /api/dev/seed-edlink
 * @desc    Seeds the database with EdLink sandbox test data
 * @access  Public, but registered only when NODE_ENV is development or test (it bootstraps the dev admin)
 * @returns {200} EdLink sync completed with summary of created records
 * @returns {400} If EDLINK_SANDBOX_TOKEN not set, or the dev admin does not exist
 *                and DEV_ADMIN_PASSWORD is unset or weak
 * @returns {404} If no schools found in EdLink sandbox
 * @returns {500} If error during sync
 * @note    Creates/finds the dev admin (DEV_ADMIN_EMAIL, default dev@pawseapp.com).
 *          Its password comes only from DEV_ADMIN_PASSWORD and is never returned.
 * @note    Uses first school from EdLink sandbox (school index 0)
 * @note    Resets schedule_setup_completed flag for testing
 * @note    Associates admin with synced school
 * @note    Requires EDLINK_SANDBOX_TOKEN in .env
 */
router.post('/seed-edlink', async (req, res) => {
    try {
        const token = process.env.EDLINK_SANDBOX_TOKEN;
        if (!token) {
            return res.status(400).json({
                message: 'EDLINK_SANDBOX_TOKEN not set in .env'
            });
        }

        // Get or create dev admin
        const adminEmail = devAdminEmail(process.env);
        let admin = await User.findOne({
            email_address: adminEmail,
            user_type: { $in: ['admin', 'super_admin'] }
        });

        if (!admin) {
            let devAdmin;
            try {
                devAdmin = readDevAdmin(process.env);
            } catch (error) {
                return res.status(400).json({ message: error.message });
            }
            logger.info('Creating dev admin...');
            const hashedPassword = await bcrypt.hash(devAdmin.password, 10);
            admin = new User({
                email_address: devAdmin.email,
                password_hash: hashedPassword,
                first_name: devAdmin.first_name,
                last_name: devAdmin.last_name,
                user_type: 'admin',
                auth_method: 'password',
                account_status: 'active',
                is_edlink_managed: false
            });
            await admin.save();
        }

        // Get source info
        let sourceInfo;
        try {
            sourceInfo = await edLinkService.getSourceInfo(token);
        } catch (error) {
            logger.debug('Failed to get source info, using defaults', error);
            sourceInfo = {
                source_id: 'unknown',
                source_name: 'EdLink Sandbox'
            };
        }

        // Delete existing integration
        await EdLinkIntegration.deleteMany({ connected_by_user_id: admin._id });

        // Create new integration
        const integration = new EdLinkIntegration({
            access_token: token,
            edlink_integration_id: `dev-${Date.now()}`,
            sync_status: 'active',
            provider_info: sourceInfo,
            last_connection_at: new Date(),
            sync_config: {
                sync_interval_minutes: 1440,
                auto_sync_enabled: false
            },
            connected_by_user_id: admin._id
        });
        await integration.save();

        // Run sync for all schools
        logger.info('Starting EdLink sync...');
        const results = await edLinkService.fullSync(integration._id, admin._id);

        // Reset setup wizard flag on all synced schools
        const allSchoolMongoIds = results.schools.allSchoolMongoIds || [];
        if (allSchoolMongoIds.length > 0) {
            await School.updateMany(
                { _id: { $in: allSchoolMongoIds } },
                { $set: { schedule_setup_completed: false } }
            );
            logger.info(`Reset schedule_setup_completed flag for ${allSchoolMongoIds.length} school(s)`);
        }

        // Get synced schools for response
        const syncedSchools = await School.find({ _id: { $in: allSchoolMongoIds } })
            .select('_id school_id school_name')
            .lean();

        res.status(200).json({
            message: 'EdLink sync completed successfully',
            results: {
                schools_synced: allSchoolMongoIds.length,
                students: results.people.studentsCreated,
                teachers: results.people.teachersCreated,
                courses: results.courses.coursesCreated,
                classes: results.classes.classInstancesCreated,
                enrollments: results.enrollments.enrollmentsCreated,
                sessions: results.sessions.sessionsCreated,
                duration_ms: results.duration_ms
            },
            admin: {
                email: adminEmail
            },
            schools: syncedSchools.map(s => ({
                _id: s._id,
                school_id: s.school_id,
                name: s.school_name
            }))
        });

    } catch (error) {
        logger.error('Dev seed error', error);
        res.status(500).json({
            message: 'Failed to seed EdLink data',
            error: error.message
        });
    }
});

/**
 * @route   POST /api/dev/toggle-setup
 * @desc    Toggle the schedule setup wizard flag for testing
 * @access  Admin of that school (development only)
 * @param   {string} schoolId - School MongoDB ID
 * @param   {boolean} [completed] - Optional explicit value, otherwise toggles
 * @returns {200} Setup status toggled successfully
 * @returns {400} If schoolId not provided
 * @returns {404} If school not found
 * @returns {500} If error during toggle
 * @note    Toggles schedule_setup_completed flag
 */
router.post('/toggle-setup', authMiddleware, isAdmin, async (req, res) => {
    try {
        const { schoolId, completed } = req.body;

        if (!schoolId) {
            return res.status(400).json({
                message: 'schoolId is required'
            });
        }
        if (refuseOtherSchool(req, res, schoolId)) return;

        const school = await School.findById(schoolId);
        if (!school) {
            return res.status(404).json({
                message: 'School not found'
            });
        }

        // If explicit value provided, use it; otherwise toggle
        school.schedule_setup_completed = completed !== undefined
            ? completed
            : !school.schedule_setup_completed;
        await school.save();

        res.status(200).json({
            message: school.schedule_setup_completed
                ? 'Setup marked as complete'
                : 'Setup mode enabled',
            school: {
                _id: school._id,
                name: school.school_name,
                schedule_setup_completed: school.schedule_setup_completed
            }
        });

    } catch (error) {
        logger.error('Dev toggle setup error', error);
        res.status(500).json({
            message: 'Failed to toggle setup status',
            error: error.message
        });
    }
});

/**
 * @route   GET /api/dev/school-status/:schoolId
 * @desc    Get school setup status for dev tools
 * @access  Admin of that school (development only)
 * @param   {string} schoolId - School MongoDB ID
 * @returns {200} School status
 */
router.get('/school-status/:schoolId', authMiddleware, isAdmin, async (req, res) => {
    try {
        if (refuseOtherSchool(req, res, req.params.schoolId)) return;
        const school = await School.findById(req.params.schoolId).select('schedule_setup_completed school_name');
        if (!school) {
            return res.status(404).json({ message: 'School not found' });
        }
        res.json({
            schedule_setup_completed: school.schedule_setup_completed,
            school_name: school.school_name
        });
    } catch (error) {
        logger.error('Error fetching school status', error);
        res.status(500).json({ message: error.message });
    }
});

/**
 * @route   POST /api/dev/seed-policies
 * @desc    Seed recommended policy templates for existing schools
 * @access  Super admin (development only)
 * @param   {string} [schoolId] - Optional specific school ID, otherwise seeds all schools
 * @param   {boolean} [updateExisting] - If true, update existing recommended policies with latest template data
 * @returns {200} Policies seeded successfully
 * @returns {500} If error during seeding
 */
router.post('/seed-policies', authMiddleware, isSuperAdmin, async (req, res) => {
    try {
        const { schoolId, updateExisting } = req.body || {};
        const seedOptions = { updateExisting: !!updateExisting };

        if (schoolId) {
            // Seed specific school
            const school = await School.findById(schoolId);
            if (!school) {
                return res.status(404).json({ message: 'School not found' });
            }

            const result = await seedRecommendedPolicies(school._id, seedOptions);
            res.json({
                message: 'Policies seeded for school',
                school: school.school_name,
                ...result
            });
        } else {
            // Seed all schools
            const schools = await School.find({});
            const results = { totalCreated: 0, totalSkipped: 0, totalUpdated: 0, schools: [] };

            for (const school of schools) {
                const result = await seedRecommendedPolicies(school._id, seedOptions);
                results.totalCreated += result.created;
                results.totalSkipped += result.skipped;
                results.totalUpdated += result.updated || 0;
                results.schools.push({
                    name: school.school_name,
                    ...result
                });
            }

            res.json({
                message: `Policies seeded for ${schools.length} schools`,
                ...results
            });
        }

    } catch (error) {
        logger.error('Dev seed policies error', error);
        res.status(500).json({
            message: 'Failed to seed policies',
            error: error.message
        });
    }
});

/**
 * @route   GET /api/dev/teacher-debug/:email
 * @desc    Debug teacher enrollment data - shows what classes a teacher sees and why
 * @access  Super admin (development only)
 * @param   {string} email - Teacher's email address
 * @returns {200} Teacher enrollment diagnostics
 */
router.get('/teacher-debug/:email', authMiddleware, isSuperAdmin, async (req, res) => {
    try {
        const Enrollment = require('../models/Enrollment');
        const ClassInstance = require('../models/ClassInstance');

        const email = req.params.email.toLowerCase();
        const teacher = await User.findOne({ email_address: email }).lean();

        if (!teacher) {
            return res.status(404).json({ message: `No user found with email: ${email}` });
        }

        // Get this teacher's enrollments
        const enrollments = await Enrollment.find({
            person_id: teacher._id,
            role: 'teacher'
        }).lean();

        // Get ALL teacher enrollments for the school to compare
        const allTeacherEnrollments = await Enrollment.find({
            role: 'teacher',
            state: 'active'
        }).populate('person_id', 'first_name last_name email_address')
          .populate('class_instance_id', 'name state period_names')
          .lean();

        // Group all enrollments by teacher
        const enrollmentsByTeacher = {};
        allTeacherEnrollments.forEach(e => {
            const teacherEmail = e.person_id?.email_address || 'unknown';
            if (!enrollmentsByTeacher[teacherEmail]) {
                enrollmentsByTeacher[teacherEmail] = {
                    mongoId: e.person_id?._id,
                    name: `${e.person_id?.first_name} ${e.person_id?.last_name}`,
                    classes: []
                };
            }
            enrollmentsByTeacher[teacherEmail].classes.push({
                enrollment_id: e._id,
                class_name: e.class_instance_id?.name,
                class_id: e.class_instance_id?._id,
                class_state: e.class_instance_id?.state,
                period_names: e.class_instance_id?.period_names,
                enrollment_state: e.state
            });
        });

        // Get class instances for this teacher's enrollments
        const classIds = enrollments.map(e => e.class_instance_id);
        const classes = await ClassInstance.find({
            _id: { $in: classIds }
        }).select('name state period_names session_ids edlink_class_id').lean();

        res.json({
            teacher: {
                _id: teacher._id,
                email: teacher.email_address,
                name: `${teacher.first_name} ${teacher.last_name}`,
                user_type: teacher.user_type,
                school_id: teacher.school_id,
                edlink_person_id: teacher.edlink_person_id
            },
            enrollments_for_this_teacher: enrollments.length,
            classes_detail: classes.map(c => ({
                _id: c._id,
                name: c.name,
                state: c.state,
                period_names: c.period_names,
                has_periods: c.period_names && c.period_names.length > 0,
                session_ids: c.session_ids
            })),
            all_teachers_enrollment_summary: enrollmentsByTeacher
        });

    } catch (error) {
        logger.error('Dev teacher debug error', error);
        res.status(500).json({ message: error.message });
    }
});

logger.info('Dev routes loaded (development mode only)');

module.exports = router;

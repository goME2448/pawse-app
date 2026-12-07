/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file debugRoutes.js
 * @description Debug and troubleshooting endpoints - development use only
 * @route /api/debug
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin, isSuperAdmin } = require('../middleware/roleMiddleware');
const { Parser } = require('json2csv');
const logger = require('../utils/logger')('Debug');

// NOTE: this file previously short-circuited here with a top-level `return`,
// which is legal only because Node wraps CommonJS modules in a function. Any
// ESM-aware parser rejects it outright — and once one ESM-first dependency
// (helmet) entered the tree, Jest began parsing this file as ESM and whole test
// suites failed with "'return' outside of function".
//
// The production gate now lives in app.js, matching how devRoutes is already
// gated there. Registration is skipped rather than the module self-disabling.
const School = require('../models/School');
const Course = require('../models/Course');
const ClassInstance = require('../models/ClassInstance');
const Period = require('../models/Period');
const Session = require('../models/Session');
const Enrollment = require('../models/Enrollment');
const User = require('../models/User');

/**
 * @route   GET /api/debug/export-edlink-data/:schoolId
 * @desc    Export all EdLink data for a school to CSV format for debugging
 * @access  Private (admin only)
 * @param   {string} schoolId - School MongoDB ID
 * @query   {number} enrollmentLimit - Max enrollments to export (default: 5000, max: 50000)
 * @query   {number} userLimit - Max users to export (default: 1000, max: 10000)
 * @returns {200} CSV file with comprehensive EdLink data export
 * @returns {404} If school not found
 * @returns {500} If error during export
 * @note    Exports periods, sessions, courses, classes, enrollments, and users
 * @note    Includes relationship validation checks and metadata
 * @note    CSV includes semicolon-separated arrays for multi-value fields
 */
router.get('/export-edlink-data/:schoolId', authMiddleware, isAdmin, async (req, res) => {
    try {
        const { schoolId } = req.params;

        // Multi-tenant isolation: admin can only export their own school's data
        if (schoolId !== req.user.schoolMongoId?.toString()) {
            return res.status(403).json({ message: 'Access denied. You can only export data for your own school.' });
        }

        // Configurable limits with sensible defaults and max caps
        const enrollmentLimit = Math.min(50000, Math.max(1, parseInt(req.query.enrollmentLimit) || 5000));
        const userLimit = Math.min(10000, Math.max(1, parseInt(req.query.userLimit) || 1000));

        logger.info(`Exporting EdLink data for school ${schoolId}`);

        // Fetch all relevant data
        const school = await School.findById(schoolId).lean();

        if (!school) {
            return res.status(404).json({ message: 'School not found' });
        }

        // 1. PERIODS
        const periods = await Period.find({
            $or: [
                { school_id: schoolId },
                { school_ids: schoolId }
            ]
        }).lean();

        const periodsCSV = periods.map(p => ({
            mongo_id: p._id.toString(),
            edlink_period_id: p.edlink_period_id || '',
            name: p.name || '',
            start_time: p.start_time || '',
            end_time: p.end_time || '',
            type: p.type || '',
            school_id: p.school_id?.toString() || '',
            school_ids: (p.school_ids || []).map(id => id.toString()).join(';'),
            is_edlink_managed: p.is_edlink_managed ? 'YES' : 'NO',
            is_active: p.is_active ? 'YES' : 'NO'
        }));

        // 2. SESSIONS
        const sessions = await Session.find({
            school_id: schoolId
        }).lean();

        const sessionsCSV = sessions.map(s => ({
            mongo_id: s._id.toString(),
            edlink_session_id: s.edlink_session_id || '',
            name: s.name || '',
            start_date: s.start_date || '',
            end_date: s.end_date || '',
            school_id: s.school_id?.toString() || '',
            is_edlink_managed: s.is_edlink_managed ? 'YES' : 'NO'
        }));

        // 3. COURSES
        const courses = await Course.find({
            school_id: schoolId
        }).lean();

        const coursesCSV = courses.map(c => ({
            mongo_id: c._id.toString(),
            edlink_course_id: c.edlink_course_id || '',
            name: c.name || '',
            code: c.code || '',
            school_id: c.school_id?.toString() || '',
            is_edlink_managed: c.is_edlink_managed ? 'YES' : 'NO'
        }));

        // 4. CLASS INSTANCES (most important!)
        const classes = await ClassInstance.find({
            school_id: schoolId
        })
        .populate('course_id', 'name edlink_course_id')
        .populate('period_ids', 'name edlink_period_id school_id start_time end_time')
        .populate('session_ids', 'name edlink_session_id school_id')
        .lean();

        const classesCSV = classes.map(c => ({
            mongo_id: c._id.toString(),
            edlink_class_id: c.edlink_class_id || '',
            name: c.name || '',
            school_id: c.school_id?.toString() || '',
            course_mongo_id: c.course_id?._id?.toString() || '',
            course_name: c.course_id?.name || '',
            course_edlink_id: c.course_id?.edlink_course_id || '',
            period_count: (c.period_ids || []).length,
            period_mongo_ids: (c.period_ids || []).map(p => p._id?.toString()).join(';'),
            period_names: (c.period_ids || []).map(p => p.name).join(';'),
            period_edlink_ids: (c.period_ids || []).map(p => p.edlink_period_id || '').join(';'),
            period_school_ids: (c.period_ids || []).map(p => p.school_id?.toString() || '').join(';'),
            period_times: (c.period_ids || []).map(p => `${p.start_time}-${p.end_time}`).join(';'),
            session_count: (c.session_ids || []).length,
            session_mongo_ids: (c.session_ids || []).map(s => s._id?.toString()).join(';'),
            session_names: (c.session_ids || []).map(s => s.name).join(';'),
            session_edlink_ids: (c.session_ids || []).map(s => s.edlink_session_id || '').join(';'),
            session_school_ids: (c.session_ids || []).map(s => s.school_id?.toString() || '').join(';'),
            state: c.state || '',
            is_edlink_managed: c.is_edlink_managed ? 'YES' : 'NO',
            assigned_teacher_policy_id: c.assigned_teacher_policy_id?.toString() || ''
        }));

        // 5. ENROLLMENTS (sample - teachers and a few students per class)
        const enrollments = await Enrollment.find({
            class_instance_id: { $in: classes.map(c => c._id) }
        })
        .populate('person_id', 'first_name last_name email edlink_person_id')
        .populate('class_instance_id', 'name edlink_class_id')
        .limit(enrollmentLimit) // Configurable limit to prevent huge files
        .lean();

        const enrollmentsCSV = enrollments.map(e => ({
            mongo_id: e._id.toString(),
            edlink_enrollment_id: e.edlink_enrollment_id || '',
            person_mongo_id: e.person_id?._id?.toString() || '',
            person_name: e.person_id ? `${e.person_id.first_name} ${e.person_id.last_name}` : '',
            person_email: e.person_id?.email || '',
            person_edlink_id: e.person_id?.edlink_person_id || '',
            class_mongo_id: e.class_instance_id?._id?.toString() || '',
            class_name: e.class_instance_id?.name || '',
            class_edlink_id: e.class_instance_id?.edlink_class_id || '',
            role: e.role || '',
            state: e.state || '',
            is_edlink_managed: e.is_edlink_managed ? 'YES' : 'NO'
        }));

        // 6. USERS (teachers and students for this school)
        const users = await User.find({
            $or: [
                { school_id: schoolId },
                { primary_school_id: schoolId },
                { school_ids: schoolId }
            ]
        })
        .select('_id first_name last_name email user_type edlink_person_id school_id primary_school_id school_ids')
        .limit(userLimit) // Configurable limit
        .lean();

        const usersCSV = users.map(u => ({
            mongo_id: u._id.toString(),
            edlink_person_id: u.edlink_person_id || '',
            first_name: u.first_name || '',
            last_name: u.last_name || '',
            email: u.email || '',
            user_type: u.user_type || '',
            school_id: u.school_id?.toString() || '',
            primary_school_id: u.primary_school_id?.toString() || '',
            school_ids: (u.school_ids || []).map(id => id.toString()).join(';')
        }));

        // Convert to CSV
        const periodsParser = new Parser({ fields: Object.keys(periodsCSV[0] || {}) });
        const sessionsParser = new Parser({ fields: Object.keys(sessionsCSV[0] || {}) });
        const coursesParser = new Parser({ fields: Object.keys(coursesCSV[0] || {}) });
        const classesParser = new Parser({ fields: Object.keys(classesCSV[0] || {}) });
        const enrollmentsParser = new Parser({ fields: Object.keys(enrollmentsCSV[0] || {}) });
        const usersParser = new Parser({ fields: Object.keys(usersCSV[0] || {}) });

        const periodsFile = periodsCSV.length > 0 ? periodsParser.parse(periodsCSV) : '';
        const sessionsFile = sessionsCSV.length > 0 ? sessionsParser.parse(sessionsCSV) : '';
        const coursesFile = coursesCSV.length > 0 ? coursesParser.parse(coursesCSV) : '';
        const classesFile = classesCSV.length > 0 ? classesParser.parse(classesCSV) : '';
        const enrollmentsFile = enrollmentsCSV.length > 0 ? enrollmentsParser.parse(enrollmentsCSV) : '';
        const usersFile = usersCSV.length > 0 ? usersParser.parse(usersCSV) : '';

        // Create a combined export with metadata
        const metadata = `
===========================================
EDLINK DATA EXPORT
===========================================
School: ${school.school_name} (${school._id})
EdLink Source ID: ${school.edlink_source_id || 'N/A'}
Export Date: ${new Date().toISOString()}
===========================================

SUMMARY:
- Periods: ${periods.length}
- Sessions: ${sessions.length}
- Courses: ${courses.length}
- Classes: ${classes.length}
- Enrollments: ${enrollments.length} (limited to ${enrollmentLimit})
- Users: ${users.length} (limited to ${userLimit})

===========================================

KEY RELATIONSHIPS TO CHECK:
1. In CLASSES CSV, check if period_school_ids matches school_id (should all be ${schoolId})
2. In CLASSES CSV, check if session_school_ids matches school_id (should all be ${schoolId})
3. Compare period_edlink_ids in CLASSES to edlink_period_id in PERIODS
4. Look for classes with multiple periods (period_count > 1)
5. Check if period_times match the period names (e.g., "Period 1" should have early times)

===========================================
        `.trim();

        const fullExport = `
${metadata}

===========================================
FILE 1: PERIODS
===========================================
${periodsFile}

===========================================
FILE 2: SESSIONS
===========================================
${sessionsFile}

===========================================
FILE 3: COURSES
===========================================
${coursesFile}

===========================================
FILE 4: CLASSES (MOST IMPORTANT!)
===========================================
${classesFile}

===========================================
FILE 5: ENROLLMENTS
===========================================
${enrollmentsFile}

===========================================
FILE 6: USERS
===========================================
${usersFile}
        `.trim();

        // Set headers for file download
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="edlink-data-export-${(school.school_name || 'unknown').replace(/[^a-z0-9]/gi, '-')}-${Date.now()}.csv"`);

        res.send(fullExport);

        logger.info(`Export complete for school ${schoolId}`);

    } catch (error) {
        logger.error('Export error', error);
        res.status(500).json({ message: 'Error exporting data', error: error.message });
    }
});

module.exports = router;

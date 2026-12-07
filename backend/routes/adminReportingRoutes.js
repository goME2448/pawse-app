/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminReportingRoutes.js
 * @description Admin reporting endpoints - analytics and data export
 * @route /api/reporting
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const { startOfDay, endOfDay } = require('date-fns');
const { toZonedTime, formatInTimeZone, fromZonedTime } = require('date-fns-tz');

const School = require('../models/School');
const User = require('../models/User');
const TeacherException = require('../models/TeacherException');
const AuditLog = require('../models/AuditLog');
const ComplianceLog = require('../models/ComplianceLog');
const Day = require('../models/Day');
const Period = require('../models/Period');
const EdLinkIntegration = require('../models/EdLinkIntegration');
const ClassInstance = require('../models/ClassInstance');
const logger = require('../utils/logger')('AdminReporting');

// All routes require authentication and admin privileges
router.use(authMiddleware, isAdmin);

/**
 * Get dashboard data
 *
 * @route GET /api/reporting/dashboard-data
 * @access Admin only
 *
 * @description Aggregates all data needed for the admin dashboard in a single request.
 * Performs complex queries across multiple collections to provide real-time insights
 * into school operations, student compliance, and teacher activity.
 *
 * Data Aggregation:
 * 1. School configuration (timezone, override status, school hours)
 * 2. Student/teacher/class counts
 * 3. Compliance analysis:
 *    - Identifies students with lost heartbeats (no heartbeat in last 15 minutes during school hours)
 * 4. Today's teacher exceptions:
 *    - Individual student exceptions
 *    - Class-wide exceptions (grouped by assignment)
 * 5. Recent audit log (last 100 admin/teacher actions)
 * 6. EdLink sync status
 *
 * Compliance Logic:
 * - Heartbeat window: Last 15 minutes during school hours
 *
 * @returns {Object} Dashboard data object
 * @returns {200} Success - Dashboard data
 * @returns {500} Server error
 */
router.get('/dashboard-data', async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;
        const now = new Date();
        const todayStart = startOfDay(now);
        const todayEnd = endOfDay(now);

        const allTeacherExceptions = await TeacherException.find({
            school_id: schoolId,
            exception_type: { $in: ['allow_specific', 'allow_all'] },
            createdAt: { $gte: todayStart, $lte: todayEnd }
        })
        .populate('student_id', 'first_name last_name')
        .populate('teacher_id', 'first_name last_name')
        .populate('class_instance_id', 'name')
        .select('reason student_id teacher_id createdAt class_instance_id start_time expiry_time')
        .lean();

        const groupedExceptions = {};
        const finalExceptionsList = [];

        for (const ex of allTeacherExceptions) {
            const getDurationInMinutes = (start, end) => {
                if (!start || !end) return null;
                return Math.round((new Date(end) - new Date(start)) / 60000);
            };
            const duration = getDurationInMinutes(ex.start_time, ex.expiry_time);

            if (ex.class_instance_id) {
                const key = ex.class_instance_id._id.toString();
                if (!groupedExceptions[key]) {
                    groupedExceptions[key] = [];
                }
                groupedExceptions[key].push({ ...ex, duration });
            } else {
                finalExceptionsList.push({ ...ex, type: 'individual', duration: duration ? `${duration} minutes` : 'N/A' });
            }
        }

        for (const classInstanceId in groupedExceptions) {
            const group = groupedExceptions[classInstanceId];
            const firstExInGroup = group[0];

            finalExceptionsList.push({
                _id: classInstanceId,
                type: 'class',
                className: firstExInGroup.class_instance_id.name,
                teacher_id: firstExInGroup.teacher_id,
                reason: firstExInGroup.reason,
                createdAt: firstExInGroup.createdAt,
                student_count: group.length,
                duration: firstExInGroup.duration ? `${firstExInGroup.duration} minutes` : 'N/A'
            });
        }

        const [school, activityLog, activeStudents, totalTeachers, totalClasses, edlinkIntegration] = await Promise.all([
            School.findById(schoolId).select('is_policy_override_active timezone school_hours_start school_hours_end grade_levels').lean(),
            AuditLog.find({
                school_id: schoolId,
                action_type: {
                    $in: [
                        'TEACHER_LOGIN_SUCCESS',
                        'ADMIN_LOGIN_SUCCESS',
                        'LOGIN_FAILED',
                        'PASSWORD_RESET_REQUESTED',
                        'PASSWORD_RESET_COMPLETED',
                        'ADMIN_UPDATE_SCHOOL_SETTINGS',
                        'EMERGENCY_OVERRIDE_ACTIVATED',
                        'EMERGENCY_OVERRIDE_DEACTIVATED',
                        'ACCOMMODATION_REQUESTED',
                        'ACCOMMODATION_APPROVED',
                        'ACCOMMODATION_DENIED',
                        'ACCOMMODATION_REVOKED',
                        'ACCOMMODATION_RENEWED',
                        'EDLINK_SYNC_TRIGGERED'
                    ]
                }
            }).sort({ timestamp_utc: -1 }).limit(100).populate('performing_user_id', 'first_name last_name').lean(),
            User.find({ school_id: schoolId, user_type: 'student', account_status: 'active' }).select('first_name last_name student_details').lean(),
            User.countDocuments({ school_id: schoolId, user_type: 'teacher', account_status: 'active' }),
            ClassInstance.countDocuments({ school_id: schoolId }),
            EdLinkIntegration.findOne({
                $or: [{ school_id: schoolId }, { school_ids: schoolId }]
            }).select('last_sync_at sync_stats').lean()
        ]);

        const schoolTimeZone = school.timezone;
        const currentTimeInSchoolTz = formatInTimeZone(now, schoolTimeZone, 'HH:mm');
        const todayInSchoolTz = formatInTimeZone(now, schoolTimeZone, 'yyyy-MM-dd');

        // Find today's Day record for this school
        const today = await Day.findByDate(schoolId, now);
        let currentPeriod = null;

        if (today && today.is_school_day) {
            // Find which period from today's schedule is currently active
            currentPeriod = await Period.findOne({
                _id: { $in: today.period_ids },
                start_time: { $lte: currentTimeInSchoolTz },
                end_time: { $gt: currentTimeInSchoolTz },
                is_active: true
            }).lean();
        }

        const heartbeatWindowStart = new Date(now.getTime() - 15 * 60 * 1000);

        // --- BATCH QUERIES for scalability (avoid N+1 queries) ---
        const studentIds = activeStudents.map(s => s._id);

        // Batch fetch heartbeat logs (only during school hours)
        let heartbeatOkIds = new Set();
        const isDuringSchoolHours = currentTimeInSchoolTz >= school.school_hours_start && currentTimeInSchoolTz < school.school_hours_end;
        if (isDuringSchoolHours) {
            const heartbeatLogs = await ComplianceLog.find({
                user_id: { $in: studentIds },
                event_type: 'heartbeat_ok',
                timestamp_utc: { $gte: heartbeatWindowStart }
            }).select('user_id').lean();
            heartbeatOkIds = new Set(heartbeatLogs.map(l => l.user_id.toString()));
        }

        // Process students using batch-fetched data (O(1) lookups)
        const studentsWithIssues = [];
        for (const student of activeStudents) {
            const studentIdStr = student._id.toString();

            // Check for heartbeat loss (during school hours)
            if (isDuringSchoolHours && !heartbeatOkIds.has(studentIdStr)) {
                studentsWithIssues.push({
                    _id: student._id,
                    name: `${student.first_name} ${student.last_name}`,
                    grade: student.student_details?.grade_level || 'N/A',
                    status: 'Heartbeat Lost',
                    teacher: currentPeriod?.name || 'Between Periods',
                });
            }
        }

        // Calculate compliance rate
        const totalStudents = activeStudents.length;
        const studentsWithIssuesCount = studentsWithIssues.length;
        const compliantStudents = totalStudents - studentsWithIssuesCount;
        const complianceRate = totalStudents > 0 ? Math.round((compliantStudents / totalStudents) * 100) : 100;

        // Check if EdLink sync is needed (more than 24 hours since last sync)
        const lastSyncTime = edlinkIntegration?.last_sync_at;
        const edlinkNeedsSync = lastSyncTime ? (now - new Date(lastSyncTime)) > 24 * 60 * 60 * 1000 : false;

        res.status(200).json({
            emergencyOverrideActive: school.is_policy_override_active,
            gradeLevels: school.grade_levels || [],
            totalStudents: totalStudents,
            totalTeachers: totalTeachers,
            totalClasses: totalClasses,
            complianceRate: complianceRate,
            todaysTeacherExceptions: finalExceptionsList,
            schoolActivityLog: activityLog,
            studentsWithIssues: studentsWithIssues,
            lastSyncTime: lastSyncTime,
            edlinkNeedsSync: edlinkNeedsSync,
        });

    } catch (error) {
        logger.error('Error fetching dashboard data', error);
        res.status(500).json({ message: 'Server error fetching dashboard data.' });
    }
});

/**
 * Get exception usage stats
 *
 * @route GET /api/reporting/exception-stats
 * @access Admin only
 *
 * @description Returns school-wide exception usage statistics for the admin
 * Teacher Activity page. Counts are derived from AuditLog entries.
 *
 * @returns {Object} Exception stats
 * @returns {number} exceptionsToday - Exceptions granted today
 * @returns {number} exceptionsThisWeek - Exceptions granted in last 7 days
 * @returns {number} allowAllCount - "Allow All" exceptions this week
 * @returns {number} allowSpecificCount - "Allow Specific" exceptions this week
 */
router.get('/exception-stats', async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;
        const now = new Date();
        const todayStart = startOfDay(now);
        const weekStart = new Date(now);
        weekStart.setDate(weekStart.getDate() - 7);

        const exceptionActionTypes = ['GRANT_INDIVIDUAL_EXCEPTION', 'GRANT_CLASS_WIDE_EXCEPTION'];

        const [exceptionsToday, exceptionsThisWeek, weeklyLogs] = await Promise.all([
            AuditLog.countDocuments({
                school_id: schoolId,
                action_type: { $in: exceptionActionTypes },
                timestamp_utc: { $gte: todayStart }
            }),
            AuditLog.countDocuments({
                school_id: schoolId,
                action_type: { $in: exceptionActionTypes },
                timestamp_utc: { $gte: weekStart }
            }),
            AuditLog.find({
                school_id: schoolId,
                action_type: { $in: exceptionActionTypes },
                timestamp_utc: { $gte: weekStart }
            }).select('details.exception_type').lean()
        ]);

        let allowAllCount = 0;
        let allowSpecificCount = 0;
        for (const log of weeklyLogs) {
            if (log.details?.exception_type === 'allow_all') {
                allowAllCount++;
            } else {
                allowSpecificCount++;
            }
        }

        res.status(200).json({
            exceptionsToday,
            exceptionsThisWeek,
            allowAllCount,
            allowSpecificCount
        });
    } catch (error) {
        logger.error('Error fetching exception stats', error);
        res.status(500).json({ message: 'Server error fetching exception stats.' });
    }
});

/**
 * Allowed action types for audit log filtering
 */
const AUDIT_LOG_ACTION_TYPES = [
    'TEACHER_LOGIN_SUCCESS',
    'ADMIN_LOGIN_SUCCESS',
    'LOGIN_FAILED',
    'PASSWORD_RESET_REQUESTED',
    'PASSWORD_RESET_COMPLETED',
    'ADMIN_UPDATE_SCHOOL_SETTINGS',
    'EMERGENCY_OVERRIDE_ACTIVATED',
    'EMERGENCY_OVERRIDE_DEACTIVATED',
    'ACCOMMODATION_REQUESTED',
    'ACCOMMODATION_APPROVED',
    'ACCOMMODATION_DENIED',
    'ACCOMMODATION_REVOKED',
    'ACCOMMODATION_RENEWED',
    'EDLINK_SYNC_TRIGGERED'
];

/**
 * Get filtered audit logs
 *
 * @route GET /api/reporting/audit-logs
 * @access Admin only
 *
 * @query {string} [range=7d] - Date range preset: 7d, 30d, 90d, or custom
 * @query {string} [startDate] - Custom start date (ISO string, required if range=custom)
 * @query {string} [endDate] - Custom end date (ISO string, required if range=custom)
 * @query {string} [actionType] - Filter by specific action type (optional)
 *
 * @returns {Object[]} logs - Array of audit log entries
 * @returns {string[]} actionTypes - Available action types for filtering
 */
router.get('/audit-logs', async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;
        const { range = '7d', startDate, endDate, actionType } = req.query;

        // Calculate date range
        const now = new Date();
        let dateFilter = {};

        if (range === 'custom' && startDate && endDate) {
            dateFilter = {
                timestamp_utc: {
                    $gte: new Date(startDate),
                    $lte: endOfDay(new Date(endDate))
                }
            };
        } else {
            let daysBack = 7;
            if (range === '30d') daysBack = 30;
            if (range === '90d') daysBack = 90;

            const rangeStart = new Date(now);
            rangeStart.setDate(rangeStart.getDate() - daysBack);

            dateFilter = {
                timestamp_utc: { $gte: startOfDay(rangeStart) }
            };
        }

        // Build action type filter
        let actionFilter = { $in: AUDIT_LOG_ACTION_TYPES };
        if (actionType && AUDIT_LOG_ACTION_TYPES.includes(actionType)) {
            actionFilter = actionType;
        }

        const logs = await AuditLog.find({
            school_id: schoolId,
            action_type: actionFilter,
            ...dateFilter
        })
        .sort({ timestamp_utc: -1 })
        .limit(500)
        .populate('performing_user_id', 'first_name last_name')
        .lean();

        res.status(200).json({
            logs,
            actionTypes: AUDIT_LOG_ACTION_TYPES
        });

    } catch (error) {
        logger.error('Error fetching audit logs', error);
        res.status(500).json({ message: 'Server error fetching audit logs.' });
    }
});

module.exports = router;
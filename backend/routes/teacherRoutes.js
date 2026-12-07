/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file teacherRoutes.js
 * @description Teacher dashboard and class management endpoints
 * @route /api/teacher
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isTeacher } = require('../middleware/roleMiddleware');
const { formatInTimeZone, toZonedTime, fromZonedTime } = require('date-fns-tz');
const axios = require('axios');

const Period = require('../models/Period');
const Day = require('../models/Day');
const TeacherException = require('../models/TeacherException');
const School = require('../models/School');
const EdLinkIntegration = require('../models/EdLinkIntegration');
const ClassInstance = require('../models/ClassInstance');
const TeacherPolicy = require('../models/TeacherPolicy');
const Policy = require('../models/Policy');
const User = require('../models/User');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const Device = require('../models/Device');
const Enrollment = require('../models/Enrollment');
const mongoose = require('mongoose');
const { getActiveSessionIds } = require('../utils/sessionUtils');
const { batchRegenerateStudentCodes, regenerateStudentCode } = require('../utils/onboardingCodeService');
const { revokeSessionsForUsers } = require('../utils/tokenService');
const TeacherNotification = require('../models/TeacherNotification');
const ComplianceLog = require('../models/ComplianceLog');
const AuditLog = require('../models/AuditLog');
const logger = require('../utils/logger')('Teacher');

// ==================== PERMISSIONS ROUTES ====================

/**
 * Get teacher's school permission settings
 *
 * Returns the admin-configured teacher permission settings for the teacher's school.
 * Used by the teacher portal to conditionally show/hide UI elements.
 *
 * @route GET /api/teacher/school-permissions
 * @access Protected (Teacher only)
 * @returns {Object} Teacher permission settings
 */
router.get('/school-permissions', authMiddleware, isTeacher, async (req, res) => {
    try {
        const school = await School.findById(req.user.schoolMongoId)
            .select('teacher_allow_custom_policies teacher_allow_full_access_exceptions teacher_exception_allowed_apps teacher_exception_allowed_categories teacher_exception_allow_music_apps teacher_max_exceptions_per_day teacher_max_exception_duration_minutes')
            .lean();

        if (!school) {
            return res.status(404).json({ message: 'School not found.' });
        }

        // Count today's class-wide exceptions by this teacher
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);
        const classWideExceptionsToday = await AuditLog.countDocuments({
            school_id: req.user.schoolMongoId,
            performing_user_id: req.user.mongoId,
            action_type: 'GRANT_CLASS_WIDE_EXCEPTION',
            timestamp_utc: { $gte: startOfDay },
        });

        res.status(200).json({
            teacher_allow_custom_policies: school.teacher_allow_custom_policies ?? true,
            teacher_allow_full_access_exceptions: school.teacher_allow_full_access_exceptions ?? true,
            teacher_exception_allowed_apps: school.teacher_exception_allowed_apps ?? [],
            teacher_exception_allowed_categories: school.teacher_exception_allowed_categories ?? [],
            teacher_exception_allow_music_apps: school.teacher_exception_allow_music_apps ?? false,
            class_wide_exceptions_today: classWideExceptionsToday,
        });
    } catch (error) {
        logger.error('Error fetching permissions', error);
        res.status(500).json({ message: 'Server error fetching permissions.' });
    }
});

// ==================== DASHBOARD ROUTES ====================

/**
 * Get teacher dashboard data for a specific date
 *
 * Retrieves the teacher's daily schedule including all class instances they teach,
 * student rosters, compliance status, and class-wide exceptions. Supports viewing
 * schedules for different dates and identifies current/next periods.
 *
 * @route GET /api/teacher/dashboard-data
 * @access Protected (Teacher only)
 * @param {string} [req.query.date] - Optional date in YYYY-MM-DD format (defaults to today)
 * @returns {Object} Dashboard data including:
 *   - dayType: Type of day (School Day, No School, Outside of School Hours)
 *   - scheduleDate: The date being displayed
 *   - schedule: Array of period objects with class and student data
 *   - emergencyOverrideActive: Whether school-wide emergency override is active
 *
 * @example
 * GET /api/teacher/dashboard-data?date=2025-01-15
 *
 * Response:
 * {
 *   "dayType": "School Day",
 *   "scheduleDate": "2025-01-15",
 *   "schedule": [{
 *     "_id": "507f1f77bcf86cd799439011",
 *     "periodDefinitionId": {...},
 *     "studentIds": [...],
 *     "classWideException": null,
 *     "assignedPolicy": {...},
 *     "classInstanceId": "507f1f77bcf86cd799439012",
 *     "isCurrent": true,
 *     "isNext": false
 *   }],
 *   "emergencyOverrideActive": false
 * }
 */
router.get('/dashboard-data', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;
        const { date: requestedDate } = req.query;

        // Get school details with timezone and hours
        const school = await School.findById(schoolId).select('timezone school_hours_start school_hours_end is_policy_override_active').lean();
        if (!school || !school.timezone || !school.school_hours_start || !school.school_hours_end) {
            return res.status(500).json({ message: 'Server configuration error: School data is incomplete.' });
        }
        const schoolTimeZone = school.timezone;

        // Determine which date to use (requested date or today in school timezone)
        // Use formatInTimeZone directly on real UTC date — avoids double-conversion bug
        // where toZonedTime + formatInTimeZone shifts time twice on non-local servers (e.g. Render in UTC)
        const now = new Date();
        const todayInSchoolTz = formatInTimeZone(now, schoolTimeZone, 'yyyy-MM-dd');
        const targetDate = requestedDate || todayInSchoolTz;
        const targetDateObj = new Date(targetDate);
        const currentTimeHHMM = formatInTimeZone(now, schoolTimeZone, 'HH:mm');
        const isToday = targetDate === todayInSchoolTz;

        // Get day entry for target date
        const dayEntry = await Day.findOne({
            school_id: schoolId,
            date: targetDateObj
        }).lean();

        if (!dayEntry) {
            return res.status(200).json({
                dayType: "No School",
                scheduleDate: targetDate,
                schedule: [],
                message: "No school scheduled for this date."
            });
        }

        // Check if it's a school day with periods
        if (!dayEntry.period_ids || dayEntry.period_ids.length === 0) {
            // Only show "Outside of School Hours" if it's today and there are no periods
            if (isToday && (currentTimeHHMM < school.school_hours_start || currentTimeHHMM >= school.school_hours_end)) {
                return res.status(200).json({
                    dayType: "Outside of School Hours",
                    scheduleDate: targetDate,
                    schedule: []
                });
            }
            return res.status(200).json({
                dayType: "No School",
                scheduleDate: targetDate,
                schedule: []
            });
        }

        // Get periods for this day (with admin policy populated)
        const allPeriods = await Period.find({
            _id: { $in: dayEntry.period_ids },
            school_id: schoolId
        })
            .populate('policy_id', 'name mode description rules')
            .sort({ start_time: 1 })
            .lean();

        // Deduplicate periods by name+start_time+end_time (guards against multiple schedule
        // definitions creating duplicate period entries on the same day)
        const seenPeriodKeys = new Set();
        const periods = allPeriods.filter(p => {
            const key = `${p.name}|${p.start_time}|${p.end_time}`;
            if (seenPeriodKeys.has(key)) return false;
            seenPeriodKeys.add(key);
            return true;
        });

        if (!periods || periods.length === 0) {
            // Only show "Outside of School Hours" if it's today and there are no periods
            if (isToday && (currentTimeHHMM < school.school_hours_start || currentTimeHHMM >= school.school_hours_end)) {
                return res.status(200).json({
                    dayType: "Outside of School Hours",
                    scheduleDate: targetDate,
                    schedule: []
                });
            }
            return res.status(200).json({
                dayType: "No Schedule",
                scheduleDate: targetDate,
                schedule: []
            });
        }

        // Determine current and next periods (only for today)
        let currentPeriodId = null;
        let nextPeriodId = null;

        if (isToday) {
            for (const period of periods) {
                // Compare HH:mm strings directly — avoids timezone parsing issues
                // where server-local timezone (e.g. UTC on Render) shifts period boundaries
                if (currentTimeHHMM >= period.start_time && currentTimeHHMM < period.end_time) {
                    currentPeriodId = period._id.toString();
                }
                if (period.start_time > currentTimeHHMM && !nextPeriodId) {
                    nextPeriodId = period._id.toString();
                }
            }
        }

        // Get active sessions for filtering
        const activeSessionIds = await getActiveSessionIds(schoolId);

        // Find teacher's class instances via Enrollments
        const teacherEnrollments = await Enrollment.find({
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (teacherEnrollments.length === 0) {
            return res.status(200).json({
                dayType: dayEntry.day_type || "School Day",
                scheduleDate: targetDate,
                schedule: periods.map(p => ({
                    _id: p._id.toString(),
                    periodDefinitionId: {
                        _id: p._id.toString(),
                        name: p.name,
                        periodName: p.name,
                        startTime: p.start_time,
                        endTime: p.end_time,
                        periodType: p.period_type
                    },
                    studentIds: [],
                    classWideException: null,
                    isCurrent: p._id.toString() === currentPeriodId,
                    isNext: p._id.toString() === nextPeriodId
                }))
            });
        }

        const classInstanceIds = teacherEnrollments.map(e => e.class_instance_id);

        // Get period names for matching
        const periodNames = periods.map(p => p.name);

        // Find teacher's class instances that are assigned to today's periods
        const classInstances = await ClassInstance.find({
            _id: { $in: classInstanceIds },
            period_names: { $in: periodNames },
            state: 'active'
        })
            .populate('course_id', 'name')
            .populate('policy_id', 'name mode description is_recommended theme_color rules')
            .populate('assigned_teacher_policy_id', 'name mode description rules')
            .lean();

        // Create map of period name -> class instance
        const periodToClassMap = new Map();
        classInstances.forEach(ci => {
            if (ci.period_names) {
                ci.period_names.forEach(name => {
                    periodToClassMap.set(name, ci);
                });
            }
        });

        // --- BATCH QUERIES for scalability (avoid N+1 queries) ---
        // Fetch ALL student enrollments for ALL class instances in one query
        const allClassInstanceIds = Array.from(new Set(classInstances.map(ci => ci._id)));
        const allStudentEnrollments = await Enrollment.find({
            class_instance_id: { $in: allClassInstanceIds },
            role: 'student',
            state: 'active'
        })
            .populate({
                path: 'person_id',
                select: '_id first_name last_name student_details device_exempt device_exempt_reason'
            })
            .lean();

        // Group enrollments by class_instance_id for O(1) lookup
        const enrollmentsByClassId = new Map();
        for (const enrollment of allStudentEnrollments) {
            const classIdStr = enrollment.class_instance_id.toString();
            if (!enrollmentsByClassId.has(classIdStr)) {
                enrollmentsByClassId.set(classIdStr, []);
            }
            enrollmentsByClassId.get(classIdStr).push(enrollment);
        }

        // Collect ALL unique student IDs across all classes
        const allStudentMongoIds = [...new Set(allStudentEnrollments.map(e => e.person_id?._id).filter(Boolean))];

        // Fetch ALL active exceptions for ALL students in one query
        const allExceptions = await TeacherException.find({
            student_id: { $in: allStudentMongoIds },
            expiry_time: { $gt: now }
        }).lean();

        // Create exception map keyed by student_id for O(1) lookup
        const exceptionMap = new Map(allExceptions.map(ex => [ex.student_id.toString(), ex]));

        // Fetch ALL device enrollments (active + pending) for ALL students in one query
        // Uses compound index: { user_id: 1, enrollment_status: 1 }
        const allDeviceEnrollments = await DeviceEnrollment.find({
            user_id: { $in: allStudentMongoIds },
            enrollment_status: { $in: ['active', 'pending_user_auth', 'pending_device_checkin'] }
        }).select('user_id enrollment_status').lean();

        // Map each student to their best enrollment status: 'active' > 'pending' > none
        const deviceStatusMap = new Map();
        for (const e of allDeviceEnrollments) {
            const id = e.user_id.toString();
            const current = deviceStatusMap.get(id);
            if (e.enrollment_status === 'active') {
                deviceStatusMap.set(id, 'active');
            } else if (!current) {
                deviceStatusMap.set(id, 'pending');
            }
        }

        // Build dashboard data for each period
        const dashboardDataPromises = periods.map(async (period) => {
            const classInstance = periodToClassMap.get(period.name);

            let studentIds = [];
            let classWideException = null;
            let className = period.name;

            if (classInstance) {
                // Use course name if available, otherwise use class instance name
                if (classInstance.course_id?.name) {
                    className = classInstance.course_id.name;
                } else if (classInstance.name) {
                    className = classInstance.name;
                }

                // Get student enrollments from pre-fetched batch data (O(1) lookup)
                const classIdStr = classInstance._id.toString();
                const studentEnrollments = enrollmentsByClassId.get(classIdStr) || [];

                if (studentEnrollments.length > 0) {
                    // Check for class-wide exception on ClassInstance
                    if (classInstance.class_wide_exception && new Date(classInstance.class_wide_exception.expiry_time) > now) {
                        const cwe = classInstance.class_wide_exception;
                        classWideException = {
                            reason: cwe.reason,
                            expiryTime: cwe.expiry_time,
                            exceptionType: cwe.exception_type,
                            rules: cwe.rules || null
                        };
                    }

                    // Use pre-fetched exception data (O(1) lookup per student)
                    studentIds = studentEnrollments.map(enrollment => {
                        const student = enrollment.person_id;
                        if (!student) return null;
                        const studentIdStr = student._id.toString();
                        return {
                            _id: studentIdStr,
                            firstName: student.first_name,
                            lastName: student.last_name,
                            gradeLevel: student.student_details?.grade_level || null,
                            activeException: exceptionMap.has(studentIdStr) ? {
                                id: exceptionMap.get(studentIdStr)._id,
                                reason: exceptionMap.get(studentIdStr).reason,
                                expiryTime: exceptionMap.get(studentIdStr).expiry_time
                            } : null,
                            deviceExempt: student.device_exempt || false,
                            deviceExemptReason: student.device_exempt_reason || null,
                            deviceStatus: deviceStatusMap.get(studentIdStr) || 'none'
                        };
                    }).filter(Boolean);
                }
            }

            // Fetch compliance data ONLY for current period to avoid performance overhead
            if (period._id.toString() === currentPeriodId && studentIds.length > 0) {
                const studentMongoIds = studentIds.map(s => new mongoose.Types.ObjectId(s._id));

                const enrollments = await DeviceEnrollment.find({
                    user_id: { $in: studentMongoIds },
                    enrollment_status: 'active'
                }).select('user_id current_compliance_status screen_time_violations_today').lean();

                const complianceMap = new Map(
                    enrollments.map(e => [e.user_id.toString(), e.current_compliance_status])
                );

                const violationsCountMap = new Map(
                    enrollments.map(e => [e.user_id.toString(), e.screen_time_violations_today || 0])
                );

                // Get recent compliance violations (today) for students in current period
                const startOfToday = new Date();
                startOfToday.setHours(0, 0, 0, 0);

                // Only query serious compliance events (not warnings or lost heartbeats)
                const recentViolations = await ComplianceLog.find({
                    user_id: { $in: studentMongoIds },
                    event_type: { $in: [
                        'tampering_detected',
                        'screen_time_disabled',
                        'screen_time_bypassed',
                        'permissions_disabled_detected',
                        'compliance_restored'
                    ] },
                    timestamp_utc: { $gte: startOfToday }
                }).sort({ timestamp_utc: -1 }).lean();

                // Build violation map (keyed by user_id which matches Person._id here)
                // Store all violations per student as an array
                const violationMap = new Map();
                for (const violation of recentViolations) {
                    const idStr = violation.user_id.toString();
                    const violationData = {
                        eventType: violation.event_type,
                        timestamp: violation.timestamp_utc,
                        reason: violation.device_info?.reason || null
                    };
                    if (violationMap.has(idStr)) {
                        violationMap.get(idStr).push(violationData);
                    } else {
                        violationMap.set(idStr, [violationData]);
                    }
                }

                // Map internal status to teacher-facing display labels
                const displayLabel = (status) => {
                    const labels = {
                        'Compliant': 'Active',
                        'Unverified': 'Unresponsive',
                    };
                    return labels[status] || status;
                };

                studentIds = studentIds.map(student => {
                    const compliance = complianceMap.get(student._id);
                    let status = compliance?.status || 'Unknown';
                    let reason = compliance?.reason || 'No status available';

                    // Override with Exempt if student is device-exempt (no smartphone)
                    if (student.deviceExempt) {
                        status = 'Exempt';
                        reason = student.deviceExemptReason || 'No smartphone';
                    }

                    return {
                        ...student,
                        complianceStatus: displayLabel(status),
                        complianceReason: reason,
                        recentViolations: violationMap.get(student._id) || [],
                        screenTimeViolationsToday: violationsCountMap.get(student._id?.toString()) || 0
                    };
                });
            }

            // Resolve effective policy using 3-tier hierarchy:
            // 1. ClassInstance.assigned_teacher_policy_id (teacher's custom policy)
            // 2. ClassInstance.policy_id (recommended template or admin class-level override)
            // 3. Period.policy_id (admin period default)
            let effectivePolicy = null;
            let policySource = null;

            // Admin policy is the fallback (period-level only, not class-level recommended)
            let adminPolicy = period.policy_id || null;

            if (classInstance?.assigned_teacher_policy_id) {
                effectivePolicy = classInstance.assigned_teacher_policy_id;
                policySource = 'teacher';
            } else if (classInstance?.policy_id) {
                effectivePolicy = classInstance.policy_id;
                // Check if it's a recommended policy (teacher-selected template)
                policySource = classInstance.policy_id.is_recommended ? 'recommended' : 'class';
            } else if (period.policy_id) {
                effectivePolicy = period.policy_id;
                policySource = 'period';
            }

            return {
                _id: period._id.toString(),
                periodDefinitionId: {
                    _id: period._id.toString(),
                    name: className,
                    periodName: period.name,
                    startTime: period.start_time,
                    endTime: period.end_time,
                    periodType: period.type
                },
                studentIds: studentIds,
                classWideException: classWideException,
                assignedPolicy: effectivePolicy,
                adminPolicy: adminPolicy, // The underlying admin-set policy (shown as "School Default" option)
                policySource: policySource, // 'teacher', 'class', 'period', or null
                classInstanceId: classInstance?._id?.toString() || null,
                isCurrent: period._id.toString() === currentPeriodId,
                isNext: period._id.toString() === nextPeriodId
            };
        });

        const dashboardData = (await Promise.all(dashboardDataPromises)).filter(Boolean);

        res.status(200).json({
            dayType: dayEntry.day_type || "School Day",
            scheduleDate: targetDate,
            schedule: dashboardData,
            emergencyOverrideActive: school.is_policy_override_active || false
        });

    } catch (error) {
        logger.error('Error fetching teacher dashboard data', error);
        res.status(500).json({ message: 'Server error fetching dashboard data.' });
    }
});

// ==================== CLASS MANAGEMENT ROUTES ====================

/**
 * Get all classes taught by the teacher
 *
 * Retrieves a list of all class instances where the teacher is enrolled, filtered to
 * only show classes that have been assigned to periods by admin. Includes student counts,
 * period assignments, and session information.
 *
 * @route GET /api/teacher/classes
 * @access Protected (Teacher only)
 * @returns {Object} Object containing:
 *   - classes: Array of class instances with student counts and period assignments
 *   - sessions: Array of all sessions with active status flags
 *
 * @example
 * Response:
 * {
 *   "classes": [{
 *     "_id": "507f1f77bcf86cd799439011",
 *     "course_id": { "_id": "...", "name": "Algebra I" },
 *     "name": "Algebra I - Period 3",
 *     "periods": [{ "name": "Period 3", "start_time": "10:30", ... }],
 *     "sessions": [{ "name": "Fall 2025", ... }],
 *     "student_count": 28
 *   }],
 *   "sessions": [{
 *     "_id": "507f1f77bcf86cd799439012",
 *     "name": "Fall 2025",
 *     "start_date": "2025-09-01",
 *     "end_date": "2025-12-20",
 *     "is_active": true
 *   }]
 * }
 */
router.get('/classes', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;

        // Get active sessions for determining which is current
        const activeSessionIds = await getActiveSessionIds(schoolId);

        const Session = require('../models/Session');

        // Find class instances this teacher is enrolled in
        const teacherEnrollments = await Enrollment.find({
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (teacherEnrollments.length === 0) {
            return res.status(200).json({ classes: [], sessions: [] });
        }

        const classInstanceIds = teacherEnrollments.map(e => e.class_instance_id);

        // Get class instances with admin-assigned periods
        // ONLY show classes that have been assigned to periods by admin
        const classInstances = await ClassInstance.find({
            _id: { $in: classInstanceIds },
            state: 'active',
            period_names: { $exists: true, $ne: [] } // MUST have period assignment
        })
            .populate('course_id', 'name')
            .populate('session_ids', 'name start_date end_date')
            .lean();

        // Get periods for all classes using period_names
        const allPeriodNames = new Set();
        classInstances.forEach(ci => {
            if (ci.period_names && ci.period_names.length > 0) {
                ci.period_names.forEach(name => allPeriodNames.add(name));
            }
        });

        const periods = await Period.find({
            school_id: schoolId,
            name: { $in: Array.from(allPeriodNames) }
        }).lean();

        const periodMap = new Map(periods.map(p => [p.name, p]));

        // Get student counts for each class using Enrollments
        const classesWithCounts = await Promise.all(
            classInstances.map(async (classInstance) => {
                // Get student enrollments for this class
                const studentEnrollments = await Enrollment.find({
                    class_instance_id: classInstance._id,
                    role: 'student',
                    state: 'active'
                }).select('person_id').lean();

                const studentCount = studentEnrollments.length;

                // Count pending students (those who haven't completed device setup)
                let pendingStudentCount = 0;
                let exemptStudentCount = 0;
                if (studentCount > 0) {
                    const studentIds = studentEnrollments.map(e => e.person_id);
                    pendingStudentCount = await User.countDocuments({
                        _id: { $in: studentIds },
                        account_status: { $in: ['pending_setup', 'pending_verification'] }
                    });
                    exemptStudentCount = await User.countDocuments({
                        _id: { $in: studentIds },
                        device_exempt: true
                    });
                }

                // Map period names to period definition objects
                const periods = classInstance.period_names
                    ? classInstance.period_names.map(name => periodMap.get(name)).filter(Boolean)
                    : [];

                return {
                    _id: classInstance._id,
                    course_id: classInstance.course_id,
                    name: classInstance.name,
                    periods: periods,
                    sessions: classInstance.session_ids,
                    student_count: studentCount,
                    pending_student_count: pendingStudentCount,
                    exempt_student_count: exemptStudentCount
                };
            })
        );

        // Get all unique sessions from the teacher's classes
        const allSessionIds = new Set();
        classInstances.forEach(ci => {
            if (ci.session_ids) {
                ci.session_ids.forEach(session => {
                    if (session && session._id) {
                        allSessionIds.add(session._id.toString());
                    }
                });
            }
        });

        const sessions = await Session.find({
            _id: { $in: Array.from(allSessionIds) }
        })
            .select('name start_date end_date')
            .sort({ start_date: -1 })
            .lean();

        // Mark which sessions are currently active
        const sessionsWithActiveFlag = sessions.map(session => ({
            ...session,
            is_active: activeSessionIds.some(id => id.toString() === session._id.toString())
        }));

        res.status(200).json({
            classes: classesWithCounts,
            sessions: sessionsWithActiveFlag
        });

    } catch (error) {
        logger.error('Error fetching classes', error);
        res.status(500).json({ message: 'Server error fetching classes.' });
    }
});

/**
 * Update class policy assignment
 *
 * Allows a teacher to assign or update the policy for a class they teach.
 * The policy must belong to the teacher.
 *
 * @route PUT /api/teacher/classes/:classId/policy
 * @access Protected (Teacher only)
 * @param {string} req.params.classId - Class instance ID
 * @param {string} [req.body.policy_id] - Policy ID to assign (null to remove)
 * @returns {Object} Updated class policy assignment
 *
 * @example
 * PUT /api/teacher/classes/507f1f77bcf86cd799439011/policy
 * Body: { "policy_id": "507f1f77bcf86cd799439012" }
 *
 * Response:
 * {
 *   "message": "Policy updated successfully",
 *   "assignedPolicy": {
 *     "_id": "507f1f77bcf86cd799439012",
 *     "name": "Strict Policy",
 *     "mode": "block_specific",
 *     "description": "Blocks social media"
 *   }
 * }
 */
router.put('/classes/:classId/policy', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { classId } = req.params;
        const { policy_id, policy_type } = req.body;

        // Verify teacher has access to this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (!teacherEnrollment) {
            return res.status(403).json({ message: 'You do not have access to this class.' });
        }

        let updateFields = {};
        let assignedPolicy = null;

        if (!policy_id) {
            // Clear both policy fields (revert to school default)
            updateFields = {
                assigned_teacher_policy_id: null,
                policy_id: null
            };
        } else if (policy_type === 'teacher') {
            // Check if teacher is allowed to assign custom policies
            const school = await School.findById(req.user.schoolMongoId).select('teacher_allow_custom_policies').lean();
            if (school && school.teacher_allow_custom_policies === false) {
                return res.status(403).json({ message: 'Custom policy assignment has been disabled by your school administrator.' });
            }
            // Teacher's custom policy - verify it belongs to the teacher
            const policy = await TeacherPolicy.findOne({
                _id: policy_id,
                teacher_id: teacherId
            }).lean();

            if (!policy) {
                return res.status(404).json({ message: 'Policy not found or access denied.' });
            }

            updateFields = {
                assigned_teacher_policy_id: policy_id,
                policy_id: null  // Clear recommended policy
            };
            assignedPolicy = policy;
        } else if (policy_type === 'recommended') {
            // Recommended template - verify it's a valid recommended policy for this school
            const policy = await Policy.findOne({
                _id: policy_id,
                school_id: schoolMongoId,
                is_recommended: true,
                active: true
            }).lean();

            if (!policy) {
                return res.status(404).json({ message: 'Recommended policy not found.' });
            }

            updateFields = {
                assigned_teacher_policy_id: null,  // Clear teacher policy
                policy_id: policy_id  // Set recommended policy
            };
            assignedPolicy = policy;
        } else {
            return res.status(400).json({ message: 'Invalid policy type.' });
        }

        // Update the class instance
        const classInstance = await ClassInstance.findByIdAndUpdate(
            classId,
            updateFields,
            { new: true }
        ).lean();

        if (!classInstance) {
            return res.status(404).json({ message: 'Class not found.' });
        }

        res.status(200).json({
            message: 'Policy updated successfully',
            assignedPolicy
        });
    } catch (error) {
        logger.error('Error updating policy', error);
        res.status(500).json({ message: 'Server error updating policy.' });
    }
});

/**
 * Get class roster with student details
 *
 * Retrieves detailed roster information for a specific class including all enrolled
 * students, period assignments, active exceptions, and assigned teacher policy.
 *
 * @route GET /api/teacher/classes/:classId/roster
 * @access Protected (Teacher only)
 * @param {string} req.params.classId - Class instance ID
 * @returns {Object} Roster data including:
 *   - className: Name of the class
 *   - periodName: Comma-separated period names
 *   - periods: Array of period objects
 *   - students: Array of student objects with exception data
 *   - classWideException: Class-wide exception if active
 *   - assignedPolicy: Teacher policy assigned to this class
 *
 * @example
 * GET /api/teacher/classes/507f1f77bcf86cd799439011/roster
 *
 * Response:
 * {
 *   "className": "Algebra I",
 *   "periodName": "Period 3, Period 4",
 *   "periods": [{ "name": "Period 3", ... }],
 *   "students": [{
 *     "_id": "507f1f77bcf86cd799439013",
 *     "userId": "student123",
 *     "firstName": "John",
 *     "lastName": "Doe",
 *     "gradeLevel": 9,
 *     "studentIdSchool": "S12345",
 *     "activeException": null
 *   }],
 *   "classWideException": null,
 *   "assignedPolicy": { ... }
 * }
 */
router.get('/classes/:classId/roster', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { classId } = req.params;

        logger.debug(`Fetching roster for class: ${classId}`);

        // Verify teacher has access to this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (!teacherEnrollment) {
            return res.status(403).json({ message: 'You do not have access to this class.' });
        }

        // Get class instance details
        const classInstance = await ClassInstance.findById(classId)
            .populate('course_id', 'name')
            .lean();

        if (!classInstance) {
            return res.status(404).json({ message: 'Class not found.' });
        }

        // Get period definitions
        let periods = [];
        if (classInstance.period_ids && classInstance.period_ids.length > 0) {
            periods = await Period.find({
                _id: { $in: classInstance.period_ids }
            }).lean();
        }

        // Get student enrollments for this class
        const studentEnrollments = await Enrollment.find({
            class_instance_id: classId,
            role: 'student',
            state: 'active'
        })
            .populate({
                path: 'person_id',
                select: '_id user_id first_name middle_name last_name student_details account_status device_exempt device_exempt_reason'
            })
            .lean();

        logger.debug(`Found ${studentEnrollments.length} student enrollments`);

        const now = new Date();
        let classWideException = null;

        // Check for class-wide exception on ClassInstance
        if (classInstance.class_wide_exception && new Date(classInstance.class_wide_exception.expiry_time) > now) {
            const cwe = classInstance.class_wide_exception;
            classWideException = {
                reason: cwe.reason,
                expiryTime: cwe.expiry_time,
                exceptionType: cwe.exception_type,
                rules: cwe.rules || null
            };
        }

        // Get individual student exceptions (keyed by Person._id)
        const studentMongoIds = studentEnrollments.map(e => e.person_id._id);
        const exceptions = await TeacherException.find({
            student_id: { $in: studentMongoIds },
            expiry_time: { $gt: now }
        }).lean();
        const exceptionMap = new Map(exceptions.map(ex => [ex.student_id.toString(), ex]));

        // Get recent compliance violations (today) for all students
        // This helps teachers keep an eye on students who had issues earlier
        // NOTE: ComplianceLog uses User._id (user_id), not Person._id
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);

        // Build User Mongo ID list and mapping from User Mongo ID → Person ID
        // ComplianceLog.user_id stores Mongo ObjectIds, not EdLink UUIDs
        const studentUserIds = studentEnrollments
            .filter(e => e.person_id)
            .map(e => e.person_id._id);
        const userIdToPersonId = new Map(
            studentEnrollments
                .filter(e => e.person_id)
                .map(e => [e.person_id._id.toString(), e.person_id._id.toString()])
        );

        // Only query serious compliance events (not warnings or lost heartbeats)
        const recentViolations = await ComplianceLog.find({
            user_id: { $in: studentUserIds },
            event_type: { $in: [
                'tampering_detected',
                'screen_time_disabled',
                'permissions_disabled_detected'
            ] },
            timestamp_utc: { $gte: startOfToday }
        }).sort({ timestamp_utc: -1 }).lean();

        // Build a map of all violations per student (keyed by Person._id for frontend)
        const violationMap = new Map();
        for (const violation of recentViolations) {
            const userIdStr = violation.user_id.toString();
            const personIdStr = userIdToPersonId.get(userIdStr);
            if (personIdStr) {
                const violationData = {
                    eventType: violation.event_type,
                    timestamp: violation.timestamp_utc,
                    reason: violation.device_info?.reason || null
                };
                if (violationMap.has(personIdStr)) {
                    violationMap.get(personIdStr).push(violationData);
                } else {
                    violationMap.set(personIdStr, [violationData]);
                }
            }
        }

        // Build student list with exception and violation data
        const students = studentEnrollments.map(enrollment => {
            const student = enrollment.person_id;
            const studentIdStr = student._id.toString();
            return {
                _id: studentIdStr,
                userId: student.user_id,
                firstName: student.first_name,
                middleName: student.middle_name,
                lastName: student.last_name,
                gradeLevel: student.student_details?.grade_level || null,
                studentIdSchool: student.student_details?.student_id_school || null,
                accountStatus: student.account_status || 'pending_setup',
                deviceExempt: student.device_exempt || false,
                deviceExemptReason: student.device_exempt_reason || null,
                onboardingCode: student.student_details?.onboarding_code || null,
                activeException: exceptionMap.has(studentIdStr) ? {
                    id: exceptionMap.get(studentIdStr)._id,
                    reason: exceptionMap.get(studentIdStr).reason,
                    expiryTime: exceptionMap.get(studentIdStr).expiry_time
                } : null,
                recentViolations: violationMap.get(studentIdStr) || []
            };
        }).sort((a, b) => {
            // Sort by last name, then first name
            const lastNameCompare = (a.lastName || '').localeCompare(b.lastName || '');
            if (lastNameCompare !== 0) return lastNameCompare;
            return (a.firstName || '').localeCompare(b.firstName || '');
        });

        // Get assigned policy (teacher policy or recommended template)
        let assignedPolicy = null;
        let policySource = null;

        if (classInstance.assigned_teacher_policy_id) {
            assignedPolicy = await TeacherPolicy.findById(classInstance.assigned_teacher_policy_id).lean();
            policySource = 'teacher';
        } else if (classInstance.policy_id) {
            // Check if it's a recommended policy
            assignedPolicy = await Policy.findById(classInstance.policy_id).lean();
            policySource = assignedPolicy?.is_recommended ? 'recommended' : 'class';
        }

        // Build response
        const className = classInstance.course_id?.name || classInstance.name || 'Unnamed Class';
        const periodNames = periods.map(p => p.name).join(', ') || null;

        res.status(200).json({
            className,
            periodName: periodNames,
            periods: periods,
            students,
            classWideException,
            assignedPolicy,
            policySource
        });

    } catch (error) {
        logger.error('Error fetching class roster', error);
        res.status(500).json({ message: 'Server error fetching class roster.' });
    }
});

// ==================== ONBOARDING & PRINTING ROUTES ====================

/**
 * Get print-optimized roster data with onboarding codes
 *
 * Retrieves student roster data formatted for printing, including onboarding codes,
 * QR code data, and student registration status. Can be filtered to show only
 * students who haven't completed device registration.
 *
 * @route GET /api/teacher/classes/:classId/roster/print
 * @access Protected (Teacher only)
 * @param {string} req.params.classId - Class instance ID
 * @param {string} [req.query.onlyPending] - If 'true', only returns students pending setup
 * @returns {Object} Print roster data including:
 *   - className: Name of the class
 *   - courseCode: Course code if available
 *   - schoolId: Public school ID for QR codes
 *   - schoolName: Name of the school
 *   - teacherName: Full name of the teacher
 *   - periods: Array of period objects
 *   - generatedDate: ISO timestamp of when roster was generated
 *   - students: Array of student objects with onboarding codes
 *   - totalStudents: Count of students in response
 *
 * @example
 * GET /api/teacher/classes/507f1f77bcf86cd799439011/roster/print?onlyPending=true
 *
 * Response:
 * {
 *   "className": "Algebra I",
 *   "courseCode": "ALG1",
 *   "schoolId": "SCH001",
 *   "schoolName": "Lincoln High School",
 *   "teacherName": "Jane Smith",
 *   "periods": [{ "name": "Period 3" }],
 *   "generatedDate": "2025-01-15T10:30:00.000Z",
 *   "students": [{
 *     "_id": "507f1f77bcf86cd799439013",
 *     "firstName": "John",
 *     "lastName": "Doe",
 *     "studentIdSchool": "S12345",
 *     "gradeLevel": 9,
 *     "onboardingCode": "ABC123",
 *     "isPending": true,
 *     "accountStatus": "pending_setup"
 *   }],
 *   "totalStudents": 1
 * }
 */
router.get('/classes/:classId/roster/print', authMiddleware, isTeacher, async (req, res) => {
    try {
        const { classId } = req.params;
        const teacherId = req.user.mongoId;
        const { onlyPending } = req.query;

        // Verify teacher has access to this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        });

        if (!teacherEnrollment) {
            return res.status(403).json({ message: 'Forbidden: You are not the teacher for this class.' });
        }

        // Get class details
        const classInstance = await ClassInstance.findById(classId)
            .populate('course_id', 'name code')
            .populate('school_id', 'school_id school_name')
            .lean();

        if (!classInstance) {
            return res.status(404).json({ message: 'Class not found.' });
        }

        // Get period definitions
        let periods = [];
        if (classInstance.period_ids && classInstance.period_ids.length > 0) {
            periods = await Period.find({
                _id: { $in: classInstance.period_ids }
            }).lean();
        }

        // Get all student enrollments for this class
        const studentEnrollments = await Enrollment.find({
            class_instance_id: classId,
            role: 'student',
            state: 'active'
        })
            .populate({
                path: 'person_id',
                select: 'first_name middle_name last_name student_details account_status grade_levels edlink_identifiers'
            })
            .lean();

        // Get school info for QR code generation
        // Uses school_id (public identifier) NOT MongoDB _id
        const schoolId = classInstance.school_id?.school_id;
        const schoolName = classInstance.school_id?.school_name;

        // Helper to generate QR code URL
        const generateQRCodeUrl = (student, onboardingCode, gradeLevel) => {
            if (!onboardingCode || !schoolId || !schoolName) return null;
            const qrPayload = {
                version: 1,
                type: 'student_onboard',
                school_id: schoolId,
                school_name: schoolName,
                student: {
                    first_name: student.first_name,
                    middle_name: student.middle_name || null,
                    last_name: student.last_name,
                    grade_level: gradeLevel || null,
                    onboarding_code: onboardingCode,
                },
            };
            const encodedData = Buffer.from(JSON.stringify(qrPayload)).toString('base64');
            return `https://www.pawseapp.com/onboard?data=${encodedData}`;
        };

        // Format student data for printing
        let students = studentEnrollments.map(enrollment => {
            const student = enrollment.person_id;
            const isPending = student.account_status === 'pending_setup' ||
                            student.account_status === 'pending_verification' ||
                            !student.student_details?.onboarding_code_used;
            const onboardingCode = student.student_details?.onboarding_code;
            const gradeLevel = student.grade_levels?.[0] || student.student_details?.grade_level;

            return {
                _id: student._id,
                firstName: student.first_name,
                middleName: student.middle_name,
                lastName: student.last_name,
                studentIdSchool: student.student_details?.student_id_school,
                edlink_identifiers: student.edlink_identifiers,
                gradeLevel: gradeLevel,
                onboardingCode: onboardingCode,
                qrCodeUrl: generateQRCodeUrl(student, onboardingCode, gradeLevel),
                isPending: isPending,
                accountStatus: student.account_status
            };
        }).sort((a, b) => {
            // Sort by last name, then first name
            const lastNameCompare = (a.lastName || '').localeCompare(b.lastName || '');
            if (lastNameCompare !== 0) return lastNameCompare;
            return (a.firstName || '').localeCompare(b.firstName || '');
        });

        // Filter to only pending students if requested
        if (onlyPending === 'true') {
            students = students.filter(s => s.isPending);
        }

        // Get teacher name
        const teacher = await User.findById(teacherId).select('first_name last_name').lean();

        res.status(200).json({
            className: classInstance.course_id?.name || classInstance.name,
            courseCode: classInstance.course_id?.code,
            schoolId: classInstance.school_id?.school_id,
            schoolName: classInstance.school_id?.school_name,
            teacherName: teacher ? `${teacher.first_name} ${teacher.last_name}` : 'Unknown',
            periods: periods.map(p => ({ name: p.name })),
            generatedDate: new Date().toISOString(),
            students: students,
            totalStudents: students.length
        });

    } catch (error) {
        logger.error('Error fetching print roster', error);
        res.status(500).json({ message: 'Server error fetching roster.' });
    }
});

/**
 * Bulk regenerate onboarding codes for selected students
 *
 * Regenerates onboarding codes for multiple students in a class, useful when students
 * lose their codes or need to re-enroll devices. Also revokes existing device enrollments
 * for security. Uses a database transaction to ensure atomicity.
 *
 * @route POST /api/teacher/classes/:classId/regenerate-codes
 * @access Protected (Teacher only)
 * @param {string} req.params.classId - Class instance ID
 * @param {string[]} req.body.studentIds - Array of student MongoDB IDs
 * @returns {Object} Result of regeneration including new codes
 *
 * @example
 * POST /api/teacher/classes/507f1f77bcf86cd799439011/regenerate-codes
 * Body: {
 *   "studentIds": ["507f1f77bcf86cd799439013", "507f1f77bcf86cd799439014"]
 * }
 *
 * Response:
 * {
 *   "message": "Successfully regenerated 2 onboarding codes.",
 *   "regeneratedCodes": [{
 *     "studentId": "507f1f77bcf86cd799439013",
 *     "firstName": "John",
 *     "lastName": "Doe",
 *     "oldCode": "ABC123",
 *     "newCode": "XYZ789"
 *   }]
 * }
 */
router.post('/classes/:classId/regenerate-codes', authMiddleware, isTeacher, async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { classId } = req.params;
        const { studentIds } = req.body;
        const teacherId = req.user.mongoId;

        // Validate input
        if (!studentIds || !Array.isArray(studentIds) || studentIds.length === 0) {
            await session.abortTransaction();
            session.endSession();
            return res.status(400).json({ message: 'studentIds array is required and must not be empty.' });
        }

        // Verify teacher has access to this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        });

        if (!teacherEnrollment) {
            await session.abortTransaction();
            session.endSession();
            return res.status(403).json({ message: 'Forbidden: You are not the teacher for this class.' });
        }

        // Verify all students are in this class
        const studentEnrollments = await Enrollment.find({
            class_instance_id: classId,
            person_id: { $in: studentIds },
            role: 'student',
            state: 'active'
        }).lean();

        if (studentEnrollments.length !== studentIds.length) {
            await session.abortTransaction();
            session.endSession();
            return res.status(400).json({
                message: 'One or more students are not enrolled in this class.',
                requested: studentIds.length,
                found: studentEnrollments.length
            });
        }

        // Fetch student documents
        const students = await User.find({
            _id: { $in: studentIds },
            user_type: 'student'
        }).session(session);

        if (students.length !== studentIds.length) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ message: 'One or more students not found.' });
        }

        // Revoke old device enrollments for security
        await DeviceEnrollment.updateMany(
            { user_id: { $in: studentIds } },
            { enrollment_status: 'revoked' },
            { session }
        );
        // ...and log the old phones out.
        await revokeSessionsForUsers(students.map(s => s._id), 'teacher regenerated codes', session);

        // Batch regenerate codes
        const regeneratedCodes = await batchRegenerateStudentCodes(
            students,
            teacherId,
            'Bulk code regeneration via teacher portal',
            session
        );

        await session.commitTransaction();
        session.endSession();

        res.status(200).json({
            message: `Successfully regenerated ${regeneratedCodes.length} onboarding codes.`,
            regeneratedCodes: regeneratedCodes
        });

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        logger.error('Error bulk regenerating onboarding codes', error);
        res.status(500).json({ message: 'Server error regenerating codes.' });
    }
});

// ==================== TEACHER POLICY ROUTES ====================

/**
 * Get all policies created by the teacher
 *
 * Retrieves all TeacherPolicy documents owned by the authenticated teacher,
 * sorted by creation date (newest first).
 *
 * @route GET /api/teacher/policies
 * @access Protected (Teacher only)
 * @returns {Array} Array of policy objects
 *
 * @example
 * GET /api/teacher/policies
 *
 * Response:
 * [{
 *   "_id": "507f1f77bcf86cd799439011",
 *   "teacher_id": "507f1f77bcf86cd799439012",
 *   "name": "Study Hall Policy",
 *   "description": "Allows educational apps only",
 *   "mode": "allow_specific",
 *   "rules": { ... },
 *   "active": true,
 *   "assigned_classes": ["507f1f77bcf86cd799439013"],
 *   "created_at": "2025-01-15T10:00:00.000Z"
 * }]
 */
router.get('/policies', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        // Fetch teacher's custom policies
        const teacherPolicies = await TeacherPolicy.find({ teacher_id: teacherId })
            .sort({ created_at: -1 })
            .lean();

        // Fetch school's recommended policies (templates)
        const recommendedPolicies = await Policy.find({
            school_id: schoolMongoId,
            is_recommended: true,
            active: true
        })
            .sort({ sort_order: 1 })
            .lean();

        res.status(200).json({
            teacherPolicies,
            recommendedPolicies
        });
    } catch (error) {
        logger.error('Error fetching policies', error);
        res.status(500).json({ message: 'Server error fetching policies.' });
    }
});

/**
 * Create a new teacher policy
 *
 * Creates a new TeacherPolicy document and optionally assigns it to specified classes.
 * Policies define app/category allow/block rules for Screen Time enforcement.
 *
 * @route POST /api/teacher/policies
 * @access Protected (Teacher only)
 * @param {string} req.body.name - Policy name (required)
 * @param {string} req.body.mode - 'allow_specific' or 'block_specific' (required)
 * @param {string} [req.body.description] - Policy description
 * @param {Object} [req.body.rules] - Rules object with allow/block arrays
 * @param {boolean} [req.body.active] - Whether policy is active (default: true)
 * @param {string[]} [req.body.assignedClasses] - Array of class IDs to assign policy to
 * @returns {Object} Created policy object
 *
 * @example
 * POST /api/teacher/policies
 * Body: {
 *   "name": "Study Hall Policy",
 *   "mode": "allow_specific",
 *   "description": "Allows educational apps only",
 *   "rules": {
 *     "allow": { "appKeys": ["com.apple.books"], "categoryKeys": ["education"] },
 *     "block": { "appKeys": [], "categoryKeys": [] }
 *   },
 *   "active": true,
 *   "assignedClasses": ["507f1f77bcf86cd799439011"]
 * }
 */
router.post('/policies', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { name, description, mode, rules, active, assignedClasses } = req.body;

        // Check if teacher is allowed to create custom policies
        const school = await School.findById(req.user.schoolMongoId).select('teacher_allow_custom_policies').lean();
        if (school && school.teacher_allow_custom_policies === false) {
            return res.status(403).json({ message: 'Custom policy creation has been disabled by your school administrator.' });
        }

        // Validate required fields
        if (!name || !mode) {
            return res.status(400).json({ message: 'Policy name and mode are required.' });
        }

        if (!['allow_specific', 'block_specific'].includes(mode)) {
            return res.status(400).json({ message: 'Invalid policy mode.' });
        }

        const newPolicy = new TeacherPolicy({
            teacher_id: teacherId,
            name,
            description: description || '',
            mode,
            rules: rules || { allow: { appKeys: [], categoryKeys: [] }, block: { appKeys: [], categoryKeys: [] } },
            active: active !== undefined ? active : true,
            assigned_classes: assignedClasses || []
        });

        await newPolicy.save();

        // Assign policy to classes
        if (assignedClasses && assignedClasses.length > 0) {
            await ClassInstance.updateMany(
                { _id: { $in: assignedClasses } },
                { assigned_teacher_policy_id: newPolicy._id }
            );
        }

        res.status(201).json(newPolicy);
    } catch (error) {
        logger.error('Error creating policy', error);
        res.status(500).json({ message: 'Server error creating policy.' });
    }
});

/**
 * Update an existing teacher policy
 *
 * Updates a TeacherPolicy document owned by the authenticated teacher. Can update
 * policy settings and class assignments. Handles syncing assignments with ClassInstance.
 *
 * @route PUT /api/teacher/policies/:policyId
 * @access Protected (Teacher only)
 * @param {string} req.params.policyId - Policy MongoDB ID
 * @param {string} [req.body.name] - Policy name
 * @param {string} [req.body.description] - Policy description
 * @param {string} [req.body.mode] - 'allow_specific' or 'block_specific'
 * @param {Object} [req.body.rules] - Rules object with allow/block arrays
 * @param {boolean} [req.body.active] - Whether policy is active
 * @param {string[]} [req.body.assignedClasses] - Array of class IDs to assign policy to
 * @returns {Object} Updated policy object
 *
 * @example
 * PUT /api/teacher/policies/507f1f77bcf86cd799439011
 * Body: {
 *   "name": "Updated Study Hall Policy",
 *   "active": true,
 *   "assignedClasses": ["507f1f77bcf86cd799439012", "507f1f77bcf86cd799439013"]
 * }
 */
router.put('/policies/:policyId', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { policyId } = req.params;
        const { name, description, mode, rules, active, assignedClasses } = req.body;

        // Check if teacher is allowed to modify custom policies
        const school = await School.findById(req.user.schoolMongoId).select('teacher_allow_custom_policies').lean();
        if (school && school.teacher_allow_custom_policies === false) {
            return res.status(403).json({ message: 'Custom policy management has been disabled by your school administrator.' });
        }

        // Find policy and verify ownership
        const policy = await TeacherPolicy.findOne({
            _id: policyId,
            teacher_id: teacherId
        });

        if (!policy) {
            return res.status(404).json({ message: 'Policy not found or access denied.' });
        }

        // Update fields
        if (name) policy.name = name;
        if (description !== undefined) policy.description = description;
        if (mode) {
            if (!['allow_specific', 'block_specific'].includes(mode)) {
                return res.status(400).json({ message: 'Invalid policy mode.' });
            }
            policy.mode = mode;
        }
        if (rules) policy.rules = rules;
        if (active !== undefined) policy.active = active;

        // Work out class assignment changes, but write nothing to any class yet.
        let removedClasses = [];
        let addedClasses = [];
        if (assignedClasses !== undefined) {
            const newClasses = assignedClasses || [];
            if (!Array.isArray(newClasses) || !newClasses.every(id => mongoose.isValidObjectId(id))) {
                return res.status(400).json({ message: 'assignedClasses must be a list of class IDs.' });
            }
            const oldClasses = (policy.assigned_classes || []).map(id => id.toString());
            const wanted = newClasses.map(id => id.toString());
            removedClasses = oldClasses.filter(id => !wanted.includes(id));
            addedClasses = wanted.filter(id => !oldClasses.includes(id));
            policy.assigned_classes = wanted;
        }

        // The "teacher must teach every assigned class" rule is a validator on
        // the policy. Run it before any class is touched: the classes used to be
        // written first, so a teacher could attach their policy to any class in
        // any school and only the response (a 500) noticed.
        try {
            await policy.validate();
        } catch (validationError) {
            if (validationError.name === 'ValidationError') {
                return res.status(400).json({ message: 'You can only assign a policy to classes you teach.' });
            }
            throw validationError;
        }

        if (removedClasses.length > 0) {
            // Only detach classes that still point at this policy.
            await ClassInstance.updateMany(
                { _id: { $in: removedClasses }, assigned_teacher_policy_id: policy._id },
                { $unset: { assigned_teacher_policy_id: '' } }
            );
        }
        if (addedClasses.length > 0) {
            await ClassInstance.updateMany(
                { _id: { $in: addedClasses } },
                { assigned_teacher_policy_id: policy._id }
            );
        }

        await policy.save();

        res.status(200).json(policy);
    } catch (error) {
        logger.error('Error updating policy', error);
        res.status(500).json({ message: 'Server error updating policy.' });
    }
});

/**
 * Delete a teacher policy
 *
 * Deletes a TeacherPolicy document owned by the authenticated teacher. Automatically
 * removes policy assignments from all associated class instances before deletion.
 *
 * @route DELETE /api/teacher/policies/:policyId
 * @access Protected (Teacher only)
 * @param {string} req.params.policyId - Policy MongoDB ID
 * @returns {Object} Success message
 *
 * @example
 * DELETE /api/teacher/policies/507f1f77bcf86cd799439011
 *
 * Response:
 * {
 *   "message": "Policy deleted successfully."
 * }
 */
router.delete('/policies/:policyId', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { policyId } = req.params;

        // Find policy and verify ownership
        const policy = await TeacherPolicy.findOne({
            _id: policyId,
            teacher_id: teacherId
        });

        if (!policy) {
            return res.status(404).json({ message: 'Policy not found or access denied.' });
        }

        // Remove policy assignments from class instances
        await ClassInstance.updateMany(
            { assigned_teacher_policy_id: policyId },
            { $unset: { assigned_teacher_policy_id: '' } }
        );

        // Delete the policy
        await TeacherPolicy.deleteOne({ _id: policyId });

        res.status(200).json({ message: 'Policy deleted successfully.' });
    } catch (error) {
        logger.error('Error deleting policy', error);
        res.status(500).json({ message: 'Server error deleting policy.' });
    }
});

/**
 * Assign a policy to a specific class
 *
 * Assigns a teacher's policy to a single class. Verifies teacher ownership of both
 * the policy and the class before assignment. Updates both the ClassInstance and
 * the TeacherPolicy's assigned_classes array.
 *
 * @route POST /api/teacher/classes/:classId/assign-policy
 * @access Protected (Teacher only)
 * @param {string} req.params.classId - Class instance ID
 * @param {string} req.body.policy_id - Policy ID to assign
 * @returns {Object} Success message
 *
 * @example
 * POST /api/teacher/classes/507f1f77bcf86cd799439011/assign-policy
 * Body: { "policy_id": "507f1f77bcf86cd799439012" }
 *
 * Response:
 * {
 *   "message": "Policy assigned successfully."
 * }
 */
router.post('/classes/:classId/assign-policy', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { classId } = req.params;
        const { policy_id } = req.body;

        if (!policy_id) {
            return res.status(400).json({ message: 'Policy ID is required.' });
        }

        // Verify teacher has access to this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (!teacherEnrollment) {
            return res.status(403).json({ message: 'You do not have access to this class.' });
        }

        // Verify policy belongs to this teacher
        const policy = await TeacherPolicy.findOne({
            _id: policy_id,
            teacher_id: teacherId
        });

        if (!policy) {
            return res.status(404).json({ message: 'Policy not found or access denied.' });
        }

        // Update class instance
        await ClassInstance.findByIdAndUpdate(classId, {
            assigned_teacher_policy_id: policy_id
        });

        // Update policy's assigned_classes array
        if (!policy.assigned_classes.includes(classId)) {
            policy.assigned_classes.push(classId);
            await policy.save();
        }

        res.status(200).json({ message: 'Policy assigned successfully.' });
    } catch (error) {
        logger.error('Error assigning policy', error);
        res.status(500).json({ message: 'Server error assigning policy.' });
    }
});

/**
 * Remove policy assignment from a class
 *
 * Removes the teacher policy assignment from a class, reverting to the school's
 * default policy. Updates both the ClassInstance and the TeacherPolicy's
 * assigned_classes array.
 *
 * @route DELETE /api/teacher/classes/:classId/assign-policy
 * @access Protected (Teacher only)
 * @param {string} req.params.classId - Class instance ID
 * @returns {Object} Success message
 *
 * @example
 * DELETE /api/teacher/classes/507f1f77bcf86cd799439011/assign-policy
 *
 * Response:
 * {
 *   "message": "Policy assignment removed. Using school default."
 * }
 */
router.delete('/classes/:classId/assign-policy', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { classId } = req.params;

        // Verify teacher has access to this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (!teacherEnrollment) {
            return res.status(403).json({ message: 'You do not have access to this class.' });
        }

        // Get current policy ID before removing
        const classInstance = await ClassInstance.findById(classId);
        const previousPolicyId = classInstance?.assigned_teacher_policy_id;

        // Remove policy assignment from class instance
        await ClassInstance.findByIdAndUpdate(classId, {
            $unset: { assigned_teacher_policy_id: '' }
        });

        // Remove class from policy's assigned_classes array
        if (previousPolicyId) {
            await TeacherPolicy.findByIdAndUpdate(previousPolicyId, {
                $pull: { assigned_classes: classId }
            });
        }

        res.status(200).json({ message: 'Policy assignment removed. Using school default.' });
    } catch (error) {
        logger.error('Error removing policy assignment', error);
        res.status(500).json({ message: 'Server error removing policy assignment.' });
    }
});

/**
 * Bulk assign policy to multiple classes
 *
 * Assigns a teacher policy to multiple classes at once. Removes the policy from
 * any previously assigned classes that are not in the new list. Verifies teacher
 * ownership of all classes before assignment.
 *
 * @route POST /api/teacher/policies/:policyId/bulk-assign
 * @access Protected (Teacher only)
 * @param {string} req.params.policyId - Policy MongoDB ID
 * @param {string[]} req.body.class_ids - Array of class instance IDs to assign policy to
 * @returns {Object} Success message and updated policy
 *
 * @example
 * POST /api/teacher/policies/507f1f77bcf86cd799439011/bulk-assign
 * Body: {
 *   "class_ids": ["507f1f77bcf86cd799439012", "507f1f77bcf86cd799439013"]
 * }
 *
 * Response:
 * {
 *   "message": "Policy assignments updated successfully.",
 *   "policy": { ... }
 * }
 */
router.post('/policies/:policyId/bulk-assign', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { policyId } = req.params;
        const { class_ids } = req.body;

        if (!Array.isArray(class_ids)) {
            return res.status(400).json({ message: 'class_ids must be an array.' });
        }

        // Verify policy belongs to this teacher
        const policy = await TeacherPolicy.findOne({
            _id: policyId,
            teacher_id: teacherId
        });

        if (!policy) {
            return res.status(404).json({ message: 'Policy not found or access denied.' });
        }

        // Verify teacher has access to all classes
        const teacherClasses = await Enrollment.find({
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).distinct('class_instance_id');

        const teacherClassIds = teacherClasses.map(id => id.toString());
        const unauthorizedClasses = class_ids.filter(id => !teacherClassIds.includes(id));

        if (unauthorizedClasses.length > 0) {
            return res.status(403).json({ message: 'You do not have access to some of the selected classes.' });
        }

        // Remove this policy from all previously assigned classes
        await ClassInstance.updateMany(
            { assigned_teacher_policy_id: policyId },
            { $unset: { assigned_teacher_policy_id: '' } }
        );

        // Assign policy to the new set of classes
        if (class_ids.length > 0) {
            await ClassInstance.updateMany(
                { _id: { $in: class_ids } },
                { assigned_teacher_policy_id: policyId }
            );
        }

        // Update policy's assigned_classes array
        policy.assigned_classes = class_ids;
        await policy.save();

        res.status(200).json({ message: 'Policy assignments updated successfully.', policy });
    } catch (error) {
        logger.error('Error bulk assigning policy', error);
        res.status(500).json({ message: 'Server error updating policy assignments.' });
    }
});

// ==================== NOTIFICATION ROUTES ====================

/**
 * Get teacher notifications
 *
 * Retrieves notifications for the authenticated teacher, with optional filtering
 * by read status. Returns notifications sorted by most recent first.
 *
 * @route GET /api/teacher/notifications
 * @access Protected (Teacher only)
 * @param {string} [req.query.unread_only] - If 'true', only return unread notifications
 * @param {number} [req.query.limit] - Maximum number of notifications to return (default: 50)
 * @returns {Object} Array of notifications with student and class details
 *
 * @example
 * GET /api/teacher/notifications?unread_only=true&limit=20
 */
router.get('/notifications', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { unread_only, limit = 50 } = req.query;

        const query = { teacher_id: teacherId, dismissed_at: { $exists: false } };
        if (unread_only === 'true') {
            query.is_read = false;
        }

        const notifications = await TeacherNotification.find(query)
            .populate('student_id', 'first_name last_name')
            .populate('class_instance_id', 'name')
            .populate('period_id', 'name')
            .sort({ createdAt: -1 })
            .limit(parseInt(limit))
            .lean();

        res.status(200).json({ notifications });
    } catch (error) {
        logger.error('Error fetching notifications', error);
        res.status(500).json({ message: 'Server error fetching notifications.' });
    }
});

/**
 * Get unread notification count
 *
 * Returns the count of unread notifications for badge display.
 *
 * @route GET /api/teacher/notifications/unread-count
 * @access Protected (Teacher only)
 * @returns {Object} Count of unread notifications
 */
router.get('/notifications/unread-count', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;

        const count = await TeacherNotification.countDocuments({
            teacher_id: teacherId,
            is_read: false,
            dismissed_at: { $exists: false }
        });

        res.status(200).json({ unread_count: count });
    } catch (error) {
        logger.error('Error counting notifications', error);
        res.status(500).json({ message: 'Server error counting notifications.' });
    }
});

/**
 * Mark notification as read
 *
 * Marks a specific notification as read. Teacher must own the notification.
 *
 * @route PUT /api/teacher/notifications/:notificationId/read
 * @access Protected (Teacher only)
 * @param {string} req.params.notificationId - Notification MongoDB ID
 * @returns {Object} Success message
 */
router.put('/notifications/:notificationId/read', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { notificationId } = req.params;

        const notification = await TeacherNotification.findOneAndUpdate(
            { _id: notificationId, teacher_id: teacherId },
            { is_read: true, read_at: new Date() },
            { new: true }
        );

        if (!notification) {
            return res.status(404).json({ message: 'Notification not found.' });
        }

        res.status(200).json({ message: 'Notification marked as read.' });
    } catch (error) {
        logger.error('Error marking notification read', error);
        res.status(500).json({ message: 'Server error updating notification.' });
    }
});

/**
 * Mark all notifications as read
 *
 * Marks all unread notifications for the teacher as read.
 *
 * @route PUT /api/teacher/notifications/mark-all-read
 * @access Protected (Teacher only)
 * @returns {Object} Success message with count of updated notifications
 */
router.put('/notifications/mark-all-read', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;

        const result = await TeacherNotification.updateMany(
            { teacher_id: teacherId, is_read: false },
            { is_read: true, read_at: new Date() }
        );

        res.status(200).json({
            message: 'All notifications marked as read.',
            updated_count: result.modifiedCount
        });
    } catch (error) {
        logger.error('Error marking all notifications read', error);
        res.status(500).json({ message: 'Server error updating notifications.' });
    }
});

/**
 * Dismiss a notification
 *
 * Dismisses (soft-deletes) a notification. Dismissed notifications are auto-deleted
 * after 7 days by TTL index.
 *
 * @route DELETE /api/teacher/notifications/:notificationId
 * @access Protected (Teacher only)
 * @param {string} req.params.notificationId - Notification MongoDB ID
 * @returns {Object} Success message
 */
router.delete('/notifications/:notificationId', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { notificationId } = req.params;

        const notification = await TeacherNotification.findOneAndUpdate(
            { _id: notificationId, teacher_id: teacherId },
            { dismissed_at: new Date() },
            { new: true }
        );

        if (!notification) {
            return res.status(404).json({ message: 'Notification not found.' });
        }

        res.status(200).json({ message: 'Notification dismissed.' });
    } catch (error) {
        logger.error('Error dismissing notification', error);
        res.status(500).json({ message: 'Server error dismissing notification.' });
    }
});

// ==================== STUDENT MANAGEMENT ROUTES ====================

/**
 * Get individual student's onboarding code
 *
 * Retrieves the current onboarding code for a specific student. Teacher must
 * have the student enrolled in one of their classes.
 *
 * @route GET /api/teacher/students/:studentId/onboarding-code
 * @access Protected (Teacher only)
 * @param {string} req.params.studentId - Student MongoDB ID
 * @returns {Object} Student onboarding code and status
 */
router.get('/students/:studentId/onboarding-code', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { studentId } = req.params;

        // Verify teacher has this student in one of their classes
        const teacherClassIds = await Enrollment.find({
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).distinct('class_instance_id');

        const studentEnrollment = await Enrollment.findOne({
            person_id: studentId,
            class_instance_id: { $in: teacherClassIds },
            role: 'student',
            state: 'active'
        });

        if (!studentEnrollment) {
            return res.status(403).json({ message: 'Student not found in your classes.' });
        }

        // Get student with onboarding code
        const student = await User.findById(studentId)
            .select('first_name middle_name last_name student_details school_id')
            .lean();

        if (!student) {
            return res.status(404).json({ message: 'Student not found.' });
        }

        // Get school info for QR code generation (use teacher's school as fallback)
        const teacher = await User.findById(teacherId).select('school_id').lean();
        const schoolMongoId = student.school_id || teacher?.school_id;
        const school = schoolMongoId ? await School.findById(schoolMongoId).select('school_id school_name').lean() : null;

        // Get device enrollment status with device details
        const deviceEnrollment = await DeviceEnrollment.findOne({
            user_id: studentId,
            enrollment_status: 'active'
        }).populate({
            path: 'device_id',
            select: 'platform device_model has_cellular_plan'
        }).select('device_id current_compliance_status').lean();

        // Generate complete QR URL (single source of truth)
        // Uses school.school_id (public identifier) NOT MongoDB _id
        const onboardingCode = student.student_details?.onboarding_code;
        let qr_code_url = null;
        if (onboardingCode && school?.school_id && school?.school_name) {
            const qrPayload = {
                version: 1,
                type: 'student_onboard',
                school_id: school.school_id,
                school_name: school.school_name,
                student: {
                    first_name: student.first_name,
                    middle_name: student.middle_name || null,
                    last_name: student.last_name,
                    grade_level: student.student_details?.grade_level || null,
                    onboarding_code: onboardingCode,
                },
            };
            const encodedData = Buffer.from(JSON.stringify(qrPayload)).toString('base64');
            qr_code_url = `https://www.pawseapp.com/onboard?data=${encodedData}`;
        }

        // Derive granular enrollment status:
        //   'pending'     - No enrollment record (student hasn't scanned QR yet)
        //   'in_progress' - Enrollment exists but setup not complete (compliance still Unknown)
        //   'enrolled'    - Setup complete, device actively managed
        let enrollmentStatus = 'pending';
        if (deviceEnrollment) {
            const complianceStatus = deviceEnrollment.current_compliance_status?.status;
            enrollmentStatus = (!complianceStatus || complianceStatus === 'Unknown') ? 'in_progress' : 'enrolled';
        }

        res.status(200).json({
            student_id: studentId,
            student_name: `${student.first_name} ${student.last_name}`,
            onboarding_code: onboardingCode || null,
            qr_code_url,
            device_enrolled: enrollmentStatus === 'enrolled',
            enrollment_status: enrollmentStatus,
            device_platform: deviceEnrollment?.device_id?.platform || null,
            device_model: deviceEnrollment?.device_id?.device_model || null,
            has_cellular_plan: deviceEnrollment?.device_id?.has_cellular_plan ?? true
        });
    } catch (error) {
        logger.error('Error fetching onboarding code', error);
        res.status(500).json({ message: 'Server error fetching onboarding code.' });
    }
});

/**
 * Reset student onboarding
 *
 * Resets a student's device enrollment and generates a new onboarding code.
 * This allows a student to re-enroll their device (e.g., new phone, troubleshooting).
 * Teacher must have the student enrolled in one of their classes.
 *
 * @route POST /api/teacher/students/:studentId/reset-onboarding
 * @access Protected (Teacher only)
 * @param {string} req.params.studentId - Student MongoDB ID
 * @returns {Object} New onboarding code and reset confirmation
 */
router.post('/students/:studentId/reset-onboarding', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { studentId } = req.params;

        // Verify teacher has this student in one of their classes
        const teacherClassIds = await Enrollment.find({
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).distinct('class_instance_id');

        const studentEnrollment = await Enrollment.findOne({
            person_id: studentId,
            class_instance_id: { $in: teacherClassIds },
            role: 'student',
            state: 'active'
        });

        if (!studentEnrollment) {
            return res.status(403).json({ message: 'Student not found in your classes.' });
        }

        // Get student (not lean - need Mongoose document for regenerateStudentCode)
        const student = await User.findById(studentId);
        if (!student) {
            return res.status(404).json({ message: 'Student not found.' });
        }

        // Get device IDs from active enrollments before deleting
        const activeEnrollments = await DeviceEnrollment.find({
            user_id: studentId
        }).select('device_id').lean();

        const deviceIds = activeEnrollments.map(e => e.device_id);

        // Hard delete device enrollments and devices
        await DeviceEnrollment.deleteMany({ user_id: studentId });

        // Log the old phone out: without this its refresh token kept a working
        // student session for up to 90 days after the reset.
        await revokeSessionsForUsers([student._id], 'teacher reset onboarding');

        if (deviceIds.length > 0) {
            await Device.deleteMany({ _id: { $in: deviceIds } });
        }

        // Generate new onboarding code (pass full student document, teacher ID, and reason)
        const newCode = await regenerateStudentCode(
            student,
            teacherId.toString(),
            'Teacher-initiated reset from dashboard'
        );

        logger.info(`Teacher ${teacherId} reset onboarding for student ${studentId}`);

        res.status(200).json({
            message: 'Student onboarding reset successfully.',
            student_id: studentId,
            student_name: `${student.first_name} ${student.last_name}`,
            new_onboarding_code: newCode,
            devices_removed: deviceIds.length
        });
    } catch (error) {
        logger.error('Error resetting onboarding', error);
        res.status(500).json({ message: 'Server error resetting onboarding.' });
    }
});

/**
 * Toggle device exemption for a student
 *
 * Marks a student as exempt from Pawse device requirements (for students without smartphones).
 * Exempt students won't be pinged for heartbeats and won't show as non-compliant.
 * Teacher must have the student enrolled in one of their classes.
 *
 * @route POST /api/teacher/students/:studentId/device-exemption
 * @access Protected (Teacher only)
 * @param {string} req.params.studentId - Student MongoDB ID
 * @param {boolean} req.body.exempt - Whether to exempt (true) or un-exempt (false)
 * @param {string} [req.body.reason] - Optional reason for exemption (e.g., "No smartphone")
 * @returns {Object} Updated exemption status
 *
 * @example
 * POST /api/teacher/students/507f1f77bcf86cd799439013/device-exemption
 * Body: { "exempt": true, "reason": "No smartphone" }
 *
 * Response:
 * {
 *   "message": "Student device exemption updated.",
 *   "student_id": "507f1f77bcf86cd799439013",
 *   "student_name": "John Doe",
 *   "device_exempt": true,
 *   "device_exempt_reason": "No smartphone",
 *   "device_exempt_by": "507f1f77bcf86cd799439014",
 *   "device_exempt_at": "2025-01-15T10:30:00.000Z"
 * }
 */
router.post('/students/:studentId/device-exemption', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { studentId } = req.params;
        const { exempt, reason } = req.body;

        if (typeof exempt !== 'boolean') {
            return res.status(400).json({ message: 'exempt field (boolean) is required.' });
        }

        // Verify teacher has this student in one of their classes
        const teacherClassIds = await Enrollment.find({
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).distinct('class_instance_id');

        const studentEnrollment = await Enrollment.findOne({
            person_id: studentId,
            class_instance_id: { $in: teacherClassIds },
            role: 'student',
            state: 'active'
        });

        if (!studentEnrollment) {
            return res.status(403).json({ message: 'Student not found in your classes.' });
        }

        // Update student's device exemption status
        const updateFields = {
            device_exempt: exempt
        };

        if (exempt) {
            updateFields.device_exempt_reason = reason || 'No smartphone';
            updateFields.device_exempt_by = teacherId;
            updateFields.device_exempt_at = new Date();
        } else {
            // Clear exemption fields when un-exempting
            updateFields.device_exempt_reason = null;
            updateFields.device_exempt_by = null;
            updateFields.device_exempt_at = null;
        }

        const student = await User.findByIdAndUpdate(
            studentId,
            updateFields,
            { new: true }
        ).select('first_name last_name device_exempt device_exempt_reason device_exempt_by device_exempt_at');

        if (!student) {
            return res.status(404).json({ message: 'Student not found.' });
        }

        logger.info(`Teacher ${teacherId} ${exempt ? 'exempted' : 'un-exempted'} student ${studentId} from device requirements`);

        res.status(200).json({
            message: 'Student device exemption updated.',
            student_id: studentId,
            student_name: `${student.first_name} ${student.last_name}`,
            device_exempt: student.device_exempt,
            device_exempt_reason: student.device_exempt_reason,
            device_exempt_by: student.device_exempt_by,
            device_exempt_at: student.device_exempt_at
        });
    } catch (error) {
        logger.error('Error updating device exemption', error);
        res.status(500).json({ message: 'Server error updating device exemption.' });
    }
});

module.exports = router;

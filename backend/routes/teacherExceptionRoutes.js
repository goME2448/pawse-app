/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file teacherExceptionRoutes.js
 * @description Teacher exception management - temporary policy overrides for students and classes
 * @route /api/teacher/exceptions
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const isTeacher = require('../middleware/roleMiddleware').isTeacher;
const User = require('../models/User');
const School = require('../models/School');
const ClassInstance = require('../models/ClassInstance');
const Enrollment = require('../models/Enrollment');
const TeacherException = require('../models/TeacherException');
const Period = require('../models/Period');
const pushNotificationService = require('../services/pushNotificationService');
const AuditLog = require('../models/AuditLog');
const TeacherNotification = require('../models/TeacherNotification');
const { formatInTimeZone, toZonedTime, fromZonedTime } = require('date-fns-tz');
const Day = require('../models/Day');
const logger = require('../utils/logger')('TeacherException');

/**
 * Music streaming apps that can be grouped under "Music Apps" label
 * Must match the POLICY_APP_KEYS_MUSIC in portal/src/config/policyItems.js
 */
/**
 * The latest expiry a teacher may give an exception: the school's maximum
 * exception length (`teacher_max_exception_duration_minutes`, default 60) from
 * now. Both create routes used to accept any `expiry_time_iso`, so a teacher
 * could unrestrict a student in every class for a year.
 *
 * @function latestAllowedExpiry
 * @param {Object} school - School document (needs teacher_max_exception_duration_minutes)
 * @param {Date} now - Current time
 * @returns {Date} The cap
 */
function latestAllowedExpiry(school, now) {
    const minutes = Number(school.teacher_max_exception_duration_minutes);
    const allowed = Number.isFinite(minutes) && minutes > 0 ? minutes : 60;
    return new Date(now.getTime() + allowed * 60 * 1000);
}

const MUSIC_APPS = [
    'Spotify',
    'Apple Music',
    'SoundCloud',
    'Tidal',
    'Youtube Music',
    'Amazon Music',
    'Pandora',
    'iHeartRadio',
    'SiriusXM',
];

/**
 * Format allowed items for display in notifications and Live Activity
 * Consolidates music apps into "Music Apps" when all are present
 *
 * @param {string[]} categoryKeys - Array of allowed category keys
 * @param {string[]} appKeys - Array of allowed app keys
 * @returns {string} Formatted description (e.g., "Music Apps", "Social, Games", "Music Apps, Messages")
 */
function formatAllowedItems(categoryKeys = [], appKeys = []) {
    // Check if all music apps are included
    const hasAllMusicApps = MUSIC_APPS.every(app => appKeys.includes(app));
    const nonMusicApps = appKeys.filter(app => !MUSIC_APPS.includes(app));

    // Build display items: categories + "Music Apps" (if all music) + non-music apps
    const items = [...categoryKeys];
    if (hasAllMusicApps) items.push('Music Apps');
    items.push(...nonMusicApps);

    if (items.length === 0) return 'specific apps';
    if (items.length <= 3) return items.join(', ');
    return items.slice(0, 3).join(', ') + ` +${items.length - 3} more`;
}

/**
 * Get the end time of the currently active period in school's timezone
 *
 * This helper resolves the current period by:
 * 1. Finding today's Day record to get scheduled periods
 * 2. Finding which period is currently active based on time
 * 3. Returning the period's end time as a Date object
 *
 * Used to automatically cap exception durations to period boundaries
 *
 * @param {ObjectId} schoolId - School's MongoDB _id
 * @param {String} schoolTimeZone - School's timezone (e.g., 'America/New_York')
 * @returns {Promise<Date|null>} Period end time as Date, or null if no active period
 */
async function getPeriodEndTime(schoolId, schoolTimeZone) {
    try {
        const now = new Date();
        const todayInSchoolTz = formatInTimeZone(now, schoolTimeZone, 'yyyy-MM-dd');
        const currentTimeHHMM = formatInTimeZone(now, schoolTimeZone, 'HH:mm');

        // Find today's Day record for this school
        const today = await Day.findByDate(schoolId, new Date());
        if (!today || !today.is_school_day) return null;

        // Find which period from today's schedule is currently active
        const currentPeriod = await Period.findOne({
            _id: { $in: today.period_ids },
            start_time: { $lte: currentTimeHHMM },
            end_time: { $gt: currentTimeHHMM },
            is_active: true
        }).lean();

        if (!currentPeriod) return null; // Between periods

        // Convert local time string to UTC Date
        // period.end_time is in HH:mm format (e.g., "14:30") representing school local time
        // fromZonedTime interprets the string as being in the school's timezone and returns UTC
        const endTimeLocalString = `${todayInSchoolTz}T${currentPeriod.end_time}:00`;
        return fromZonedTime(endTimeLocalString, schoolTimeZone);
    } catch (error) {
        logger.error('Error in getPeriodEndTime helper', error);
        return null;
    }
}

/**
 * POST /api/teacher/exceptions
 *
 * Create temporary policy exception for individual student
 * Allows teacher to temporarily override restrictions during class time
 *
 * Exception Types:
 * - 'allow_all': Unrestrict all apps for duration (emergencies, bathroom breaks)
 * - 'allow_specific': Allow specific apps/categories (research, specific tools)
 *
 * Duration Behavior:
 * - Automatically caps to end of current period (prevents lingering exceptions)
 * - Minimum duration: 15 minutes
 * - Can specify explicit expiry time OR duration in minutes
 *
 * Security:
 * - Verifies teacher and student are in same school
 * - Verifies current period is active and scheduled for today
 * - Creates audit log entry
 * - Sends push notification to student device
 *
 * @auth Teacher JWT required
 * @body {String} student_id - Student's MongoDB _id (NOT user_id UUID)
 * @body {Number} duration_minutes - Exception duration in minutes (min 15) OR expiry_time_iso required
 * @body {String} expiry_time_iso - ISO timestamp when exception expires OR duration_minutes required
 * @body {String} exception_type - 'allow_all' or 'allow_specific'
 * @body {Object} rules - Required if exception_type is 'allow_specific'
 * @body {String[]} rules.category_keys - Array of category tokens to allow (e.g., ['social_networking'])
 * @body {String[]} rules.app_keys - Array of app bundle IDs to allow (e.g., ['com.google.chrome'])
 * @body {String} reason - Human-readable reason for exception (optional)
 * @returns {Object} Created exception or updated roster with exception applied
 *
 * Response structure:
 * {
 *   _id: 'roster-id',
 *   periodDefinitionId: { name, periodName, startTime, endTime, periodType },
 *   studentIds: [{ _id, userId, firstName, lastName, gradeLevel, studentIdSchool, activeException }],
 *   classWideException: null,
 *   isCurrent: true,
 *   isNext: false
 * }
 */
router.post('/',
    authMiddleware,
    isTeacher,
    async (req, res) => {
        try {
            const teacherAppUserId = req.user.userId;
            const {
                student_id: singleStudentId,
                student_ids: studentIdsArray,
                duration_minutes: durationMinutes,
                expiry_time_iso: expiryTimeISO,
                exception_type: exceptionType,
                rules: snakeCaseRules,
                reason
            } = req.body;

            // Support both single student_id and array of student_ids
            const studentMongoIds = studentIdsArray || (singleStudentId ? [singleStudentId] : []);

            // Validate required fields
            if (studentMongoIds.length === 0 || !exceptionType || (!durationMinutes && !expiryTimeISO)) {
                return res.status(400).json({ message: 'Missing required fields: student_id or student_ids, exception_type, and either duration_minutes or expiry_time_iso.' });
            }
            if (!['allow_specific', 'allow_all'].includes(exceptionType)) {
                return res.status(400).json({ message: `Invalid exception_type. Must be 'allow_specific' or 'allow_all'. Received: ${exceptionType}` });
            }
            if (exceptionType === 'allow_specific' && !snakeCaseRules) {
                return res.status(400).json({ message: 'The "rules" object is required for "allow_specific" exceptions.' });
            }

            // Convert snake_case rules to camelCase for MongoDB storage
            let camelCaseRules = null;
            if (snakeCaseRules) {
                camelCaseRules = {
                    categoryKeys: snakeCaseRules.categoryKeys || snakeCaseRules.category_keys || [],
                    appKeys: snakeCaseRules.appKeys || snakeCaseRules.app_keys || []
                };
            }

            // Fetch teacher record
            const teacher = await User.findOne({ user_id: teacherAppUserId, user_type: 'teacher' }).select('_id school_id first_name last_name');
            if (!teacher) return res.status(404).json({ message: 'Teacher initiating exception not found.' });

            const school = await School.findById(teacher.school_id).lean();
            if (!school) return res.status(404).json({ message: 'School not found.' });

            // --- Teacher permission enforcement ---
            // 1. Check if "allow all" exceptions are permitted
            if (school.teacher_allow_full_access_exceptions === false && exceptionType === 'allow_all') {
                return res.status(403).json({ message: 'Full access exceptions have been disabled by your school administrator.' });
            }

            // 2. When full access is disabled, validate specific selections against allowlist
            if (school.teacher_allow_full_access_exceptions === false && exceptionType === 'allow_specific') {
                const allowedApps = school.teacher_exception_allowed_apps || [];
                const allowedCategories = school.teacher_exception_allowed_categories || [];
                const allowMusicApps = school.teacher_exception_allow_music_apps === true;

                const requestedCategories = camelCaseRules?.categoryKeys || [];
                const invalidCategories = requestedCategories.filter(c => !allowedCategories.includes(c));
                if (invalidCategories.length > 0) {
                    return res.status(403).json({
                        message: `Your administrator has not allowed exceptions for these categories: ${invalidCategories.join(', ')}`
                    });
                }

                const requestedApps = camelCaseRules?.appKeys || [];
                const requestedMusicApps = requestedApps.filter(a => MUSIC_APPS.includes(a));
                const requestedUtilityApps = requestedApps.filter(a => !MUSIC_APPS.includes(a));

                if (requestedMusicApps.length > 0 && !allowMusicApps) {
                    return res.status(403).json({
                        message: 'Your administrator has not allowed exceptions for music apps.'
                    });
                }

                const invalidApps = requestedUtilityApps.filter(a => !allowedApps.includes(a));
                if (invalidApps.length > 0) {
                    return res.status(403).json({
                        message: `Your administrator has not allowed exceptions for these apps: ${invalidApps.join(', ')}`
                    });
                }
            }

            const schoolObjectId = teacher.school_id;
            const teacherName = `${teacher.first_name} ${teacher.last_name}`;

            const now = new Date();
            const todayInSchoolTz = formatInTimeZone(now, school.timezone, 'yyyy-MM-dd');
            const currentTimeHHMM = formatInTimeZone(now, school.timezone, 'HH:mm');

            // Find today's Day record to get scheduled periods
            const today = await Day.findByDate(school._id, now);
            if (!today || !today.is_school_day) {
                return res.status(404).json({ message: "Could not determine the current active schedule." });
            }

            // Find which period from today's schedule is currently active
            const currentPeriod = await Period.findOne({
                _id: { $in: today.period_ids },
                start_time: { $lte: currentTimeHHMM },
                end_time: { $gt: currentTimeHHMM },
                is_active: true
            }).lean();

            if (!currentPeriod) {
                return res.status(404).json({ message: "Could not find an active period." });
            }

            const periodObjectId = currentPeriod._id;

            // Calculate expiry time
            let expiry_time;

            if (expiryTimeISO) {
                expiry_time = new Date(expiryTimeISO);
                if (isNaN(expiry_time.getTime()) || expiry_time <= now) {
                    return res.status(400).json({ message: 'Invalid or past expiry_time_iso provided.' });
                }
            } else if (durationMinutes === 'rest_of_period') {
                // Special case: rest of period
                const periodEndTime = await getPeriodEndTime(school._id, school.timezone);
                expiry_time = periodEndTime || new Date(now.getTime() + 60 * 60 * 1000);
            } else if (durationMinutes) {
                const mins = parseInt(durationMinutes);
                if (isNaN(mins) || mins <= 0) {
                    return res.status(400).json({ message: 'Invalid duration_minutes provided.' });
                }
                const requestedExpiryTime = new Date(now.getTime() + (mins * 60 * 1000));
                const periodEndTime = await getPeriodEndTime(school._id, school.timezone);
                expiry_time = periodEndTime ? new Date(Math.min(requestedExpiryTime.getTime(), periodEndTime.getTime())) : requestedExpiryTime;
            } else {
                return res.status(400).json({ message: 'Either duration_minutes or expiry_time_iso must be provided.' });
            }
            expiry_time = new Date(Math.min(expiry_time.getTime(), latestAllowedExpiry(school, now).getTime()));

            // Fetch all students and verify they're in the same school
            const students = await User.find({
                _id: { $in: studentMongoIds },
                school_id: schoolObjectId
            }).select('_id').lean();

            if (students.length === 0) {
                return res.status(404).json({ message: 'No valid students found in the same school.' });
            }

            const createdExceptions = [];
            const isClassWide = students.length > 1;

            // Create exceptions for each student
            for (const student of students) {
                const newException = new TeacherException({
                    school_id: schoolObjectId,
                    teacher_id: teacher._id,
                    student_id: student._id,
                    period_id: periodObjectId,
                    start_time: now,
                    expiry_time: expiry_time,
                    exception_type: exceptionType,
                    rules: exceptionType === 'allow_specific' ? camelCaseRules : undefined,
                    reason: reason
                });

                await newException.save();
                createdExceptions.push(newException);

                // Resolve any open compliance notifications for this student
                // since teacher has granted an exception
                await TeacherNotification.resolveComplianceNotifications({
                    studentId: student._id,
                    schoolId: schoolObjectId,
                    resolvedBy: 'teacher'
                });

                // Create audit log entry
                await new AuditLog({
                    performing_user_id: teacher._id,
                    target_user_id: student._id,
                    school_id: schoolObjectId,
                    action_type: isClassWide ? 'GRANT_CLASS_WIDE_EXCEPTION' : 'GRANT_INDIVIDUAL_EXCEPTION',
                    details: {
                        exception_id: newException._id,
                        exception_type: exceptionType,
                        reason: reason,
                        expiry_time: expiry_time,
                        class_wide: isClassWide,
                        total_students: students.length
                    }
                }).save();

                // Send push notifications to student
                await pushNotificationService.sendSyncNotification(student._id);

                // Build dynamic notification content
                const remainingMinutes = Math.round((expiry_time.getTime() - now.getTime()) / 60000);
                const durationText = remainingMinutes >= 60
                    ? `${Math.floor(remainingMinutes / 60)}h ${remainingMinutes % 60}m`
                    : `${remainingMinutes} min`;

                let visibleTitle, visibleBody, exceptionDescription;

                if (exceptionType === 'allow_all') {
                    visibleTitle = '🔓 Full Access Granted';
                    visibleBody = `${teacherName} lifted all restrictions for ${durationText}.`;
                    exceptionDescription = 'Full access granted';
                } else if (exceptionType === 'allow_specific' && camelCaseRules) {
                    // Use formatAllowedItems to show actual app/category names
                    const allowedText = formatAllowedItems(camelCaseRules.categoryKeys || [], camelCaseRules.appKeys || []);
                    visibleTitle = '🔓 Apps Unlocked';
                    visibleBody = `${teacherName} allowed ${allowedText} for ${durationText}.`;
                    exceptionDescription = `${allowedText} allowed`;
                } else {
                    visibleTitle = '🔓 Exception Granted';
                    visibleBody = `${teacherName} granted an exception for ${durationText}.`;
                    exceptionDescription = 'Exception active';
                }

                await pushNotificationService.sendVisibleNotification(student._id, visibleTitle, visibleBody, { timeSensitive: true });

                await pushNotificationService.sendExceptionNotification(student._id, {
                    periodName: currentPeriod.name,
                    periodNumber: currentPeriod.period_number ? `${currentPeriod.period_number}` : null,
                    teacherName: teacherName,
                    startTime: fromZonedTime(`${todayInSchoolTz}T${currentPeriod.start_time}:00`, school.timezone),
                    expiryTime: expiry_time,
                    exceptionType: exceptionType,
                    reason: exceptionDescription
                });
            }

            logger.info(`Exception(s) created by ${teacherAppUserId}: ${createdExceptions.length} students, type: ${exceptionType}`);

            res.status(201).json({
                message: `Exception created for ${createdExceptions.length} student(s)`,
                count: createdExceptions.length,
                exceptions: createdExceptions
            });

        } catch (error) {
            logger.error('Error creating teacher exception', error);
            if (error.name === 'CastError') {
                return res.status(400).json({ message: 'Invalid student ID format.' });
            }
            res.status(500).json({ message: 'Server error creating teacher exception.' });
        }
    });

/**
 * POST /api/teacher/exceptions/class-wide
 *
 * Create exception for entire class (all students)
 * Applies same exception to every student enrolled in the ClassInstance
 *
 * Common use cases:
 * - Allowing internet access for research project
 * - Unrestricting for standardized testing
 * - Temporarily allowing specific educational apps
 *
 * Behavior:
 * - Stores exception on ClassInstance.class_wide_exception field (not individual TeacherException records)
 * - Automatically expires based on duration or explicit expiry time
 * - Capped to current period end time to prevent lingering exceptions
 * - Sends push notifications to ALL students in batch
 * - Creates single audit log entry with student count
 *
 * @auth Teacher JWT required
 * @body {String} class_instance_id - ClassInstance MongoDB _id
 * @body {Number} duration_minutes - Exception duration in minutes OR expiry_time_iso required
 * @body {String} expiry_time_iso - ISO timestamp when exception expires OR duration_minutes required
 * @body {String} exception_type - 'allow_all' or 'allow_specific'
 * @body {Object} rules - Required if exception_type is 'allow_specific'
 * @body {String[]} rules.category_keys - Array of category tokens to allow
 * @body {String[]} rules.app_keys - Array of app bundle IDs to allow
 * @body {String} reason - Human-readable reason for exception (optional, defaults to 'Class-wide exception')
 * @returns {Object} { message: 'Successfully applied exception to N students.' }
 */
router.post('/class-wide', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const {
            class_instance_id: classInstanceId,
            duration_minutes: durationMinutes,
            expiry_time_iso: expiryTimeISO,
            exception_type: exceptionType,
            rules: snakeCaseRules,
            reason
        } = req.body;

        if (!classInstanceId || !exceptionType || (!durationMinutes && !expiryTimeISO)) {
            return res.status(400).json({ message: 'Missing required fields: class_instance_id, exception_type, and a duration or expiry time.' });
        }

        // Convert snake_case rules to camelCase for MongoDB storage
        let camelCaseRules = null;
        if (snakeCaseRules) {
            camelCaseRules = {
                categoryKeys: snakeCaseRules.categoryKeys || snakeCaseRules.category_keys || [],
                appKeys: snakeCaseRules.appKeys || snakeCaseRules.app_keys || []
            };
        }

        // Look up the class instance
        const classInstance = await ClassInstance.findById(classInstanceId).lean();
        if (!classInstance) {
            return res.status(404).json({ message: 'Class not found.' });
        }

        // Security check: Verify teacher teaches this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classInstanceId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (!teacherEnrollment) {
            return res.status(403).json({ message: 'You do not have permission to modify this class.' });
        }

        // Get all student enrollments for this class
        const studentEnrollments = await Enrollment.find({
            class_instance_id: classInstanceId,
            role: 'student',
            state: 'active'
        }).select('person_id').lean();

        const studentIds = studentEnrollments.map(e => e.person_id);

        if (studentIds.length === 0) {
            return res.status(400).json({ message: 'This class has no students to apply an exception to.' });
        }

        // Get school for timezone calculation and permission checks
        const school = await School.findById(classInstance.school_id)
            .select('timezone teacher_allow_full_access_exceptions teacher_exception_allowed_apps teacher_exception_allowed_categories teacher_exception_allow_music_apps teacher_max_exception_duration_minutes')
            .lean();

        // --- Teacher permission enforcement ---
        if (school.teacher_allow_full_access_exceptions === false && exceptionType === 'allow_all') {
            return res.status(403).json({ message: 'Full access exceptions have been disabled by your school administrator.' });
        }

        // Validate specific selections against allowlist
        if (school.teacher_allow_full_access_exceptions === false && exceptionType === 'allow_specific') {
            const allowedApps = school.teacher_exception_allowed_apps || [];
            const allowedCategories = school.teacher_exception_allowed_categories || [];
            const allowMusicApps = school.teacher_exception_allow_music_apps === true;

            const requestedCategories = camelCaseRules?.categoryKeys || [];
            const invalidCategories = requestedCategories.filter(c => !allowedCategories.includes(c));
            if (invalidCategories.length > 0) {
                return res.status(403).json({
                    message: `Your administrator has not allowed exceptions for these categories: ${invalidCategories.join(', ')}`
                });
            }

            const requestedApps = camelCaseRules?.appKeys || [];
            const requestedMusicApps = requestedApps.filter(a => MUSIC_APPS.includes(a));
            const requestedUtilityApps = requestedApps.filter(a => !MUSIC_APPS.includes(a));

            if (requestedMusicApps.length > 0 && !allowMusicApps) {
                return res.status(403).json({
                    message: 'Your administrator has not allowed exceptions for music apps.'
                });
            }

            const invalidApps = requestedUtilityApps.filter(a => !allowedApps.includes(a));
            if (invalidApps.length > 0) {
                return res.status(403).json({
                    message: `Your administrator has not allowed exceptions for these apps: ${invalidApps.join(', ')}`
                });
            }
        }

        // Get teacher info for notifications
        const teacher = await User.findById(teacherId).select('first_name last_name').lean();
        const teacherName = teacher ? `${teacher.first_name} ${teacher.last_name}` : 'Your teacher';

        // Get current period info for Live Activity updates
        const now = new Date();
        const todayInSchoolTz = formatInTimeZone(now, school.timezone, 'yyyy-MM-dd');
        const currentTimeHHMM = formatInTimeZone(now, school.timezone, 'HH:mm');

        // Find today's Day record
        const today = await Day.findByDate(classInstance.school_id, now);
        let currentPeriod = null;
        if (today && today.is_school_day) {
            currentPeriod = await Period.findOne({
                _id: { $in: today.period_ids },
                start_time: { $lte: currentTimeHHMM },
                end_time: { $gt: currentTimeHHMM },
                is_active: true
            }).lean();
        }

        // Calculate expiry time
        let expiry_time;
        if (expiryTimeISO) {
            expiry_time = new Date(expiryTimeISO);
            if (isNaN(expiry_time.getTime()) || expiry_time <= now) {
                return res.status(400).json({ message: 'Invalid or past expiry_time_iso provided.' });
            }
        } else if (durationMinutes === 'rest_of_period') {
            // Special case: rest of period
            const periodEndTime = await getPeriodEndTime(school._id, school.timezone);
            expiry_time = periodEndTime || new Date(now.getTime() + 60 * 60 * 1000);
        } else {
            const durationMs = parseInt(durationMinutes) * 60 * 1000;
            if (isNaN(durationMs) || durationMs <= 0) {
                return res.status(400).json({ message: 'Invalid duration_minutes provided.' });
            }
            const requestedExpiryTime = new Date(now.getTime() + (parseInt(durationMinutes) * 60 * 1000));
            const periodEndTime = await getPeriodEndTime(school._id, school.timezone);

            // Cap to period end time to prevent lingering exceptions
            expiry_time = periodEndTime ? new Date(Math.min(requestedExpiryTime.getTime(), periodEndTime.getTime())) : requestedExpiryTime;
        }
        expiry_time = new Date(Math.min(expiry_time.getTime(), latestAllowedExpiry(school, now).getTime()));

        // Build exception payload to store on ClassInstance
        const exceptionPayload = {
            reason: reason || 'Class-wide exception',
            expiry_time: expiry_time,
            exception_type: exceptionType,
            rules: exceptionType === 'allow_specific' ? camelCaseRules : undefined,
            auto_delete_at: new Date(expiry_time.getTime() + 24 * 60 * 60 * 1000) // Cleanup marker
        };

        // Update ClassInstance with class-wide exception (atomic operation)
        await ClassInstance.findByIdAndUpdate(classInstanceId, {
            $set: { class_wide_exception: exceptionPayload }
        });

        // Create audit log entry
        await new AuditLog({
            performing_user_id: teacherId,
            school_id: classInstance.school_id,
            action_type: 'GRANT_CLASS_WIDE_EXCEPTION',
            details: {
                class_instance_id: classInstance._id,
                class_name: classInstance.name,
                exception_type: exceptionType,
                reason: reason,
                expiry_time: expiry_time,
                students_affected_count: studentIds.length
            }
        }).save();

        logger.info(`Applied class-wide exception to class ${classInstanceId} affecting ${studentIds.length} students`);

        // Send silent sync notification to all students in the class in a single batch
        await pushNotificationService.sendSyncNotification(studentIds);

        // Build dynamic notification content (reuse 'now' from line 502)
        const remainingMinutes = Math.round((expiry_time.getTime() - now.getTime()) / 60000);
        const durationText = remainingMinutes >= 60
            ? `${Math.floor(remainingMinutes / 60)}h ${remainingMinutes % 60}m`
            : `${remainingMinutes} min`;

        let visibleTitle, visibleBody, exceptionDescription;

        if (exceptionType === 'allow_all') {
            visibleTitle = '🔓 Full Access Granted';
            visibleBody = `${teacherName} lifted all restrictions (${durationText}).`;
            exceptionDescription = `Full access • ${durationText} remaining`;
        } else if (exceptionType === 'allow_specific' && camelCaseRules) {
            // Use helper to format allowed items (consolidates music apps)
            const allowedText = formatAllowedItems(camelCaseRules.categoryKeys, camelCaseRules.appKeys);
            visibleTitle = '🔓 Apps Unlocked';
            visibleBody = `${teacherName} allowed ${allowedText} for ${durationText}.`;
            exceptionDescription = `${allowedText} allowed • ${durationText} remaining`;
        } else {
            visibleTitle = '🔓 Exception Granted';
            visibleBody = `${teacherName} granted an exception (${durationText}).`;
            exceptionDescription = reason ? `${reason} • ${durationText} remaining` : `Exception active • ${durationText} remaining`;
        }

        await pushNotificationService.sendVisibleNotification(studentIds, visibleTitle, visibleBody, { timeSensitive: true });

        // Send Live Activity updates to each student (updates lock screen widget)
        if (currentPeriod) {
            const periodStartTime = fromZonedTime(`${todayInSchoolTz}T${currentPeriod.start_time}:00`, school.timezone);

            // Send Live Activity updates in parallel for better performance
            const liveActivityPromises = studentIds.map(studentId =>
                pushNotificationService.sendExceptionNotification(studentId, {
                    periodName: currentPeriod.name,
                    periodNumber: currentPeriod.period_number ? `${currentPeriod.period_number}` : null,
                    teacherName: teacherName,
                    startTime: periodStartTime,
                    expiryTime: expiry_time,
                    exceptionType: exceptionType,
                    reason: exceptionDescription
                })
            );
            await Promise.all(liveActivityPromises);
            logger.info(`Sent Live Activity updates to ${studentIds.length} students for class-wide exception`);
        }

        res.status(201).json({ message: `Successfully applied exception to ${studentIds.length} students.` });

    } catch (error) {
        logger.error('Error creating class-wide exception', error);
        if (error.name === 'ValidationError') {
            return res.status(400).json({ message: 'Invalid exception data. Please check the required fields.' });
        }
        res.status(500).json({ message: 'Server error creating class-wide exception.' });
    }
});

/**
 * @route   DELETE /api/teacher/exceptions/:exceptionId
 * @desc    Cancel an individual student exception (sets expiry to now)
 * @access  Private (teacher only)
 * @returns {200} Exception cancelled
 * @returns {404} If exception not found or already expired
 * @returns {403} If teacher doesn't belong to the exception's school
 */
router.delete('/:exceptionId', authMiddleware, isTeacher, async (req, res) => {
    try {
        const now = new Date();
        const exception = await TeacherException.findOne({
            _id: req.params.exceptionId,
            expiry_time: { $gt: now }
        });

        if (!exception) {
            return res.status(404).json({ message: 'Exception not found or already expired.' });
        }

        if (exception.school_id.toString() !== req.user.schoolMongoId) {
            return res.status(403).json({ message: 'Not authorized to cancel this exception.' });
        }

        exception.expiry_time = now;
        await exception.save();

        // Force the student's device to re-sync policy
        try {
            await pushNotificationService.sendSyncNotification(exception.student_id);
        } catch (pushErr) {
            logger.warn('Failed to send sync notification after exception cancel', pushErr);
        }

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            target_user_id: exception.student_id,
            school_id: exception.school_id,
            action_type: 'CANCEL_INDIVIDUAL_EXCEPTION',
            details: {
                exception_id: exception._id,
                exception_type: exception.exception_type,
                original_expiry: exception.expiry_time,
                reason: exception.reason
            }
        }).save();

        logger.info(`Exception ${exception._id} cancelled by teacher ${req.user.mongoId}`);

        res.status(200).json({ message: 'Exception cancelled.' });

    } catch (error) {
        logger.error('Error cancelling exception', error);
        res.status(500).json({ message: 'Server error cancelling exception.' });
    }
});

/**
 * @route   DELETE /api/teacher/exceptions/class-wide/:classInstanceId
 * @desc    Cancel a class-wide exception (clears embedded exception on ClassInstance)
 * @access  Private (teacher only)
 * @returns {200} Class-wide exception cancelled
 * @returns {404} If class not found or no active class-wide exception
 * @returns {403} If teacher is not enrolled in the class
 */
router.delete('/class-wide/:classInstanceId', authMiddleware, isTeacher, async (req, res) => {
    try {
        const now = new Date();
        const classInstance = await ClassInstance.findById(req.params.classInstanceId);

        if (!classInstance) {
            return res.status(404).json({ message: 'Class not found.' });
        }

        if (!classInstance.class_wide_exception || new Date(classInstance.class_wide_exception.expiry_time) <= now) {
            return res.status(404).json({ message: 'No active class-wide exception found.' });
        }

        // Verify teacher is enrolled in this class
        const teacherEnrollment = await Enrollment.findOne({
            person_id: req.user.mongoId,
            class_instance_id: classInstance._id,
            role: 'teacher',
            state: 'active'
        });

        if (!teacherEnrollment) {
            return res.status(403).json({ message: 'Not authorized to cancel this exception.' });
        }

        // Clear the class-wide exception
        const originalException = { ...classInstance.class_wide_exception.toObject() };
        classInstance.class_wide_exception = undefined;
        await classInstance.save();

        // Force all students in the class to re-sync
        const studentEnrollments = await Enrollment.find({
            class_instance_id: classInstance._id,
            role: 'student',
            state: 'active'
        }).select('person_id').lean();

        const syncPromises = studentEnrollments.map(e =>
            pushNotificationService.sendSyncNotification(e.person_id).catch(err =>
                logger.warn(`Failed sync notification for student ${e.person_id}`, err)
            )
        );
        await Promise.all(syncPromises);

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            school_id: classInstance.school_id,
            action_type: 'CANCEL_CLASS_WIDE_EXCEPTION',
            details: {
                class_instance_id: classInstance._id,
                class_name: classInstance.name,
                exception_type: originalException.exception_type,
                original_expiry: originalException.expiry_time,
                students_affected: studentEnrollments.length
            }
        }).save();

        logger.info(`Class-wide exception cancelled for class ${classInstance._id} by teacher ${req.user.mongoId}`);

        res.status(200).json({ message: 'Class-wide exception cancelled.' });

    } catch (error) {
        logger.error('Error cancelling class-wide exception', error);
        res.status(500).json({ message: 'Server error cancelling class-wide exception.' });
    }
});

module.exports = router;

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file complianceJobs.js
 * @description Background job for monitoring student device compliance via heartbeat pings
 * @module jobs/complianceJobs
 */

const School = require('../models/School');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const ComplianceLog = require('../models/ComplianceLog');
const Period = require('../models/Period');
const ClassInstance = require('../models/ClassInstance');
const Enrollment = require('../models/Enrollment');
const User = require('../models/User');
const TeacherNotification = require('../models/TeacherNotification');
const TeacherException = require('../models/TeacherException');
const pushNotificationService = require('../services/pushNotificationService');
const { getCurrentInstructionalPeriod } = require('../utils/instructionalPeriod');
const { formatInTimeZone } = require('date-fns-tz');
const logger = require('../utils/logger')('Compliance');
const { pii } = require('../utils/logger');

/**
 * Interval for exception expiry checks (1 minute)
 * More frequent than compliance checks since exception expiry is time-sensitive
 * @constant {number}
 */
const EXCEPTION_CHECK_INTERVAL_MS = 1 * 60 * 1000; // 1 minute

/**
 * Ping interval for compliance alert pushes (5 minutes).
 * Alert pushes (pushType: 'alert', priority 10) are NOT throttled by iOS,
 * unlike the old silent pushes which were capped at ~2-3/hour.
 * @constant {number}
 */
const PING_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * How stale a device's last heartbeat may be before the sweep treats the
 * student as unresponsive: two sweep intervals (10 minutes).
 *
 * Escalation keys on HEARTBEAT age, never on last_ping_sent_utc — the ping
 * pass re-stamps that field for every in-period student each cycle, which is
 * what starved escalation entirely during class (audit D7/D8). Heartbeats are
 * written only by device reports, so the sweep cannot starve itself.
 * The 2x grace tolerates a healthy device sitting between periodic checkpoints.
 * @constant {number}
 */
const HEARTBEAT_STALE_MS = 2 * PING_INTERVAL_MS;

/**
 * Tracks which schools have already had their morning deletion check today.
 * Key: school._id.toString(), Value: date string 'YYYY-MM-DD'
 * Resets naturally when the date changes. Resets on server restart (harmless — duplicate ping).
 * @type {Map<string, string>}
 */
const morningPingDedupMap = new Map();

/**
 * Get students currently in instructional periods for a school
 *
 * Finds all students who should be restricted based on:
 * 1. Current time falls within an instructional period (class, study_hall, assembly)
 * 2. Student is enrolled in a class scheduled for that period
 * 3. Period type is NOT lunch/passing/break/other
 *
 * Uses school's timezone for accurate period matching.
 *
 * @async
 * @function getStudentsInRestrictedPeriods
 * @param {mongoose.Types.ObjectId} schoolId - School MongoDB _id
 * @returns {Promise<{studentIds: Array<mongoose.Types.ObjectId>, period: Object|null, periodName: string, studentClassMap: Map<string, string>, studentClassIdMap: Map<string, mongoose.Types.ObjectId>}>}
 *          Object with student IDs, the resolved period (lean), its name, and
 *          maps of studentId→className and studentId→class_instance_id
 * @returns {{ studentIds: [] }} If no instructional period is active or no students enrolled
 *
 * @example
 * const studentsToRestrict = await getStudentsInRestrictedPeriods(schoolId);
 * console.log(`${studentsToRestrict.length} students should be restricted right now`);
 */
async function getStudentsInRestrictedPeriods(schoolId) {
    const empty = { studentIds: [], period: null, periodName: '', studentClassMap: new Map(), studentClassIdMap: new Map() };

    // Calendar-aware, is_active-free resolution shared with the teacher-notify
    // paths — see utils/instructionalPeriod.js for why is_active is not filtered.
    const resolved = await getCurrentInstructionalPeriod(schoolId);
    if (!resolved) {
        logger.debug('getStudentsInRestrictedPeriods: No current instructional period');
        return empty;
    }
    const currentPeriod = resolved.period;

    logger.debug(`getStudentsInRestrictedPeriods: Current period: "${currentPeriod.name}" (${currentPeriod.start_time}-${currentPeriod.end_time})`);

    // Find all class instances assigned to this period via period_names
    // (admin assigns classes to periods by name in Schedule → Class Assignments)
    const classInstances = await ClassInstance.find({
        period_names: currentPeriod.name,
        state: 'active'
    }).select('_id name').lean();

    if (classInstances.length === 0) {
        logger.debug(`getStudentsInRestrictedPeriods: No class instances for period "${currentPeriod.name}"`);
        return empty;
    }

    logger.debug(`getStudentsInRestrictedPeriods: ${classInstances.length} class(es) in period "${currentPeriod.name}"`);

    // Build classId → className lookup
    const classNameById = new Map(classInstances.map(c => [c._id.toString(), c.name || '']));

    // Get all students enrolled in these classes
    const enrollments = await Enrollment.find({
        class_instance_id: { $in: classInstances.map(c => c._id) },
        role: 'student',
        state: 'active'
    }).select('person_id class_instance_id').lean();

    const studentIds = enrollments.map(e => e.person_id);
    logger.debug(`getStudentsInRestrictedPeriods: ${studentIds.length} student enrollment(s) found`);

    // Build studentId → className and studentId → class_instance_id maps from
    // enrollments. The id map is threaded through to teacher notifications so
    // the notify path attaches to the class the misses accrued in, without
    // re-resolving the period at notify time.
    const studentClassMap = new Map();
    const studentClassIdMap = new Map();
    for (const enrollment of enrollments) {
        const className = classNameById.get(enrollment.class_instance_id.toString()) || '';
        studentClassMap.set(enrollment.person_id.toString(), className);
        studentClassIdMap.set(enrollment.person_id.toString(), enrollment.class_instance_id);
    }

    // Filter out device-exempt students (no smartphone)
    const exemptStudents = await User.find({
        _id: { $in: studentIds },
        device_exempt: true
    }).select('_id').lean();

    const exemptStudentIds = new Set(exemptStudents.map(s => s._id.toString()));

    const nonExemptStudentIds = studentIds.filter(id => !exemptStudentIds.has(id.toString()));
    logger.debug(`getStudentsInRestrictedPeriods: ${nonExemptStudentIds.length} after exempt filter (${exemptStudentIds.size} exempt)`);

    // Filter to only students with active device enrollments
    // (excludes students who haven't onboarded or had enrollment reset)
    const activeDeviceEnrollments = await DeviceEnrollment.find({
        user_id: { $in: nonExemptStudentIds },
        enrollment_status: 'active'
    }).select('user_id').lean();

    logger.debug(`getStudentsInRestrictedPeriods: ${activeDeviceEnrollments.length} with active device enrollment(s)`);

    const enrolledStudentIds = new Set(activeDeviceEnrollments.map(e => e.user_id.toString()));

    const filteredStudentIds = nonExemptStudentIds.filter(id => enrolledStudentIds.has(id.toString()));
    return { studentIds: filteredStudentIds, period: currentPeriod, periodName: currentPeriod.name, studentClassMap, studentClassIdMap };
}

/**
 * Number of consecutive missed sweeps before notifying teachers about an
 * unverified student. At the 5-minute sweep cadence this is ~20+ minutes of
 * unresponsiveness (the first miss already requires the heartbeat to be
 * HEARTBEAT_STALE_MS old).
 * @constant {number}
 */
const TEACHER_NOTIFY_THRESHOLD = 4;

/**
 * Notify the teacher of the class a sweep escalation accrued in
 *
 * Takes the period and class the sweep already resolved when it selected the
 * student for escalation, rather than re-resolving "the current period" at
 * notify time. A second clock read here would reopen a boundary race: a 4th
 * miss landing in a period's final sweep tick could resolve to no period (or
 * the next one) and silently drop the notification — the same failure shape
 * as audit D8, just narrowed to period edges.
 *
 * @async
 * @function notifyTeachersOfViolation
 * @param {Object} params - Notification parameters
 * @param {mongoose.Types.ObjectId} params.studentId - Student user ID
 * @param {mongoose.Types.ObjectId} params.schoolId - School ID
 * @param {string} params.violationType - 'Warning', 'Non-Compliant', or 'Unverified'
 * @param {string} params.reason - Reason for the violation
 * @param {Object} params.period - The period (lean) the misses accrued in
 * @param {mongoose.Types.ObjectId} params.classInstanceId - The student's class in that period
 * @returns {Promise<void>}
 */
async function notifyTeachersOfViolation({ studentId, schoolId, violationType, reason, period, classInstanceId }) {
    try {
        if (!period || !classInstanceId) return;

        // Find the teacher for this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classInstanceId,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (!teacherEnrollment) return;

        // Get student name
        const student = await User.findById(studentId).select('first_name last_name').lean();
        if (!student) return;

        const studentName = `${student.first_name} ${student.last_name}`;

        // Create notification for teacher
        await TeacherNotification.createComplianceAlert({
            teacherId: teacherEnrollment.person_id,
            schoolId,
            studentId,
            studentName,
            classInstanceId,
            periodId: period._id,
            periodName: period.name,
            violationType,
            reason
        });

        logger.info(`Created ${violationType} notification for teacher ${teacherEnrollment.person_id} about student ${pii.name(studentName)}`);
    } catch (error) {
        // Don't let notification errors break the main compliance flow
        logger.error('Error sending teacher notification', error);
    }
}

/**
 * Check device heartbeat compliance across all active schools
 *
 * This is the main compliance monitoring job that runs every 5 minutes
 * (PING_INTERVAL_MS). It performs two critical operations:
 *
 * **1. PING LOGIC** (Proactive Device Sync)
 * - Identifies students currently in instructional periods
 * - Sends compliance alert pushes to trigger heartbeats from their devices
 * - Updates last_ping_sent_utc timestamp on their DeviceEnrollment (telemetry
 *   only — escalation never reads it)
 *
 * **2. TIMEOUT & ESCALATION LOGIC** (Compliance Enforcement)
 * - **Only runs during school hours** (school_hours_start to school_hours_end)
 * - **Only judges students in the current restricted period** — that is where
 *   enforcement is promised and where a teacher notification has a class to
 *   attach to; outside periods (lunch, free periods) nothing accrues
 * - Finds in-period devices whose last heartbeat (any source) is older than
 *   HEARTBEAT_STALE_MS (2 sweep intervals, 10 min), or that never heartbeated
 * - **Location-based filtering**: Only escalates students who were last known to be ON campus
 *   - Off-campus students are logged as absent but NOT escalated (they're not circumventing)
 *   - Unknown location (no data) is treated as on-campus (escalate to be safe)
 * - Increments missed_pings_count for unresponsive ON-CAMPUS devices
 * - Sets status to Unverified for unresponsive devices (NOT Non-Compliant)
 * - Non-Compliant is reserved for confirmed violations (APNS Unregistered, violation detection)
 * - Notifies the student's current teacher when the count first reaches
 *   TEACHER_NOTIFY_THRESHOLD, so someone physically checks on the student
 * - Creates ComplianceLog entries when status changes (prevents log spam)
 *
 * **Outside School Hours:**
 * - Escalation logic is skipped to prevent overnight accumulation of missed pings
 * - Students with Unverified/Non-Compliant status are reset to Unknown (fresh start each day)
 * - missed_pings_count is reset to 0
 *
 * **Compliance Status Levels:**
 * - Compliant: Device responded to recent ping with approved Screen Time
 * - Unverified: Device unresponsive (can't confirm status - NOT a confirmed violation)
 * - Non-Compliant: Confirmed violation (APNS Unregistered, violation detection, permissions disabled)
 * - Unknown: No enrollment, never pinged, or reset outside school hours
 *
 * **Error Handling:**
 * - Logs errors to console but does not throw (graceful failure)
 * - Continues processing other schools if one fails
 *
 * @async
 * @function checkHeartbeatCompliance
 * @returns {Promise<void>} Resolves when compliance check completes
 *
 * @example
 * // Run manually (usually called by scheduler)
 * await checkHeartbeatCompliance();
 *
 * @note This function is called every 5 minutes (PING_INTERVAL_MS) by the start() scheduler
 * @note Requires pushNotificationService to be configured with valid APNs credentials
 * @note Only processes schools with active: true
 * @note Schools without configured hours (school_hours_start/end) always process escalation
 */
/**
 * Check if school is currently in session based on school hours
 *
 * @param {Object} school - School document with timezone, school_hours_start, school_hours_end
 * @param {Date} now - Current time
 * @returns {boolean} True if school is in session
 */
function isSchoolInSession(school, now) {
    if (!school.timezone || !school.school_hours_start || !school.school_hours_end) {
        // If hours not configured, assume always in session (safe default)
        return true;
    }

    const currentTimeHHMM = formatInTimeZone(now, school.timezone, 'HH:mm');
    return currentTimeHHMM >= school.school_hours_start && currentTimeHHMM < school.school_hours_end;
}

async function checkHeartbeatCompliance() {
    try {
        const now = new Date();
        const activeSchools = await School.find({ active: true })
            .select('_id timezone school_hours_start school_hours_end')
            .lean();

        for (const school of activeSchools) {
            // Check if school is currently in session
            const schoolInSession = isSchoolInSession(school, now);

            // Skip students with fresh FOREGROUND heartbeats (app is running, no push needed)
            const freshForegroundEnrollments = await DeviceEnrollment.find({
                school_id: school._id,
                enrollment_status: 'active',
                last_heartbeat_utc: { $gte: new Date(Date.now() - PING_INTERVAL_MS) },
                last_heartbeat_source: 'foreground'
            }).select('user_id').lean();

            const freshStudentIds = new Set(freshForegroundEnrollments.map(e => e.user_id.toString()));

            // --- 1. PING LOGIC ---
            // Get all students who should be restricted RIGHT NOW.
            // Note: getStudentsInRestrictedPeriods already checks for active periods,
            // so this will return empty outside instructional periods.
            const { studentIds: studentIdsToPing, period, periodName, studentClassMap, studentClassIdMap } = await getStudentsInRestrictedPeriods(school._id);

            logger.debug(`School ${school._id}: ${studentIdsToPing.length} in restricted periods, ${freshStudentIds.size} with fresh foreground heartbeats`);

            if (studentIdsToPing.length > 0) {
                for (const studentId of studentIdsToPing) {
                    const idStr = studentId.toString();
                    if (freshStudentIds.has(idStr)) {
                        logger.debug(`Skipping student ${idStr} — fresh foreground heartbeat`);
                        continue;
                    }

                    // sendCompliancePing resolves the device itself (through
                    // DeviceEnrollment) so it can route by platform: an alert push to
                    // iOS, an FCM data message to Android. Passing bare tokens from here
                    // is what sent Android tokens to APNs and got them deleted (D9/D10).
                    try {
                        const className = studentClassMap.get(idStr) || '';
                        const pinged = await pushNotificationService.sendCompliancePing(
                            idStr,
                            { periodName, className }
                        );

                        if (pinged?.ios || pinged?.android) {
                            logger.info(`Compliance ping sent to student ${idStr} (${pinged.ios} iOS, ${pinged.android} Android)`);
                        } else {
                            logger.warn(`Student ${idStr}: no reachable device — cannot send compliance ping`);
                        }
                    } catch (err) {
                        logger.error(`Compliance ping failed for student ${idStr}:`, err);
                    }
                }

                // Mark that a ping was sent to all students' active enrollments.
                await DeviceEnrollment.updateMany(
                    { user_id: { $in: studentIdsToPing }, enrollment_status: 'active' },
                    { $set: { last_ping_sent_utc: now } }
                );
            }

            // --- 2. TIMEOUT & ESCALATION LOGIC ---
            // Only run escalation during school hours to prevent overnight accumulation
            if (!schoolInSession) {
                // Reset compliance status for students who have unverified/non-compliant status
                // This gives students a fresh start each day
                const resetResult = await DeviceEnrollment.updateMany(
                    {
                        school_id: school._id,
                        enrollment_status: 'active',
                        'current_compliance_status.status': { $in: ['Unverified', 'Non-Compliant', 'Off-Campus', 'Pending', 'Warning'] },
                        // Don't reset app-deletion or VPN-related detections — those persist until the device reconnects.
                        // Matches: "App appears to be deleted (push token unregistered)." (APNs)
                        //          "App appears to be deleted (FCM token unregistered)." (FCM)
                        //          "VPN profile removed" / "VPN disconnected" (tunnel-aware flags)
                        'current_compliance_status.reason': { $not: /App appears to be deleted|VPN profile removed|VPN displaced by another VPN/ }
                    },
                    {
                        $set: {
                            missed_pings_count: 0,
                            screen_time_violations_today: 0,
                            screen_time_violations_date: null,
                            'current_compliance_status.status': 'Unknown',
                            'current_compliance_status.reason': 'Outside school hours - status reset.',
                            'current_compliance_status.last_checked_utc': now
                        }
                    }
                );

                if (resetResult.modifiedCount > 0) {
                    logger.debug(`School ${school._id}: Reset compliance status for ${resetResult.modifiedCount} enrollment(s) (outside school hours)`);
                }

                continue; // Skip escalation logic for this school
            }

            // Escalation is scoped to students in the current restricted period:
            // that is where enforcement is promised, and the only place a teacher
            // notification has a class to attach to. Outside periods (lunch, free
            // periods, schools without periods) nothing accrues.
            // studentIdsToPing already excludes device-exempt students and
            // inactive device enrollments.
            if (studentIdsToPing.length === 0) {
                continue;
            }

            const heartbeatStaleThreshold = new Date(now.getTime() - HEARTBEAT_STALE_MS);

            // Find in-period students whose devices have not been heard from in
            // HEARTBEAT_STALE_MS — any heartbeat source counts (foreground,
            // extension, background). Keyed on heartbeat age, NOT last_ping_sent_utc,
            // which the ping pass above re-stamps every cycle (audit D7).
            const unresponsiveEnrollments = await DeviceEnrollment.find({
                school_id: school._id, // Filter by school for multi-tenant isolation
                enrollment_status: 'active',
                user_id: { $in: studentIdsToPing },
                $or: [
                    { last_heartbeat_utc: { $lt: heartbeatStaleThreshold } },
                    { last_heartbeat_utc: { $exists: false } }
                ]
            });

            // --- BATCH PROCESSING for escalation (scalability optimization) ---
            if (unresponsiveEnrollments.length > 0) {
                const bulkOps = [];
                const complianceLogs = [];
                const teacherNotifications = [];
                let offCampusCount = 0;

                for (const enrollment of unresponsiveEnrollments) {
                    // --- LOCATION-BASED ESCALATION ---
                    // Only escalate if student is on campus. Off-campus = likely absent, not circumventing.
                    const wasOnCampus = enrollment.last_known_location?.was_on_campus;

                    if (wasOnCampus === false) {
                        // Student is off-campus - set Off-Campus status and log
                        offCampusCount++;
                        bulkOps.push({
                            updateOne: {
                                filter: { _id: enrollment._id },
                                update: {
                                    $set: {
                                        'current_compliance_status.status': 'Off-Campus',
                                        'current_compliance_status.reason': 'Device is outside school grounds.',
                                        'current_compliance_status.last_checked_utc': now
                                    }
                                }
                            }
                        });
                        complianceLogs.push({
                            user_id: enrollment.user_id,
                            school_id: school._id,
                            event_type: 'absent_off_campus',
                            device_info: {
                                reason: 'Student is off-campus and unresponsive (likely absent)',
                                last_known_location: enrollment.last_known_location
                            },
                            timestamp_utc: now
                        });
                        continue; // Skip escalation for off-campus students
                    }

                    // On-campus or unknown location - mark as Unverified (not Non-Compliant)
                    // Non-Compliant is reserved for confirmed violations (APNS Unregistered, violation detection)
                    // This reduces false positives from network issues, iOS throttling, Low Power Mode, etc.
                    const newMissedCount = enrollment.missed_pings_count + 1;
                    let newStatus = 'Unverified';
                    let newReason = `Device unresponsive - missed ${newMissedCount} heartbeat(s). Ask student to open Pawse to confirm their status.`;

                    // Queue bulk update operation
                    bulkOps.push({
                        updateOne: {
                            filter: { _id: enrollment._id },
                            update: {
                                $set: {
                                    missed_pings_count: newMissedCount,
                                    'current_compliance_status.status': newStatus,
                                    'current_compliance_status.reason': newReason,
                                    'current_compliance_status.last_checked_utc': now
                                }
                            }
                        }
                    });

                    // Only create log if status changed to Unverified
                    if (enrollment.current_compliance_status.status !== newStatus) {
                        complianceLogs.push({
                            user_id: enrollment.user_id,
                            school_id: school._id,
                            event_type: 'heartbeat_lost',
                            device_info: { reason: newReason, missedPings: newMissedCount },
                            timestamp_utc: now
                        });
                    }

                    // Progressive teacher escalation:
                    // when the miss count first reaches the threshold (~20+ min of
                    // silence at the 5-minute sweep cadence), notify the teacher so
                    // they can physically check on the student. Only notify once per
                    // escalation cycle (when count first reaches threshold).
                    if (newMissedCount >= TEACHER_NOTIFY_THRESHOLD && enrollment.missed_pings_count < TEACHER_NOTIFY_THRESHOLD) {
                        teacherNotifications.push({
                            studentId: enrollment.user_id,
                            schoolId: school._id,
                            violationType: 'Unverified',
                            reason: `Unable to verify compliance — device unresponsive for ${newMissedCount * (PING_INTERVAL_MS / 60000)}+ minutes.`,
                            // The period/class this escalation accrued in, resolved
                            // once at the top of the sweep — see notifyTeachersOfViolation.
                            period,
                            classInstanceId: studentClassIdMap.get(enrollment.user_id.toString())
                        });
                    }
                }

                // Execute bulk operations in parallel
                const operations = [];

                if (bulkOps.length > 0) {
                    operations.push(DeviceEnrollment.bulkWrite(bulkOps));
                }

                if (complianceLogs.length > 0) {
                    operations.push(ComplianceLog.insertMany(complianceLogs));
                }

                if (operations.length > 0) {
                    await Promise.all(operations);
                }

                // Send teacher notifications (can be done in parallel)
                // Using Promise.allSettled to prevent one failure from blocking others
                if (teacherNotifications.length > 0) {
                    const results = await Promise.allSettled(
                        teacherNotifications.map(notification =>
                            notifyTeachersOfViolation(notification)
                        )
                    );
                    const failures = results.filter(r => r.status === 'rejected');
                    if (failures.length > 0) {
                        logger.error(`${failures.length} teacher notification(s) failed`);
                    }
                }

                logger.debug(`School ${school._id}: Processed ${bulkOps.length} on-campus escalations, ${offCampusCount} off-campus (skipped), ${complianceLogs.length} total logs`);
            }
        }
    } catch (error) {
        logger.error('Error during heartbeat check', error);
    }
}

/**
 * Check for recently expired exceptions and notify affected students
 *
 * This job runs every minute to find exceptions that have just expired
 * and sends sync notifications to affected students so their devices
 * re-apply the base policy restrictions.
 *
 * Handles two types of exceptions:
 * 1. Individual TeacherExceptions - stored in TeacherException collection
 * 2. Class-wide exceptions - stored on ClassInstance.class_wide_exception
 *
 * **Behavior:**
 * - Finds exceptions that expired within the last check interval (1 minute)
 * - Sends silent push notification to trigger policy re-sync on device
 * - Updates Live Activity to show restrictions are back in effect
 * - Cleans up expired class-wide exceptions from ClassInstance documents
 *
 * @async
 * @function checkExpiredExceptions
 * @returns {Promise<void>}
 */
async function checkExpiredExceptions() {
    try {
        const now = new Date();
        const checkWindowStart = new Date(now.getTime() - EXCEPTION_CHECK_INTERVAL_MS);

        // --- 1. Check Individual TeacherExceptions ---
        // Find exceptions that expired within the last check interval
        const recentlyExpiredExceptions = await TeacherException.find({
            expiry_time: {
                $gt: checkWindowStart,
                $lte: now
            }
        }).select('student_id').lean();

        if (recentlyExpiredExceptions.length > 0) {
            const studentIds = [...new Set(recentlyExpiredExceptions.map(e => e.student_id))];
            logger.debug(`Exception expiry: Found ${studentIds.length} student(s) with recently expired individual exceptions`);

            // Send sync notification to re-apply base policy
            await pushNotificationService.sendSyncNotification(studentIds);

            // Send visible notification so students know restrictions are back
            await pushNotificationService.sendVisibleNotification(
                studentIds,
                'Exception Expired',
                'Your temporary exception has ended. Restrictions are now active.',
                { timeSensitive: true }
            );

        }

        // --- 2. Check Class-Wide Exceptions ---
        // Find ClassInstances with class_wide_exception that expired within the last check interval
        const classesWithExpiredExceptions = await ClassInstance.find({
            'class_wide_exception.expiry_time': {
                $gt: checkWindowStart,
                $lte: now
            },
            state: 'active'
        }).select('_id name class_wide_exception').lean();

        if (classesWithExpiredExceptions.length > 0) {
            logger.debug(`Exception expiry: Found ${classesWithExpiredExceptions.length} class(es) with recently expired class-wide exceptions`);

            for (const classInstance of classesWithExpiredExceptions) {
                // Get all students enrolled in this class
                const studentEnrollments = await Enrollment.find({
                    class_instance_id: classInstance._id,
                    role: 'student',
                    state: 'active'
                }).select('person_id').lean();

                const studentIds = studentEnrollments.map(e => e.person_id);

                if (studentIds.length > 0) {
                    // Send sync notification to re-apply base policy
                    await pushNotificationService.sendSyncNotification(studentIds);

                    // Send visible notification
                    await pushNotificationService.sendVisibleNotification(
                        studentIds,
                        'Class Exception Expired',
                        `The exception for ${classInstance.name || 'your class'} has ended. Restrictions are now active.`,
                        { timeSensitive: true }
                    );

                    logger.debug(`Exception expiry: Notified ${studentIds.length} student(s) in class "${classInstance.name}" about expired exception`);
                }

                // Clean up the expired exception from the ClassInstance
                await ClassInstance.findByIdAndUpdate(classInstance._id, {
                    $unset: { class_wide_exception: 1 }
                });
            }
        }

    } catch (error) {
        logger.error('Exception expiry: Error checking expired exceptions', error);
    }
}

/**
 * Auto-resolve teacher notifications when instructional periods end
 *
 * Runs every 1 minute. For each active school, finds instructional periods
 * (class, study_hall, assembly) that ended within the last minute and
 * resolves any unresolved compliance notifications tied to those periods.
 *
 * @async
 * @function checkPeriodEndNotifications
 * @returns {Promise<void>}
 */
async function checkPeriodEndNotifications() {
    try {
        const now = new Date();
        const activeSchools = await School.find({ active: true })
            .select('_id timezone')
            .lean();

        for (const school of activeSchools) {
            if (!school.timezone) continue;

            const currentTimeHHMM = formatInTimeZone(now, school.timezone, 'HH:mm');
            const oneMinAgo = new Date(now.getTime() - EXCEPTION_CHECK_INTERVAL_MS);
            const oneMinAgoHHMM = formatInTimeZone(oneMinAgo, school.timezone, 'HH:mm');

            // Skip midnight crossover edge case (not during school hours)
            if (oneMinAgoHHMM > currentTimeHHMM) continue;

            // Find instructional periods that ended within the last minute
            const recentlyEndedPeriods = await Period.find({
                $or: [
                    { school_id: school._id },
                    { school_ids: school._id }
                ],
                is_active: true,
                type: { $in: ['class', 'study_hall', 'assembly'] },
                end_time: { $gt: oneMinAgoHHMM, $lte: currentTimeHHMM }
            }).select('_id name').lean();

            for (const period of recentlyEndedPeriods) {
                const result = await TeacherNotification.resolveNotificationsForPeriodEnd({
                    periodId: period._id,
                    schoolId: school._id
                });
                if (result.modifiedCount > 0) {
                    logger.debug(`School ${school._id}: Auto-resolved ${result.modifiedCount} notification(s) for ended period "${period.name}"`);
                }
            }
        }
    } catch (error) {
        logger.error('Error checking period-end notifications', error);
    }
}

/**
 * Proactive morning check to detect overnight app deletions
 *
 * Sends silent push notifications to all enrolled devices 30 minutes before
 * school starts. Any invalidated push tokens (APNs Unregistered / FCM
 * registration-token-not-registered) trigger Non-Compliant status with
 * "App appears to be deleted" reason via the existing handleFailedNotifications
 * pipeline in pushNotificationService.
 *
 * Runs on the 10-minute heartbeat interval. Per-school date deduplication ensures
 * the ping fires at most once per school per day.
 *
 * @async
 * @function checkOvernightDeletions
 * @returns {Promise<void>}
 */
async function checkOvernightDeletions() {
    try {
        const now = new Date();
        const activeSchools = await School.find({ active: true })
            .select('_id timezone school_hours_start school_hours_end')
            .lean();

        for (const school of activeSchools) {
            if (!school.timezone || !school.school_hours_start) continue;

            // Check if we're in the 30-minute pre-school window
            const currentTimeHHMM = formatInTimeZone(now, school.timezone, 'HH:mm');
            const todayStr = formatInTimeZone(now, school.timezone, 'yyyy-MM-dd');

            // Calculate 30 minutes before school start
            const [startH, startM] = school.school_hours_start.split(':').map(Number);
            const windowStartMinutes = startH * 60 + startM - 30;
            const windowH = Math.floor(windowStartMinutes / 60);
            const windowM = windowStartMinutes % 60;
            // Handle negative (school starts before 00:30) — skip, not realistic
            if (windowH < 0) continue;
            const windowStartHHMM = `${String(windowH).padStart(2, '0')}:${String(windowM).padStart(2, '0')}`;

            if (currentTimeHHMM < windowStartHHMM || currentTimeHHMM >= school.school_hours_start) {
                continue; // Not in the pre-school window
            }

            // Deduplication: already pinged this school today?
            const schoolKey = school._id.toString();
            if (morningPingDedupMap.get(schoolKey) === todayStr) {
                continue;
            }

            logger.info(`Morning ping: School ${schoolKey} — sending deletion detection pings`);

            // Single query: get all active enrollments with populated device (push tokens)
            const enrollments = await DeviceEnrollment.find({
                school_id: school._id,
                enrollment_status: 'active'
            }).populate('device_id');

            if (enrollments.length > 0) {
                await pushNotificationService.sendSyncNotificationToEnrollments(enrollments);
                logger.info(`Morning ping: Sent to ${enrollments.length} enrollment(s) for school ${schoolKey}`);
            }

            // Mark as done for today
            morningPingDedupMap.set(schoolKey, todayStr);
        }
    } catch (error) {
        logger.error('Error during overnight deletion check', error);
    }
}

/**
 * Interval handles for graceful shutdown
 * @type {NodeJS.Timeout|null}
 */
let heartbeatIntervalId = null;
let exceptionIntervalId = null;
let periodEndIntervalId = null;
let deletionCheckIntervalId = null;

/**
 * Start the compliance heartbeat monitoring job
 *
 * Initializes the background job scheduler that monitors device compliance
 * across all schools. This function should be called once during server startup.
 *
 * **Behavior:**
 * 1. Runs checkHeartbeatCompliance() immediately on start
 * 2. Schedules checkHeartbeatCompliance() to run every 5 minutes (PING_INTERVAL_MS)
 * 3. Continues running until stop() is called or server shuts down
 *
 * **Lifecycle:**
 * - Called from server.js during application bootstrap
 * - Runs indefinitely until stop() is called or process terminates
 * - Call stop() for graceful shutdown to clear intervals
 *
 * @function start
 * @returns {void}
 *
 * @example
 * // In server.js
 * const complianceJobs = require('./jobs/complianceJobs');
 * complianceJobs.start();
 * // On shutdown:
 * complianceJobs.stop();
 *
 * @note Uses setInterval, which can drift over time - consider upgrading to node-cron for production
 * @note No duplicate execution prevention - ensure this is only called once per process
 */
function start() {
    // Run immediately on start, then on the defined interval.
    checkHeartbeatCompliance();
    heartbeatIntervalId = setInterval(checkHeartbeatCompliance, PING_INTERVAL_MS);
    logger.info(`Heartbeat job scheduled to run every ${PING_INTERVAL_MS / 60000} minutes`);

    // Start exception expiry checker (runs more frequently)
    checkExpiredExceptions();
    exceptionIntervalId = setInterval(checkExpiredExceptions, EXCEPTION_CHECK_INTERVAL_MS);
    logger.info(`Exception expiry: Check scheduled to run every ${EXCEPTION_CHECK_INTERVAL_MS / 60000} minute(s)`);

    // Start period-end notification resolver (same frequency as exception expiry)
    checkPeriodEndNotifications();
    periodEndIntervalId = setInterval(checkPeriodEndNotifications, EXCEPTION_CHECK_INTERVAL_MS);
    logger.info('Period-end notification resolver scheduled');

    // Start overnight deletion detection (runs on same interval as heartbeat)
    checkOvernightDeletions();
    deletionCheckIntervalId = setInterval(checkOvernightDeletions, PING_INTERVAL_MS);
    logger.info('Overnight deletion detection scheduled');
}

/**
 * Stop the compliance monitoring jobs
 *
 * Clears all running intervals for graceful shutdown.
 * Should be called during server shutdown to prevent memory leaks
 * and ensure clean process termination.
 *
 * @function stop
 * @returns {void}
 *
 * @example
 * // During graceful shutdown
 * process.on('SIGTERM', () => {
 *     complianceJobs.stop();
 *     process.exit(0);
 * });
 */
function stop() {
    if (heartbeatIntervalId) {
        clearInterval(heartbeatIntervalId);
        heartbeatIntervalId = null;
        logger.info('Heartbeat job stopped');
    }
    if (exceptionIntervalId) {
        clearInterval(exceptionIntervalId);
        exceptionIntervalId = null;
        logger.info('Exception expiry: Job stopped');
    }
    if (periodEndIntervalId) {
        clearInterval(periodEndIntervalId);
        periodEndIntervalId = null;
        logger.info('Period-end notification resolver stopped');
    }
    if (deletionCheckIntervalId) {
        clearInterval(deletionCheckIntervalId);
        deletionCheckIntervalId = null;
        logger.info('Overnight deletion detection stopped');
    }
}

module.exports = { start, stop };
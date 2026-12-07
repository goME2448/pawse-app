/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file complianceRoutes.js
 * @description Compliance tracking endpoints - device compliance monitoring
 * @route /api/compliance
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const ComplianceLog = require('../models/ComplianceLog');
const User = require('../models/User');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const School = require('../models/School');
const pushNotificationService = require('../services/pushNotificationService');
const TeacherNotification = require('../models/TeacherNotification');
const Enrollment = require('../models/Enrollment');
const ClassInstance = require('../models/ClassInstance');
const { getCurrentInstructionalPeriod } = require('../utils/instructionalPeriod');
const { formatInTimeZone, toZonedTime } = require('date-fns-tz');
const { startOfDay, isSameDay } = require('date-fns');
const logger = require('../utils/logger')('Compliance');
const { pii } = require('../utils/logger');
const attestMiddleware = require('../middleware/attestMiddleware');

/**
 * Helper to notify teacher of real-time compliance violation
 * @param {Object} params - Notification parameters
 */
async function notifyTeacherOfRealTimeViolation({ studentId, schoolId, reason }) {
    try {
        const resolved = await getCurrentInstructionalPeriod(schoolId);
        if (!resolved) return;
        const currentPeriod = resolved.period;

        // Find student's class for this period (matched by period_names, not period_ids)
        const studentEnrollments = await Enrollment.find({
            person_id: studentId,
            role: 'student',
            state: 'active'
        }).populate({
            path: 'class_instance_id',
            match: { period_names: currentPeriod.name, state: 'active' }
        }).lean();

        const enrollment = studentEnrollments.find(e => e.class_instance_id);
        if (!enrollment?.class_instance_id) return;

        // Find the teacher
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: enrollment.class_instance_id._id,
            role: 'teacher',
            state: 'active'
        }).lean();

        if (!teacherEnrollment) return;

        // Get student name
        const student = await User.findById(studentId).select('first_name last_name').lean();
        if (!student) return;

        const studentName = `${student.first_name} ${student.last_name}`;

        // Determine violation type based on reason
        let violationType = 'tampering';
        if (reason.includes('VPN')) violationType = 'tampering';
        else if (reason.includes('Screen Time')) violationType = 'permissions';
        else if (reason.includes('Location')) violationType = 'tampering';

        await TeacherNotification.createComplianceAlert({
            teacherId: teacherEnrollment.person_id,
            schoolId,
            studentId,
            studentName,
            classInstanceId: enrollment.class_instance_id._id,
            periodId: currentPeriod._id,
            periodName: currentPeriod.name,
            violationType,
            reason
        });

        logger.info(`Real-time notification sent to teacher for ${pii.name(studentName)}: ${reason}`);
    } catch (error) {
        logger.error('Error sending real-time teacher notification', error);
    }
}


/**
 * @route   POST /api/compliance/log
 * @desc    Log compliance events from student devices
 * @access  Private (requires authentication)
 * @param   {string} event_type - Type of compliance event
 * @param   {Object} device_info - Device information
 * @returns {201} Event logged successfully
 * @returns {400} If event_type missing
 * @returns {404} If user not found
 * @returns {500} If server error
 */
router.post('/log', authMiddleware, async (req, res) => {
    try {
        const { userId } = req.user;
        const event_type = req.body.event_type ?? req.body.type;
        const { device_info } = req.body;

        if (!event_type) {
            return res.status(400).json({ message: 'Missing required field: event_type.' });
        }

        const user = await User.findOne({ user_id: userId });
        if (!user) {
            return res.status(404).json({ message: 'User not found.' });
        }

        const newLog = new ComplianceLog({
            user_id: user._id,
            school_id: user.school_id,
            event_type: event_type,
            device_info: device_info,
            timestamp_utc: new Date()
        });

        await newLog.save();
        logger.info(`Compliance event '${event_type}' logged for user ${userId}`);
        res.status(201).json({ message: 'Event logged successfully.' });

    } catch (error) {
        logger.error('Error logging compliance event', error);
        res.status(500).json({ message: 'Server error logging event.' });
    }
});

/**
 * @route   POST /api/compliance/heartbeat
 * @desc    Receive and process device heartbeat for compliance monitoring (PILLAR 2: COMPLIANCE ENGINE)
 * @access  Private (requires authentication)
 * @param   {string} screenTimeStatus - Screen Time permission status
 * @returns {200} Heartbeat processed successfully
 * @returns {400} If incomplete compliance payload
 * @returns {404} If active enrollment or school not found
 * @returns {500} If server error
 * @note    Performs compliance checks: Screen Time status, campus presence
 * @note    Updates enrollment status and logs compliance events when status changes
 */
router.post('/heartbeat', authMiddleware, attestMiddleware, async (req, res) => {
    logger.debug('Received a pong', req.body);

    try {
        const { mongoId: studentMongoId, schoolMongoId, userType } = req.user;

        // Only student devices should send heartbeats
        if (userType !== 'student') {
            return res.status(403).json({ message: 'Only student devices can send heartbeats.' });
        }
        // Support both camelCase and snake_case field names (iOS sends snake_case)
        const screenTimeStatus = req.body.screenTimeStatus ?? req.body.screen_time_status;
        const notificationStatus = req.body.notificationStatus ?? req.body.notification_status;
        const locationStatus = req.body.locationStatus ?? req.body.location_status;
        // Device reports on-campus status as a boolean (no GPS coordinates)
        const deviceReportedOnCampus = req.body.is_on_campus ?? req.body.locationData?.is_on_campus;
        // Mock location detection (Android only — iOS doesn't expose system-level GPS spoofing)
        const mockLocationDetected = req.body.locationData?.is_mock ?? req.body.is_mock ?? false;
        const escalationLevel = req.body.escalationLevel ?? req.body.escalation_level ?? 0;
        // Grace period flag: when true, device is handling compliance locally and we shouldn't
        // update teacher-visible status. This makes "this stays between us" a real promise.
        // Grace period: server-side validation rather than trusting client flag.
        // Client can report escalationLevel but grace period is only honored for
        // levels below teacher notification threshold, limiting abuse window.
        const clientGracePeriod = req.body.inGracePeriod ?? req.body.in_grace_period ?? false;
        // Clock manipulation detection (Android only — server-synced time offset > 5 minutes)
        const clockManipulated = req.body.is_clock_manipulated ?? req.body.isClockManipulated ?? false;
        const inGracePeriod = clientGracePeriod && typeof escalationLevel === 'number' && escalationLevel >= 1 && escalationLevel < 3;

        if (screenTimeStatus === undefined) {
            logger.warn('Incomplete payload', { screenTimeStatus });
            return res.status(400).json({ message: 'Incomplete compliance payload.' });
        }

        // Log notification status for monitoring
        // If notifications are disabled, student may be trying to block our pings
        if (notificationStatus && notificationStatus !== 'authorized') {
            logger.warn(`Student ${studentMongoId} has notifications ${notificationStatus}`);
        }

        // Log location status for monitoring
        // If location is disabled, campus detection won't work
        if (locationStatus && locationStatus !== 'authorizedAlways' && locationStatus !== 'authorizedWhenInUse') {
            logger.warn(`Student ${studentMongoId} has location ${locationStatus}`);
        }

        const school = await School.findById(schoolMongoId).lean();
        const enrollment = await DeviceEnrollment.findOne({ user_id: studentMongoId, enrollment_status: 'active' });

        if (!enrollment || !school) {
            return res.status(404).json({ message: 'Active enrollment or school not found.' });
        }

        let newStatus = 'Compliant';
        let newReason = 'All compliance checks passed.';
        let isOnCampus = false;

        // --- PILLAR 2: COMPLIANCE ENGINE ---
        // 1. Screen Time Check — Instant reporting, no grace period
        // Any Screen Time disable is immediately Non-Compliant. The escalationLevel
        // and inGracePeriod fields from the payload are ignored (backwards compat only).
        if (screenTimeStatus !== 'approved') {
            newStatus = 'Non-Compliant';
            newReason = 'Screen Time disabled';

            // Increment daily violation counter (once per disable event, not per heartbeat)
            const prevStatus = enrollment.current_compliance_status?.status;
            if (prevStatus !== 'Non-Compliant') {
                const todayInSchoolTz = formatInTimeZone(new Date(), school.timezone || 'UTC', 'yyyy-MM-dd');
                if (enrollment.screen_time_violations_date !== todayInSchoolTz) {
                    enrollment.screen_time_violations_today = 1;
                    enrollment.screen_time_violations_date = todayInSchoolTz;
                } else {
                    enrollment.screen_time_violations_today = (enrollment.screen_time_violations_today || 0) + 1;
                }
                logger.info(`Student ${studentMongoId}: Screen Time violation #${enrollment.screen_time_violations_today} today`);
            }
        }
        // 1b. Notification Permission Check (only if Screen Time is approved)
        // If notifications are disabled, student may be trying to block our compliance pings
        // This is suspicious behavior but not as severe as Screen Time being disabled
        else if (notificationStatus && notificationStatus !== 'authorized' && notificationStatus !== 'provisional') {
            // Only flag as warning if Screen Time is approved but notifications disabled
            // This catches the case where student tries to block our pings without disabling Screen Time
            newStatus = 'Warning';
            newReason = 'Push notifications disabled - compliance monitoring may be affected.';
            logger.info(`Student ${studentMongoId}: Notifications disabled (${notificationStatus}), flagging as Warning`);
        }
        // 1c. Location Permission Check (only if Screen Time and notifications are OK)
        // If location is disabled, campus detection won't work
        else if (locationStatus && locationStatus !== 'authorizedAlways' && locationStatus !== 'authorizedWhenInUse') {
            // Flag as warning - we can't verify on-campus status without location
            newStatus = 'Warning';
            newReason = 'Location permissions disabled - campus verification unavailable.';
            logger.info(`Student ${studentMongoId}: Location disabled (${locationStatus}), flagging as Warning`);
        }

        // 2. Determine on-campus status from device-reported boolean
        if (deviceReportedOnCampus !== undefined && deviceReportedOnCampus !== null) {
            isOnCampus = deviceReportedOnCampus;
        }

        // 2b. Mock Location Detection (Android only)
        // If the device reports a mock/spoofed GPS provider, don't trust the location.
        // Override to on-campus (conservative) and flag as tampering.
        if (mockLocationDetected) {
            isOnCampus = true;
            newStatus = 'Non-Compliant';
            newReason = 'Mock location provider detected — GPS spoofing suspected.';
            logger.warn(`Student ${studentMongoId}: Mock location detected, treating as on-campus tampering`);
        }
        // 2b2. Clock Manipulation Detection (Android only)
        // If the device reports its clock is >5 minutes off from server time, flag as Warning.
        // Not Non-Compliant because clock drift can have innocent causes, but it's suspicious.
        else if (clockManipulated && newStatus === 'Compliant') {
            newStatus = 'Warning';
            newReason = 'Device clock manipulation detected — time differs significantly from server.';
            logger.warn(`Student ${studentMongoId}: Clock manipulation detected`);
        }
        // 2c. Off-Campus Detection
        // If device confirmed student is off-campus with approved Screen Time, mark as Off-Campus
        else if (screenTimeStatus === 'approved' && !isOnCampus && deviceReportedOnCampus === false) {
            newStatus = 'Off-Campus';
            newReason = 'Device is outside school grounds.';
        }

        logger.debug(`Student ${studentMongoId}: Old Status='${enrollment.current_compliance_status.status}', New Status='${newStatus}', Reason='${newReason}', OnCampus=${isOnCampus}`);

        // Build sanitized device_info for compliance logs (FERPA: whitelist fields, no raw req.body spread)
        const deviceInfo = {
            screenTimeStatus,
            notificationStatus,
            locationStatus,
            isOnCampus: deviceReportedOnCampus,
            mockLocationDetected,
            clockManipulated,
            escalationLevel,
            inGracePeriod,
            platform: req.body.platform
        };

        // Always update heartbeat timestamp and reset missed pings (device is responsive)
        enrollment.last_heartbeat_utc = new Date();
        // Coerce any client-sent source outside the schema enum to 'foreground'
        // rather than letting it hit enrollment.save() and 500 the request.
        const validHeartbeatSources = DeviceEnrollment.schema.path('last_heartbeat_source').enumValues;
        enrollment.last_heartbeat_source = validHeartbeatSources.includes(req.body.source)
            ? req.body.source
            : 'foreground';
        enrollment.missed_pings_count = 0;

        const oldStatus = enrollment.current_compliance_status.status;
        if (oldStatus !== newStatus) {
            // Status degraded to Warning (levels 1-2)
            if (newStatus === 'Warning') {
                await new ComplianceLog({
                    user_id: studentMongoId,
                    school_id: schoolMongoId,
                    event_type: 'compliance_warning',
                    device_info: { ...deviceInfo, reason: newReason },
                }).save();
                // Don't notify teacher yet - student has time to fix it
            }
            // Status degraded to Non-Compliant
            else if (newStatus === 'Non-Compliant') {
                // Use specific event_type based on what caused the violation
                let eventType = 'tampering_detected';
                if (screenTimeStatus !== 'approved') {
                    eventType = 'screen_time_disabled';
                } else if (mockLocationDetected) {
                    eventType = 'tampering_detected';
                }

                await new ComplianceLog({
                    user_id: studentMongoId,
                    school_id: schoolMongoId,
                    event_type: eventType,
                    device_info: { ...deviceInfo, reason: newReason },
                }).save();

                // Notify teacher in real-time
                notifyTeacherOfRealTimeViolation({
                    studentId: studentMongoId,
                    schoolId: schoolMongoId,
                    reason: newReason
                });
            }
            // Status changed to Off-Campus
            else if (newStatus === 'Off-Campus' && oldStatus !== 'Off-Campus') {
                await new ComplianceLog({
                    user_id: studentMongoId,
                    school_id: schoolMongoId,
                    event_type: 'left_campus',
                    device_info: { ...deviceInfo, reason: newReason },
                }).save();
            }
            // Status improved back to Compliant
            else if (newStatus === 'Compliant' && (oldStatus === 'Non-Compliant' || oldStatus === 'Warning' || oldStatus === 'Off-Campus')) {
                await new ComplianceLog({
                    user_id: studentMongoId,
                    school_id: schoolMongoId,
                    event_type: 'compliance_restored',
                    device_info: { ...deviceInfo, reason: "Compliance issue resolved." },
                }).save();

                // Resolve any open teacher notifications for this student
                await TeacherNotification.resolveComplianceNotifications({
                    studentId: studentMongoId,
                    schoolId: schoolMongoId,
                    resolvedBy: 'student'
                });
            }
        }

        enrollment.current_compliance_status = {
            status: newStatus,
            reason: newReason,
            last_checked_utc: new Date()
        };

        // Track campus status for arrival detection (no GPS stored)
        if (deviceReportedOnCampus !== undefined && deviceReportedOnCampus !== null) {
            enrollment.last_known_location = {
                timestamp: new Date(),
                was_on_campus: deviceReportedOnCampus
            };
        }

        await enrollment.save();

        logger.debug(`Successfully updated enrollment for student ${studentMongoId}`);
        res.status(200).json({ message: 'Heartbeat received and processed.' });

    } catch (error) {
        logger.error('CRITICAL ERROR processing heartbeat', error);
        res.status(500).json({ message: 'Server error processing heartbeat.' });
    }
});

/**
 * @route   POST /api/compliance/extension-heartbeat
 * @desc    Receive and process a compliance heartbeat from the PawseNotificationService
 *          UNNotificationServiceExtension. Fires even when the app is force-quit because
 *          the OS wakes the extension to decorate every incoming alert push.
 * @access  Private (authMiddleware only — NO attestMiddleware)
 * @param   {string} [lastCheckpointAt] - ISO 8601 timestamp of the last DeviceActivity checkpoint
 * @param   {string} [screenTimeStatus] - Screen Time permission: 'approved'|'denied'|'notDetermined'
 * @param   {string} [notificationStatus] - Push permission: 'authorized'|'denied'|'notDetermined'|'provisional'
 * @param   {string} [locationStatus] - Location permission: 'authorizedAlways'|'authorizedWhenInUse'|'denied'|...
 * @param   {boolean|null} [isOnCampus] - Device-reported on-campus boolean, or null if unknown
 * @param   {string} [source] - Should be 'notification_extension'
 * @returns {200} { success: true, status, server_time }
 * @returns {403} If caller is not a student
 * @returns {404} If active enrollment or school not found
 * @returns {500} If server error
 * @note    attestMiddleware is intentionally omitted. The notification service extension
 *          has a tight OS-imposed time budget (~30 s); an attestation round-trip would
 *          routinely exceed it. The trade-off is acceptable because this endpoint only
 *          records status and cannot grant access or change permissions.
 * @note    Checkpoint staleness: if lastCheckpointAt is >20 min old (15-min DA interval
 *          + 5-min grace), DeviceActivity scheduling has stopped → status = 'Unverified'.
 *          A missing lastCheckpointAt is treated the same way, not trusted as compliant
 *          (plan 2026-04-01 lines 223-227).
 */
router.post('/extension-heartbeat', authMiddleware, async (req, res) => {
    logger.debug('Received extension heartbeat', req.body);

    try {
        const { mongoId: studentMongoId, schoolMongoId, userType } = req.user;

        // Only student devices should send extension heartbeats
        if (userType !== 'student') {
            return res.status(403).json({ message: 'Only student devices can send extension heartbeats.' });
        }

        // Support both camelCase and snake_case field names
        const lastCheckpointAt = req.body.lastCheckpointAt ?? req.body.last_checkpoint_at ?? null;
        const screenTimeStatus = req.body.screenTimeStatus ?? req.body.screen_time_status;
        const notificationStatus = req.body.notificationStatus ?? req.body.notification_status;
        const locationStatus = req.body.locationStatus ?? req.body.location_status;
        const deviceReportedOnCampus = req.body.isOnCampus ?? req.body.is_on_campus ?? null;

        const school = await School.findById(schoolMongoId).lean();
        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        });

        if (!enrollment || !school) {
            return res.status(404).json({ message: 'Active enrollment or school not found.' });
        }

        // Always update heartbeat timestamp and reset missed pings (extension fired → device is alive)
        enrollment.last_heartbeat_utc = new Date();
        enrollment.last_heartbeat_source = 'extension';
        enrollment.missed_pings_count = 0;

        let newStatus = 'Compliant';
        let newReason = 'All compliance checks passed.';

        // --- CHECKPOINT STALENESS CHECK ---
        // DeviceActivity fires a checkpoint every 15 minutes. If the last checkpoint is
        // older than 20 minutes (15-min interval + 5-min grace), scheduling has stopped —
        // the student may have revoked Family Controls authorization or uninstalled the app.
        const CHECKPOINT_STALE_MS = 20 * 60 * 1000; // 20 minutes
        let checkpointStale = false;

        if (lastCheckpointAt) {
            const checkpointDate = new Date(lastCheckpointAt);
            const ageMs = Date.now() - checkpointDate.getTime();
            if (!isNaN(ageMs) && ageMs > CHECKPOINT_STALE_MS) {
                checkpointStale = true;
                newStatus = 'Unverified';
                newReason = 'Device compliance checks have stopped.';
                logger.warn(`Student ${studentMongoId}: DA checkpoint stale (${Math.round(ageMs / 60000)} min old), marking Unverified`);

                // Send a visible, time-sensitive push telling the student to open the app.
                // If they open it, foreground checks resolve everything instantly.
                // If they ignore it, missed-ping escalation catches them.
                // sendVisibleNotification resolves devices from student ObjectIds via
                // DeviceEnrollment itself (devices link through DeviceEnrollment, not a
                // Device.user_id field — see the same pattern at complianceJobs.js:410-425).
                await pushNotificationService.sendVisibleNotification(
                    studentMongoId,
                    'Verify Your Status',
                    'Open Pawse to confirm your device is set up correctly.',
                    { action: 'VERIFY_STATUS', timeSensitive: true }
                );
            }
        } else {
            // No checkpoint timestamp at all — the extension has no DA evidence to
            // trust, so don't default to Compliant (plan 2026-04-01 lines 223-227).
            checkpointStale = true;
            newStatus = 'Unverified';
            newReason = 'Extension heartbeat received but no compliance checkpoint data available.';
        }

        // --- PERMISSION EVALUATION (only if checkpoint isn't stale) ---
        if (!checkpointStale) {
            if (screenTimeStatus !== undefined && screenTimeStatus !== 'approved') {
                // Screen Time revoked — primary compliance signal
                newStatus = 'Non-Compliant';
                newReason = 'Screen Time disabled';

                // Increment daily violation counter (once per disable event, not per heartbeat)
                const prevStatus = enrollment.current_compliance_status?.status;
                if (prevStatus !== 'Non-Compliant') {
                    const todayInSchoolTz = formatInTimeZone(new Date(), school.timezone || 'UTC', 'yyyy-MM-dd');
                    if (enrollment.screen_time_violations_date !== todayInSchoolTz) {
                        enrollment.screen_time_violations_today = 1;
                        enrollment.screen_time_violations_date = todayInSchoolTz;
                    } else {
                        enrollment.screen_time_violations_today = (enrollment.screen_time_violations_today || 0) + 1;
                    }
                    logger.info(`Student ${studentMongoId}: Screen Time violation #${enrollment.screen_time_violations_today} today (extension heartbeat)`);
                }
            } else if (notificationStatus && notificationStatus !== 'authorized' && notificationStatus !== 'provisional') {
                // Notifications disabled — student may be trying to block compliance pings
                newStatus = 'Warning';
                newReason = 'Push notifications disabled - compliance monitoring may be affected.';
                logger.info(`Student ${studentMongoId}: Notifications disabled (${notificationStatus}), flagging as Warning (extension heartbeat)`);
            } else if (locationStatus && locationStatus !== 'authorizedAlways' && locationStatus !== 'authorizedWhenInUse') {
                // Location disabled — campus detection unavailable
                newStatus = 'Warning';
                newReason = 'Location permissions disabled - campus verification unavailable.';
                logger.info(`Student ${studentMongoId}: Location disabled (${locationStatus}), flagging as Warning (extension heartbeat)`);
            }

            // Off-campus override: if Screen Time is approved and device confirmed off-campus, mark Off-Campus
            if (newStatus === 'Compliant' && screenTimeStatus === 'approved' && deviceReportedOnCampus === false) {
                newStatus = 'Off-Campus';
                newReason = 'Device is outside school grounds.';
            }
        }

        // Build sanitized device_info for ComplianceLog (whitelist fields — no raw req.body spread)
        const deviceInfo = {
            source: 'notification_extension',
            lastCheckpointAt,
            screenTimeStatus,
            notificationStatus,
            locationStatus,
            isOnCampus: deviceReportedOnCampus,
            checkpointStale
        };

        // Always create an extension_heartbeat log entry
        await new ComplianceLog({
            user_id: studentMongoId,
            school_id: schoolMongoId,
            event_type: 'extension_heartbeat',
            device_info: { ...deviceInfo, reason: newReason }
        }).save();

        // Status transition handling — notify teacher on first Non-Compliant transition
        const oldStatus = enrollment.current_compliance_status?.status;
        if (oldStatus !== newStatus && newStatus === 'Non-Compliant') {
            notifyTeacherOfRealTimeViolation({
                studentId: studentMongoId,
                schoolId: schoolMongoId,
                reason: newReason
            });
        }

        enrollment.current_compliance_status = {
            status: newStatus,
            reason: newReason,
            last_checked_utc: new Date()
        };

        await enrollment.save();

        logger.debug(`Extension heartbeat processed for student ${studentMongoId}: ${newStatus}`);
        res.status(200).json({
            success: true,
            status: newStatus,
            server_time: Math.floor(Date.now() / 1000)
        });

    } catch (error) {
        logger.error('Error processing extension heartbeat', error);
        res.status(500).json({ message: 'Server error processing extension heartbeat.' });
    }
});

/**
 * @route   POST /api/compliance/setup-complete
 * @desc    Mark device as compliant after completing iOS setup flow
 * @access  Private (requires authentication)
 * @returns {200} Setup completion recorded, device now compliant
 * @returns {404} If no active enrollment found
 * @returns {500} If server error
 * @note    Called by iOS app when setup flow completes (all permissions granted, mappings done)
 * @note    Sets initial Compliant status so teacher dashboard shows green immediately
 */
router.post('/setup-complete', authMiddleware, async (req, res) => {
    try {
        const { mongoId: studentMongoId, schoolMongoId, userType } = req.user;

        // Only student devices should report setup completion
        if (userType !== 'student') {
            return res.status(403).json({ message: 'Only student devices can report setup completion.' });
        }

        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        });

        if (!enrollment) {
            return res.status(404).json({ message: 'No active enrollment found.' });
        }

        // Set initial compliant status
        enrollment.current_compliance_status = {
            status: 'Compliant',
            reason: 'Device setup completed successfully.',
            last_checked_utc: new Date()
        };
        enrollment.last_heartbeat_utc = new Date();
        enrollment.missed_pings_count = 0;
        await enrollment.save();

        // Log the setup completion event
        await new ComplianceLog({
            user_id: studentMongoId,
            school_id: schoolMongoId,
            event_type: 'setup_complete',
            device_info: { reason: 'Initial setup completed' },
        }).save();

        logger.info(`Setup complete for student ${studentMongoId} - now Compliant`);
        res.status(200).json({ message: 'Setup completion recorded. Device is now compliant.' });

    } catch (error) {
        logger.error('Error recording setup completion', error);
        res.status(500).json({ message: 'Server error recording setup completion.' });
    }
});

/**
 * @route   POST /api/compliance/report-violation
 * @desc    Report a compliance violation and notify teacher immediately
 * @access  Private (requires authentication)
 * @param   {string} violationType - Type of violation (screen_time_disabled, vpn_detected, etc.)
 * @param   {string} [reason] - Optional detailed reason
 * @returns {200} Violation reported and teacher notified
 * @returns {400} If violationType missing
 * @returns {500} If server error
 * @note    Called by iOS app when escalation reaches Level 3 (teacher notification)
 */
router.post('/report-violation', authMiddleware, async (req, res) => {
    try {
        const { mongoId: studentMongoId, schoolMongoId, userType } = req.user;

        // Only student devices should report violations
        if (userType !== 'student') {
            return res.status(403).json({ message: 'Only student devices can report violations.' });
        }
        const rawViolationType = req.body.violationType ?? req.body.type;
        const { reason } = req.body;

        if (!rawViolationType) {
            return res.status(400).json({ message: 'Missing required field: violationType.' });
        }

        // Sanitize: only allow known violation types to prevent content injection
        const allowedViolationTypes = ['screen_time_disabled', 'vpn_detected', 'location_spoofing', 'tampering', 'permissions'];
        const violationType = allowedViolationTypes.includes(rawViolationType) ? rawViolationType : 'unknown';

        // Build reason string — sanitize client-supplied reason to prevent content injection
        // into teacher-visible notifications
        let violationReason = (typeof reason === 'string')
            ? reason.substring(0, 200).replace(/[<>]/g, '')
            : null;
        if (!violationReason) {
            switch (violationType) {
                case 'screen_time_disabled':
                    violationReason = 'Screen Time permissions were disabled by student.';
                    break;
                case 'vpn_detected':
                    violationReason = 'VPN detected on device.';
                    break;
                case 'location_spoofing':
                    violationReason = 'Location spoofing suspected.';
                    break;
                default:
                    violationReason = `Compliance violation: ${violationType}`;
            }
        }

        // Log the violation
        await new ComplianceLog({
            user_id: studentMongoId,
            school_id: schoolMongoId,
            event_type: 'violation_reported',
            device_info: { violationType, reason: violationReason },
        }).save();

        // Update enrollment status
        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        });

        if (enrollment) {
            enrollment.current_compliance_status = {
                status: 'Non-Compliant',
                reason: violationReason,
                last_checked_utc: new Date()
            };
            await enrollment.save();
        }

        // Notify teacher in real-time
        await notifyTeacherOfRealTimeViolation({
            studentId: studentMongoId,
            schoolId: schoolMongoId,
            reason: violationReason
        });

        logger.info(`Violation reported for student ${studentMongoId}: ${violationType}`);
        res.status(200).json({ message: 'Violation reported and teacher notified.' });

    } catch (error) {
        logger.error('Error reporting violation', error);
        res.status(500).json({ message: 'Server error reporting violation.' });
    }
});

module.exports = router;
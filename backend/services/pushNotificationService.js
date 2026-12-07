/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file pushNotificationService.js
 * @description Platform-aware push notification service for iOS (APNs) and Android (FCM) student devices
 * @module services/pushNotificationService
 */

const apn = require('@parse/node-apn');
const { getMessaging } = require('./firebaseAdmin');
const User = require('../models/User');
const Device = require('../models/Device');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const ComplianceLog = require('../models/ComplianceLog');
const logger = require('../utils/logger')('Push');

/**
 * APNs error reasons that indicate an invalid/stale DEVICE token
 * These tokens should be removed from the database to prevent future errors
 *
 * @note 'ExpiredProviderToken' is deliberately NOT in this set. It describes the
 * *provider's* JWT (signed from APN_KEY_PATH/APN_KEY_ID/APN_TEAM_ID), not the
 * device's token — every device in the same batch gets it, and treating it as a
 * bad device token would unset perfectly good push tokens en masse. See
 * PROVIDER_ERROR_REASONS below.
 * @constant {Set<string>}
 */
const INVALID_TOKEN_REASONS = new Set([
    'BadDeviceToken',      // Token is malformed or invalid
    'Unregistered',        // Device token is no longer active for the topic
    'DeviceTokenNotForTopic' // Token doesn't match the bundle ID
]);

/**
 * APNs error reasons that describe a fault on OUR side of the connection, not the
 * device's. These must never trigger device-token cleanup; they are surfaced loudly
 * because they mean pushes are failing for every device until an operator acts.
 * @constant {Set<string>}
 */
const PROVIDER_ERROR_REASONS = new Set([
    'ExpiredProviderToken',  // Our APNs JWT aged out — node-apn re-signs and retries
    'InvalidProviderToken',  // Key/team/bundle mismatch — misconfiguration
    'MissingProviderToken'   // No auth key loaded
]);

/**
 * FCM error codes that indicate a stale/invalid registration token
 * @constant {Set<string>}
 */
const FCM_INVALID_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
    'messaging/mismatched-credential'
]);

/**
 * Apple Push Notification (APNs) Provider Configuration
 *
 * Requires the following environment variables:
 * - APN_KEY_PATH: Path to APNs authentication key (.p8 file)
 * - APN_KEY_ID: APNs key ID (10-character string)
 * - APN_TEAM_ID: Apple Developer Team ID
 * - APN_PRODUCTION: 'true' for production APNs server, 'false' for sandbox
 * - APN_BUNDLE_ID: iOS app bundle identifier (e.g., com.PawseApp.PawseStudent)
 */
let apnProvider = null;

/**
 * Lazily initializes the APNs provider on first use.
 * Returns null if APNs environment variables are not configured,
 * allowing the server to start without push notification support.
 */
function getApnProvider() {
    if (apnProvider) return apnProvider;

    if (!process.env.APN_KEY_PATH || !process.env.APN_KEY_ID || !process.env.APN_TEAM_ID) {
        logger.warn('APNs not configured — missing APN_KEY_PATH, APN_KEY_ID, or APN_TEAM_ID');
        return null;
    }

    try {
        apnProvider = new apn.Provider({
            token: {
                key: process.env.APN_KEY_PATH,
                keyId: process.env.APN_KEY_ID,
                teamId: process.env.APN_TEAM_ID
            },
            production: process.env.APN_PRODUCTION === 'true'
        });
        logger.info('APNs provider initialized successfully');
        return apnProvider;
    } catch (err) {
        logger.error('Failed to initialize APNs provider', err);
        return null;
    }
}

// ─── FCM Helpers ───────────────────────────────────────────────────────────────

/**
 * Send a silent FCM data-only message to Android devices (background wake).
 * Data messages are always delivered to the app's onMessageReceived handler,
 * even when the app is in the background.
 *
 * @async
 * @function sendFcmDataMessage
 * @param {string[]} fcmTokens - Array of FCM registration tokens
 * @param {Object} data - Key-value data payload (all values must be strings)
 * @returns {Promise<void>}
 */
async function sendFcmDataMessage(fcmTokens, data) {
    const messaging = getMessaging();
    if (!messaging) {
        logger.debug('FCM: Firebase not initialized — skipping data message');
        return;
    }
    if (!fcmTokens || fcmTokens.length === 0) return;

    try {
        // FCM sendEachForMulticast accepts up to 500 tokens per call
        const message = {
            data: data,
            tokens: fcmTokens,
            android: {
                priority: 'high'
            }
        };

        logger.debug(`FCM: Sending data message to ${fcmTokens.length} Android device(s): action=${data.action}`);
        const response = await messaging.sendEachForMulticast(message);

        logger.debug(`FCM: ${response.successCount} sent, ${response.failureCount} failed`);

        if (response.failureCount > 0) {
            await handleFcmErrors(response.responses, fcmTokens);
        }
    } catch (error) {
        logger.error('FCM: Error sending data message', error);
    }
}

/**
 * Send a visible FCM notification message to Android devices.
 * Displays a notification banner and delivers data payload to the app.
 *
 * @async
 * @function sendFcmAlertMessage
 * @param {string[]} fcmTokens - Array of FCM registration tokens
 * @param {string} title - Notification title
 * @param {string} body - Notification body text
 * @param {Object} data - Key-value data payload (all values must be strings)
 * @returns {Promise<void>}
 */
async function sendFcmAlertMessage(fcmTokens, title, body, data) {
    const messaging = getMessaging();
    if (!messaging) {
        logger.debug('FCM: Firebase not initialized — skipping alert message');
        return;
    }
    if (!fcmTokens || fcmTokens.length === 0) return;

    try {
        const message = {
            notification: {
                title: title,
                body: body
            },
            data: data,
            tokens: fcmTokens,
            android: {
                priority: 'high',
                notification: {
                    channelId: 'pawse_alerts',
                    priority: 'high'
                }
            }
        };

        logger.debug(`FCM: Sending alert to ${fcmTokens.length} Android device(s)`);
        const response = await messaging.sendEachForMulticast(message);

        logger.debug(`FCM: ${response.successCount} sent, ${response.failureCount} failed`);

        if (response.failureCount > 0) {
            await handleFcmErrors(response.responses, fcmTokens);
        }
    } catch (error) {
        logger.error('FCM: Error sending alert message', error);
    }
}

/**
 * Handle FCM send errors and clean up stale registration tokens.
 *
 * Checks each response for invalid token errors and removes them from the database.
 * Also flags enrollments as Non-Compliant for unregistered tokens (app likely deleted).
 *
 * @async
 * @function handleFcmErrors
 * @param {Array} responses - Array of per-message SendResponse objects from sendEachForMulticast
 * @param {string[]} tokens - The original token array (same order as responses)
 * @returns {Promise<{cleaned: number, flagged: number}>}
 */
async function handleFcmErrors(responses, tokens) {
    let cleaned = 0;
    let flagged = 0;

    for (let i = 0; i < responses.length; i++) {
        const resp = responses[i];
        if (resp.success) continue;

        const errorCode = resp.error?.code;
        const token = tokens[i];

        if (errorCode && FCM_INVALID_TOKEN_CODES.has(errorCode)) {
            try {
                const device = await Device.findOne({ push_token: token });
                if (device) {
                    await Device.updateOne(
                        { _id: device._id },
                        { $unset: { push_token: 1 } }
                    );
                    logger.debug(`FCM: Cleaned up invalid token (${errorCode}): ${token.substring(0, 16)}...`);
                    cleaned++;

                    // Flag enrollment as Non-Compliant (app likely deleted)
                    if (errorCode === 'messaging/registration-token-not-registered') {
                        const enrollment = await DeviceEnrollment.findOne({
                            device_id: device._id,
                            enrollment_status: 'active'
                        });

                        if (enrollment) {
                            const previousStatus = enrollment.current_compliance_status?.status;
                            if (previousStatus !== 'Non-Compliant') {
                                enrollment.current_compliance_status = {
                                    status: 'Non-Compliant',
                                    reason: 'App appears to be deleted (FCM token unregistered).',
                                    last_checked_utc: new Date()
                                };
                                await enrollment.save();

                                await new ComplianceLog({
                                    user_id: enrollment.user_id,
                                    school_id: enrollment.school_id,
                                    event_type: 'app_deleted_detected',
                                    device_info: {
                                        reason: 'FCM returned registration-token-not-registered',
                                        previous_status: previousStatus,
                                        token_prefix: token.substring(0, 16)
                                    }
                                }).save();

                                logger.info(`FCM: App deletion detected for enrollment ${enrollment._id} - marked Non-Compliant`);
                                flagged++;
                            }
                        }
                    }
                }
            } catch (cleanupError) {
                logger.error(`FCM: Error cleaning up invalid token`, cleanupError);
            }
        } else {
            logger.error(`FCM: Delivery failed - Token: ${token?.substring(0, 16)}..., Error: ${errorCode || resp.error?.message || 'unknown'}`);
        }
    }

    return { cleaned, flagged };
}

// ─── Platform Splitting Helper ─────────────────────────────────────────────────

/**
 * Split populated enrollments into iOS and Android token groups.
 *
 * @param {Array} enrollments - Populated DeviceEnrollment documents (with device_id populated)
 * @returns {{ iosTokens: string[], androidTokens: string[] }}
 */
function splitTokensByPlatform(enrollments) {
    const iosTokens = [];
    const androidTokens = [];

    for (const enrollment of enrollments) {
        const device = enrollment.device_id;
        if (!device || !device.push_token) continue;

        if (device.platform === 'android') {
            androidTokens.push(device.push_token);
        } else {
            // Default to iOS for backwards compatibility
            iosTokens.push(device.push_token);
        }
    }

    return { iosTokens, androidTokens };
}

// ─── APNs Error Handling (unchanged) ───────────────────────────────────────────

/**
 * Handle failed APNs push notifications and clean up invalid device tokens
 *
 * When APNs returns certain error codes (BadDeviceToken, Unregistered, etc.),
 * the device token is no longer valid and should be removed from the database
 * to prevent future delivery attempts and reduce noise in logs.
 *
 * For 'Unregistered' errors specifically, this also updates the DeviceEnrollment
 * to Non-Compliant status, as this strongly indicates the app was deleted.
 *
 * @async
 * @function handleFailedNotifications
 * @param {Array} failures - Array of failure objects from apnProvider.send()
 * @returns {Promise<{cleaned: number, logged: number, flagged: number}>}
 */
async function handleFailedNotifications(failures) {
    let cleaned = 0;
    let logged = 0;
    let flagged = 0;

    for (const failure of failures) {
        const reason = failure.response?.reason;
        const token = failure.device;

        // Check if this is an invalid token error that requires cleanup
        if (reason && INVALID_TOKEN_REASONS.has(reason)) {
            try {
                // Find the device with this token before removing it
                // We need this to find the associated enrollment
                const device = await Device.findOne({ push_token: token });

                if (device) {
                    // Remove the invalid push token
                    await Device.updateOne(
                        { _id: device._id },
                        { $unset: { push_token: 1 } }
                    );
                    logger.debug(`APNs: Cleaned up invalid token (${reason}): ${token.substring(0, 16)}...`);
                    cleaned++;

                    // For 'Unregistered' errors, also flag the enrollment as Non-Compliant
                    // This indicates the app was likely deleted
                    if (reason === 'Unregistered') {
                        const enrollment = await DeviceEnrollment.findOne({
                            device_id: device._id,
                            enrollment_status: 'active'
                        });

                        if (enrollment) {
                            const previousStatus = enrollment.current_compliance_status?.status;

                            // Only update if not already Non-Compliant (avoid duplicate logs)
                            if (previousStatus !== 'Non-Compliant') {
                                enrollment.current_compliance_status = {
                                    status: 'Non-Compliant',
                                    reason: 'App appears to be deleted (push token unregistered).',
                                    last_checked_utc: new Date()
                                };
                                await enrollment.save();

                                // Log the compliance event
                                await new ComplianceLog({
                                    user_id: enrollment.user_id,
                                    school_id: enrollment.school_id,
                                    event_type: 'app_deleted_detected',
                                    device_info: {
                                        reason: 'APNs returned Unregistered for push token',
                                        previous_status: previousStatus,
                                        token_prefix: token.substring(0, 16)
                                    }
                                }).save();

                                logger.info(`APNs: App deletion detected for enrollment ${enrollment._id} - marked Non-Compliant`);
                                flagged++;
                            }
                        }
                    }
                } else {
                    // Token might be a live_activity_push_token instead
                    const laResult = await Device.updateOne(
                        { live_activity_push_token: token },
                        { $unset: { live_activity_push_token: 1 } }
                    );
                    if (laResult.modifiedCount > 0) {
                        logger.debug(`APNs: Cleaned up invalid Live Activity token (${reason}): ${token.substring(0, 16)}...`);
                        cleaned++;
                    }
                }
            } catch (cleanupError) {
                logger.error('Error cleaning up invalid token', cleanupError);
            }
        } else if (reason && PROVIDER_ERROR_REASONS.has(reason)) {
            // Our credentials, not their token — do NOT touch the device record.
            logger.error(`APNs: PROVIDER error (${reason}) — push delivery is failing for ALL devices until APNs credentials are valid. Device token left intact.`);
            logged++;
        } else {
            // Log non-token-related failures for debugging
            logger.error(`APNs: Delivery failed - Device: ${token.substring(0, 16)}..., Status: ${failure.status}, Reason: ${reason || 'unknown'}`);
            logged++;
        }
    }

    return { cleaned, logged, flagged };
}

// ─── Platform-Aware Notification Functions ─────────────────────────────────────

/**
 * Send silent background notification to student device(s) to trigger policy sync.
 * Platform-aware: sends APNs to iOS devices and FCM data messages to Android devices.
 *
 * @async
 * @function sendSyncNotification
 * @param {mongoose.Types.ObjectId|mongoose.Types.ObjectId[]} studentObjectIds - Single or array of student IDs
 * @returns {Promise<void>}
 */
async function sendSyncNotification(studentObjectIds) {
    try {
        const ids = Array.isArray(studentObjectIds) ? studentObjectIds : [studentObjectIds];
        if (ids.length === 0) {
            logger.debug('No student IDs provided to sendSyncNotification');
            return;
        }

        const enrollments = await DeviceEnrollment.find({
            user_id: { $in: ids },
            enrollment_status: 'active'
        }).populate('device_id');

        if (!enrollments || enrollments.length === 0) {
            logger.debug(`No active devices found for the ${ids.length} student(s) to notify`);
            return;
        }

        const { iosTokens, androidTokens } = splitTokensByPlatform(enrollments);

        if (iosTokens.length === 0 && androidTokens.length === 0) {
            logger.debug(`The ${ids.length} student(s) have active devices, but none have a push token`);
            return;
        }

        logger.info(`Sending sync notification to ${iosTokens.length} iOS + ${androidTokens.length} Android device(s) for ${ids.length} student(s)`);

        // Send to both platforms in parallel
        const promises = [];

        if (iosTokens.length > 0) {
            const notification = new apn.Notification();
            notification.topic = process.env.APN_BUNDLE_ID;
            notification.pushType = 'background';
            notification.contentAvailable = 1;
            notification.payload = { 'action': 'FORCE_POLICY_SYNC' };
            notification.priority = 5;

            promises.push(
                getApnProvider()?.send(notification, iosTokens)?.then(async (result) => {
                    logger.debug(`APNs: ${result.sent.length} sent, ${result.failed.length} failed`);
                    if (result.failed.length > 0) {
                        result.failed.forEach(f => {
                            logger.debug(`APNs: FAILED - Token: ${f.device?.substring(0, 16)}..., Status: ${f.status}, Reason: ${f.response?.reason || 'none'}`);
                        });
                        const { cleaned } = await handleFailedNotifications(result.failed);
                        if (cleaned > 0) logger.debug(`APNs: Cleaned up ${cleaned} invalid device token(s)`);
                    }
                })
            );
        }

        if (androidTokens.length > 0) {
            promises.push(
                sendFcmDataMessage(androidTokens, { action: 'FORCE_POLICY_SYNC' })
            );
        }

        await Promise.all(promises);

    } catch (error) {
        logger.error('General error sending sync notification', error);
    }
}

/**
 * Sends a compliance ping to a student's enrolled device(s).
 * Platform-aware: an alert push over APNs to iOS, an FCM data message to Android.
 *
 * **iOS** — a visible (alert) push. Unlike the silent `sendHeartbeatRequest()`,
 * this uses `pushType: 'alert'` with `priority: 10` and `mutable-content: 1`.
 * Alert pushes are NOT throttled by iOS (no 2-3/hour cap) and trigger the
 * UNNotificationServiceExtension even when the app is force-quit. The extension
 * reads App Group state and POSTs compliance data back to the backend.
 * `apns-collapse-id` ensures the student sees at most one notification in
 * Notification Center — each ping replaces the previous one.
 *
 * **Android** — a high-priority FCM data message carrying `action:
 * REQUEST_HEARTBEAT`, which `PawseFcmService.onMessageReceived` dispatches to
 * `HeartbeatScheduler.sendHeartbeatNow("push_request")` — a forced, rate-limit
 * bypassing heartbeat. Silent by design: Android's always-on foreground service
 * already heartbeats every 5 minutes in school hours, so the ping is a nudge for
 * a starved timer, not the primary signal, and needs no visible notification.
 *
 * @note This function resolves devices itself rather than accepting bare tokens.
 * A token string carries no platform, so a token-taking signature cannot route by
 * platform — which is exactly how Android FCM tokens ended up at APNs, drawing
 * `BadDeviceToken` and getting deleted as invalid (audit D9/D10).
 *
 * @async
 * @function sendCompliancePing
 * @param {mongoose.Types.ObjectId|string} studentId - The student's MongoDB user ID
 * @param {object} periodInfo - Current period context
 * @param {string} periodInfo.periodName - e.g., "Period 3"
 * @param {string} [periodInfo.className] - e.g., "English"
 * @returns {Promise<{ios: number, android: number}>} Devices targeted per platform
 *   (counted at dispatch, not delivery — a token can still fail downstream)
 */
async function sendCompliancePing(studentId, periodInfo = {}) {
    const pinged = { ios: 0, android: 0 };

    try {
        const enrollments = await DeviceEnrollment.find({
            user_id: studentId,
            enrollment_status: 'active'
        }).populate('device_id');

        if (!enrollments || enrollments.length === 0) {
            logger.debug(`Compliance ping: no active enrollment for student ${studentId}`);
            return pinged;
        }

        const { iosTokens, androidTokens } = splitTokensByPlatform(enrollments);

        if (iosTokens.length === 0 && androidTokens.length === 0) {
            logger.debug(`Compliance ping: student ${studentId} has an active enrollment but no push token`);
            return pinged;
        }

        const { periodName = 'Class', className = '' } = periodInfo;
        const promises = [];

        if (iosTokens.length > 0) {
            const provider = getApnProvider();
            if (provider) {
                const bodyText = className ? `${periodName} — ${className}` : periodName;

                const notification = new apn.Notification();
                notification.topic = process.env.APN_BUNDLE_ID;
                notification.pushType = 'alert';
                notification.priority = 10;
                notification.collapseId = `pawse-compliance-${studentId}`;
                notification.mutableContent = true;
                notification.alert = {
                    title: 'Pawse',
                    body: bodyText
                };
                // Custom payload for the Notification Service Extension
                notification.payload = {
                    periodName,
                    className,
                    compliancePing: true
                };

                pinged.ios = iosTokens.length;
                promises.push(
                    Promise.allSettled(
                        iosTokens.map(token => provider.send(notification, token))
                    ).then(async (results) => {
                        const failedTokens = [];
                        for (const result of results) {
                            if (result.status === 'fulfilled' && result.value.failed?.length > 0) {
                                failedTokens.push(...result.value.failed);
                            }
                        }
                        if (failedTokens.length > 0) {
                            await handleFailedNotifications(failedTokens);
                        }
                    })
                );
            }
        }

        if (androidTokens.length > 0) {
            pinged.android = androidTokens.length;
            promises.push(
                sendFcmDataMessage(androidTokens, { action: 'REQUEST_HEARTBEAT' })
            );
        }

        await Promise.all(promises);
        return pinged;

    } catch (error) {
        logger.error(`Error sending compliance ping to student ${studentId}`, error);
        return pinged;
    }
}

/**
 * Send sync notifications to pre-fetched enrolled devices
 *
 * Like sendSyncNotification but accepts already-populated enrollment documents,
 * avoiding a redundant DeviceEnrollment query. Used by the morning deletion
 * detection job which already has the enrollments loaded.
 *
 * @async
 * @function sendSyncNotificationToEnrollments
 * @param {Array<Object>} enrollments - DeviceEnrollment documents with populated device_id
 * @returns {Promise<void>}
 */
async function sendSyncNotificationToEnrollments(enrollments) {
    try {
        if (!enrollments || enrollments.length === 0) {
            logger.debug('No enrollments provided to sendSyncNotificationToEnrollments');
            return;
        }

        const { iosTokens, androidTokens } = splitTokensByPlatform(enrollments);

        if (iosTokens.length === 0 && androidTokens.length === 0) {
            logger.debug(`${enrollments.length} enrollment(s) have no push tokens`);
            return;
        }

        logger.info(`Morning ping: Sending sync to ${iosTokens.length} iOS + ${androidTokens.length} Android device(s)`);

        const promises = [];

        if (iosTokens.length > 0) {
            const notification = new apn.Notification();
            notification.topic = process.env.APN_BUNDLE_ID;
            notification.pushType = 'background';
            notification.contentAvailable = 1;
            notification.payload = { 'action': 'FORCE_POLICY_SYNC' };
            notification.priority = 5;

            promises.push(
                getApnProvider()?.send(notification, iosTokens)?.then(async (result) => {
                    logger.debug(`Morning ping APNs: ${result.sent.length} sent, ${result.failed.length} failed`);
                    if (result.failed.length > 0) {
                        const { cleaned } = await handleFailedNotifications(result.failed);
                        if (cleaned > 0) logger.info(`Morning ping: Cleaned ${cleaned} invalid token(s) (app likely deleted)`);
                    }
                })
            );
        }

        if (androidTokens.length > 0) {
            promises.push(
                sendFcmDataMessage(androidTokens, { action: 'FORCE_POLICY_SYNC' })
            );
        }

        await Promise.all(promises.filter(Boolean));
    } catch (error) {
        logger.error('Error in sendSyncNotificationToEnrollments', error);
    }
}

/**
 * Send a heartbeat request to student device(s).
 * Platform-aware: sends APNs to iOS devices and FCM data messages to Android devices.
 *
 * @async
 * @function sendHeartbeatRequest
 * @param {mongoose.Types.ObjectId|mongoose.Types.ObjectId[]} studentObjectIds - Student ID(s)
 * @returns {Promise<void>}
 */
async function sendHeartbeatRequest(studentObjectIds) {
    try {
        const ids = Array.isArray(studentObjectIds) ? studentObjectIds : [studentObjectIds];
        if (ids.length === 0) {
            logger.debug('No student IDs provided to sendHeartbeatRequest');
            return;
        }

        const enrollments = await DeviceEnrollment.find({
            user_id: { $in: ids },
            enrollment_status: 'active'
        }).populate('device_id');

        if (!enrollments || enrollments.length === 0) {
            logger.debug('No active devices found for heartbeat request');
            return;
        }

        const { iosTokens, androidTokens } = splitTokensByPlatform(enrollments);

        if (iosTokens.length === 0 && androidTokens.length === 0) {
            logger.debug('No push tokens available for heartbeat request');
            return;
        }

        logger.info(`Sending heartbeat request to ${iosTokens.length} iOS + ${androidTokens.length} Android device(s)`);

        const promises = [];

        if (iosTokens.length > 0) {
            const notification = new apn.Notification();
            notification.topic = process.env.APN_BUNDLE_ID;
            notification.pushType = 'background';
            notification.contentAvailable = 1;
            notification.payload = { 'action': 'REQUEST_HEARTBEAT' };
            notification.priority = 5;

            promises.push(
                getApnProvider()?.send(notification, iosTokens)?.then(async (result) => {
                    if (result.failed.length > 0) {
                        const { cleaned } = await handleFailedNotifications(result.failed);
                        if (cleaned > 0) logger.debug(`APNs: Cleaned up ${cleaned} invalid device token(s) from heartbeat request`);
                    }
                    if (result.sent.length > 0) {
                        logger.debug(`APNs: Heartbeat requests sent to ${result.sent.length} iOS devices`);
                    }
                })
            );
        }

        if (androidTokens.length > 0) {
            promises.push(
                sendFcmDataMessage(androidTokens, { action: 'REQUEST_HEARTBEAT' })
            );
        }

        await Promise.all(promises);

    } catch (error) {
        logger.error('Error sending heartbeat request', error);
    }
}

/**
 * Send a visible alert notification to student device(s).
 * Platform-aware: sends APNs alert to iOS and FCM notification to Android.
 *
 * @async
 * @function sendVisibleNotification
 * @param {mongoose.Types.ObjectId|mongoose.Types.ObjectId[]} studentObjectIds - Student ID(s)
 * @param {string} title - Notification title
 * @param {string} body - Notification body text
 * @param {Object} [options] - Optional configuration
 * @param {boolean} [options.timeSensitive=false] - If true, notification breaks through Focus modes (iOS only)
 * @param {Object} [options.data={}] - Custom payload data for app to process
 * @returns {Promise<void>}
 */
async function sendVisibleNotification(studentObjectIds, title, body, options = {}) {
    const { timeSensitive = false, data = {} } = options;
    try {
        const ids = Array.isArray(studentObjectIds) ? studentObjectIds : [studentObjectIds];
        if (ids.length === 0) {
            logger.debug('No student IDs provided to sendVisibleNotification');
            return;
        }

        const enrollments = await DeviceEnrollment.find({
            user_id: { $in: ids },
            enrollment_status: 'active'
        }).populate('device_id');

        if (!enrollments || enrollments.length === 0) {
            logger.debug('No active devices found for visible notification');
            return;
        }

        const { iosTokens, androidTokens } = splitTokensByPlatform(enrollments);

        if (iosTokens.length === 0 && androidTokens.length === 0) {
            logger.debug('No push tokens available for visible notification');
            return;
        }

        const priorityLabel = timeSensitive ? 'TIME-SENSITIVE' : 'normal';
        // The title is not logged: it can name a person ("School announcement
        // from <sender>"), and names are encrypted everywhere else.
        logger.info(`Sending ${priorityLabel} visible notification to ${iosTokens.length} iOS + ${androidTokens.length} Android device(s): action=${data.action || 'none'}`);

        const promises = [];

        if (iosTokens.length > 0) {
            const notification = new apn.Notification();
            notification.topic = process.env.APN_BUNDLE_ID;
            notification.pushType = 'alert';
            notification.priority = 10;
            notification.sound = 'default';
            notification.alert = { title, body };
            notification.interruptionLevel = timeSensitive ? 'time-sensitive' : 'active';
            notification.payload = {
                action: data.action || 'EXCEPTION_NOTIFICATION',
                ...data
            };

            promises.push(
                getApnProvider()?.send(notification, iosTokens)?.then(async (result) => {
                    if (result.failed.length > 0) {
                        const { cleaned } = await handleFailedNotifications(result.failed);
                        if (cleaned > 0) logger.debug(`APNs: Cleaned up ${cleaned} invalid device token(s) from visible notification`);
                    }
                    if (result.sent.length > 0) {
                        logger.debug(`APNs: Visible notification sent to ${result.sent.length} iOS devices`);
                    }
                })
            );
        }

        if (androidTokens.length > 0) {
            // Convert data values to strings for FCM
            const fcmData = {};
            for (const [key, value] of Object.entries(data)) {
                fcmData[key] = String(value);
            }
            if (!fcmData.action) fcmData.action = 'EXCEPTION_NOTIFICATION';

            promises.push(
                sendFcmAlertMessage(androidTokens, title, body, fcmData)
            );
        }

        await Promise.all(promises);

    } catch (error) {
        logger.error('Error sending visible notification', error);
    }
}

// ─── iOS-Only Functions (Live Activities) ──────────────────────────────────────

/**
 * Send Live Activity update to student device(s)
 *
 * Updates the Live Activity on the student's lock screen and Dynamic Island
 * with current period information. Uses APNs liveactivity push type.
 * iOS-only — Android devices don't support Live Activities.
 *
 * @async
 * @function sendLiveActivityUpdate
 * @param {string} pushToken - The Live Activity-specific push token
 * @param {Object} contentState - The updated content state for the Live Activity
 * @returns {Promise<void>}
 */
async function sendLiveActivityUpdate(pushToken, contentState) {
    try {
        if (!pushToken) {
            logger.debug('No Live Activity push token provided');
            return;
        }

        const notification = new apn.Notification();
        notification.topic = `${process.env.APN_BUNDLE_ID}.push-type.liveactivity`;
        notification.priority = 10;

        const originalHeaders = notification.headers.bind(notification);
        notification.headers = function() {
            const headers = originalHeaders();
            headers['apns-push-type'] = 'liveactivity';
            return headers;
        };

        notification.payload = {
            'aps': {
                'timestamp': Math.floor(Date.now() / 1000),
                'event': 'update',
                'content-state': contentState,
                'relevance-score': 100
            }
        };

        logger.debug(`Sending Live Activity update for period: ${contentState.periodName}`);

        const provider = getApnProvider();
        if (!provider) { logger.warn('APNs not available — skipping Live Activity update'); return; }
        const result = await provider.send(notification, [pushToken]);

        if (result.failed.length > 0) {
            await handleFailedNotifications(result.failed);
        } else {
            logger.info('Live Activity update sent successfully');
        }

    } catch (error) {
        logger.error('Error sending Live Activity update', error);
    }
}

/**
 * End a Live Activity
 *
 * Sends an end event to dismiss the Live Activity from the lock screen.
 * iOS-only.
 *
 * @async
 * @function endLiveActivity
 * @param {string} pushToken - The Live Activity-specific push token
 * @param {Object} [finalState] - Optional final state to display before dismissal
 * @returns {Promise<void>}
 */
async function endLiveActivity(pushToken, finalState = null) {
    try {
        if (!pushToken) {
            logger.debug('No Live Activity push token provided for end');
            return;
        }

        const notification = new apn.Notification();
        notification.topic = `${process.env.APN_BUNDLE_ID}.push-type.liveactivity`;
        notification.priority = 10;

        const originalHeaders = notification.headers.bind(notification);
        notification.headers = function() {
            const headers = originalHeaders();
            headers['apns-push-type'] = 'liveactivity';
            return headers;
        };

        const payload = {
            'aps': {
                'timestamp': Math.floor(Date.now() / 1000),
                'event': 'end',
                'dismissal-date': Math.floor(Date.now() / 1000) + 60
            }
        };

        if (finalState) {
            payload.aps['content-state'] = finalState;
        }

        notification.payload = payload;

        logger.info('Sending Live Activity end event');

        const provider = getApnProvider();
        if (!provider) { logger.warn('APNs not available — skipping Live Activity end'); return; }
        const result = await provider.send(notification, [pushToken]);

        if (result.failed.length > 0) {
            await handleFailedNotifications(result.failed);
        } else {
            logger.info('Live Activity end event sent successfully');
        }

    } catch (error) {
        logger.error('Error ending Live Activity', error);
    }
}

/**
 * Send an exception notification via Live Activity (iOS-only)
 *
 * @async
 * @function sendExceptionNotification
 * @param {mongoose.Types.ObjectId} studentObjectId - Student's MongoDB _id
 * @param {Object} exceptionInfo - Information about the granted exception
 * @returns {Promise<void>}
 */
async function sendExceptionNotification(studentObjectId, exceptionInfo) {
    try {
        if (!studentObjectId) {
            logger.debug('No student ID provided for exception notification');
            return;
        }

        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentObjectId,
            enrollment_status: 'active'
        }).populate('device_id');

        if (!enrollment || !enrollment.device_id) {
            logger.debug(`No active device found for student ${studentObjectId} for exception notification`);
            return;
        }

        const liveActivityToken = enrollment.device_id.live_activity_push_token;
        if (!liveActivityToken) {
            logger.debug(`No Live Activity push token for student ${studentObjectId}. App may not have an active Live Activity`);
            return;
        }

        const now = new Date();
        const expiryTime = new Date(exceptionInfo.expiryTime);
        const remainingMs = expiryTime.getTime() - now.getTime();
        const remainingMinutes = Math.max(0, Math.floor(remainingMs / 60000));
        const timeRemaining = remainingMinutes < 60
            ? `${remainingMinutes} min`
            : `${Math.floor(remainingMinutes / 60)}h ${remainingMinutes % 60}m`;

        let exceptionDescription;
        switch (exceptionInfo.exceptionType) {
            case 'allow_all':
                exceptionDescription = 'Full access granted';
                break;
            case 'allow_specific':
                exceptionDescription = exceptionInfo.reason || 'Specific apps allowed';
                break;
            default:
                exceptionDescription = 'Exception active';
        }

        const startTimestamp = exceptionInfo.startTime
            ? Math.floor(new Date(exceptionInfo.startTime).getTime() / 1000)
            : Math.floor(now.getTime() / 1000);
        const endTimestamp = Math.floor(expiryTime.getTime() / 1000);

        const contentState = {
            periodName: exceptionInfo.periodName || 'Current Period',
            timeRemaining: timeRemaining,
            startTime: startTimestamp,
            endTime: endTimestamp,
            isRestricted: false,
            statusText: 'Exception Active',
            teacherName: exceptionInfo.teacherName || null,
            periodNumber: exceptionInfo.periodNumber || null,
            policyName: null,
            activeException: exceptionDescription
        };

        logger.info(`Sending Live Activity exception notification for student ${studentObjectId}: ${exceptionDescription}`);

        await sendLiveActivityUpdate(liveActivityToken, contentState);

    } catch (error) {
        logger.error('Error sending exception notification', error);
    }
}

/**
 * Send emergency override Live Activity updates to all students at a school (iOS-only)
 *
 * @async
 * @function sendEmergencyOverrideLiveActivity
 * @param {mongoose.Types.ObjectId[]} studentObjectIds - Array of student MongoDB _ids
 * @param {boolean} isActive - Whether emergency override is active
 * @returns {Promise<number>} Number of Live Activity updates sent
 */
async function sendEmergencyOverrideLiveActivity(studentObjectIds, isActive) {
    try {
        if (!studentObjectIds || studentObjectIds.length === 0) {
            logger.debug('No student IDs provided for emergency Live Activity update');
            return 0;
        }

        const enrollments = await DeviceEnrollment.find({
            user_id: { $in: studentObjectIds },
            enrollment_status: 'active'
        }).populate('device_id');

        const liveActivityTokens = enrollments
            .map(e => e.device_id?.live_activity_push_token)
            .filter(token => token);

        if (liveActivityTokens.length === 0) {
            logger.debug('No Live Activity tokens found for emergency override update');
            return 0;
        }

        logger.info(`Sending emergency override Live Activity update to ${liveActivityTokens.length} device(s). Active: ${isActive}`);

        if (isActive) {
            const now = Math.floor(Date.now() / 1000);
            const contentState = {
                periodName: 'Emergency Mode',
                timeRemaining: '',
                startTime: now,
                endTime: now + (24 * 60 * 60),
                isRestricted: false,
                statusText: 'All Apps Allowed',
                teacherName: null,
                periodNumber: null,
                policyName: null,
                activeException: 'Emergency override active'
            };

            const updatePromises = liveActivityTokens.map(token =>
                sendLiveActivityUpdate(token, contentState)
            );
            await Promise.all(updatePromises);
        } else {
            const now = Math.floor(Date.now() / 1000);
            const endPromises = liveActivityTokens.map(token =>
                endLiveActivity(token, {
                    periodName: 'Emergency Ended',
                    timeRemaining: '',
                    startTime: now,
                    endTime: now + 60,
                    isRestricted: false,
                    statusText: 'Normal mode restored',
                    teacherName: null,
                    periodNumber: null,
                    policyName: null,
                    activeException: null
                })
            );
            await Promise.all(endPromises);
        }

        logger.info(`Emergency Live Activity updates sent to ${liveActivityTokens.length} devices`);
        return liveActivityTokens.length;

    } catch (error) {
        logger.error('Error sending emergency override Live Activity updates', error);
        return 0;
    }
}

module.exports = {
    sendSyncNotification,
    sendSyncNotificationToEnrollments,
    sendCompliancePing,
    sendVisibleNotification,
    sendLiveActivityUpdate,
    endLiveActivity,
    sendHeartbeatRequest,
    sendExceptionNotification,
    sendEmergencyOverrideLiveActivity
};

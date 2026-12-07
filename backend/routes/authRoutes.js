/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file authRoutes.js
 * @description Authentication and authorization endpoints - login, registration, token management
 * @route /api/auth
 */

const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const User = require('../models/User');
const School = require('../models/School');
const Device = require('../models/Device');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const AuditLog = require('../models/AuditLog');
const RefreshToken = require('../models/RefreshToken');
const { v4: uuidv4 } = require('uuid');
const emailService = require('../services/emailService');
const speakeasy = require('speakeasy');
const TrustedDevice = require('../models/TrustedDevice');
const rateLimit = require('express-rate-limit');
const authMiddleware = require('../middleware/authMiddleware');
const { completeLogin, hasAcceptedCurrentTerms } = require('../utils/loginHelper');
const { LOCKED_OUT_STATUSES, isLockedOut } = require('../utils/accountStatus');
const logger = require('../utils/logger')('Auth');
const { pii } = require('../utils/logger');
const { isLocalEnvironment } = require('../utils/runtimeEnvironment');
const LEGAL_VERSIONS = require('../config/legalVersions');
const { issueStudentAccessToken, rotateRefreshToken, revokeAllTokensForUser, STAFF_REFRESH_TOKEN_TTL_MS } = require('../utils/tokenService');

/**
 * Identifier checks for the unauthenticated phone endpoints. The app-wide
 * operator guard refuses "$" keys, but a JSON list passes it, and Mongoose
 * casts a list on a text field into "any of these" ($in): one request could
 * try thousands of phone ids at once. Lookups take only plain strings.
 */
const isText = value => typeof value === 'string' && value.length > 0;
const isOptionalText = value => value == null || typeof value === 'string';
const PLATFORMS = ['ios', 'android'];
const { refreshIpLimiter, refreshTokenLimiter } = require('../middleware/refreshRateLimit');

/**
 * Rate limiters for authentication endpoints.
 * Strict: login, MFA verification, onboarding (brute-force targets)
 * Email: forgot-password, resend-mfa (trigger outbound emails)
 */
const strictAuthLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again later.' }
});

const emailAuthLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests. Please try again later.' }
});

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_TIME = 15 * 60 * 1000;

/**
 * POST /api/auth/verify-onboarding
 *
 * Verify student onboarding credentials before device registration
 * Used by iOS app during initial setup flow
 *
 * Lookup priority:
 * 1. By student_id_school in student_details
 * 2. By EdLink identifiers (sis_id or state_id)
 * 3. By onboarding_code alone (fallback for students without ID)
 *
 * @body {string} school_id - School's public identifier
 * @body {string} onboarding_code - Student's unique 6-character onboarding code
 * @body {string} [student_id_school] - Optional student ID for faster lookup
 *
 * @returns {200} Student info for confirmation
 * @returns {403} Invalid onboarding code
 * @returns {404} School or student not found
 * @returns {409} Student already registered
 */
router.post('/verify-onboarding', strictAuthLimiter, async (req, res) => {
    try {
        const { school_id, student_id_school, onboarding_code } = req.body;

        if (!school_id || !onboarding_code) {
            return res.status(400).json({ message: 'Missing required fields: school_id and onboarding_code.' });
        }
        if (!isText(school_id) || !isText(onboarding_code) || !isOptionalText(student_id_school)) {
            return res.status(400).json({ message: 'school_id, onboarding_code and student_id_school must be text.' });
        }

        const school = await School.findOne({ school_id: school_id, active: true });
        if (!school) {
            logger.debug(`Onboarding: school not found or inactive`, { school_id });
            return res.status(404).json({ message: 'School not found or is not active.' });
        }


        let userToEnroll;

        if (student_id_school) {
            userToEnroll = await User.findOne({
                $or: [
                    { school_id: school._id },
                    { primary_school_id: school._id },
                    { school_ids: school._id }
                ],
                'student_details.student_id_school': student_id_school,
                'user_type': 'student'
            });

            if (!userToEnroll) {
                userToEnroll = await User.findOne({
                    $or: [
                        { school_id: school._id },
                        { primary_school_id: school._id },
                        { school_ids: school._id }
                    ],
                    'user_type': 'student',
                    'edlink_identifiers': {
                        $elemMatch: {
                            type: { $in: ['sis_id', 'state_id'] },
                            value: student_id_school
                        }
                    }
                });
            }
        }

        if (!userToEnroll) {
            userToEnroll = await User.findOne({
                $or: [
                    { school_id: school._id },
                    { primary_school_id: school._id },
                    { school_ids: school._id }
                ],
                'user_type': 'student',
                'student_details.onboarding_code': onboarding_code.toUpperCase()
            });
        }

        if (!userToEnroll || userToEnroll.student_details.onboarding_code !== onboarding_code.toUpperCase()) {
            logger.debug('Onboarding: student not found or code mismatch', { school_id });
            return res.status(400).json({ message: 'Invalid student ID or onboarding code. Please check your information and try again.' });
        }

        if (userToEnroll.student_details.onboarding_code_used || userToEnroll.account_status === 'active') {
            return res.status(409).json({ message: 'This student account has already been registered. Please contact your administrator.' });
        }

        // A suspended or deactivated student stays out until an admin lets them
        // back in; an unused setup code used to register them straight to
        // 'active'. Checked after the code matches, so status is never revealed
        // to someone without one.
        if (isLockedOut(userToEnroll.account_status)) {
            return res.status(403).json({ message: 'This account is not active. Contact your administrator.' });
        }

        logger.info('Onboarding verified', { studentId: userToEnroll._id, school_id });

        // Generate signed session token to prevent registration bypass
        // Only someone who completed verification can call /register
        const onboardingSessionToken = jwt.sign(
            { mongoId: userToEnroll._id, purpose: 'onboarding' },
            process.env.JWT_SECRET,
            { expiresIn: '10m' }
        );

        res.status(200).json({
            userId: userToEnroll.user_id,
            firstName: userToEnroll.first_name,
            lastName: userToEnroll.last_name,
            gradeLevel: userToEnroll.student_details?.grade_level || 'N/A',
            onboarding_session_token: onboardingSessionToken
        });

    } catch (error) {
        logger.error('Onboarding verification error', error);
        res.status(500).json({ message: 'Server error during verification.' });
    }
});

/**
 * POST /api/auth/register
 *
 * Complete student registration and device enrollment
 * Called after successful verify-onboarding
 *
 * Creates or updates Device record, creates DeviceEnrollment, activates student account,
 * and returns JWT tokens for app authentication
 *
 * @body {string} userId - Student's user_id from verify-onboarding response
 * @body {string} platform_device_id - iOS device UDID or identifier
 * @body {string} platform - Device platform (ios, android)
 * @body {string} device_model - Device model name (e.g., "iPhone 14 Pro")
 * @body {string} os_version - Operating system version
 * @body {string} [push_token] - APNs push notification token
 * @body {string} [student_id_school] - Optional student ID (legacy)
 *
 * @returns {201} Registration successful with access/refresh tokens
 * @returns {404} User or school not found
 * @returns {409} Student already registered
 */
router.post('/register', strictAuthLimiter, async (req, res) => {
    try {
        const {
            student_id_school,
            userId,
            platform_device_id,
            platform,
            device_model,
            os_version,
            push_token,
            onboarding_session_token,
            has_cellular_plan
        } = req.body;

        if (!userId || !platform_device_id || !platform || !device_model || !os_version) {
            return res.status(400).json({ message: 'Missing required fields for final registration.' });
        }
        if (![userId, platform_device_id, device_model, os_version].every(isText)
            || !PLATFORMS.includes(platform) || !isOptionalText(push_token)) {
            return res.status(400).json({ message: 'Device fields must be text, and platform ios or android.' });
        }

        // Verify onboarding session token (prevents registration bypass)
        if (!onboarding_session_token) {
            return res.status(403).json({ message: 'Registration requires onboarding verification. Please start over.' });
        }
        let decodedOnboarding;
        try {
            decodedOnboarding = jwt.verify(onboarding_session_token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
            if (decodedOnboarding.purpose !== 'onboarding') {
                return res.status(403).json({ message: 'Invalid session token. Please start over.' });
            }
        } catch (tokenErr) {
            return res.status(403).json({ message: 'Session expired. Please verify your onboarding code again.' });
        }

        const userToEnroll = await User.findOne({ user_id: userId });
        if (userToEnroll && !userToEnroll._id.equals(decodedOnboarding.mongoId)) {
            return res.status(403).json({ message: 'Session token does not match this user. Please start over.' });
        }
        if (!userToEnroll) {
            return res.status(404).json({ message: 'User to enroll not found. Please start over.' });
        }

        const school = await School.findById(userToEnroll.school_id);
        if (!school) {
            return res.status(404).json({ message: 'Associated school not found.' });
        }

        if (isLockedOut(userToEnroll.account_status)) {
            return res.status(403).json({ message: 'This account is not active. Contact your administrator.' });
        }

        if (userToEnroll.account_status === 'active') {
            logger.warn(`Registration attempt for already active student`, { studentId: userToEnroll._id });
            return res.status(409).json({ message: 'This account is already set up on another device. If you have a new phone, ask your teacher to regenerate your setup code.' });
        }

        userToEnroll.student_details.onboarding_code_used = true;

        let device = await Device.findOne({ platform_device_id: platform_device_id });
        if (!device) {
            device = new Device({
                platform_device_id: platform_device_id,
                platform: platform,
                device_model: device_model,
                os_version: os_version,
                push_token: push_token,
                has_cellular_plan: has_cellular_plan !== false,
                management_status: 'pending_enrollment'
            });
            logger.debug('Creating new device record', { deviceId: device.device_record_id });
        } else {
            logger.debug('Found existing device record', { deviceId: device.device_record_id });
            device.os_version = os_version;
            device.platform = platform;
            device.device_model = device_model;
            device.has_cellular_plan = has_cellular_plan !== false;
            if (push_token) device.push_token = push_token;
        }

        const newEnrollment = new DeviceEnrollment({
            user_id: userToEnroll._id,
            device_id: device._id,
            school_id: school._id,
            enrollment_status: 'active',
            verification_method: 'student_id_match'
        });

        await device.save();
        newEnrollment.device_id = device._id;
        await newEnrollment.save();

        userToEnroll.enrollment_ids.push(newEnrollment._id);
        userToEnroll.account_status = 'active';
        await userToEnroll.save();

        device.management_status = 'enrolled';
        device.active_enrollment_id = newEnrollment._id;
        await device.save();

        logger.info('Student registered and device enrolled', { studentId: userToEnroll._id, deviceId: device.device_record_id });

        const newRefreshToken = new RefreshToken({
            token: uuidv4(),
            user_id: userToEnroll._id,
            expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
        });
        await newRefreshToken.save();

        const jwtSecret = process.env.JWT_SECRET;
        if (!jwtSecret) {
            logger.error('FATAL: JWT_SECRET is not defined in .env file');
            return res.status(500).json({ message: 'Server configuration error (JWT).' });
        }

        // Carries the `tv` revocation claim — see utils/tokenService.js
        const accessToken = issueStudentAccessToken(userToEnroll, school, newEnrollment.enrollment_id);

        res.status(201).json({
            message: 'Student registration and device enrollment successful.',
            accessToken: accessToken,
            refreshToken: newRefreshToken.token,
            user: { userId: userToEnroll.user_id, firstName: userToEnroll.first_name, lastName: userToEnroll.last_name, schoolId: school.school_id },
            device: { deviceRecordId: device.device_record_id }
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: 'This student account has already been registered.' });
        }
        logger.error('Registration error', error);
        if (error.name === 'ValidationError') {
            return res.status(400).json({ message: 'Invalid registration data. Please check your information and try again.' });
        }
        res.status(500).json({ message: 'Server error during registration.' });
    }
});

/**
 * POST /api/auth/reconnect-device
 *
 * Re-establish a student session for a previously enrolled device after app reinstall.
 * Used by Android's ANDROID_ID reconnection flow — when a student reinstalls the app,
 * the ANDROID_ID persists so the device can recover its session without re-scanning a QR code.
 *
 * Security: ANDROID_ID is scoped to the app signing key. The strictAuthLimiter and a
 * per-device 5-minute cooldown mitigate brute-force enumeration.
 *
 * @body {string} platform_device_id - Platform device identifier (ANDROID_ID on Android)
 * @body {string} platform - Device platform ('ios' or 'android')
 * @body {string} [device_model] - Device model name (e.g., "Pixel 8")
 * @body {string} [os_version] - Operating system version
 * @body {string} [push_token] - Push notification token
 *
 * @returns {200} Reconnect successful with new access/refresh tokens and user info
 * @returns {400} Missing required fields
 * @returns {403} Account suspended
 * @returns {404} Device not found, no active enrollment, or user not found
 * @returns {429} Reconnect cooldown active (attempted within last 5 minutes)
 */
router.post('/reconnect-device', strictAuthLimiter, async (req, res) => {
    try {
        const { platform_device_id, platform, device_model, os_version, push_token } = req.body;

        if (!platform_device_id || !platform) {
            return res.status(400).json({ message: 'Missing required fields: platform_device_id and platform.' });
        }
        if (!isText(platform_device_id) || !PLATFORMS.includes(platform)
            || ![device_model, os_version, push_token].every(isOptionalText)) {
            return res.status(400).json({ message: 'Device fields must be text, and platform ios or android.' });
        }

        // 1. Find device by platform identifier
        const device = await Device.findOne({ platform_device_id, platform });
        if (!device || !device.active_enrollment_id) {
            logger.debug('Reconnect: device not found or no active enrollment', { platform_device_id, platform });
            return res.status(404).json({ message: 'No enrolled device found for this identifier.' });
        }

        // 2. Reconnect cooldown: prevent rapid reconnect attempts (5 minute window)
        if (device.last_reconnect_at) {
            const msSinceLastReconnect = Date.now() - device.last_reconnect_at.getTime();
            if (msSinceLastReconnect < 5 * 60 * 1000) {
                const secondsRemaining = Math.ceil((5 * 60 * 1000 - msSinceLastReconnect) / 1000);
                logger.warn('Reconnect: cooldown active', { platform_device_id, secondsRemaining });
                return res.status(429).json({
                    message: `Reconnect attempted too recently. Please wait ${secondsRemaining} seconds before trying again.`
                });
            }
        }

        // 3. Find the active enrollment
        const enrollment = await DeviceEnrollment.findById(device.active_enrollment_id);
        if (!enrollment || enrollment.enrollment_status !== 'active') {
            logger.debug('Reconnect: enrollment not active', { enrollmentId: device.active_enrollment_id });
            return res.status(404).json({ message: 'No active enrollment found for this device.' });
        }

        // 4. Find the user and populate school
        const user = await User.findById(enrollment.user_id).populate('school_id');
        if (!user) {
            logger.debug('Reconnect: user not found', { userId: enrollment.user_id });
            return res.status(404).json({ message: 'User associated with this device was not found.' });
        }

        if (isLockedOut(user.account_status)) {
            logger.warn('Reconnect: locked-out account attempt', { userId: user._id, status: user.account_status });
            return res.status(403).json({ message: 'This account is not active. Please contact your administrator.' });
        }

        const school = user.school_id;

        // 5. Update device info and set reconnect timestamp
        if (device_model) device.device_model = device_model;
        if (os_version) device.os_version = os_version;
        if (push_token) device.push_token = push_token;
        device.last_check_in = new Date();
        device.last_reconnect_at = new Date();
        await device.save();

        // 6. Reset compliance state on enrollment
        enrollment.missed_pings_count = 0;
        enrollment.current_compliance_status = {
            status: 'Pending',
            reason: 'Device reconnected after app reinstall',
            last_checked_utc: new Date()
        };
        enrollment.last_heartbeat_utc = new Date();
        await enrollment.save();

        logger.info('Device reconnected successfully', { userId: user._id, deviceId: device.device_record_id });

        // 7. Issue new refresh token (90-day expiry)
        const newRefreshToken = new RefreshToken({
            token: uuidv4(),
            user_id: user._id,
            expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
        });
        await newRefreshToken.save();

        const jwtSecret = process.env.JWT_SECRET;
        if (!jwtSecret) {
            logger.error('FATAL: JWT_SECRET is not defined in .env file');
            return res.status(500).json({ message: 'Server configuration error (JWT).' });
        }

        // 8. Issue new access token with standard student payload + revocation claim
        const accessToken = issueStudentAccessToken(user, school, enrollment.enrollment_id);

        res.status(200).json({
            message: 'Device reconnected successfully.',
            accessToken,
            refreshToken: newRefreshToken.token,
            user: {
                userId: user.user_id,
                firstName: user.first_name,
                lastName: user.last_name,
                gradeLevel: user.student_details?.grade_level || 'N/A',
                schoolId: school.school_id,
                schoolName: school.school_name
            },
            device: { deviceRecordId: device.device_record_id }
        });

    } catch (error) {
        logger.error('Device reconnect error', error);
        res.status(500).json({ message: 'Server error during device reconnection.' });
    }
});

/**
 * POST /api/auth/refresh-student-token
 *
 * Refresh student access token using long-lived refresh token
 * Revokes all device enrollments if refresh token is expired/invalid (security measure)
 *
 * @body {string} refreshToken - Refresh token from registration or previous refresh
 *
 * @returns {200} New access token, plus the refresh token to store going forward
 * @returns {401} Refresh token missing
 * @returns {403} Refresh token invalid/expired
 *
 * @note Rate limited per-refresh-token rather than per-IP. Schools NAT hundreds
 *       of student devices behind one address, and the shared strictAuthLimiter
 *       (30 req/15 min) would 429 most of them — which both mobile clients treat
 *       as a dead session, forcing QR re-enrollment.
 * @note The response always includes `refreshToken`, a NEW value the client must
 *       persist: the presented token is retired. See utils/tokenService.js.
 * @note Presenting the SAME token twice inside the reuse grace
 *       is answered 200 with the same pair rather than 403 — two processes on one
 *       device share a refresh token and race each other. Outside the grace it is
 *       a replay and takes the 403. See `rotateRefreshToken`.
 */
router.post('/refresh-student-token', refreshIpLimiter, refreshTokenLimiter, async (req, res) => {
    try {
        const { refreshToken } = req.body;
        // A string, never an object: see middleware/rejectQueryOperators.js.
        if (!refreshToken || typeof refreshToken !== 'string') {
            return res.status(401).json({ message: 'Refresh token is required.' });
        }

        const storedToken = await RefreshToken.findOne({ token: refreshToken });

        if (!storedToken || storedToken.expires_at < new Date()) {
            // Clean up the expired token if it exists, but do NOT revoke enrollments.
            // Enrollment revocation is an admin/teacher action, not an automatic
            // side effect of token expiry (e.g., phone off over summer break).
            if (storedToken) {
                await storedToken.deleteOne();
            }
            return res.status(403).json({ message: 'Refresh token is invalid or expired. Please re-register.' });
        }

        const user = await User.findById(storedToken.user_id).populate('school_id');
        if (!user) {
            return res.status(403).json({ message: 'User for token not found.' });
        }
        if (isLockedOut(user.account_status)) {
            return res.status(403).json({ message: 'This account is not active. Please contact your administrator.' });
        }
        // Students only. A staff refresh token presented here used to come back
        // as an access token with the staff role and the student lifetime.
        // Checked before rotation, so the token stays usable where it belongs.
        if (user.user_type !== 'student') {
            return res.status(403).json({ message: 'Refresh token is invalid or expired. Please re-register.' });
        }

        // Claim the refresh token BEFORE minting an access token, so a replayed
        // token cannot walk away with a fresh session.
        const activeRefreshToken = await rotateRefreshToken(storedToken);
        if (!activeRefreshToken) {
            return res.status(403).json({ message: 'Refresh token is invalid or expired. Please re-register.' });
        }

        const newAccessToken = issueStudentAccessToken(user, user.school_id);

        res.status(200).json({
            accessToken: newAccessToken,
            refreshToken: activeRefreshToken.token
        });

    } catch (error) {
        logger.error('Student token refresh error', error);
        res.status(500).json({ message: 'Server error during token refresh.' });
    }
});

/**
 * POST /api/auth/device-transfer
 *
 * Transfer a student's enrollment to a new device without requiring a new QR code.
 * Used when a student gets a new phone (clone or fresh setup with iCloud recovery).
 * The student must already be authenticated via their existing JWT or a refreshed token.
 *
 * @body {string} platform_device_id - New device's identifier (IDFV on iOS, ANDROID_ID on Android)
 * @body {string} platform - 'ios' or 'android'
 * @body {string} device_model - Device model name
 * @body {string} os_version - Operating system version
 * @body {string} [push_token] - New device's push notification token
 *
 * @returns {200} Transfer successful with updated enrollment info
 * @returns {400} Missing required fields
 * @returns {404} No active enrollment found
 */
router.post('/device-transfer', authMiddleware, async (req, res) => {
    // Students only: a staff account has no device enrollment to move.
    if (req.user.userType !== 'student') {
        return res.status(403).json({ message: 'Only students can transfer a device.' });
    }
    const { platform_device_id, platform, device_model, os_version, push_token } = req.body;
    if (![platform_device_id, platform, device_model, os_version].every(isText)
        || !PLATFORMS.includes(platform)
        || !isOptionalText(push_token)) {
        return res.status(400).json({ message: 'Missing required device fields.' });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const studentMongoId = req.user.mongoId;

        // Find the student's active enrollment
        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        }).session(session);

        if (!enrollment) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ message: 'No active enrollment found for this student.' });
        }

        // Capture old device ID for logging before we overwrite it
        const oldDeviceMongoId = enrollment.device_id;

        // Mark old device as unenrolled
        if (oldDeviceMongoId) {
            await Device.findByIdAndUpdate(oldDeviceMongoId, {
                $set: { management_status: 'unenrolled' },
                $unset: { active_enrollment_id: '' }
            }, { session });
        }

        // Create or update the new device record
        let newDevice = await Device.findOne({ platform_device_id }).session(session);

        // Never take over a phone that is actively enrolled to another student:
        // its device id would otherwise be all it takes to redirect that
        // student's compliance pushes and enrollment to the caller.
        if (newDevice && newDevice.active_enrollment_id
            && String(newDevice.active_enrollment_id) !== String(enrollment._id)) {
            const holder = await DeviceEnrollment.findOne({
                _id: newDevice.active_enrollment_id,
                enrollment_status: 'active'
            }).select('user_id').session(session).lean();
            if (holder && String(holder.user_id) !== String(studentMongoId)) {
                await session.abortTransaction();
                session.endSession();
                return res.status(409).json({ message: 'This device is enrolled to another account.' });
            }
        }

        if (!newDevice) {
            newDevice = new Device({
                platform_device_id,
                platform,
                device_model,
                os_version,
                push_token: push_token || null,
                management_status: 'enrolled'
            });
        } else {
            newDevice.platform = platform;
            newDevice.device_model = device_model;
            newDevice.os_version = os_version;
            if (push_token) newDevice.push_token = push_token;
            newDevice.management_status = 'enrolled';
        }

        newDevice.active_enrollment_id = enrollment._id;
        await newDevice.save({ session });

        // Point enrollment to the new device
        enrollment.device_id = newDevice._id;
        await enrollment.save({ session });

        await session.commitTransaction();
        session.endSession();

        logger.info('Device transfer completed', {
            studentId: studentMongoId,
            oldDeviceId: oldDeviceMongoId,
            newDeviceId: newDevice.device_record_id
        });

        res.status(200).json({
            message: 'Device transfer successful.',
            device: { deviceRecordId: newDevice.device_record_id }
        });

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        logger.error('Device transfer error', error);
        res.status(500).json({ message: 'Server error during device transfer.' });
    }
});

/**
 * POST /api/auth/check-account-status
 *
 * Email-first login flow - check if account exists and its status
 * Automatically sends setup email if account is pending verification
 *
 * @body {string} email - Email address to check
 *
 * @returns {200} Account status: 'pending_verification' (with setup email sent) or 'active'
 * @returns {403} Account suspended/inactive
 * @returns {404} No account found
 */
router.post('/check-account-status', strictAuthLimiter, async (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.status(400).json({ message: 'Email is required.' });
        }

        const user = await User.findOne({
            email_address: email.toLowerCase(),
            user_type: { $in: ['teacher', 'admin', 'super_admin'] }
        });

        if (!user) {
            // Constant-time response to prevent enumeration via timing
            await bcrypt.hash('timing-pad', 10);
            return res.status(200).json({
                status: 'not_found',
                message: 'If an account exists with this email, a setup link has been sent. Otherwise, please check your email or contact your administrator.'
            });
        }

        if (user.account_status === 'pending_verification') {
            const setupToken = crypto.randomBytes(32).toString('hex');
            user.password_reset_token = crypto.createHash('sha256').update(setupToken).digest('hex');
            user.password_reset_expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
            await user.save();

            // Send email silently — don't reveal account state to client
            await emailService.sendPasswordResetEmail(user.email_address, setupToken);

            return res.status(200).json({
                status: 'not_found',
                message: 'If an account exists with this email, a setup link has been sent. Otherwise, please check your email or contact your administrator.'
            });
        }

        if (user.account_status === 'active') {
            // Check if user has passkeys registered
            const userWithPasskeys = await User.findById(user._id).select('+passkey_credentials');
            const hasPasskeys = userWithPasskeys?.passkey_credentials?.length > 0;

            return res.status(200).json({
                status: 'active',
                has_passkeys: hasPasskeys
            });
        }

        return res.status(200).json({
            status: 'not_found',
            message: 'If an account exists, you can proceed to log in.'
        });

    } catch (error) {
        logger.error('Check account status error', error);
        res.status(500).json({ message: 'Server error checking account status.' });
    }
});

/**
 * POST /api/auth/login
 *
 * Authenticate teachers, admins, and super_admins
 *
 * Security features:
 * - Brute force protection: 5 failed attempts = 15 minute account lock
 * - Email-based MFA for admins/super_admins (unless trusted device)
 * - No MFA for teachers (simpler workflow)
 * - Trusted device cookies (30 days) bypass MFA
 *
 * Flow for admins/super_admins:
 * 1. Password validated → Generate MFA code → Send email → Return mfa_token
 * 2. Frontend calls /login/verify-mfa with code → Complete login
 *
 * Flow for teachers:
 * 1. Password validated → Complete login immediately
 *
 * @body {string} email - Email address
 * @body {string} password - Password
 * @cookie {string} [trusted_device_token] - Optional trusted device token
 *
 * @returns {200} Login successful with tokens (teachers + admins with trusted device)
 * @returns {200} MFA required response with mfa_token (admins/super_admins without trusted device)
 * @returns {401} Invalid credentials
 * @returns {403} Account locked or access denied
 */
router.post('/login', strictAuthLimiter, async (req, res) => {
    try {
        const { email, password } = req.body;
        const { trusted_device_token } = req.cookies;

        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required.' });
        }

        const user = await User.findOne({ email_address: email.toLowerCase() }).select('+password_hash +failed_login_attempts +lock_until');

        if (!user) {
            return res.status(401).json({ message: 'Invalid credentials.' });
        }

        if (user.lock_until && user.lock_until > Date.now()) {
            const remainingTime = Math.ceil((user.lock_until - Date.now()) / 60000);
            logger.warn('Login attempt on locked account', { email: pii.email(email.toLowerCase()), remainingMinutes: remainingTime });
            return res.status(403).json({
                message: `Account is locked due to too many failed login attempts. Please try again in ${remainingTime} minutes.`
            });
        }

        const isMatch = await bcrypt.compare(password, user.password_hash);

        if (!isMatch) {
            user.failed_login_attempts += 1;

            if (user.failed_login_attempts >= MAX_LOGIN_ATTEMPTS) {
                user.lock_until = Date.now() + LOCK_TIME;
                logger.warn('Account locked after failed attempts', { email: pii.email(email.toLowerCase()), attempts: user.failed_login_attempts });
            }

            await user.save();

            // Log failed login attempt
            const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;
            await new AuditLog({
                performing_user_id: user._id,
                school_id: user.school_id,
                action_type: 'LOGIN_FAILED',
                details: {
                    email: email.toLowerCase(),
                    reason: 'invalid_password',
                    attempt_number: user.failed_login_attempts,
                    account_locked: user.failed_login_attempts >= MAX_LOGIN_ATTEMPTS,
                    ip_address: clientIp
                }
            }).save();

            return res.status(401).json({ message: 'Invalid credentials.' });
        }

        // Checked only after the password matches, so status is never revealed
        // to someone who does not already hold the credential.
        if (isLockedOut(user.account_status)) {
            return res.status(403).json({ message: 'This account is not active. Contact your administrator.' });
        }

        const clientIpForLogin = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;

        if (user.user_type === 'teacher' || user.user_type === 'admin' || user.user_type === 'super_admin') {
            if (typeof trusted_device_token === 'string' && trusted_device_token) {
                const trustedDevice = await TrustedDevice.findOne({ token: trusted_device_token, user_id: user._id });
                if (trustedDevice && trustedDevice.expires_at > new Date()) {
                    const school = await School.findById(user.school_id);
                    return await completeLogin(res, user, school, clientIpForLogin);
                }
            }

            const mfaCode = speakeasy.totp({
                secret: speakeasy.generateSecret({ length: 20 }).base32,
                encoding: 'base32',
                step: 600,
            });

            const salt = await bcrypt.genSalt(10);
            user.mfa_code = await bcrypt.hash(mfaCode, salt);
            user.mfa_code_expires = new Date(Date.now() + 10 * 60 * 1000);
            user.mfa_attempts = 0;
            await user.save();

            await emailService.sendMfaCodeEmail(user.email_address, mfaCode);

            const mfaToken = jwt.sign({ mongoId: user._id, purpose: 'mfa' }, process.env.JWT_SECRET, { expiresIn: '10m' });

            return res.status(200).json({
                mfa_required: true,
                mfa_token: mfaToken
            });
        }

        return res.status(403).json({ message: 'Access denied for this user type.' });

    } catch (error) {
        logger.error('Login error', error);
        res.status(500).json({ message: 'Server error during login.' });
    }
});

/**
 * POST /api/auth/login/verify-mfa
 *
 * Verify MFA code for teacher/admin/super_admin login
 * Creates trusted device cookie on successful verification (30-day expiry)
 *
 * @body {string} mfa_token - Short-lived token from /login endpoint
 * @body {string} mfa_code - 6-digit code from email
 *
 * @returns {200} Login successful with access/refresh tokens and trusted device cookie
 * @returns {401} Invalid/expired MFA code or token
 */
router.post('/login/verify-mfa', strictAuthLimiter, async (req, res) => {
    try {
        const { mfa_token, mfa_code } = req.body;
        if (!mfa_token || !mfa_code) {
            return res.status(400).json({ message: 'MFA token and code are required.' });
        }

        const decoded = jwt.verify(mfa_token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
        if (decoded.purpose !== 'mfa') {
            return res.status(401).json({ message: 'Invalid MFA token.' });
        }
        const user = await User.findById(decoded.mongoId).select('+mfa_code +mfa_code_expires +mfa_attempts');

        if (!user || !user.mfa_code || user.mfa_code_expires < new Date()) {
            return res.status(401).json({ message: 'MFA code is invalid or has expired. Please try logging in again.' });
        }

        const isMatch = await bcrypt.compare(mfa_code, user.mfa_code);

        if (!isMatch) {
            user.mfa_attempts = (user.mfa_attempts || 0) + 1;
            if (user.mfa_attempts >= 5) {
                user.mfa_code = undefined;
                user.mfa_code_expires = undefined;
                user.mfa_attempts = undefined;
                await user.save();
                return res.status(401).json({ message: 'Too many failed attempts. Please log in again to receive a new code.' });
            }
            await user.save();
            return res.status(401).json({ message: `Invalid MFA code. ${5 - user.mfa_attempts} attempt(s) remaining.` });
        }

        user.mfa_code = undefined;
        user.mfa_code_expires = undefined;
        user.mfa_attempts = undefined;
        await user.save();

        // Refuse a locked-out account before remembering this device: the
        // remembered-device record and cookie used to be written first, and
        // completeLogin refused only afterwards.
        if (isLockedOut(user.account_status)) {
            return res.status(403).json({ message: 'This account is not active. Contact your administrator.' });
        }

        const newTrustedDevice = new TrustedDevice({ user_id: user._id });
        await newTrustedDevice.save();

        res.cookie('trusted_device_token', newTrustedDevice.token, {
            httpOnly: true,
            secure: !isLocalEnvironment(),
            sameSite: 'strict',
            maxAge: 30 * 24 * 60 * 60 * 1000
        });

        const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;
        return await completeLogin(res, user, await School.findById(user.school_id), clientIp);

    } catch (error) {
        if (error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError') {
            return res.status(401).json({ message: 'MFA token has expired. Please log in again.' });
        }
        logger.error('MFA verification error', error);
        res.status(500).json({ message: 'Server error during MFA verification.' });
    }
});

/**
 * POST /api/auth/login/resend-mfa
 *
 * Resend MFA code using existing mfa_token.
 * Generates a new code, resets attempt counter, and extends the 10-minute window.
 *
 * @body {string} mfa_token - Short-lived token from /login endpoint
 *
 * @returns {200} New MFA code sent with fresh mfa_token
 * @returns {401} Invalid or expired mfa_token
 */
router.post('/login/resend-mfa', emailAuthLimiter, async (req, res) => {
    try {
        const { mfa_token } = req.body;
        if (!mfa_token) {
            return res.status(400).json({ message: 'MFA token is required.' });
        }

        const decoded = jwt.verify(mfa_token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
        if (decoded.purpose !== 'mfa') {
            return res.status(401).json({ message: 'Invalid MFA token.' });
        }
        const user = await User.findById(decoded.mongoId);

        if (!user) {
            return res.status(401).json({ message: 'Invalid MFA token. Please log in again.' });
        }

        const mfaCode = speakeasy.totp({
            secret: speakeasy.generateSecret({ length: 20 }).base32,
            encoding: 'base32',
            step: 600,
        });

        const salt = await bcrypt.genSalt(10);
        user.mfa_code = await bcrypt.hash(mfaCode, salt);
        user.mfa_code_expires = new Date(Date.now() + 10 * 60 * 1000);
        user.mfa_attempts = 0;
        await user.save();

        await emailService.sendMfaCodeEmail(user.email_address, mfaCode);

        const newMfaToken = jwt.sign({ mongoId: user._id, purpose: 'mfa' }, process.env.JWT_SECRET, { expiresIn: '10m' });

        return res.status(200).json({
            message: 'A new verification code has been sent to your email.',
            mfa_token: newMfaToken
        });

    } catch (error) {
        if (error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError') {
            return res.status(401).json({ message: 'MFA token has expired. Please log in again.' });
        }
        logger.error('MFA resend error', error);
        res.status(500).json({ message: 'Server error while resending MFA code.' });
    }
});

/**
 * POST /api/auth/refresh-token
 *
 * Refresh access token for teachers/admins using long-lived refresh token
 *
 * @body {string} refresh_token - Refresh token from login
 *
 * @returns {200} New access token (8-hour expiry), plus the refresh token to store
 * @returns {401} Refresh token missing
 * @returns {403} Refresh token invalid/expired or user not found
 *
 * @note Rate limited per-refresh-token rather than per-IP — see the note on
 *       /refresh-student-token for why the shared IP limiter is unsafe here.
 * @note Rotation and its reuse grace apply here too: see the note on
 *       /refresh-student-token and `rotateRefreshToken`.
 */
router.post('/refresh-token', refreshIpLimiter, refreshTokenLimiter, async (req, res) => {
    try {
        const { refresh_token: refreshToken } = req.body;
        // A string, never an object: see middleware/rejectQueryOperators.js.
        if (!refreshToken || typeof refreshToken !== 'string') {
            return res.status(401).json({ message: 'Refresh token is required.' });
        }

        const storedToken = await RefreshToken.findOne({ token: refreshToken });

        if (!storedToken || storedToken.expires_at < new Date()) {
            return res.status(403).json({ message: 'Refresh token is invalid or expired.' });
        }

        const user = await User.findById(storedToken.user_id);
        if (!user) {
            return res.status(403).json({ message: 'User for token not found.' });
        }
        if (isLockedOut(user.account_status)) {
            return res.status(403).json({ message: 'This account is not active. Contact your administrator.' });
        }
        // Staff only; students renew through /refresh-student-token.
        if (user.user_type === 'student') {
            return res.status(403).json({ message: 'Refresh token is invalid or expired.' });
        }

        const school = await School.findById(user.school_id);

        const jwtSecret = process.env.JWT_SECRET;
        const payload = {
            userId: user.user_id,
            mongoId: user._id,
            userType: user.user_type,
            schoolId: school ? school.school_id : null,
            schoolMongoId: school ? school._id : null,
            // Revocation claim — see utils/tokenService.js
            tv: user.token_version || 0
        };
        // Claim the refresh token BEFORE minting an access token, so a replayed
        // token cannot walk away with a fresh session.
        const activeRefreshToken = await rotateRefreshToken(storedToken);
        if (!activeRefreshToken) {
            return res.status(403).json({ message: 'Refresh token is invalid or expired.' });
        }

        const newAccessToken = jwt.sign(payload, jwtSecret, { expiresIn: '8h' });

        res.status(200).json({
            access_token: newAccessToken,
            refresh_token: activeRefreshToken.token
        });

    } catch (error) {
        logger.error('Token refresh error', error);
        res.status(500).json({ message: 'Server error during token refresh.' });
    }
});

/**
 * GET /api/auth/validate-invite/:token
 *
 * Validate an invite or password reset token without setting password
 * Used by frontend to show account setup page with pre-filled user info
 *
 * Checks both invite_token and password_reset_token fields
 *
 * @param {string} token - Raw token from email link
 *
 * @returns {200} Token valid with user info and token type
 * @returns {400} Token invalid or expired
 */
router.get('/validate-invite/:token', strictAuthLimiter, async (req, res) => {
    try {
        const { token } = req.params;
        if (!token) {
            return res.status(400).json({ message: 'Token is required.' });
        }

        const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

        let user = await User.findOne({
            invite_token: hashedToken,
            invite_token_expires: { $gt: Date.now() }
        }).populate('school_id', 'school_name');

        let tokenType = 'invite';

        if (!user) {
            user = await User.findOne({
                password_reset_token: hashedToken,
                password_reset_expires: { $gt: Date.now() }
            }).populate('school_id', 'school_name');
            tokenType = 'password_reset';
        }

        if (!user) {
            return res.status(400).json({
                valid: false,
                message: 'Token is invalid or has expired.'
            });
        }

        // Mask PII — the user already knows who they are (they clicked the email link)
        const maskEmail = (email) => {
            const [local, domain] = email.split('@');
            return `${local[0]}${'*'.repeat(Math.max(local.length - 2, 1))}${local.length > 1 ? local[local.length - 1] : ''}@${domain}`;
        };

        res.status(200).json({
            valid: true,
            tokenType,
            user: {
                firstName: user.first_name[0] + '***',
                lastName: user.last_name,
                email: maskEmail(user.email_address),
                userType: user.user_type,
                schoolName: user.school_id?.school_name || 'Unknown School'
            }
        });

    } catch (error) {
        logger.error('Error validating invite token', error);
        res.status(500).json({ message: 'Server error validating token.' });
    }
});

/**
 * POST /api/auth/set-initial-password
 *
 * Set password for new account (invite flow) or reset password (forgot password flow)
 * Automatically logs user in after successful password set
 *
 * Password requirements:
 * - Minimum 8 characters
 * - At least one number
 * - At least one special character
 *
 * For new admins without schools, responds with next_action: 'redirect_to_setup'
 * to guide them through EdLink integration
 *
 * @body {string} token - Raw token from email link
 * @body {string} password - New password meeting requirements
 *
 * @returns {200} Password set successfully with access/refresh tokens
 * @returns {400} Token invalid/expired or password doesn't meet requirements
 */
router.post('/set-initial-password', strictAuthLimiter, async (req, res) => {
    try {
        const { token, password } = req.body;
        if (!token || !password) {
            return res.status(400).json({ message: 'Token and password are required.' });
        }

        const passwordRegex = /^(?=.*[0-9])(?=.*[!@#$%^&*(),.?":{}|<>]).{8,}$/;
        if (!passwordRegex.test(password)) {
            return res.status(400).json({ message: 'Password must be at least 8 characters long and contain at least one number and one special character.' });
        }

        const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

        let user = await User.findOne({
            invite_token: hashedToken,
            invite_token_expires: { $gt: Date.now() }
        }).select('+invite_token +invite_token_expires');

        let isInvite = !!user;

        if (!user) {
            user = await User.findOne({
                password_reset_token: hashedToken,
                password_reset_expires: { $gt: Date.now() }
            }).select('+password_reset_token +password_reset_expires');
        }

        if (!user) {
            return res.status(400).json({ message: 'Token is invalid or has expired.' });
        }

        // A reset link must not double as an un-suspend button: this used to set
        // any account to 'active'. Reinstatement is an administrator's action.
        if (isLockedOut(user.account_status)) {
            return res.status(403).json({ message: 'This account is not active. Contact your administrator.' });
        }

        const salt = await bcrypt.genSalt(10);
        user.password_hash = await bcrypt.hash(password, salt);
        user.account_status = 'active';
        user.auth_method = 'password';

        if (isInvite) {
            user.invite_token = undefined;
            user.invite_token_expires = undefined;
            user.invite_accepted_at = new Date();
        } else {
            user.password_reset_token = undefined;
            user.password_reset_expires = undefined;
        }

        user.last_login = new Date();

        await user.save();

        // Log password reset completion (not initial invite setup)
        if (!isInvite && user.school_id) {
            await new AuditLog({
                performing_user_id: user._id,
                target_user_id: user._id,
                school_id: user.school_id,
                action_type: 'PASSWORD_RESET_COMPLETED',
                details: { email: user.email_address }
            }).save();
        }

        let school = null;
        if (user.school_id) {
            school = await School.findById(user.school_id);
        }

        // A new password ends every existing session: bumping token_version
        // refuses access tokens already issued (an intruder's included), and
        // the refresh tokens are deleted. The session handed out below carries
        // the new version.
        user.token_version = await revokeAllTokensForUser(user._id, 'password set');
        await TrustedDevice.deleteMany({ user_id: user._id });
        const newRefreshToken = new RefreshToken({
            token: uuidv4(),
            user_id: user._id,
            expires_at: new Date(Date.now() + STAFF_REFRESH_TOKEN_TTL_MS)
        });
        await newRefreshToken.save();

        const jwtSecret = process.env.JWT_SECRET;
        const payload = {
            userId: user.user_id,
            mongoId: user._id,
            userType: user.user_type,
            schoolId: school?.school_id || null,
            schoolMongoId: school?._id || null,
            // Revocation claim — see utils/tokenService.js
            tv: user.token_version || 0
        };
        const accessToken = jwt.sign(payload, jwtSecret, { expiresIn: '8h' });

        const responseData = {
            message: 'Password set and login successful.',
            accessToken,
            refreshToken: newRefreshToken.token,
            user: {
                userId: user.user_id,
                firstName: user.first_name,
                lastName: user.last_name,
                email: user.email_address,
                schoolId: school?.school_id || null,
                userType: user.user_type,
                account_status: user.account_status,
                termsAccepted: hasAcceptedCurrentTerms(user),
            },
        };

        if (user.school_id) {
            const studentCount = await User.countDocuments({ school_id: user.school_id, user_type: 'student' });
            if (studentCount === 0) {
                responseData.next_action = 'redirect_to_setup';
            }
        }

        res.status(200).json(responseData);

    } catch (error) {
        logger.error('Error setting password', error);
        res.status(500).json({ message: 'Server error setting password.' });
    }
});

/**
 * POST /api/auth/forgot-password
 *
 * Initiate password reset flow for teachers and admins
 * Generates reset token and sends email with reset link
 *
 * Always returns success to prevent email enumeration attacks
 *
 * @body {string} email - Email address for password reset
 *
 * @returns {200} Generic success message (whether account exists or not)
 */
router.post('/forgot-password', emailAuthLimiter, async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ message: 'Email address is required.' });
        }

        const user = await User.findOne({
            email_address: email.toLowerCase(),
            user_type: { $in: ['teacher', 'admin'] },
            account_status: { $nin: LOCKED_OUT_STATUSES }
        });

        if (user) {
            const resetToken = crypto.randomBytes(32).toString('hex');
            user.password_reset_token = crypto.createHash('sha256').update(resetToken).digest('hex');
            user.password_reset_expires = new Date(Date.now() + 24 * 60 * 60 * 1000);

            await user.save();
            await emailService.sendPasswordResetEmail(user.email_address, resetToken);

            // Log password reset request
            await new AuditLog({
                performing_user_id: user._id,
                target_user_id: user._id,
                school_id: user.school_id,
                action_type: 'PASSWORD_RESET_REQUESTED',
                details: { email: user.email_address }
            }).save();
        }

        res.status(200).json({ message: 'If an account with that email exists, a password reset link has been sent.' });

    } catch (error) {
        logger.error('Forgot password error', error);
        res.status(200).json({ message: 'If an account with that email exists, a password reset link has been sent.' });
    }
});

/**
 * POST /api/auth/logout
 *
 * Server-side logout - revokes refresh tokens and trusted device cookies
 * Prevents intercepted tokens from being used after logout
 *
 * @header {string} Authorization - Bearer access token
 * @body {string} [refresh_token] - Refresh token to revoke (optional, all tokens for user are revoked)
 *
 * @returns {200} Logout successful
 */
router.post('/logout', authMiddleware, async (req, res) => {
    try {
        const userId = req.user.mongoId;

        // Log out everywhere: refuse every access token already issued and
        // delete every refresh token. Deleting only the refresh tokens left
        // each access token working until it expired (8 hours for staff).
        await revokeAllTokensForUser(userId, 'logout');

        // Revoke all trusted device records for this user
        await TrustedDevice.deleteMany({ user_id: userId });

        // Clear trusted device cookie
        res.clearCookie('trusted_device_token', {
            httpOnly: true,
            secure: !isLocalEnvironment(),
            sameSite: 'strict'
        });

        res.status(200).json({ message: 'Logged out successfully.' });
    } catch (error) {
        logger.error('Logout error', error);
        res.status(500).json({ message: 'Server error during logout.' });
    }
});

/**
 * GET /api/auth/legal-versions
 *
 * Returns current legal document versions so the portal can check if re-acceptance is needed
 */
router.get('/legal-versions', (req, res) => {
    res.json(LEGAL_VERSIONS);
});

/**
 * POST /api/auth/accept-terms
 *
 * Records the user's acceptance of legal documents.
 * Admins must accept: terms, dpa, direct_notice
 * Teachers must accept: terms
 */
router.post('/accept-terms', authMiddleware, async (req, res) => {
    try {
        const user = await User.findById(req.user.mongoId);
        if (!user) {
            return res.status(404).json({ message: 'User not found.' });
        }

        const now = new Date();
        const userType = user.user_type;

        if (!user.legal_acceptances) {
            user.legal_acceptances = {};
        }

        // All users accept terms
        user.legal_acceptances.terms = {
            accepted_at: now,
            version: LEGAL_VERSIONS.terms
        };

        // Admins also accept DPA and Direct Notice
        if (userType === 'admin') {
            user.legal_acceptances.dpa = {
                accepted_at: now,
                version: LEGAL_VERSIONS.dpa
            };
            user.legal_acceptances.direct_notice = {
                accepted_at: now,
                version: LEGAL_VERSIONS.direct_notice
            };
        }

        await user.save();

        logger.info(`Legal terms accepted by ${userType} ${user.email_address}`);

        res.json({
            message: 'Legal terms accepted.',
            legal_acceptances: user.legal_acceptances
        });
    } catch (error) {
        logger.error('Error accepting terms', error);
        res.status(500).json({ message: 'Server error accepting terms.' });
    }
});

module.exports = router;

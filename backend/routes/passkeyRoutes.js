/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file passkeyRoutes.js
 * @description WebAuthn passkey registration and authentication endpoints
 * @route /api/auth/passkey
 */

const express = require('express');
const router = express.Router();
const {
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
} = require('@simplewebauthn/server');
const User = require('../models/User');
const School = require('../models/School');
const AuditLog = require('../models/AuditLog');
const authMiddleware = require('../middleware/authMiddleware');
const { completeLogin } = require('../utils/loginHelper');
const rateLimit = require('express-rate-limit');
const logger = require('../utils/logger')('Passkey');

// WebAuthn configuration — auto-detect localhost in development
const IS_DEV = require('../utils/runtimeEnvironment').isLocalEnvironment();
const RP_NAME = process.env.WEBAUTHN_RP_NAME || 'Pawse Portal';
const RP_ID = IS_DEV ? 'localhost' : (process.env.WEBAUTHN_RP_ID || 'localhost');
const ORIGIN = IS_DEV ? 'http://localhost:5173' : (process.env.WEBAUTHN_ORIGIN || 'http://localhost:5173');
const CHALLENGE_TIMEOUT = 5 * 60 * 1000; // 5 minutes

const passkeyAuthLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many passkey attempts. Please try again later.' }
});

// Request logger for debugging
router.use((req, res, next) => {
    logger.debug(`${req.method} ${req.originalUrl}`);
    next();
});

/**
 * GET /api/auth/passkey/
 * List the authenticated user's registered passkeys
 *
 * @returns {Object[]} passkeys - Array of passkey metadata
 */
router.get('/', authMiddleware, async (req, res) => {
    try {
        const user = await User.findById(req.user.mongoId).select('+passkey_credentials');
        if (!user) return res.status(404).json({ message: 'User not found.' });

        const passkeys = (user.passkey_credentials || []).map(cred => ({
            id: cred._id,
            device_name: cred.device_name,
            created_at: cred.created_at,
            last_used_at: cred.last_used_at,
            transports: cred.transports,
        }));

        res.json({ passkeys });
    } catch (error) {
        logger.error('List passkeys error', error);
        res.status(500).json({ message: 'Server error.' });
    }
});

/**
 * POST /api/auth/passkey/register/options
 * Generate WebAuthn registration options for the authenticated user
 *
 * @returns {Object} Registration options for @simplewebauthn/browser startRegistration()
 */
router.post('/register/options', authMiddleware, async (req, res) => {
    try {
        const user = await User.findById(req.user.mongoId).select('+passkey_credentials');
        if (!user) return res.status(404).json({ message: 'User not found.' });

        if (user.user_type === 'student') {
            return res.status(403).json({ message: 'Passkeys are not available for student accounts.' });
        }

        const existingCredentials = (user.passkey_credentials || []).map(cred => ({
            id: cred.credential_id,
            transports: cred.transports,
        }));

        const options = await generateRegistrationOptions({
            rpName: RP_NAME,
            rpID: RP_ID,
            userName: user.email_address,
            userID: new TextEncoder().encode(user.user_id),
            userDisplayName: `${user.first_name} ${user.last_name}`,
            attestationType: 'none',
            excludeCredentials: existingCredentials,
            authenticatorSelection: {
                residentKey: 'preferred',
                userVerification: 'preferred',
            },
            timeout: CHALLENGE_TIMEOUT,
        });

        // Store challenge temporarily
        user.webauthn_challenge = options.challenge;
        user.webauthn_challenge_expires = new Date(Date.now() + CHALLENGE_TIMEOUT);
        await user.save();

        res.json(options);
    } catch (error) {
        logger.error('Register options error', error);
        res.status(500).json({ message: 'Server error.' });
    }
});

/**
 * POST /api/auth/passkey/register/verify
 * Verify a registration response and store the new passkey credential
 *
 * @body {Object} body - Registration response from @simplewebauthn/browser
 * @body {string} deviceName - User-friendly name for this passkey
 * @returns {Object} success status and passkey metadata
 */
router.post('/register/verify', authMiddleware, async (req, res) => {
    const { body: registrationResponse, deviceName } = req.body;

    try {
        const user = await User.findById(req.user.mongoId)
            .select('+passkey_credentials +webauthn_challenge +webauthn_challenge_expires');
        if (!user) return res.status(404).json({ message: 'User not found.' });

        if (!user.webauthn_challenge || user.webauthn_challenge_expires < new Date()) {
            return res.status(400).json({ message: 'Challenge expired. Please try again.' });
        }

        const verification = await verifyRegistrationResponse({
            response: registrationResponse,
            expectedChallenge: user.webauthn_challenge,
            expectedOrigin: ORIGIN,
            expectedRPID: RP_ID,
        });

        if (!verification.verified || !verification.registrationInfo) {
            return res.status(400).json({ message: 'Passkey registration verification failed.' });
        }

        const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;

        user.passkey_credentials.push({
            credential_id: credential.id,
            public_key: Buffer.from(credential.publicKey).toString('base64url'),
            counter: credential.counter,
            transports: registrationResponse.response?.transports || [],
            device_name: deviceName || 'Passkey',
            created_at: new Date(),
        });

        user.webauthn_challenge = undefined;
        user.webauthn_challenge_expires = undefined;
        await user.save();

        if (user.school_id) {
            await new AuditLog({
                performing_user_id: user._id,
                school_id: user.school_id,
                action_type: 'PASSKEY_REGISTERED',
                details: {
                    device_name: deviceName || 'Passkey',
                    credential_device_type: credentialDeviceType,
                    credential_backed_up: credentialBackedUp,
                }
            }).save();
        }

        res.json({
            success: true,
            message: 'Passkey registered successfully.',
            passkey: {
                id: user.passkey_credentials[user.passkey_credentials.length - 1]._id,
                device_name: deviceName || 'Passkey',
                created_at: new Date(),
            }
        });
    } catch (error) {
        logger.error('Registration error', error);
        res.status(400).json({ message: 'Passkey registration failed.' });
    }
});

/**
 * POST /api/auth/passkey/authenticate/options
 * Generate WebAuthn authentication options (public endpoint)
 *
 * @body {string} email - User's email address
 * @returns {Object} Authentication options for @simplewebauthn/browser startAuthentication()
 */
router.post('/authenticate/options', passkeyAuthLimiter, async (req, res) => {
    const { email } = req.body;

    if (!email) {
        return res.status(400).json({ message: 'Email is required.' });
    }

    try {
        const user = await User.findOne({
            email_address: email.toLowerCase(),
            user_type: { $in: ['teacher', 'admin', 'super_admin'] }
        }).select('+passkey_credentials +webauthn_challenge +webauthn_challenge_expires +lock_until');

        if (!user || !user.passkey_credentials?.length) {
            return res.status(404).json({ message: 'No passkeys found for this account.' });
        }

        if (user.lock_until && user.lock_until > Date.now()) {
            const remainingTime = Math.ceil((user.lock_until - Date.now()) / 60000);
            return res.status(403).json({
                message: `Account is locked. Please try again in ${remainingTime} minutes.`
            });
        }

        const allowCredentials = user.passkey_credentials.map(cred => ({
            id: cred.credential_id,
            transports: cred.transports,
        }));

        const options = await generateAuthenticationOptions({
            rpID: RP_ID,
            allowCredentials,
            userVerification: 'preferred',
            timeout: CHALLENGE_TIMEOUT,
        });

        user.webauthn_challenge = options.challenge;
        user.webauthn_challenge_expires = new Date(Date.now() + CHALLENGE_TIMEOUT);
        await user.save();

        res.json(options);
    } catch (error) {
        logger.error('Authenticate options error', error);
        res.status(500).json({ message: 'Server error.' });
    }
});

/**
 * POST /api/auth/passkey/authenticate/verify
 * Verify a WebAuthn authentication response and complete login (public endpoint)
 * Skips MFA since passkey IS multi-factor (possession + biometric)
 *
 * @body {string} email - User's email address
 * @body {Object} authenticationResponse - Response from @simplewebauthn/browser
 * @returns {Object} accessToken, refreshToken, user info
 */
router.post('/authenticate/verify', passkeyAuthLimiter, async (req, res) => {
    const { email, authenticationResponse } = req.body;

    if (!email || !authenticationResponse) {
        return res.status(400).json({ message: 'Email and authentication response are required.' });
    }

    try {
        const user = await User.findOne({
            email_address: email.toLowerCase()
        }).select('+passkey_credentials +webauthn_challenge +webauthn_challenge_expires +failed_login_attempts +lock_until');

        if (!user) {
            return res.status(401).json({ message: 'Authentication failed.' });
        }

        if (user.lock_until && user.lock_until > Date.now()) {
            const remainingTime = Math.ceil((user.lock_until - Date.now()) / 60000);
            return res.status(403).json({
                message: `Account is locked. Please try again in ${remainingTime} minutes.`
            });
        }

        if (!user.webauthn_challenge || user.webauthn_challenge_expires < new Date()) {
            logger.debug('Challenge missing or expired');
            return res.status(400).json({ message: 'Challenge expired. Please try again.' });
        }

        // Find matching credential — use `id` (canonical credential identifier)
        const incomingCredId = authenticationResponse.id;
        const matchingCredential = user.passkey_credentials.find(
            cred => cred.credential_id === incomingCredId
        );

        if (!matchingCredential) {
            logger.debug(`No matching credential. Incoming: ${incomingCredId}`);
            logger.debug('Stored IDs', user.passkey_credentials.map(c => c.credential_id));
            return res.status(401).json({ message: 'Authentication failed.' });
        }

        let verification;
        try {
            verification = await verifyAuthenticationResponse({
                response: authenticationResponse,
                expectedChallenge: user.webauthn_challenge,
                expectedOrigin: ORIGIN,
                expectedRPID: RP_ID,
                credential: {
                    id: matchingCredential.credential_id,
                    publicKey: new Uint8Array(Buffer.from(matchingCredential.public_key, 'base64url')),
                    counter: matchingCredential.counter,
                    transports: matchingCredential.transports,
                },
            });
        } catch (verifyError) {
            logger.error('Verification threw', verifyError);
            logger.error(`Expected origin: ${ORIGIN}, RP_ID: ${RP_ID}`);
            return res.status(401).json({ message: 'Passkey authentication failed.' });
        }

        if (!verification.verified) {
            logger.debug('Verification returned verified=false');
            return res.status(401).json({ message: 'Passkey authentication failed.' });
        }

        // Update counter and last used
        matchingCredential.counter = verification.authenticationInfo.newCounter;
        matchingCredential.last_used_at = new Date();

        // Clear challenge
        user.webauthn_challenge = undefined;
        user.webauthn_challenge_expires = undefined;
        await user.save();

        // Audit log for passkey login
        const school = await School.findById(user.school_id);
        if (school) {
            await new AuditLog({
                performing_user_id: user._id,
                school_id: school._id,
                action_type: 'PASSKEY_LOGIN_SUCCESS',
                details: {
                    email: user.email_address,
                    device_name: matchingCredential.device_name,
                    ip_address: req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip
                }
            }).save();
        }

        const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;
        return await completeLogin(res, user, school, clientIp);
    } catch (error) {
        logger.error('Authentication error', error);
        return res.status(401).json({ message: 'Passkey authentication failed.' });
    }
});

/**
 * DELETE /api/auth/passkey/:credentialId
 * Remove a registered passkey
 *
 * @param {string} credentialId - MongoDB _id of the passkey credential subdocument
 * @returns {Object} success status
 */
router.delete('/:credentialId', authMiddleware, async (req, res) => {
    const { credentialId } = req.params;

    try {
        const user = await User.findById(req.user.mongoId).select('+passkey_credentials');
        if (!user) return res.status(404).json({ message: 'User not found.' });

        const credIndex = user.passkey_credentials.findIndex(
            c => c._id.toString() === credentialId
        );

        if (credIndex === -1) {
            return res.status(404).json({ message: 'Passkey not found.' });
        }

        const removedCred = user.passkey_credentials.splice(credIndex, 1)[0];
        await user.save();

        if (user.school_id) {
            await new AuditLog({
                performing_user_id: user._id,
                school_id: user.school_id,
                action_type: 'PASSKEY_DELETED',
                details: { device_name: removedCred.device_name }
            }).save();
        }

        res.json({ success: true, message: 'Passkey removed.' });
    } catch (error) {
        logger.error('Delete passkey error', error);
        res.status(500).json({ message: 'Server error.' });
    }
});

module.exports = router;

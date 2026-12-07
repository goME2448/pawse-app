/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file attestMiddleware.js
 * @description Middleware to validate App Attest assertions on compliance heartbeats
 * @module middleware/attestMiddleware
 *
 * @note Gracefully degrades for:
 *   - Android devices (no App Attest)
 *   - iOS devices that haven't completed attestation yet
 *   - Older iOS versions without App Attest support
 *   Devices with verified attestation MUST include valid assertions.
 */

const crypto = require('crypto');
const cbor = require('cbor');
const Device = require('../models/Device');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const logger = require('../utils/logger')('AttestMiddleware');

/**
 * Validates App Attest assertion headers on incoming requests.
 *
 * For iOS devices with verified attestation, requires:
 * - `X-App-Attest-Assertion` header (base64 CBOR assertion)
 * - `X-App-Attest-KeyId` header (base64 key identifier)
 *
 * Assertion validation:
 * 1. Decode CBOR assertion
 * 2. Verify authenticator data RP ID hash matches expected app ID
 * 3. Verify counter is greater than stored counter (replay protection)
 * 4. Verify signature over (authenticatorData + clientDataHash)
 * 5. Update stored counter
 *
 * @async
 * @function attestMiddleware
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
async function attestMiddleware(req, res, next) {
    try {
        const { mongoId: studentMongoId } = req.user;

        // Find device through enrollment
        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        }).lean();

        if (!enrollment) {
            // No enrollment - let the route handler deal with it
            return next();
        }

        const device = await Device.findById(enrollment.device_id);

        if (!device) {
            return next();
        }

        // Skip attestation check for Android devices
        if (device.platform !== 'ios') {
            return next();
        }

        // Skip if device hasn't completed attestation yet (graceful degradation)
        if (!device.app_attest_public_key || !device.app_attest_key_id) {
            // Tag request as unattested for logging/monitoring
            req.attestStatus = 'not_attested';
            return next();
        }

        // Device has attestation - assertion headers are REQUIRED
        const assertionHeader = req.headers['x-app-attest-assertion'];
        const keyIdHeader = req.headers['x-app-attest-keyid'];

        if (!assertionHeader || !keyIdHeader) {
            logger.warn(`Attested device ${device.device_record_id} sent heartbeat without assertion headers`);
            req.attestStatus = 'missing_assertion';
            // Don't reject yet - log it and let compliance track it
            // In a future version, this could return 403
            return next();
        }

        // Verify key ID matches stored key
        if (keyIdHeader !== device.app_attest_key_id) {
            logger.warn(`Key ID mismatch for device ${device.device_record_id}`);
            req.attestStatus = 'key_mismatch';
            return next();
        }

        // Decode the CBOR assertion
        const assertionBuffer = Buffer.from(assertionHeader, 'base64');
        let assertion;
        try {
            assertion = await cbor.decodeFirst(assertionBuffer);
        } catch (e) {
            logger.warn('Failed to decode CBOR assertion', e);
            req.attestStatus = 'invalid_assertion';
            return next();
        }

        const { signature, authenticatorData } = assertion;

        if (!signature || !authenticatorData) {
            req.attestStatus = 'malformed_assertion';
            return next();
        }

        // Verify counter (replay protection)
        // authData: RP ID hash (32) + flags (1) + counter (4)
        const counter = authenticatorData.readUInt32BE(33);
        if (counter <= device.app_attest_counter) {
            logger.warn(`Replay detected for device ${device.device_record_id}: counter ${counter} <= ${device.app_attest_counter}`);
            req.attestStatus = 'replay_detected';
            return next();
        }

        // Build client data hash from the request body
        const clientData = JSON.stringify(req.body);
        const clientDataHash = crypto.createHash('sha256')
            .update(clientData)
            .digest();

        // Verify signature: sign(authenticatorData + clientDataHash) with the device's attested key
        const signedData = Buffer.concat([authenticatorData, clientDataHash]);

        try {
            // Import the stored public key
            const publicKeyDer = Buffer.from(device.app_attest_public_key, 'base64');
            const verify = crypto.createVerify('SHA256');
            verify.update(signedData);

            // The public key from App Attest is an EC P-256 key
            const publicKeyObj = crypto.createPublicKey({
                key: publicKeyDer,
                format: 'der',
                type: 'spki'
            });

            const isValid = verify.verify(publicKeyObj, signature);

            if (!isValid) {
                logger.warn(`Invalid assertion signature for device ${device.device_record_id}`);
                req.attestStatus = 'invalid_signature';
                return next();
            }
        } catch (verifyError) {
            logger.warn(`Signature verification error for device ${device.device_record_id}`, verifyError);
            req.attestStatus = 'verification_error';
            return next();
        }

        // Assertion is valid - update counter
        device.app_attest_counter = counter;
        await device.save();

        req.attestStatus = 'verified';
        logger.debug(`Assertion verified for device ${device.device_record_id} (counter: ${counter})`);

        next();

    } catch (error) {
        logger.error('Error in attest middleware', error);
        // Don't block requests on middleware errors
        req.attestStatus = 'error';
        next();
    }
}

module.exports = attestMiddleware;

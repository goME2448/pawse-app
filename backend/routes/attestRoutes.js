/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file attestRoutes.js
 * @description App Attest verification endpoints - iOS hardware-backed attestation
 * @route /api/attest
 * @module routes/attestRoutes
 */

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const cbor = require('cbor');
const { X509Certificate } = require('@peculiar/x509');
const authMiddleware = require('../middleware/authMiddleware');
const Device = require('../models/Device');
const logger = require('../utils/logger')('AppAttest');

/**
 * Apple App Attest Root CA certificate (DER-encoded, base64).
 * Used to verify the certificate chain in attestation objects.
 * @see https://www.apple.com/certificateauthority/Apple_App_Attestation_Root_CA.pem
 */
const APPLE_APP_ATTEST_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYw
JAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwK
QXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNa
Fw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlv
biBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9y
bmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdh
NbJhFs/Ii2FdCgAHGbpphY3+d8qjuDnzczMhsGIdoLxnlqdDIthRHXGuo/ILY7/Q
lmkz3bkPuSGAt20MveVME2GilAK2sHEBEjmRo0IwQDAPBgNVHRMBAf8EBTADAQH/
MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYw
CgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn
53O5+FRXgeLhd/U2EGNBzjrpAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijV
oyFraWVIyd/2dc1Sv6WQI6pfKhEl
-----END CERTIFICATE-----`;

/**
 * Apple App Attest environment identifiers.
 * Production apps use 'appattestprod', development/TestFlight uses 'appattestdevelop'.
 */
const ATTEST_ENVIRONMENTS = {
    production: 'appattestprod',
    development: 'appattestdevelop'
};

/**
 * @route   POST /api/attest/challenge
 * @desc    Generate a one-time challenge nonce for App Attest key attestation
 * @access  Private (requires authentication)
 * @returns {200} { success: true, data: { challenge: string } }
 * @returns {404} If device not found
 * @returns {500} If server error
 * @note    Challenge is stored on the Device document and expires implicitly when replaced
 */
router.post('/challenge', authMiddleware, async (req, res) => {
    try {
        const { mongoId: studentMongoId } = req.user;

        // Find the student's active device
        const device = await Device.findOne({
            active_enrollment_id: { $exists: true, $ne: null }
        }).where('platform').equals('ios');

        // Broader search: find any device linked through enrollment
        const DeviceEnrollment = require('../models/DeviceEnrollment');
        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        }).lean();

        if (!enrollment) {
            return res.status(404).json({
                success: false,
                message: 'No active enrollment found.'
            });
        }

        const deviceDoc = await Device.findById(enrollment.device_id);
        if (!deviceDoc) {
            return res.status(404).json({
                success: false,
                message: 'Device not found.'
            });
        }

        // Generate a cryptographically random challenge
        const challenge = crypto.randomBytes(32).toString('base64');

        // Store challenge on device for verification
        deviceDoc.app_attest_challenge = challenge;
        deviceDoc.app_attest_challenge_created_at = new Date();
        await deviceDoc.save();

        logger.info(`App Attest challenge generated for device ${deviceDoc.device_record_id}`);

        res.status(200).json({
            success: true,
            data: { challenge }
        });

    } catch (error) {
        logger.error('Error generating attest challenge', error);
        res.status(500).json({
            success: false,
            message: 'Server error generating challenge.'
        });
    }
});

/**
 * @route   POST /api/attest/verify
 * @desc    Verify an App Attest attestation object and store the public key
 * @access  Private (requires authentication)
 * @param   {string} keyId - The App Attest key identifier
 * @param   {string} attestation - Base64-encoded CBOR attestation object from Apple
 * @returns {200} { success: true, message: 'Attestation verified' }
 * @returns {400} If missing fields or verification fails
 * @returns {404} If device not found
 * @returns {500} If server error
 * @note    This endpoint performs:
 *   1. CBOR decode the attestation object
 *   2. Extract and verify the X.509 certificate chain (leaf → intermediate → Apple Root CA)
 *   3. Verify the nonce embedded in the attestation matches our stored challenge
 *   4. Extract the public key from the leaf certificate
 *   5. Store the public key and key ID on the Device document for future assertion validation
 */
router.post('/verify', authMiddleware, async (req, res) => {
    try {
        const { mongoId: studentMongoId } = req.user;
        const { keyId, attestation } = req.body;

        if (!keyId || !attestation) {
            return res.status(400).json({
                success: false,
                message: 'Missing required fields: keyId, attestation.'
            });
        }

        // Find device through enrollment
        const DeviceEnrollment = require('../models/DeviceEnrollment');
        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        }).lean();

        if (!enrollment) {
            return res.status(404).json({
                success: false,
                message: 'No active enrollment found.'
            });
        }

        const deviceDoc = await Device.findById(enrollment.device_id);
        if (!deviceDoc) {
            return res.status(404).json({
                success: false,
                message: 'Device not found.'
            });
        }

        // Verify challenge exists and hasn't expired (5 minutes max)
        if (!deviceDoc.app_attest_challenge) {
            return res.status(400).json({
                success: false,
                message: 'No pending challenge. Request a new challenge first.'
            });
        }

        const challengeAge = Date.now() - (deviceDoc.app_attest_challenge_created_at?.getTime() || 0);
        if (challengeAge > 5 * 60 * 1000) {
            return res.status(400).json({
                success: false,
                message: 'Challenge expired. Request a new challenge.'
            });
        }

        // Decode the CBOR attestation object
        const attestationBuffer = Buffer.from(attestation, 'base64');
        let decoded;
        try {
            decoded = await cbor.decodeFirst(attestationBuffer);
        } catch (e) {
            logger.warn('Failed to decode CBOR attestation', e);
            return res.status(400).json({
                success: false,
                message: 'Invalid attestation format.'
            });
        }

        // Extract attestation statement and auth data
        const { fmt, attStmt, authData } = decoded;

        if (fmt !== 'apple-appattest') {
            return res.status(400).json({
                success: false,
                message: 'Invalid attestation format. Expected apple-appattest.'
            });
        }

        // Extract certificate chain from attestation statement
        const x5c = attStmt.x5c;
        if (!x5c || x5c.length < 2) {
            return res.status(400).json({
                success: false,
                message: 'Invalid certificate chain in attestation.'
            });
        }

        // Parse certificates
        const leafCert = new X509Certificate(x5c[0]);
        const intermediateCert = new X509Certificate(x5c[1]);

        // Verify certificate chain: leaf signed by intermediate, intermediate signed by Apple Root
        try {
            // Verify intermediate is signed by Apple Root CA
            const rootCert = new X509Certificate(APPLE_APP_ATTEST_ROOT_CA);
            const intermediateValid = await intermediateCert.verify({
                publicKey: await rootCert.publicKey.export()
            });
            if (!intermediateValid) {
                throw new Error('Intermediate certificate not signed by Apple Root CA');
            }

            // Verify leaf is signed by intermediate
            const leafValid = await leafCert.verify({
                publicKey: await intermediateCert.publicKey.export()
            });
            if (!leafValid) {
                throw new Error('Leaf certificate not signed by intermediate');
            }
        } catch (certError) {
            logger.warn('Certificate chain verification failed', certError);
            return res.status(400).json({
                success: false,
                message: 'Certificate chain verification failed.'
            });
        }

        // Verify the nonce in the attestation
        // The nonce is SHA256(authData + SHA256(challenge))
        const clientDataHash = crypto.createHash('sha256')
            .update(Buffer.from(deviceDoc.app_attest_challenge, 'base64'))
            .digest();
        const compositeHash = crypto.createHash('sha256')
            .update(Buffer.concat([authData, clientDataHash]))
            .digest();

        // The nonce should be in the leaf certificate's OID 1.2.840.113635.100.8.2
        const nonceExtension = leafCert.getExtension('1.2.840.113635.100.8.2');
        if (!nonceExtension) {
            return res.status(400).json({
                success: false,
                message: 'Nonce extension not found in attestation certificate.'
            });
        }

        // Extract nonce value from the extension (ASN.1 SEQUENCE → OCTET STRING)
        const nonceExtValue = Buffer.from(nonceExtension.value);
        // The nonce is embedded in an ASN.1 structure: SEQUENCE { [0] OCTET STRING { nonce } }
        // Skip ASN.1 wrapper bytes to get the raw nonce
        const extractedNonce = nonceExtValue.subarray(nonceExtValue.length - 32);

        if (!compositeHash.equals(extractedNonce)) {
            logger.warn('Nonce mismatch in attestation verification');
            return res.status(400).json({
                success: false,
                message: 'Attestation nonce verification failed.'
            });
        }

        // Verify the key ID matches the public key hash in authData
        // authData format: RP ID hash (32) + flags (1) + counter (4) + attestedCredData
        const rpIdHash = authData.subarray(0, 32);
        const flags = authData[32];
        const counter = authData.readUInt32BE(33);

        // Attested credential data starts at byte 37
        // Format: AAGUID (16) + credentialIdLength (2) + credentialId + credentialPublicKey
        const aaguid = authData.subarray(37, 53);
        const credIdLength = authData.readUInt16BE(53);
        const credentialId = authData.subarray(55, 55 + credIdLength);

        // Verify key ID matches credential ID
        const credentialIdBase64 = credentialId.toString('base64');
        const keyIdBuffer = Buffer.from(keyId, 'base64');
        if (!credentialId.equals(keyIdBuffer)) {
            // Also try URL-safe base64 comparison
            const keyIdUrlSafe = keyId.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            const credIdUrlSafe = credentialIdBase64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            if (keyIdUrlSafe !== credIdUrlSafe) {
                logger.warn('Key ID does not match credential ID in authData');
                return res.status(400).json({
                    success: false,
                    message: 'Key ID mismatch.'
                });
            }
        }

        // Determine environment from AAGUID
        // Production: appattestprod, Development: appattestdevelop
        const aaguidHex = aaguid.toString('hex');
        let environment = 'production';
        // Development AAGUID is all zeros
        if (aaguidHex === '00000000000000000000000000000000') {
            environment = 'development';
        }

        // Extract public key from leaf certificate
        const publicKeyDer = Buffer.from(await leafCert.publicKey.export()).toString('base64');

        // Store attestation data on device
        deviceDoc.app_attest_key_id = keyId;
        deviceDoc.app_attest_public_key = publicKeyDer;
        deviceDoc.app_attest_counter = counter;
        deviceDoc.app_attest_verified_at = new Date();
        deviceDoc.app_attest_environment = environment;
        // Clear the used challenge
        deviceDoc.app_attest_challenge = undefined;
        deviceDoc.app_attest_challenge_created_at = undefined;
        await deviceDoc.save();

        logger.info(`App Attest verified for device ${deviceDoc.device_record_id} (env: ${environment})`);

        res.status(200).json({
            success: true,
            message: 'Attestation verified successfully.',
            data: { environment }
        });

    } catch (error) {
        logger.error('Error verifying attestation', error);
        res.status(500).json({
            success: false,
            message: 'Server error verifying attestation.'
        });
    }
});

module.exports = router;

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file loginHelper.js
 * @description Shared login completion helper used by password auth and passkey auth flows
 * @module utils/loginHelper
 */

const jwt = require('jsonwebtoken');
const { isLockedOut } = require('./accountStatus');
const { v4: uuidv4 } = require('uuid');
const RefreshToken = require('../models/RefreshToken');
const { STAFF_REFRESH_TOKEN_TTL_MS } = require('./tokenService');
const AuditLog = require('../models/AuditLog');
const LEGAL_VERSIONS = require('../config/legalVersions');

/**
 * Check if a user has accepted the current versions of all required legal documents
 *
 * @param {Object} user - User document
 * @returns {boolean} true if all required documents are accepted at current versions
 */
function hasAcceptedCurrentTerms(user) {
    const acceptances = user.legal_acceptances;
    if (!acceptances) return false;

    // Everyone must accept terms
    if (!acceptances.terms?.version || acceptances.terms.version !== LEGAL_VERSIONS.terms) {
        return false;
    }

    // Admins must also accept DPA and Direct Notice
    if (user.user_type === 'admin') {
        if (!acceptances.dpa?.version || acceptances.dpa.version !== LEGAL_VERSIONS.dpa) {
            return false;
        }
        if (!acceptances.direct_notice?.version || acceptances.direct_notice.version !== LEGAL_VERSIONS.direct_notice) {
            return false;
        }
    }

    return true;
}

/**
 * Complete a successful login by issuing tokens and recording audit events
 *
 * @async
 * @function completeLogin
 * @param {Object} res - Express response object
 * @param {Object} user - User document (must have failed_login_attempts, lock_until accessible)
 * @param {Object} school - School document (or null for super_admins)
 * @param {string} clientIp - Client IP address for audit logging
 * @returns {Promise<Object>} JSON response with accessToken, refreshToken, and user info
 */
async function completeLogin(res, user, school, clientIp) {
    // Every login path ends here (password + trusted device, MFA, passkey), so
    // this is the backstop that keeps a suspended or deactivated account out
    // even if a caller forgets to check.
    if (isLockedOut(user.account_status)) {
        return res.status(403).json({ message: 'This account is not active. Contact your administrator.' });
    }

    await RefreshToken.deleteMany({ user_id: user._id });

    const newRefreshToken = new RefreshToken({
        token: uuidv4(),
        user_id: user._id,
        expires_at: new Date(Date.now() + STAFF_REFRESH_TOKEN_TTL_MS)
    });
    await newRefreshToken.save();

    const payload = {
        userId: user.user_id,
        mongoId: user._id,
        userType: user.user_type,
        schoolId: school ? school.school_id : null,
        schoolMongoId: school ? school._id : null,
        // Revocation claim. This is a password-based path, so in practice only
        // staff reach it — but stamping it unconditionally means every token a
        // student could possibly hold is revocable via User.token_version.
        tv: user.token_version || 0
    };
    const accessToken = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '8h' });

    user.failed_login_attempts = 0;
    user.lock_until = undefined;
    await user.save();

    // Log successful login for teachers and admins (not super_admins)
    if (school && (user.user_type === 'teacher' || user.user_type === 'admin')) {
        await new AuditLog({
            performing_user_id: user._id,
            school_id: school._id,
            action_type: user.user_type === 'teacher' ? 'TEACHER_LOGIN_SUCCESS' : 'ADMIN_LOGIN_SUCCESS',
            details: { email: user.email_address, ip_address: clientIp }
        }).save();
    }

    return res.status(200).json({
        message: 'Login successful.',
        accessToken: accessToken,
        refreshToken: newRefreshToken.token,
        user: {
            userId: user.user_id,
            firstName: user.first_name,
            lastName: user.last_name,
            email: user.email_address,
            schoolId: school ? school.school_id : null,
            schoolMongoId: school ? school._id.toString() : null,
            userType: user.user_type,
            account_status: user.account_status,
            termsAccepted: hasAcceptedCurrentTerms(user)
        },
    });
}

module.exports = { completeLogin, hasAcceptedCurrentTerms };

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file tokenService.js
 * @description Issuance, rotation and revocation of student session tokens.
 * @module utils/tokenService
 */

const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const logger = require('../utils/logger')('TokenService');

/**
 * Lifetime of a student access token.
 *
 * One hour. It used to be 30 days, which left a leaked student token usable for
 * a month; the clients now renew it from the refresh token without the student
 * noticing:
 *   - the main iOS app and Android refresh on any 401 and resend, including the
 *     compliance calls (`AuthorizedRequestRetry.swift`);
 *   - PawseNotificationService, the force-quit compliance extension, refreshes
 *     in-process on a 401 (`ExtensionHeartbeatClient.swift`);
 *   - the refresh endpoints have their own per-token rate limit, so a school
 *     NATed behind one address is not throttled as a single client
 *     (`middleware/refreshRateLimit.js`);
 *   - rotation's reuse grace absorbs the refresh races a short lifetime makes
 *     routine (`REFRESH_REUSE_GRACE_MS` below).
 *
 * @note Overridable through STUDENT_ACCESS_TOKEN_TTL (any `jsonwebtoken`
 *       duration, e.g. '15m'). The recovery path is exercised end to end
 *       against a 1-second lifetime in
 *       `__tests__/security/shortLivedStudentToken.test.js`.
 */
const STUDENT_ACCESS_TOKEN_TTL = process.env.STUDENT_ACCESS_TOKEN_TTL || '1h';

/** Lifetime of a student refresh token. */
const STUDENT_REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** Lifetime of a staff (teacher, admin, super admin) refresh token. */
const STAFF_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Refresh-token lifetime for a user's kind of account.
 *
 * @async
 * @function refreshLifetimeFor
 * @param {ObjectId} userId - Owning user's MongoDB _id
 * @returns {Promise<number>} Lifetime in ms: 90 days for a student, 30 otherwise
 */
async function refreshLifetimeFor(userId) {
    const user = await User.findById(userId).select('user_type').lean();
    return user && user.user_type === 'student' ? STUDENT_REFRESH_TOKEN_TTL_MS : STAFF_REFRESH_TOKEN_TTL_MS;
}

/**
 * How long after rotation retires a refresh token it may still be presented and
 * answered with the same replacement, instead of counting as a replay.
 *
 * Set to the top of the 30-60 s band recommended by the July 2026 audit of the
 * compliance system. It has to cover the wall-clock gap
 * between two honest presentations of one token, whose worst realistic case is a
 * mobile client that sent a refresh, lost the response to a Wi-Fi/LTE handoff,
 * and retried after its own request timeout. It must stay far short of any
 * window in which a stolen token would plausibly be exercised, which is why this
 * is seconds rather than minutes.
 *
 * @constant {number}
 */
const REFRESH_REUSE_GRACE_MS = 60 * 1000;

/**
 * Build the JWT payload for a student session.
 *
 * @function buildStudentPayload
 * @param {Object} user - User document (must include token_version)
 * @param {Object} school - School document
 * @param {string} [enrollmentId] - Device enrollment identifier
 * @returns {Object} JWT payload including the `tv` revocation claim
 */
function buildStudentPayload(user, school, enrollmentId) {
    const payload = {
        userId: user.user_id,
        mongoId: user._id,
        userType: user.user_type,
        schoolId: school.school_id,
        schoolMongoId: school._id,
        tv: user.token_version || 0
    };
    if (enrollmentId) payload.enrollmentId = enrollmentId;
    return payload;
}

/**
 * Sign a student access token carrying the revocation claim.
 *
 * @function issueStudentAccessToken
 * @param {Object} user - User document
 * @param {Object} school - School document
 * @param {string} [enrollmentId] - Device enrollment identifier
 * @returns {string} Signed JWT
 * @throws {Error} If JWT_SECRET is not configured
 */
function issueStudentAccessToken(user, school, enrollmentId) {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
        throw new Error('JWT_SECRET is not defined');
    }
    return jwt.sign(
        buildStudentPayload(user, school, enrollmentId),
        jwtSecret,
        { expiresIn: STUDENT_ACCESS_TOKEN_TTL }
    );
}

/**
 * Persist a fresh refresh token for a user.
 *
 * @async
 * @function issueRefreshToken
 * @param {ObjectId} userId - Owning user's MongoDB _id
 * @returns {Promise<Object>} The saved RefreshToken document
 */
async function issueRefreshToken(userId) {
    return RefreshToken.create({
        token: uuidv4(),
        user_id: userId,
        expires_at: new Date(Date.now() + STUDENT_REFRESH_TOKEN_TTL_MS)
    });
}

/**
 * Revoke every outstanding credential for a user.
 *
 * Bumps `token_version` (invalidating already-issued student access tokens that
 * carry a `tv` claim) and deletes the user's stored refresh tokens so no new
 * access token can be minted.
 *
 * @async
 * @function revokeAllTokensForUser
 * @param {ObjectId|string} userId - User whose sessions should be terminated
 * @param {string} [reason='unspecified'] - Recorded in the audit log line
 * @returns {Promise<number>} The user's new token_version
 *
 * @example
 * // Terminate a student's sessions after a device is reported stolen
 * await revokeAllTokensForUser(student._id, 'device_reported_stolen');
 */
async function revokeAllTokensForUser(userId, reason = 'unspecified') {
    const [updated] = await Promise.all([
        User.findByIdAndUpdate(
            userId,
            { $inc: { token_version: 1 } },
            { new: true, select: 'token_version' }
        ),
        RefreshToken.deleteMany({ user_id: userId })
    ]);

    const newVersion = updated ? updated.token_version : null;
    logger.info('Revoked all tokens for user', { userId: String(userId), reason, newVersion });
    return newVersion;
}

/**
 * End every session of several users at once: bump each `token_version` (so
 * access tokens already issued stop working) and delete their refresh tokens
 * (so nothing can mint new ones). Used when a student's onboarding is reset,
 * so the phone being replaced is logged out rather than left with a session
 * that can outlive the reset by up to 90 days.
 *
 * @async
 * @function revokeSessionsForUsers
 * @param {Array<string|ObjectId>} userIds - Users to log out everywhere
 * @param {string} reason - Logged with the revocation
 * @param {ClientSession} [session] - Transaction to join, when the caller has one
 * @returns {Promise<void>}
 */
async function revokeSessionsForUsers(userIds, reason, session) {
    const options = session ? { session } : {};
    await User.updateMany({ _id: { $in: userIds } }, { $inc: { token_version: 1 } }, options);
    await RefreshToken.deleteMany({ user_id: { $in: userIds } }, options);
    logger.info('Revoked all sessions for users', { count: userIds.length, reason });
}

/**
 * Create the replacement a rotation has already named, idempotently.
 *
 * Both the request that won the claim and any request replaying inside the grace
 * window call this with the same token value, so it must converge on one row
 * rather than insert twice. `token` is uniquely indexed, so a genuine collision
 * between two concurrent upserts surfaces as a duplicate-key error; the row the
 * other caller just inserted is the correct answer in that case.
 *
 * @async
 * @function materializeReplacement
 * @param {string} token - The replacement token value named in `replaced_by`
 * @param {ObjectId} userId - Owning user's MongoDB _id
 * @returns {Promise<Object>} The replacement RefreshToken document
 */
async function materializeReplacement(token, userId) {
    // The replacement keeps the account's own lifetime. It used to get the
    // student lifetime whatever the account, so a staff session stretched from
    // 30 days to 90 on its first refresh.
    const insert = {
        token,
        user_id: userId,
        expires_at: new Date(Date.now() + await refreshLifetimeFor(userId))
    };

    try {
        return await RefreshToken.findOneAndUpdate(
            { token },
            { $setOnInsert: insert },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        );
    } catch (error) {
        if (error && error.code === 11000) {
            return RefreshToken.findOne({ token });
        }
        throw error;
    }
}

/**
 * Follow a retired token's `replaced_by` pointer to whatever is live now.
 *
 * Usually one hop. It is more when the client that DID store the replacement
 * rotated it again before the straggler re-presented the original, which is the
 * same race arriving twice. Handing back the immediate replacement in that case
 * would answer 200 with an already-retired token: the client stops retrying,
 * stores it, and fails an hour later with the cause long out of sight.
 *
 * Terminates because each hop's `consumed_at` is strictly later than the last —
 * a token cannot be retired before the token it replaced — over a finite number
 * of rows. The hop cap is a backstop against a cycle that could only exist
 * through data corruption, not through any path this module can take.
 *
 * @async
 * @function resolveLiveReplacement
 * @param {Object} retired - A consumed RefreshToken document with `replaced_by` set
 * @returns {Promise<Object|null>} The first unconsumed token down the chain, or
 *          null if the chain ends in a row that no longer exists
 */
async function resolveLiveReplacement(retired) {
    const MAX_HOPS = 8;
    let current = retired;

    for (let hop = 0; hop < MAX_HOPS; hop += 1) {
        // Only the FIRST hop may create. That row can legitimately be named but
        // not yet written, by a winner still mid-rotation. Every later row was
        // written and then consumed, so its absence means something deleted it —
        // a logout or an admin revoke — and re-creating it would resurrect the
        // session that deletion ended.
        const next = hop === 0
            ? await materializeReplacement(current.replaced_by, current.user_id)
            : await RefreshToken.findOne({ token: current.replaced_by });

        if (!next) return null;
        if (!next.consumed_at) return next;
        if (!next.replaced_by) return null;
        current = next;
    }

    logger.warn('Refresh token replacement chain did not terminate', {
        userId: String(retired.user_id),
        maxHops: MAX_HOPS
    });
    return null;
}

/**
 * Consume a refresh token and return its replacement.
 *
 * Every presentation retires the presented token and issues a new one, so a
 * stolen copy stops working the moment either party uses it. There is no switch
 * to turn this off: both clients store the replacement they are handed.
 *
 * @async
 * @function rotateRefreshToken
 * @param {Object} storedToken - The RefreshToken document being presented
 * @returns {Promise<Object|null>} The token document the caller should hand back,
 *          or null if this token was retired longer ago than the reuse grace
 *          allows (replay)
 *
 * @note The claim happens FIRST, via an atomic `findOneAndUpdate` that matches
 *       only an unconsumed row. Issuing first and retiring after leaves a window
 *       in which two presentations separated by minutes both succeed — which is
 *       precisely the replay that rotation exists to detect. Callers must treat
 *       null as "refresh rejected".
 * @note The claim NAMES the replacement (`replaced_by`) in the same update that
 *       retires the row, rather than after minting it. That ordering is what
 *       makes the grace race-free: a second presentation arriving a millisecond
 *       later always finds a replacement to return, instead of finding a retired
 *       row with nothing to point at and falling through to a 403.
 * @note A replay outside the grace ends EVERY session the user holds
 *       (`revokeAllTokensForUser`): access tokens already issued and every refresh
 *       token, the replacement included. The server cannot tell which party
 *       presented the stale token. If a thief used a copied token first, the thief
 *       holds the live replacement and the real owner is the one replaying, so
 *       refusing only the stale copy would leave the thief signed in. This is the
 *       response RFC 9700 (OAuth 2.0 Security Best Current Practice) prescribes.
 *       Honest races land inside the grace and are never punished.
 * @note A graced replay is answered with whatever is live at the end of the
 *       `replaced_by` chain (`resolveLiveReplacement`), not merely the first
 *       hop, so a straggler is never handed a token that was itself already
 *       retired.
 */
async function rotateRefreshToken(storedToken) {
    const replacementToken = uuidv4();

    // Whoever flips consumed_at owns the rotation, and names the replacement in
    // the same breath. `consumed_at: null` also matches rows written before this
    // field existed, where it is absent entirely.
    const claimed = await RefreshToken.findOneAndUpdate(
        { _id: storedToken._id, consumed_at: null },
        { $set: { consumed_at: new Date(), replaced_by: replacementToken } },
        { new: true }
    );

    if (claimed) {
        return materializeReplacement(replacementToken, claimed.user_id);
    }

    // Lost the claim, or the row is gone. Re-read to tell a client racing itself
    // apart from a token being replayed long after it was retired.
    const retired = await RefreshToken.findById(storedToken._id);
    if (!retired || !retired.consumed_at || !retired.replaced_by) {
        logger.warn('Refresh token rejected — presented token is no longer on file', {
            userId: String(storedToken.user_id)
        });
        return null;
    }

    const retiredForMs = Date.now() - retired.consumed_at.getTime();
    if (retiredForMs > REFRESH_REUSE_GRACE_MS) {
        logger.warn('Refresh token replay detected outside the reuse grace; ending every session for this user', {
            userId: String(storedToken.user_id),
            retiredForMs
        });
        await revokeAllTokensForUser(retired.user_id, 'refresh token replayed outside the reuse grace');
        return null;
    }

    logger.info('Refresh token re-presented inside the reuse grace — returning the same replacement', {
        userId: String(storedToken.user_id),
        retiredForMs
    });
    return resolveLiveReplacement(retired);
}

module.exports = {
    STUDENT_ACCESS_TOKEN_TTL,
    STAFF_REFRESH_TOKEN_TTL_MS,
    STUDENT_REFRESH_TOKEN_TTL_MS,
    REFRESH_REUSE_GRACE_MS,
    buildStudentPayload,
    issueStudentAccessToken,
    issueRefreshToken,
    revokeAllTokensForUser,
    revokeSessionsForUsers,
    rotateRefreshToken
};

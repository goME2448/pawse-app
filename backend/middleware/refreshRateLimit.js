/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file refreshRateLimit.js
 * @description Rate limiters for the token-refresh endpoints, keyed so that a
 *              whole school behind one NAT address is not throttled as one client.
 * @module middleware/refreshRateLimit
 */

const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Per-IP ceiling for refresh traffic.
 *
 * Deliberately far above the shared `strictAuthLimiter` (30). School districts
 * NAT hundreds of student devices behind a single egress address; at a one-hour
 * access-token TTL a 500-device school produces roughly 125 refreshes per
 * 15-minute window from that one IP. This ceiling exists to bound resource
 * abuse, not to authenticate — brute-forcing a UUIDv4 refresh token is
 * infeasible regardless (122 bits of entropy).
 */
const REFRESH_IP_MAX = 1000;

/**
 * Per-refresh-token ceiling.
 *
 * A healthy device refreshes at most a handful of times per window. Anything
 * beyond this is a replay, a client retry loop, or a stolen token being
 * exercised, and is worth throttling.
 */
const REFRESH_TOKEN_MAX = 10;

/**
 * Derive a rate-limit bucket key from the presented refresh token.
 *
 * The token is hashed rather than used directly: limiter keys are held in memory
 * and surface in diagnostics, and a refresh token is a live credential.
 * Falls back to the client IP when no token was supplied, so unauthenticated
 * junk traffic is still bucketed.
 *
 * @function buildRefreshKey
 * @param {Object} req - Express request
 * @param {Object} [req.body] - Parsed request body
 * @param {string} [req.body.refreshToken] - Student endpoint field name
 * @param {string} [req.body.refresh_token] - Teacher/admin endpoint field name
 * @param {string} [req.ip] - Client IP, used as the fallback bucket
 * @returns {string} Opaque bucket key
 *
 * @note The IP fallback goes through express-rate-limit's `ipKeyGenerator`,
 *       which collapses an IPv6 address to its /64 prefix. Keying on the full
 *       address would let a caller with a routed IPv6 block mint a fresh bucket
 *       per request and walk straight past the limit.
 */
function buildRefreshKey(req) {
    const body = (req && req.body) || {};
    const token = body.refreshToken || body.refresh_token;

    if (typeof token === 'string' && token.length > 0) {
        return `rt:${crypto.createHash('sha256').update(token).digest('hex')}`;
    }

    const ip = (req && req.ip) || 'unknown';
    return `ip:${ipKeyGenerator(ip)}`;
}

/**
 * Per-IP limiter for refresh endpoints.
 * @constant {Function}
 */
const refreshIpLimiter = rateLimit({
    windowMs: WINDOW_MS,
    max: REFRESH_IP_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests. Please try again later.' }
});

/**
 * Per-refresh-token limiter.
 * @constant {Function}
 */
const refreshTokenLimiter = rateLimit({
    windowMs: WINDOW_MS,
    max: REFRESH_TOKEN_MAX,
    keyGenerator: buildRefreshKey,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests. Please try again later.' }
});

module.exports = {
    buildRefreshKey,
    refreshIpLimiter,
    refreshTokenLimiter,
    REFRESH_IP_MAX,
    REFRESH_TOKEN_MAX,
    WINDOW_MS
};

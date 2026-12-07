/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file rejectQueryOperators.js
 * @description Refuses any request whose JSON body, query string or cookies carry
 *              a key that MongoDB would read as a query operator.
 * @module middleware/rejectQueryOperators
 *
 * @note Why this exists. Route handlers routinely drop a body field straight
 *       into a filter, e.g. `RefreshToken.findOne({ token: req.body.refreshToken })`.
 *       A JSON body can carry an object there instead of a string, and
 *       `{"refreshToken": {"$ne": null}}` turns an exact-match lookup into
 *       "any token at all", which minted a session for whoever owned the first
 *       stored refresh token. Mongoose's `sanitizeFilter` is not a fit: it also
 *       neutralises the operators this codebase writes into its own filters.
 *       No client of this API sends a `$`-prefixed key, so rejecting them at the
 *       door closes the whole class without touching a single query.
 * @note Cookies are included because cookie-parser decodes a `j:`-prefixed
 *       cookie as JSON, so `trusted_device_token=j:{"$ne":null}` arrives as an
 *       object and would match any of the account's remembered devices, skipping
 *       the emailed MFA code.
 */

/** Deepest nesting inspected before giving up and rejecting. */
const MAX_DEPTH = 64;

/**
 * Find the first key starting with `$` anywhere inside a parsed value.
 *
 * @function findOperatorKey
 * @param {*} value - A parsed JSON body or query object
 * @param {number} [depth=0] - Current recursion depth
 * @returns {string|null} The offending key, `'(nesting too deep)'` past
 *          MAX_DEPTH, or null if the value is clean
 *
 * @example
 * findOperatorKey({ token: { $ne: null } }); // '$ne'
 * findOperatorKey({ password: 'pa$$word' }); // null (values are not keys)
 */
function findOperatorKey(value, depth = 0) {
    if (value === null || typeof value !== 'object') return null;
    if (depth > MAX_DEPTH) return '(nesting too deep)';

    if (Array.isArray(value)) {
        for (const item of value) {
            const found = findOperatorKey(item, depth + 1);
            if (found) return found;
        }
        return null;
    }

    for (const key of Object.keys(value)) {
        if (key.startsWith('$')) return key;
        const found = findOperatorKey(value[key], depth + 1);
        if (found) return found;
    }
    return null;
}

/**
 * Express middleware: 400 on a `$`-prefixed key in `req.body`, `req.query` or
 * `req.cookies`.
 *
 * Mount after the body and cookie parsers and before every router.
 *
 * @function rejectQueryOperators
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Next middleware
 * @returns {void}
 */
function rejectQueryOperators(req, res, next) {
    if (findOperatorKey(req.body) || findOperatorKey(req.query) || findOperatorKey(req.cookies)) {
        return res.status(400).json({
            success: false,
            message: 'Request contains a key that is not allowed.'
        });
    }
    return next();
}

module.exports = { rejectQueryOperators, findOperatorKey };

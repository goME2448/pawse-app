/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file accountStatus.js
 * @description The account states that are locked out of every way in.
 * @module utils/accountStatus
 *
 * @note One list, read by the auth middleware, every login path, both refresh
 *       routes, device reconnect and the password-reset flow, so "suspended"
 *       means the same thing everywhere. Before this existed only device
 *       reconnect checked status, and only for 'suspended'.
 */

/**
 * Statuses that may not authenticate by any route.
 * @constant {ReadonlyArray<string>}
 */
const LOCKED_OUT_STATUSES = Object.freeze(['suspended', 'deactivated']);

/**
 * Whether an account in this status is locked out.
 *
 * @function isLockedOut
 * @param {string} status - User.account_status
 * @returns {boolean} True for suspended or deactivated accounts
 */
function isLockedOut(status) {
    return LOCKED_OUT_STATUSES.includes(status);
}

module.exports = { LOCKED_OUT_STATUSES, isLockedOut };

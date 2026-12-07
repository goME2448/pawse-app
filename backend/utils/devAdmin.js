/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file devAdmin.js
 * @description Reads the local development admin's credentials from the
 *              environment, for the EdLink sandbox sync script and the dev
 *              seed route.
 * @module utils/devAdmin
 *
 * There is no default password. Both tools used to fall back to "changeme",
 * which put an active admin with a publicly known password into whatever
 * database they were pointed at.
 */

const { PASSWORD_RULE } = require('../scripts/seedSuperAdmin');

/**
 * Read and check the dev admin's credentials.
 *
 * @function readDevAdmin
 * @param {Object} env - Environment (normally process.env)
 * @returns {{email: string, password: string, first_name: string, last_name: string}}
 * @throws {Error} When DEV_ADMIN_PASSWORD is unset or weak. The message never
 *                 includes the password.
 */
function readDevAdmin(env) {
    const password = env.DEV_ADMIN_PASSWORD || '';
    if (!PASSWORD_RULE.test(password)) {
        throw new Error('Set DEV_ADMIN_PASSWORD to at least 12 characters, including a number and a special character, to create the dev admin.');
    }
    return {
        email: devAdminEmail(env),
        password,
        first_name: 'Dev',
        last_name: 'Admin'
    };
}

/**
 * The dev admin's email address (not a secret; defaults to dev@pawseapp.com).
 *
 * @function devAdminEmail
 * @param {Object} env - Environment (normally process.env)
 * @returns {string} Email address
 */
function devAdminEmail(env) {
    return env.DEV_ADMIN_EMAIL || 'dev@pawseapp.com';
}

module.exports = { readDevAdmin, devAdminEmail };

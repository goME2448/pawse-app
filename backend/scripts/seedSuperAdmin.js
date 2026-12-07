/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file seedSuperAdmin.js
 * @description Creates the first super admin for a fresh installation.
 * @module scripts/seedSuperAdmin
 *
 * The email and password come from the environment, never from this file:
 *
 *   SUPER_ADMIN_EMAIL=you@example.com SUPER_ADMIN_PASSWORD='…' node scripts/seedSuperAdmin.js
 *
 * (or put both in the backend env file). The password must be at least 12
 * characters with a number and a special character. It is never logged.
 * This script used to hash and print a fixed password, which anyone reading
 * the repository could then use against any database it had been run on.
 */

const bcrypt = require('bcrypt');
const { v4: uuidv4 } = require('uuid');

const PASSWORD_RULE = /^(?=.*[0-9])(?=.*[!@#$%^&*(),.?":{}|<>]).{12,}$/;

/**
 * Check the seed inputs read from the environment.
 *
 * @function readSeedInput
 * @param {Object} env - Environment (normally process.env)
 * @returns {{email: string, password: string}} Validated input
 * @throws {Error} When either value is missing or the password is too weak.
 *                 Messages never include the password.
 */
function readSeedInput(env) {
    const email = (env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
    const password = env.SUPER_ADMIN_PASSWORD || '';
    if (!/\S+@\S+\.\S+/.test(email)) {
        throw new Error('Set SUPER_ADMIN_EMAIL to the new super admin\'s email address.');
    }
    if (!PASSWORD_RULE.test(password)) {
        throw new Error('Set SUPER_ADMIN_PASSWORD to at least 12 characters, including a number and a special character.');
    }
    return { email, password };
}

/**
 * Create the super admin unless an account with that email already exists.
 *
 * @async
 * @function seedSuperAdmin
 * @param {Object} input - Output of readSeedInput
 * @param {string} input.email - Super admin email
 * @param {string} input.password - Super admin password (plaintext, hashed here)
 * @returns {Promise<{created: boolean, email: string}>}
 */
async function seedSuperAdmin({ email, password }) {
    const User = require('../models/User');
    if (await User.exists({ email_address: email })) {
        return { created: false, email };
    }
    await User.create({
        user_id: uuidv4(),
        email_address: email,
        first_name: 'Super',
        last_name: 'Admin',
        user_type: 'super_admin',
        auth_method: 'password',
        account_status: 'active',
        password_hash: await bcrypt.hash(password, 10),
        terms_accepted: true
    });
    return { created: true, email };
}

/**
 * CLI entry point.
 *
 * @async
 * @function main
 */
async function main() {
    require('../config/secrets').loadEnvironment();
    const mongoose = require('mongoose');
    const logger = require('../utils/logger')('SeedSuperAdmin');

    let input;
    try {
        input = readSeedInput(process.env);
    } catch (error) {
        logger.error(error.message);
        process.exitCode = 1;
        return;
    }
    if (!process.env.MONGO_URI) {
        logger.error('MONGO_URI is not set.');
        process.exitCode = 1;
        return;
    }

    await mongoose.connect(process.env.MONGO_URI);
    try {
        const result = await seedSuperAdmin(input);
        logger.info(result.created
            ? `Super admin created for ${result.email}. Sign in with the password you supplied.`
            : `An account for ${result.email} already exists; nothing changed.`);
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error('Seeding failed:', error.message);
        process.exitCode = 1;
    });
}

module.exports = { readSeedInput, seedSuperAdmin, PASSWORD_RULE };

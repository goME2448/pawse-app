#!/usr/bin/env node
/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file devSyncSingleSchool.js
 * @description Development CLI tool for syncing EdLink sandbox data to local database
 * @module devSyncSingleSchool
 *
 * @overview
 * This script provides a command-line interface for developers to sync EdLink sandbox
 * data into their local MongoDB database for portal development and testing.
 *
 * **Features:**
 * - Sync ALL schools from EdLink sandbox (district-wide)
 * - List all available schools in sandbox
 * - View current sync status
 * - Reset/clear all EdLink data
 * - Auto-creates dev admin user for portal login
 *
 * **Commands:**
 * - `npm run sync`            - Sync all schools (default)
 * - `npm run sync -- --list`  - List available schools
 * - `npm run sync -- --reset` - Clear all EdLink data
 * - `npm run sync -- --status` - Show current sync status
 *
 * **Environment Variables Required:**
 * - MONGO_URI: MongoDB connection string
 * - EDLINK_SANDBOX_TOKEN: EdLink sandbox integration token (from EdLink dashboard)
 *
 * **Dev Admin Credentials:**
 * - Email: DEV_ADMIN_EMAIL (default: dev@pawseapp.com)
 * - Password: DEV_ADMIN_PASSWORD (required to create the admin; no default,
 *   at least 12 characters with a number and a special character)
 * - Auto-created on first sync if doesn't exist
 *
 * @note This is a DEVELOPMENT-ONLY tool - do not use in production
 * @note Dev admin credentials are read from the environment - never commit real
 *       credentials to this file or to the docs that reference it
 * @note Syncs are incremental (upsert by EdLink ID). Use --reset for a full database clear.
 *
 * @example
 * // List available schools
 * npm run sync -- --list
 *
 * @example
 * // Reset database
 * npm run sync -- --reset
 *
 * @requires dotenv
 * @requires mongoose
 * @requires bcrypt
 */

const fs = require('fs');
require('./config/secrets').loadEnvironment();
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const EdLinkIntegration = require('./models/EdLinkIntegration');
const User = require('./models/User');
const School = require('./models/School');
const edLinkService = require('./services/edLinkService');
const logger = require('./utils/logger')('DevSync');
const { readDevAdmin, devAdminEmail } = require('./utils/devAdmin');

/**
 * Dev admin email (not a secret). The password is read only when the admin
 * has to be created; see utils/devAdmin.js.
 *
 * @constant {string}
 */
const DEV_ADMIN_EMAIL = devAdminEmail(process.env);

/**
 * Parse command line arguments
 */
function parseArgs() {
    const args = process.argv.slice(2);
    const options = {
        command: 'sync', // default command
        help: false
    };

    for (const arg of args) {
        if (arg === '--help' || arg === '-h') {
            options.help = true;
        } else if (arg === '--list' || arg === '-l') {
            options.command = 'list';
        } else if (arg === '--reset' || arg === '-r') {
            options.command = 'reset';
        } else if (arg === '--status' || arg === '-s') {
            options.command = 'status';
        }
    }

    return options;
}

/**
 * Display help message
 */
function showHelp() {
    logger.info(`
EdLink Dev Sync Tool
====================

Syncs ALL EdLink sandbox schools for local development.

Usage:
  npm run sync              Sync all schools (default)
  npm run sync -- --list    List available schools
  npm run sync -- --reset   Clear all EdLink data
  npm run sync -- --status  Show current sync status
  npm run sync -- --help    Show this help

Environment:
  EDLINK_SANDBOX_TOKEN    EdLink sandbox integration token (required)
                          Get this from EdLink dashboard > Integrations

  MONGO_URI               MongoDB connection string (required)

Notes:
  - Creates a dev admin (${DEV_ADMIN_EMAIL}) if one doesn't exist
  - Syncs ALL schools in the district
  - Each sync clears previous EdLink data before importing
`);
}

/**
 * Connect to MongoDB
 */
async function connectDB() {
    if (!process.env.MONGO_URI) {
        logger.error('MONGO_URI not set in .env');
        process.exit(1);
    }
    await mongoose.connect(process.env.MONGO_URI);
    logger.info('Connected to MongoDB');
}

/**
 * Get or create dev admin user
 */
async function getOrCreateDevAdmin() {
    let admin = await User.findOne({
        email_address: DEV_ADMIN_EMAIL,
        user_type: { $in: ['admin', 'super_admin'] }
    });

    if (admin) {
        logger.info(`Using existing admin: ${admin.first_name} ${admin.last_name} (${admin.email_address})`);
        return admin;
    }

    // Throws (and the sync stops) when DEV_ADMIN_PASSWORD is unset or weak.
    const devAdmin = readDevAdmin(process.env);
    logger.info(`Creating dev admin: ${devAdmin.email}...`);
    const hashedPassword = await bcrypt.hash(devAdmin.password, 10);

    admin = new User({
        email_address: devAdmin.email,
        password_hash: hashedPassword,
        first_name: devAdmin.first_name,
        last_name: devAdmin.last_name,
        user_type: 'admin',
        auth_method: 'password',
        account_status: 'active',
        is_edlink_managed: false // Admin is not managed by EdLink
    });
    await admin.save();

    logger.info(`Created dev admin: ${DEV_ADMIN_EMAIL}`);
    return admin;
}

/**
 * Get integration token from environment
 */
function getToken() {
    const token = process.env.EDLINK_SANDBOX_TOKEN;
    if (!token) {
        logger.error('EDLINK_SANDBOX_TOKEN not set in .env');
        logger.error('Add this to your backend/.env file:');
        logger.error('  EDLINK_SANDBOX_TOKEN=your_token_here');
        logger.error('Get your token from EdLink dashboard > Integrations');
        process.exit(1);
    }
    return token;
}

/**
 * List available schools
 */
async function listSchools() {
    const token = getToken();

    logger.info('Fetching schools from EdLink...');
    const schools = await edLinkService.listSchools(token);

    if (schools.length === 0) {
        logger.info('No schools found in EdLink sandbox.');
        return;
    }

    logger.info(`Available Schools (${schools.length}):`);
    logger.info('─'.repeat(60));

    schools.forEach((school, idx) => {
        const grades = school.grade_levels?.length > 0
            ? `Grades: ${school.grade_levels.join(', ')}`
            : 'No grade levels';
        logger.info(`  ${idx + 1}. ${school.name}`);
        logger.info(`     ${grades}`);
        logger.info(`     ID: ${school.id}`);
    });

    logger.info('─'.repeat(60));
    logger.info('To sync a specific school: npm run sync -- --school=N');
}

/**
 * Show current sync status
 */
async function showStatus() {
    const integration = await EdLinkIntegration.findOne().sort({ createdAt: -1 });

    if (!integration) {
        logger.info('No EdLink integration found.');
        logger.info('Run `npm run sync` to sync data.');
        return;
    }

    const admin = await User.findOne({
        user_type: { $in: ['admin', 'super_admin'] },
        is_edlink_managed: { $ne: true }
    });

    const school = integration.school_id
        ? await mongoose.model('School').findById(integration.school_id)
        : null;

    logger.info('Current EdLink Integration:');
    logger.info('─'.repeat(50));
    logger.info(`  Status:       ${integration.sync_status}`);
    logger.info(`  Last Sync:    ${integration.last_sync_at?.toLocaleString() || 'Never'}`);
    logger.info(`  School:       ${school?.school_name || 'None'}`);
    logger.info(`  Admin:        ${admin?.email_address || 'None'}`);

    if (integration.sync_stats?.last_sync_result) {
        const r = integration.sync_stats.last_sync_result;
        logger.info('Last Sync Results:');
        logger.info(`  Students:     ${r.students_synced || 0}`);
        logger.info(`  Teachers:     ${r.teachers_synced || 0}`);
        logger.info(`  Classes:      ${r.classes_synced || 0}`);
        logger.info(`  Periods:      ${r.periods_synced || 0}`);
        logger.info(`  Sessions:     ${r.sessions_synced || 0}`);
    }
}

/**
 * Reset all EdLink data
 */
async function resetData() {
    logger.info('Clearing all EdLink data...');
    const results = await edLinkService.dangerouslyDeleteAllEdLinkData();

    logger.info('Cleared:');
    logger.info('─'.repeat(30));
    Object.entries(results).forEach(([key, count]) => {
        if (count > 0) {
            logger.info(`  ${key}: ${count}`);
        }
    });
    logger.info('Database reset complete.');
}

/**
 * Sync all schools from EdLink sandbox
 */
async function syncAllSchools() {
    const token = getToken();

    // Get or create admin
    const admin = await getOrCreateDevAdmin();

    // Fetch available schools first to show what we're syncing
    logger.info('Fetching schools from EdLink...');
    const schools = await edLinkService.listSchools(token);

    if (schools.length === 0) {
        logger.error('No schools found in EdLink sandbox!');
        process.exit(1);
    }

    logger.info(`Found ${schools.length} school(s) to sync:`);
    schools.forEach((s, i) => logger.info(`  ${i + 1}. ${s.name}`));

    // Get source info
    let sourceInfo;
    try {
        sourceInfo = await edLinkService.getSourceInfo(token);
        logger.info(`Provider: ${sourceInfo.source_name}`);
    } catch (error) {
        logger.warn('Could not fetch source info, using defaults');
        sourceInfo = {
            source_id: 'unknown',
            source_name: 'EdLink Sandbox'
        };
    }

    // Delete existing integration
    await EdLinkIntegration.deleteMany({ connected_by_user_id: admin._id });

    // Create new integration
    const integration = new EdLinkIntegration({
        access_token: token,
        edlink_integration_id: `dev-${Date.now()}`,
        sync_status: 'active',
        provider_info: sourceInfo,
        last_connection_at: new Date(),
        sync_config: {
            sync_interval_minutes: 1440,
            auto_sync_enabled: false
        },
        connected_by_user_id: admin._id
    });
    await integration.save();

    // Run sync for all schools
    logger.info('Starting sync...');
    const results = await edLinkService.fullSync(integration._id, admin._id);

    // Display results
    const schoolCount = results.schools.allSchoolMongoIds?.length || 0;
    logger.info('═'.repeat(50));
    logger.info('SYNC COMPLETE');
    logger.info('═'.repeat(50));
    logger.info(`Duration: ${results.duration_ms}ms`);

    logger.info('Data Synced:');
    logger.info('─'.repeat(30));
    logger.info(`  Schools:      ${schoolCount}`);
    logger.info(`  Students:     ${results.people.studentsCreated}`);
    logger.info(`  Teachers:     ${results.people.teachersCreated}`);
    logger.info(`  Courses:      ${results.courses.coursesCreated}`);
    logger.info(`  Classes:      ${results.classes.classInstancesCreated}`);
    logger.info(`  Enrollments:  ${results.enrollments.enrollmentsCreated}`);
    logger.info(`  Sessions:     ${results.sessions.sessionsCreated}`);
    logger.info('─'.repeat(30));
    logger.info(`Admin Login: ${DEV_ADMIN_EMAIL}`);
    logger.info('─'.repeat(30));
}

/**
 * Main entry point
 */
async function main() {
    const options = parseArgs();

    if (options.help) {
        showHelp();
        process.exit(0);
    }

    try {
        await connectDB();

        switch (options.command) {
            case 'list':
                await listSchools();
                break;
            case 'reset':
                await resetData();
                break;
            case 'status':
                await showStatus();
                break;
            case 'sync':
            default:
                await syncAllSchools();
                break;
        }

    } catch (error) {
        logger.error('Error', error);
        if (process.env.DEBUG) {
            logger.debug('Full error details', error);
        }
        process.exit(1);
    } finally {
        await mongoose.disconnect();
    }
}

main();

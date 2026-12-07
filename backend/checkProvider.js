/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file checkProvider.js
 * @description Quick utility to check EdLink integration provider info and last sync stats
 * @module checkProvider
 *
 * @overview
 * Simple diagnostic script that displays the current EdLink integration's provider
 * information and last sync statistics. Useful for verifying provider capabilities
 * (periods support, calendars support) and checking sync results.
 *
 * **What This Shows:**
 * - Provider name (e.g., "PowerSchool", "Infinite Campus", "EdLink Sandbox")
 * - Provider capabilities flags:
 *   - supports_periods: Whether provider supports Periods API
 *   - supports_calendars: Whether provider supports Calendars API
 * - Last sync statistics:
 *   - Students synced
 *   - Teachers synced
 *   - Classes synced
 *   - Sessions synced
 *   - Periods synced
 *   - Calendars synced
 *   - Days synced
 *
 * **Usage:**
 * ```bash
 * node checkProvider.js
 * ```
 *
 * **Environment Variables Required:**
 * - MONGO_URI: MongoDB connection string
 *
 * **Exit Codes:**
 * - 0: Success
 * - 1: Error (no integration found or database error)
 *
 * @note This is a READ-ONLY diagnostic tool - does not modify data
 * @note Safe to run in development or production environments
 *
 * @example
 * // Run diagnostic
 * node checkProvider.js
 *
 * // Example output:
 * // Provider: PowerSchool
 * // Supports Periods: true
 * // Supports Calendars: false
 * // Last Sync Stats:
 * //   Students: 450
 * //   Teachers: 35
 * //   Classes: 120
 *
 * @requires dotenv
 * @requires mongoose
 */

require('./config/secrets').loadEnvironment();
const mongoose = require('mongoose');
const EdLinkIntegration = require('./models/EdLinkIntegration');
const logger = require('./utils/logger')('CheckProvider');

/**
 * Check EdLink Provider Info
 *
 * Connects to MongoDB, fetches the most recent EdLinkIntegration document,
 * and displays provider information and sync statistics in a formatted output.
 *
 * @async
 * @function checkProvider
 * @returns {Promise<void>} Resolves when check completes
 * @throws {Error} If database connection fails
 */
async function checkProvider() {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    const integration = await EdLinkIntegration.findOne().lean();

    if (!integration) {
      logger.warn('No EdLink integration found');
      await mongoose.disconnect();
      return;
    }

    logger.info('EdLink Integration Info:');
    logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    logger.info(`Provider: ${integration.provider || 'NOT SET'}`);
    logger.info(`Source Name: ${integration.provider_info?.source_name || 'NOT SET'}`);
    logger.info(`Supports Periods: ${integration.provider_info?.supports_periods || false}`);
    logger.info(`Supports Calendars: ${integration.provider_info?.supports_calendars || false}`);
    logger.info('Last Sync Stats:');
    if (integration.sync_stats?.last_sync_result) {
      const stats = integration.sync_stats.last_sync_result;
      logger.info(`  Students: ${stats.students_synced || 0}`);
      logger.info(`  Teachers: ${stats.teachers_synced || 0}`);
      logger.info(`  Classes: ${stats.classes_synced || 0}`);
      logger.info(`  Sessions: ${stats.sessions_synced || 0}`);
      logger.info(`  Periods: ${stats.periods_synced || 0}`);
      logger.info(`  Calendars: ${stats.calendars_synced || 0}`);
      logger.info(`  Days: ${stats.days_synced || 0}`);
    }

    await mongoose.disconnect();
  } catch (err) {
    logger.error('Error', err);
    process.exit(1);
  }
}

checkProvider();

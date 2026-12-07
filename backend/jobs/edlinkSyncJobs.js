/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file edlinkSyncJobs.js
 * @description Background job for automated EdLink data synchronization.
 *              Periodically checks for active integrations due for sync and
 *              runs incremental upserts to keep school data current.
 *              Only runs outside of school hours to avoid disruption.
 * @module jobs/edlinkSyncJobs
 */

const EdLinkIntegration = require('../models/EdLinkIntegration');
const School = require('../models/School');
const edLinkService = require('../services/edLinkService');
const { formatInTimeZone } = require('date-fns-tz');
const logger = require('../utils/logger')('EdLinkSync');

/**
 * Interval for checking if any integrations need syncing (15 minutes)
 * The actual sync frequency per-integration is controlled by sync_config.sync_interval_minutes
 * @constant {number}
 */
const SYNC_CHECK_INTERVAL_MS = 15 * 60 * 1000;

/**
 * Reference to the running interval, null when stopped
 * @type {NodeJS.Timeout|null}
 */
let syncIntervalId = null;

/**
 * Track if a sync is currently running to prevent overlapping syncs
 * @type {boolean}
 */
let isSyncing = false;

/**
 * Check if a school is currently within school hours
 *
 * @param {Object} school - School document with timezone and hours
 * @returns {boolean} True if currently within school hours
 */
function isWithinSchoolHours(school) {
    if (!school?.timezone || !school?.school_hours_start || !school?.school_hours_end) {
        return false; // If hours not configured, allow sync
    }

    try {
        const currentTime = formatInTimeZone(new Date(), school.timezone, 'HH:mm');
        return currentTime >= school.school_hours_start && currentTime < school.school_hours_end;
    } catch {
        return false; // If timezone is invalid, allow sync
    }
}

/**
 * Check all active EdLink integrations and run sync for any that are due
 *
 * For each integration with sync_status='active', checks if enough time has
 * elapsed since last_sync_at based on that integration's sync_interval_minutes.
 * Only syncs schools that are currently outside of school hours.
 *
 * Safeguards:
 * - Skips if a sync is already running (prevents overlapping syncs)
 * - Skips schools currently within school hours
 * - Catches errors per-integration so one failure doesn't block others
 * - Updates integration error_log on failure
 *
 * @async
 * @function checkAndRunSyncs
 * @returns {Promise<void>}
 */
async function checkAndRunSyncs() {
    if (isSyncing) {
        return;
    }

    try {
        isSyncing = true;

        // Find active integrations that have schools linked (setup complete)
        const integrations = await EdLinkIntegration.find({
            sync_status: 'active',
            $or: [
                { school_id: { $exists: true, $ne: null } },
                { school_ids: { $exists: true, $ne: [] } }
            ]
        }).lean();

        if (integrations.length === 0) return;

        const now = Date.now();

        for (const integration of integrations) {
            try {
                const intervalMs = (integration.sync_config?.sync_interval_minutes || 1440) * 60 * 1000;
                const lastSync = integration.last_sync_at ? new Date(integration.last_sync_at).getTime() : 0;

                if (now - lastSync >= intervalMs) {
                    // Check ALL linked schools — skip sync if ANY is in session (conservative)
                    const linkedSchoolIds = integration.school_ids?.length > 0
                        ? integration.school_ids
                        : (integration.school_id ? [integration.school_id] : []);

                    const schools = await School.find({ _id: { $in: linkedSchoolIds } })
                        .select('timezone school_hours_start school_hours_end school_name')
                        .lean();

                    const anyInSession = schools.some(s => isWithinSchoolHours(s));
                    if (anyInSession) {
                        continue;
                    }

                    const schoolNames = schools.map(s => s.school_name).join(', ');
                    logger.info(`Starting sync for ${schoolNames || integration._id}`);
                    const result = await edLinkService.fullSync(integration._id);
                    logger.info(`Sync complete for ${schoolNames || integration._id} in ${result.duration_ms}ms`);
                }
            } catch (err) {
                logger.error(`Sync failed for integration ${integration._id}`, err);
                // Error handling is done inside fullSync() (updates integration.sync_status and error_log)
            }
        }
    } catch (error) {
        logger.error('Error checking syncs', error);
    } finally {
        isSyncing = false;
    }
}

/**
 * Start the EdLink sync background job
 *
 * Schedules periodic checks for integrations that need syncing.
 * Runs first check after 30 seconds, then every SYNC_CHECK_INTERVAL_MS.
 * Syncs only run outside of school hours.
 *
 * @function start
 * @returns {void}
 */
function start() {
    // Delay first check by 30 seconds to let server fully initialize
    setTimeout(() => {
        checkAndRunSyncs();
        syncIntervalId = setInterval(checkAndRunSyncs, SYNC_CHECK_INTERVAL_MS);
        logger.info(`Scheduled (checks every ${SYNC_CHECK_INTERVAL_MS / 60000}min, runs outside school hours only).`);
    }, 30000);
}

/**
 * Stop the EdLink sync background job
 *
 * Clears the running interval for graceful shutdown.
 *
 * @function stop
 * @returns {void}
 */
function stop() {
    if (syncIntervalId) {
        clearInterval(syncIntervalId);
        syncIntervalId = null;
        logger.info('Stopped.');
    }
}

module.exports = { start, stop };

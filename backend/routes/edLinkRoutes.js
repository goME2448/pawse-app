/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file edLinkRoutes.js
 * @description EdLink integration endpoints - OAuth and data synchronization
 * @route /api/edlink
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { verifyWebhookSignature } = require('../middleware/webhookAuthMiddleware');
const edLinkService = require('../services/edLinkService');
const EdLinkIntegration = require('../models/EdLinkIntegration');
const School = require('../models/School');
const AuditLog = require('../models/AuditLog');
const crypto = require('crypto');
const logger = require('../utils/logger')('EdLinkRoutes');

/**
 * Find an EdLink integration linked to a given school
 *
 * Checks both the primary school_id and the multi-school school_ids array.
 *
 * @param {mongoose.Types.ObjectId} schoolMongoId - School MongoDB ID
 * @param {Object} [extraFilter={}] - Additional query filters (e.g., sync_status)
 * @returns {Promise<Object|null>} EdLinkIntegration document or null
 */
function findIntegrationBySchool(schoolMongoId, extraFilter = {}) {
    return EdLinkIntegration.findOne({
        $or: [{ school_id: schoolMongoId }, { school_ids: schoolMongoId }],
        ...extraFilter
    });
}

/**
 * Initiate EdLink OAuth connection (DEPRECATED)
 *
 * @deprecated Use POST /widget-success with embedded EdLink widget instead
 * @route POST /api/edlink/connect
 * @access Admin only
 *
 * @description Legacy OAuth flow for EdLink integration. Generates authorization URL
 * and CSRF state parameter for manual OAuth flow.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.user.user_type - User type (must be 'admin' or 'super_admin')
 *
 * @returns {Object} 200 - Authorization URL and state parameter
 * @returns {string} authorization_url - EdLink OAuth URL
 * @returns {string} state - CSRF protection state parameter
 * @returns {Object} 400 - Integration already exists
 * @returns {Object} 403 - User is not an admin
 * @returns {Object} 500 - Server error
 *
 * @todo Implement session/cache storage for state validation
 * @todo Add proper CSRF state validation in callback
 */
router.post('/connect', authMiddleware, async (req, res) => {
    try {
        const { schoolMongoId, user_type } = req.user;

        // Only admins can connect EdLink
        if (user_type !== 'admin' && user_type !== 'super_admin') {
            return res.status(403).json({ message: 'Only admins can connect EdLink integration' });
        }

        // Check if integration already exists
        const existingIntegration = await findIntegrationBySchool(schoolMongoId);
        if (existingIntegration && existingIntegration.sync_status !== 'disconnected') {
            return res.status(400).json({
                message: 'EdLink integration already exists for this school',
                integration_id: existingIntegration._id
            });
        }

        // This legacy OAuth flow is deprecated — use POST /widget-success instead.
        // Disabled because the CSRF state parameter was never validated server-side.
        return res.status(410).json({
            message: 'This endpoint is deprecated. Use the EdLink embedded widget flow instead.'
        });

    } catch (error) {
        logger.error('Error initiating connection', error);
        res.status(500).json({
            message: 'Failed to initiate EdLink connection',
        });
    }
});

/**
 * Handle EdLink OAuth callback (DISABLED)
 *
 * @deprecated Use POST /widget-success with the embedded EdLink widget instead
 * @route GET /api/edlink/callback
 * @access Public (callback from EdLink) — always rejects
 *
 * @description Legacy half of the manual OAuth flow. Permanently disabled.
 *
 * This endpoint previously exchanged whatever `code` it was handed for tokens,
 * using our EdLink client secret, with the CSRF `state` parameter accepted but
 * never validated. Because its initiator (POST /connect) already returns 410,
 * no legitimate caller can reach it — the only reachable callers were
 * unsolicited ones. Rather than add state validation to a flow nothing can
 * start, both halves are closed so the code-exchange path cannot be driven by
 * an outside party at all.
 *
 * If the manual OAuth flow is ever revived, it needs a server-side state store
 * (state -> school_id, single-use, short TTL) validated here before any
 * exchange.
 *
 * @returns {Object} 410 - Endpoint permanently disabled
 */
router.get('/callback', (req, res) => {
    logger.warn('Rejected call to disabled legacy EdLink OAuth callback');
    return res.status(410).json({
        message: 'This endpoint is deprecated. Use the EdLink embedded widget flow instead.'
    });
});

/**
 * Handle successful EdLink embedded widget onboarding
 *
 * @route POST /api/edlink/widget-success
 * @access Admin only
 *
 * @description Primary method for connecting EdLink integration. Receives integration
 * token from embedded EdLink widget, creates integration record, and triggers initial
 * full sync. The sync will create school records, link integration to school, and
 * associate admin user with school.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.mongoId - Admin's user MongoDB ID
 * @param {string} req.user.user_type - User type (must be 'admin' or 'super_admin')
 * @param {Object} req.body - Request body
 * @param {string} req.body.integration_token - Integration token from EdLink widget
 * @param {string} req.body.integration_id - EdLink integration ID
 *
 * @returns {Object} 200 - Integration connected successfully
 * @returns {string} integration_id - MongoDB ID of created integration
 * @returns {string} provider - Provider name (e.g., "PowerSchool")
 * @returns {boolean} supports_periods - Whether provider supports automatic period sync
 * @returns {string} sync_id - Unique ID for tracking initial sync
 * @returns {Object} 400 - Missing integration token
 * @returns {Object} 403 - User is not an admin
 * @returns {Object} 500 - Server error
 *
 * @fires edLinkService.fullSync - Triggers background sync with user ID for school linkage
 */
router.post('/widget-success', authMiddleware, async (req, res) => {
    try {
        const { mongoId, user_type } = req.user;
        const { integration_token, integration_id } = req.body;

        // Only admins can connect EdLink
        if (user_type !== 'admin' && user_type !== 'super_admin') {
            return res.status(403).json({ message: 'Only admins can connect EdLink integration' });
        }

        if (!integration_token) {
            return res.status(400).json({ message: 'Integration token is required' });
        }

        // Get source/provider information from EdLink
        const sourceInfo = await edLinkService.getSourceInfo(integration_token);

        // Create EdLink integration record (school will be created during sync)
        // For new admins without a school yet, we create a temporary integration
        // that will be linked to the school once sync creates it
        const integration = new EdLinkIntegration({
            access_token: integration_token,
            edlink_integration_id: integration_id,
            sync_status: 'active',
            provider: sourceInfo.provider,
            provider_info: sourceInfo,
            last_connection_at: new Date(),
            sync_config: {
                sync_interval_minutes: 1440, // Once daily
                auto_sync_enabled: true
            },
            // NOTE: school_id will be populated during sync when school is created
            connected_by_user_id: mongoId // Track which admin connected this
        });
        await integration.save();

        // Trigger initial full sync in background
        // The sync will:
        // 1. Create School records from EdLink data
        // 2. Link this integration to the school
        // 3. Link the admin user to the school
        const syncId = crypto.randomBytes(16).toString('hex');
        logger.info(`Starting initial sync ${syncId} for integration ${integration._id}`);

        edLinkService.fullSync(integration._id, mongoId) // Pass user ID to link admin after sync
            .then(results => {
                logger.info(`Initial sync ${syncId} completed`, results);
            })
            .catch(error => {
                logger.error(`Initial sync ${syncId} failed`, error);
            });

        res.status(200).json({
            success: true,
            message: 'EdLink integration connected successfully. Initial sync started.',
            integration_id: integration._id,
            provider: sourceInfo.source_name,
            sync_id: syncId
        });

    } catch (error) {
        logger.error('Error in widget success handler', error);
        res.status(500).json({
            message: 'Failed to save EdLink integration',
        });
    }
});

/**
 * Manually trigger EdLink data synchronization
 *
 * @route POST /api/edlink/sync
 * @access Admin only
 *
 * @description Triggers a manual full sync of all EdLink data for the school.
 * Sync runs in background and does not block response. Use sync_id to track
 * sync progress in logs.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.user.user_type - User type (must be 'admin' or 'super_admin')
 * @param {Object} req.body - Request body
 * @param {string} [req.body.sync_type=full] - Type of sync to perform (currently only 'full')
 *
 * @returns {Object} 200 - Sync started successfully
 * @returns {string} sync_id - Unique ID for tracking this sync operation
 * @returns {string} sync_type - Type of sync performed
 * @returns {string} integration_id - MongoDB ID of integration
 * @returns {string} status - Sync status ('started')
 * @returns {Object} 400 - Integration is paused
 * @returns {Object} 403 - User is not an admin
 * @returns {Object} 404 - No EdLink integration found for school
 * @returns {Object} 500 - Server error
 *
 * @fires edLinkService.fullSync - Triggers background sync operation
 */
router.post('/sync', authMiddleware, async (req, res) => {
    try {
        const { schoolMongoId, user_type } = req.user;
        const { sync_type = 'full' } = req.body;

        // Only admins can trigger sync
        if (user_type !== 'admin' && user_type !== 'super_admin') {
            return res.status(403).json({ message: 'Only admins can trigger sync' });
        }

        // Check if integration exists
        const integration = await findIntegrationBySchool(schoolMongoId);
        if (!integration) {
            return res.status(404).json({ message: 'No EdLink integration found for this school' });
        }

        if (integration.sync_status === 'paused') {
            return res.status(400).json({ message: 'EdLink integration is paused' });
        }

        // Start sync in background (don't wait for completion)
        const syncId = crypto.randomBytes(16).toString('hex');

        // Log sync trigger
        await new AuditLog({
            performing_user_id: req.user.mongoId,
            school_id: schoolMongoId,
            action_type: 'EDLINK_SYNC_TRIGGERED',
            details: {
                sync_id: syncId,
                sync_type: sync_type,
                integration_id: integration._id.toString()
            }
        }).save();

        // Execute sync (fullSync now expects integration._id, not schoolMongoId)
        edLinkService.fullSync(integration._id)
            .then(results => {
                logger.info(`Sync ${syncId} completed successfully`, results);
            })
            .catch(error => {
                logger.error(`Sync ${syncId} failed`, error);
            });

        res.status(200).json({
            success: true,
            message: 'Sync started',
            sync_id: syncId,
            sync_type: sync_type,
            integration_id: integration._id,
            status: 'started'
        });

    } catch (error) {
        logger.error('Error triggering sync', error);
        res.status(500).json({
            message: 'Failed to trigger sync',
        });
    }
});

/**
 * Get EdLink integration status and sync information
 *
 * @route GET /api/edlink/status
 * @access Admin only
 *
 * @description Returns detailed status of EdLink integration including sync history,
 * provider information, error logs, and next scheduled sync time.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.user.user_type - User type (must be 'admin' or 'super_admin')
 *
 * @returns {Object} 200 - Integration status
 * @returns {boolean} connected - Whether integration exists
 * @returns {string} status - Integration sync status (active/paused/disconnected)
 * @returns {Object} provider_info - Provider details including name and capabilities
 * @returns {Date} last_sync - Timestamp of last successful sync
 * @returns {Date} next_sync - Calculated timestamp of next scheduled sync
 * @returns {number} sync_duration_ms - Duration of last sync in milliseconds
 * @returns {Object} sync_stats - Statistics from last sync (counts of records processed)
 * @returns {Object} sync_config - Sync configuration including interval
 * @returns {Array} recent_errors - Most recent unresolved errors (max 5)
 * @returns {Object} 403 - User is not an admin
 * @returns {Object} 500 - Server error
 */
router.get('/status', authMiddleware, async (req, res) => {
    try {
        const { schoolMongoId, user_type } = req.user;

        // Only admins can view status
        if (user_type !== 'admin' && user_type !== 'super_admin') {
            return res.status(403).json({ message: 'Only admins can view integration status' });
        }

        const integration = await findIntegrationBySchool(schoolMongoId);

        if (!integration) {
            return res.status(200).json({
                connected: false,
                message: 'No EdLink integration found'
            });
        }

        // Calculate next sync time
        const nextSync = integration.last_sync_at
            ? new Date(integration.last_sync_at.getTime() + integration.sync_config.sync_interval_minutes * 60000)
            : null;

        res.status(200).json({
            connected: true,
            status: integration.sync_status,
            provider_info: {
                ...integration.provider_info,
                // Add helpful message for UI
                periods_message: integration.provider_info?.supports_periods
                    ? 'This provider supports automatic period syncing'
                    : 'This provider does not support automatic periods. Please create periods manually.'
            },
            last_sync: integration.last_sync_at,
            next_sync: nextSync,
            sync_duration_ms: integration.last_sync_duration_ms,
            sync_stats: integration.sync_stats,
            sync_config: integration.sync_config,
            recent_errors: integration.error_log
                .filter(e => !e.resolved)
                .slice(-5)
                .map(e => ({
                    timestamp: e.timestamp,
                    type: e.error_type,
                    message: e.error_message
                }))
        });

    } catch (error) {
        logger.error('Error fetching status', error);
        res.status(500).json({
            message: 'Failed to fetch integration status',
        });
    }
});

/**
 * Check if user has EdLink integration (simplified status for login flow)
 *
 * @route GET /api/edlink/integration-status
 * @access Authenticated users
 *
 * @description Lightweight check to determine if admin has an EdLink integration.
 * Used during login flow to decide whether to redirect to onboarding. Works for
 * admins even without school_id set yet by checking connected_by_user_id.
 * Non-admin users always return hasIntegration: true (they don't need EdLink).
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.mongoId - User's MongoDB ID
 * @param {string} [req.user.schoolMongoId] - User's school MongoDB ID (may be null for new admins)
 * @param {string} req.user.user_type - User type
 *
 * @returns {Object} 200 - Integration status check result
 * @returns {boolean} hasIntegration - Whether user has EdLink integration or doesn't need it
 * @returns {Object} 500 - Server error
 */
router.get('/integration-status', authMiddleware, async (req, res) => {
    try {
        const { mongoId, schoolMongoId, user_type } = req.user;

        // Only check for admins
        if (user_type !== 'admin' && user_type !== 'super_admin') {
            return res.status(200).json({ hasIntegration: true }); // Other user types don't need EdLink
        }

        // Check by school first (if they have one)
        let integration = null;
        if (schoolMongoId) {
            integration = await findIntegrationBySchool(schoolMongoId, {
                sync_status: { $ne: 'disconnected' }
            });
        }

        // If no integration by school, check if they connected one themselves
        if (!integration) {
            integration = await EdLinkIntegration.findOne({
                connected_by_user_id: mongoId,
                sync_status: { $ne: 'disconnected' }
            });
        }

        res.status(200).json({
            hasIntegration: !!integration
        });

    } catch (error) {
        logger.error('Error checking integration status', error);
        res.status(500).json({
            message: 'Failed to check integration status',
        });
    }
});

/**
 * Disconnect EdLink integration
 *
 * @route DELETE /api/edlink/disconnect
 * @access Admin only
 *
 * @description Disconnects EdLink integration for the school. Can either soft-delete
 * (mark as disconnected while retaining data) or hard-delete (remove all integration data).
 * Updates school record to reflect disconnection.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.user.user_type - User type (must be 'admin' or 'super_admin')
 * @param {Object} req.body - Request body
 * @param {boolean} [req.body.delete_data=false] - Whether to hard-delete integration data
 *
 * @returns {Object} 200 - Integration disconnected successfully
 * @returns {string} message - Success message indicating soft or hard delete
 * @returns {Object} 403 - User is not an admin
 * @returns {Object} 404 - No EdLink integration found for school
 * @returns {Object} 500 - Server error
 *
 * @note Hard delete (delete_data=true) removes all EdLink integration data permanently
 * @note Soft delete retains data but stops sync operations
 */
router.delete('/disconnect', authMiddleware, async (req, res) => {
    try {
        const { schoolMongoId, user_type } = req.user;
        const { delete_data = false } = req.body;

        // Only admins can disconnect
        if (user_type !== 'admin' && user_type !== 'super_admin') {
            return res.status(403).json({ message: 'Only admins can disconnect integration' });
        }

        const integration = await findIntegrationBySchool(schoolMongoId);
        if (!integration) {
            return res.status(404).json({ message: 'No EdLink integration found' });
        }

        // Collect all linked school IDs for this integration
        const allLinkedSchoolIds = integration.school_ids?.length > 0
            ? integration.school_ids
            : (integration.school_id ? [integration.school_id] : []);

        if (delete_data) {
            // Delete integration record
            await EdLinkIntegration.deleteOne({ _id: integration._id });

            // Update ALL linked schools
            if (allLinkedSchoolIds.length > 0) {
                await School.updateMany(
                    { _id: { $in: allLinkedSchoolIds } },
                    { $set: { has_edlink_integration: false } }
                );
            }

            res.status(200).json({
                success: true,
                message: 'EdLink integration deleted successfully'
            });
        } else {
            // Just mark as disconnected
            integration.sync_status = 'disconnected';
            await integration.save();

            // Update ALL linked schools
            if (allLinkedSchoolIds.length > 0) {
                await School.updateMany(
                    { _id: { $in: allLinkedSchoolIds } },
                    { $set: { has_edlink_integration: false } }
                );
            }

            res.status(200).json({
                success: true,
                message: 'EdLink integration disconnected (data retained)'
            });
        }

    } catch (error) {
        logger.error('Error disconnecting', error);
        res.status(500).json({
            message: 'Failed to disconnect integration',
        });
    }
});

/**
 * Receive and process EdLink webhook events
 *
 * @route POST /api/edlink/webhooks
 * @access Public (called by EdLink)
 *
 * @description Receives real-time webhook events from EdLink when data changes in
 * the SIS system. Events include person/enrollment creation, updates, and deletions.
 * Endpoint is public but should verify webhook signature for security.
 *
 * @param {Object} req.headers - HTTP headers
 * @param {string} req.headers.x-edlink-signature - Webhook signature from EdLink
 * @param {Object} req.body - Webhook payload
 * @param {string} req.body.event - Event type (e.g., 'person.created', 'enrollment.deleted')
 *
 * @returns {Object} 200 - Webhook received successfully
 * @returns {boolean} received - Confirmation of receipt
 * @returns {Object} 401 - Missing or invalid webhook signature
 * @returns {Object} 503 - EDLINK_WEBHOOK_SECRET not configured (fails closed)
 * @returns {Object} 500 - Server error processing webhook
 *
 * @todo Process webhook events and update local database accordingly
 * @todo Handle event types: person.created, person.updated, person.deleted,
 *       enrollment.created, enrollment.updated, enrollment.deleted, etc.
 *
 * @note Callers are authenticated by HMAC-SHA256 over the raw body, keyed on
 *       EDLINK_WEBHOOK_SECRET. The endpoint fails closed when that secret is
 *       absent, so an unconfigured deployment rejects rather than accepts.
 * @note EdLink's exact signature construction must be confirmed against their
 *       docs before this handler is given real side effects — today it only logs.
 *
 * @see https://ed.link/docs/api/v2.0/webhooks EdLink Webhooks Documentation
 */
router.post('/webhooks', verifyWebhookSignature({
    headerName: 'x-edlink-signature',
    secretEnvVar: 'EDLINK_WEBHOOK_SECRET',
    provider: 'EdLink'
}), async (req, res) => {
    try {
        const payload = req.body;

        logger.info('Received webhook event', { event: payload.event });

        // TODO: Process webhook events
        // - person.created
        // - person.updated
        // - person.deleted
        // - enrollment.created
        // - enrollment.deleted
        // etc.

        res.status(200).json({ received: true });

    } catch (error) {
        logger.error('Error processing webhook', error);
        res.status(500).json({
            message: 'Failed to process webhook',
        });
    }
});

module.exports = router;

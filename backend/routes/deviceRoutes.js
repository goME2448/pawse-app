/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file deviceRoutes.js
 * @description Device management endpoints - push token registration and updates
 * @route /api/devices
 */

const express = require('express');
const router = express.Router();
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const authMiddleware = require('../middleware/authMiddleware');
const Device = require('../models/Device');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const logger = require('../utils/logger')('Device');

/**
 * Per-user rate limiter for push token updates
 * Generous limit since tokens may change on app launch, but prevents flooding
 */
const pushTokenLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 10, // 10 requests per minute per user
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.mongoId || ipKeyGenerator(req),
    message: { message: 'Too many token updates. Please try again later.' }
});

/**
 * @route   POST /api/devices/push-tokens
 * @desc    Register or update push tokens (APNs and Live Activity)
 * @access  Private (requires authentication)
 * @param   {string} [push_token] - Standard APNs push token for background notifications
 * @param   {string} [live_activity_push_token] - Live Activity push token for lock screen updates
 * @returns {200} Tokens updated successfully
 * @returns {400} If no tokens provided
 * @returns {404} If no active device enrollment found
 * @returns {500} If server error
 * @note    iOS app should call this when tokens are first obtained and whenever they change
 * @note    Live Activity tokens are unique per activity instance and must be re-registered on each activity start
 */
router.post('/push-tokens', authMiddleware, pushTokenLimiter, async (req, res) => {
    try {
        const { mongoId: studentMongoId } = req.user;
        const { push_token, live_activity_push_token } = req.body;

        // Validate at least one token is provided
        if (!push_token && !live_activity_push_token) {
            return res.status(400).json({
                success: false,
                message: 'At least one token (push_token or live_activity_push_token) must be provided.'
            });
        }

        // Find active enrollment to get device
        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        }).lean();

        if (!enrollment) {
            return res.status(404).json({
                success: false,
                message: 'No active device enrollment found for this user.'
            });
        }

        // Build update object with only provided tokens
        const updateFields = {};
        if (push_token) {
            updateFields.push_token = push_token;
        }
        if (live_activity_push_token) {
            updateFields.live_activity_push_token = live_activity_push_token;
        }
        updateFields.last_check_in = new Date();

        // Update device with new tokens
        const device = await Device.findByIdAndUpdate(
            enrollment.device_id,
            { $set: updateFields },
            { new: true }
        );

        if (!device) {
            return res.status(404).json({
                success: false,
                message: 'Device not found for this enrollment.'
            });
        }

        logger.debug(`Push tokens updated for student ${studentMongoId}: ${push_token ? 'APNs token updated' : ''} ${live_activity_push_token ? 'Live Activity token updated' : ''}`);

        res.status(200).json({
            success: true,
            message: 'Push tokens updated successfully.',
            data: {
                push_token_updated: !!push_token,
                live_activity_token_updated: !!live_activity_push_token
            }
        });

    } catch (error) {
        logger.error('Error updating push tokens', error);
        res.status(500).json({
            success: false,
            message: 'Server error updating push tokens.'
        });
    }
});

/**
 * @route   DELETE /api/devices/live-activity-token
 * @desc    Clear Live Activity push token (called when activity ends)
 * @access  Private (requires authentication)
 * @returns {200} Token cleared successfully
 * @returns {404} If no active device enrollment found
 * @returns {500} If server error
 * @note    iOS app should call this when Live Activity ends to prevent stale token usage
 */
router.delete('/live-activity-token', authMiddleware, async (req, res) => {
    try {
        const { mongoId: studentMongoId } = req.user;

        const enrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        }).lean();

        if (!enrollment) {
            return res.status(404).json({
                success: false,
                message: 'No active device enrollment found for this user.'
            });
        }

        await Device.findByIdAndUpdate(
            enrollment.device_id,
            { $unset: { live_activity_push_token: 1 } }
        );

        logger.debug(`Live Activity token cleared for student ${studentMongoId}`);

        res.status(200).json({
            success: true,
            message: 'Live Activity token cleared successfully.'
        });

    } catch (error) {
        logger.error('Error clearing Live Activity token', error);
        res.status(500).json({
            success: false,
            message: 'Server error clearing Live Activity token.'
        });
    }
});

module.exports = router;

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file feedbackRoutes.js
 * @description API routes for user feedback and bug reports
 * @module routes/feedbackRoutes
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { sendFeedbackEmail } = require('../services/emailService');
const User = require('../models/User');
const School = require('../models/School');
const logger = require('../utils/logger')('Feedback');

/**
 * @route POST /api/feedback
 * @description Submit user feedback or bug report
 * @access Private - requires JWT authentication
 *
 * @body {string} type - Feedback type: 'bug', 'suggestion', 'question', 'other'
 * @body {string} message - The feedback message (required, max 5000 chars)
 * @body {string} [currentPage] - The page URL the user was on
 * @body {string} [browserInfo] - Browser and OS information
 *
 * @returns {Object} Success message
 * @throws {400} If message is missing or too long
 * @throws {500} If email sending fails
 */
router.post('/', authMiddleware, async (req, res) => {
    try {
        const { type, message, currentPage, browserInfo } = req.body;

        // Validate required fields
        if (!message || typeof message !== 'string') {
            return res.status(400).json({
                success: false,
                message: 'Feedback message is required'
            });
        }

        if (message.length > 5000) {
            return res.status(400).json({
                success: false,
                message: 'Feedback message is too long (max 5000 characters)'
            });
        }

        const validTypes = ['bug', 'suggestion', 'question', 'other'];
        const feedbackType = validTypes.includes(type) ? type : 'other';

        // Get user info (user_id in JWT is UUID, not MongoDB _id)
        const user = await User.findOne({ user_id: req.user.userId }).select('first_name last_name email_address user_type school_id');
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        // Get school name if user has a school
        let schoolName = null;
        if (user.school_id) {
            const school = await School.findById(user.school_id).select('school_name');
            schoolName = school?.school_name;
        }

        // Send feedback email
        await sendFeedbackEmail({
            type: feedbackType,
            message: message.trim(),
            userEmail: user.email_address,
            userName: `${user.first_name} ${user.last_name}`,
            userRole: user.user_type || 'unknown',
            schoolName,
            currentPage,
            browserInfo,
            isUrgent: req.body.isUrgent || false
        });

        res.json({
            success: true,
            message: 'Thank you for your feedback!'
        });

    } catch (error) {
        logger.error('Error submitting feedback', error);
        res.status(500).json({
            success: false,
            message: 'Failed to submit feedback. Please try again later.'
        });
    }
});

module.exports = router;

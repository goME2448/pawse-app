/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file contactRoutes.js
 * @description Public API routes for website contact form submissions
 * @module routes/contactRoutes
 */

const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { sendContactFormEmail } = require('../services/emailService');
const logger = require('../utils/logger')('Contact');
const { pii } = require('../utils/logger');

/**
 * Rate limiter for contact form submissions
 * Prevents spam and abuse of the public endpoint
 *
 * Limits: 5 requests per IP per 15 minutes
 */
const contactRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // 5 requests per window
    message: {
        success: false,
        message: 'Too many requests. Please try again in a few minutes.'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * @route POST /api/contact
 * @description Submit a contact/demo request from the marketing website
 * @access Public - no authentication required
 *
 * @body {string} schoolName - School or district name (required)
 * @body {string} name - Contact person's name (required)
 * @body {string} email - Contact email address (required)
 * @body {string} role - Role: 'administrator', 'teacher', 'it_director', 'other'
 * @body {string} [message] - Optional additional message
 *
 * @returns {Object} Success message
 * @throws {400} If required fields are missing
 * @throws {500} If email sending fails
 */
router.post('/', contactRateLimiter, async (req, res) => {
    try {
        const { schoolName, name, email, role, message } = req.body;

        // Validate required fields
        if (!schoolName || typeof schoolName !== 'string' || !schoolName.trim()) {
            return res.status(400).json({
                success: false,
                message: 'School/district name is required'
            });
        }

        if (!name || typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Name is required'
            });
        }

        if (!email || typeof email !== 'string' || !email.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Email is required'
            });
        }

        // Basic email validation
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a valid email address'
            });
        }

        // Validate role
        const validRoles = ['administrator', 'teacher', 'it_director', 'other'];
        const contactRole = validRoles.includes(role) ? role : 'other';

        // Send the email
        await sendContactFormEmail({
            schoolName: schoolName.trim(),
            name: name.trim(),
            email: email.trim().toLowerCase(),
            role: contactRole,
            message: message ? message.trim() : null
        });

        logger.info(`Contact form submitted: ${pii.name(name)} from ${schoolName} (${pii.email(email)})`);

        res.json({
            success: true,
            message: "Thank you! We'll reach out within 48 hours."
        });

    } catch (error) {
        logger.error('Error processing contact form', error);
        res.status(500).json({
            success: false,
            message: 'Failed to submit request. Please try again or email us directly.'
        });
    }
});

module.exports = router;

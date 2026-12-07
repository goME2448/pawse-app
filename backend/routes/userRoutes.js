/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file userRoutes.js
 * @description User profile and account management endpoints
 * @route /api/users
 */

const express = require('express');
const router = express.Router();
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const authMiddleware = require('../middleware/authMiddleware');
const User = require('../models/User');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const logger = require('../utils/logger')('User');

/**
 * Per-user rate limiter for sensitive operations
 * Uses user ID from JWT as key, so each user gets their own limit bucket
 * This allows thousands of concurrent users while preventing individual abuse
 */
const sensitiveOpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10, // 10 requests per 15 minutes per user
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.mongoId || ipKeyGenerator(req), // Per-user, fallback to IP
    message: { message: 'Too many attempts. Please try again later.' }
});

/**
 * @route   GET /api/users/me
 * @desc    Fetches the profile of the currently authenticated user
 * @access  Private (requires authentication)
 * @returns {Object} User profile with school information
 * @returns {401} If student has no active device enrollment
 * @returns {404} If user profile not found
 * @returns {500} If user data is incomplete or server error
 */
router.get('/me', authMiddleware, async (req, res) => {
    try {
        const appUserId = req.user.userId;

        const user = await User.findOne({ user_id: appUserId })
            .populate('school_id');

        if (!user) {
            return res.status(404).json({ message: 'User profile not found.' });
        }

        if (!user.school_id && (user.user_type === 'student' || user.user_type === 'teacher')) {
            logger.error(`User ${appUserId} is missing a school reference.`);
            return res.status(500).json({ message: 'User data is incomplete (missing school reference).' });
        }

        // For students, verify they have an ACTIVE enrollment
        // If enrollment was revoked (e.g., teacher reset setup), return 401
        if (user.user_type === 'student') {
            const activeEnrollment = await DeviceEnrollment.findOne({
                user_id: user._id,
                enrollment_status: 'active'
            });

            if (!activeEnrollment) {
                logger.info(`Student ${user.user_id} has no active enrollment. Returning 401.`);
                return res.status(401).json({ message: 'No active device enrollment found. Please complete setup again.' });
            }
        }

        const userProfile = {
            userId: user.user_id,
            firstName: user.first_name,
            lastName: user.last_name,
            email: user.email_address,
            studentIdSchool: user.student_details?.student_id_school || 'N/A',
            gradeLevel: user.student_details?.grade_level || 'N/A',
            schoolId: user.school_id?.school_id || 'N/A',
            schoolName: user.school_id?.school_name || 'N/A',
        };

        res.status(200).json(userProfile);

    } catch (error) {
        logger.error('Error fetching user profile', error);
        res.status(500).json({ message: 'Server error fetching user profile.' });
    }
});

/**
 * @route   POST /api/users/verify-password
 * @desc    Verify user's current password for real-time validation
 * @access  Private (requires authentication)
 * @param   {string} password - User's password to verify
 * @returns {200} If password is correct
 * @returns {400} If password not provided
 * @returns {401} If password is incorrect
 * @returns {404} If user not found
 * @returns {500} If server error
 */
router.post('/verify-password', authMiddleware, sensitiveOpLimiter, async (req, res) => {
    try {
        const { password } = req.body;
        const mongoId = req.user.mongoId;

        if (!password) {
            return res.status(400).json({ message: 'Password is required.' });
        }

        const user = await User.findById(mongoId).select('+password_hash');
        if (!user) {
            return res.status(404).json({ message: 'User not found.' });
        }

        const bcrypt = require('bcrypt');
        const isMatch = await bcrypt.compare(password, user.password_hash);

        if (!isMatch) {
            return res.status(401).json({ message: 'Incorrect password.' });
        }

        res.status(200).json({ message: 'Password verified.' });

    } catch (error) {
        logger.error('Error verifying password', error);
        res.status(500).json({ message: 'Server error verifying password.' });
    }
});

/**
 * @route   PUT /api/users/profile
 * @desc    Update user profile (name and email) - requires password verification
 * @access  Private (requires authentication)
 * @param   {string} firstName - User's first name
 * @param   {string} lastName - User's last name
 * @param   {string} email - User's email address
 * @param   {string} password - Current password for verification
 * @returns {200} Profile updated successfully with updated user data
 * @returns {400} If required fields missing
 * @returns {401} If password verification fails
 * @returns {404} If user not found
 * @returns {409} If new email is already in use
 * @returns {500} If server error
 * @note    Sends email notification to old address if email changed
 */
router.put('/profile', authMiddleware, sensitiveOpLimiter, async (req, res) => {
    try {
        const { firstName, lastName, email, password } = req.body;
        const mongoId = req.user.mongoId;

        if (!firstName || !lastName || !email || !password) {
            return res.status(400).json({ message: 'First name, last name, email, and password are required.' });
        }

        const user = await User.findById(mongoId).select('+password_hash');
        if (!user) {
            return res.status(404).json({ message: 'User not found.' });
        }

        // Verify password before allowing profile changes
        const bcrypt = require('bcrypt');
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ message: 'Incorrect password. Profile update denied.' });
        }

        const oldEmail = user.email_address;

        // Check if email is being changed and if it's already taken
        if (email.toLowerCase() !== user.email_address.toLowerCase()) {
            const existingUser = await User.findOne({ email_address: email.toLowerCase() });
            if (existingUser) {
                return res.status(409).json({ message: 'Email address is already in use.' });
            }
        }

        user.first_name = firstName;
        user.last_name = lastName;
        user.email_address = email.toLowerCase();

        await user.save();

        // If email was changed, send notification to old email
        if (oldEmail !== email.toLowerCase()) {
            const emailService = require('../services/emailService');
            try {
                await emailService.sendEmailChangeNotification(oldEmail, email.toLowerCase(), user.first_name);
            } catch (emailError) {
                logger.error('Failed to send email change notification', emailError);
                // Don't fail the request if email notification fails
            }
        }

        res.status(200).json({
            message: 'Profile updated successfully.',
            user: {
                firstName: user.first_name,
                lastName: user.last_name,
                email: user.email_address
            }
        });

    } catch (error) {
        logger.error('Error updating profile', error);
        res.status(500).json({ message: 'Server error updating profile.' });
    }
});

module.exports = router;
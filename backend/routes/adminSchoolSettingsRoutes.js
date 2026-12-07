/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminSchoolSettingsRoutes.js
 * @description Admin school settings endpoints - timezone, hours, emergency overrides
 * @route /api/admin/school-settings
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isAdminAwaitingSchool } = require('../middleware/roleMiddleware');
const School = require('../models/School');
const AuditLog = require('../models/AuditLog');
const logger = require('../utils/logger')('AdminSchoolSettings');

// Not isAdmin: this route serves the school-less admin's "not connected yet"
// state on purpose, and both handlers cope with a null school.
router.use(authMiddleware, isAdminAwaitingSchool);

/**
 * Get school settings
 *
 * @route GET /api/admin/school-settings
 * @access Admin only
 *
 * @description Fetches the current school's settings including timezone, hours,
 * geofencing, and allowed SSIDs. Returns a special response if the admin hasn't
 * connected to EdLink yet and has no school configured.
 *
 * @returns {Object} School settings object with hasSchool flag
 * @returns {200} Success - School settings or pre-EdLink message
 * @returns {404} School not found (shouldn't happen if admin is properly configured)
 * @returns {500} Server error
 */
router.get('/', async (req, res) => {
    try {
        // Handle admins without schools yet (before EdLink connection)
        if (!req.user.schoolMongoId) {
            return res.status(200).json({
                message: 'No school configured yet. Please connect EdLink to create your school.',
                hasSchool: false
            });
        }

        const school = await School.findById(req.user.schoolMongoId)
            .select('school_name timezone school_hours_start school_hours_end geo_boundary allowed_ssids district_id teacher_allow_custom_policies teacher_allow_full_access_exceptions teacher_exception_allowed_apps teacher_exception_allowed_categories teacher_exception_allow_music_apps teacher_max_exception_duration_minutes teacher_max_exceptions_per_day')
            .populate('district_id', 'district_name');

        if (!school) {
            return res.status(404).json({ message: 'School not found.' });
        }

        res.status(200).json({ ...school.toObject(), hasSchool: true });
    } catch (error) {
        logger.error('Error fetching settings', error);
        res.status(500).json({ message: 'Server error fetching school settings.' });
    }
});

/**
 * Update school settings
 *
 * @route PUT /api/admin/school-settings
 * @access Admin only
 *
 * @description Updates school settings and creates an audit log entry. Cannot be used
 * before the school is created via EdLink onboarding.
 *
 * @body {string} school_name - School name (optional)
 * @body {string} timezone - IANA timezone string (e.g., 'America/New_York') (optional)
 * @body {string} school_hours_start - School start time in HH:mm format (optional)
 * @body {string} school_hours_end - School end time in HH:mm format (optional)
 * @body {Object} geo_boundary - Geofencing boundary object (optional)
 * @body {Array} allowed_ssids - Array of allowed WiFi SSID strings (optional)
 * @returns {Object} Updated school object
 * @returns {200} Success - School settings updated
 * @returns {400} No school configured - EdLink connection required first
 * @returns {500} Server error
 */
router.put('/', async (req, res) => {
    try {
        // Handle admins without schools yet (before EdLink connection)
        if (!req.user.schoolMongoId) {
            return res.status(400).json({
                message: 'No school configured yet. Please connect EdLink first to create your school.'
            });
        }

        const {
            school_name, timezone, school_hours_start, school_hours_end, geo_boundary, allowed_ssids,
            teacher_allow_custom_policies, teacher_allow_full_access_exceptions,
            teacher_exception_allowed_apps, teacher_exception_allowed_categories, teacher_exception_allow_music_apps,
            teacher_max_exception_duration_minutes, teacher_max_exceptions_per_day
        } = req.body;

        const updatedSchool = await School.findByIdAndUpdate(
            req.user.schoolMongoId,
            {
                school_name, timezone, school_hours_start, school_hours_end, geo_boundary, allowed_ssids,
                teacher_allow_custom_policies, teacher_allow_full_access_exceptions,
                teacher_exception_allowed_apps, teacher_exception_allowed_categories, teacher_exception_allow_music_apps,
                teacher_max_exception_duration_minutes, teacher_max_exceptions_per_day
            },
            { new: true, runValidators: true }
        );

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            school_id: req.user.schoolMongoId,
            action_type: 'ADMIN_UPDATE_SCHOOL_SETTINGS',
            details: { changes: req.body }
        }).save();

        res.status(200).json(updatedSchool);
    } catch (error) {
        logger.error('Error updating settings', error);
        res.status(500).json({ message: 'Server error updating school settings.' });
    }
});

module.exports = router;

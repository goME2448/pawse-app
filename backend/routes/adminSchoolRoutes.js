/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminSchoolRoutes.js
 * @description Admin school management endpoints - school configuration and settings
 * @route /api/admin/schools
 */

const express = require('express');
const router = express.Router();

/**
 * School fields an admin may change. The same set /api/admin/school-settings
 * accepts; platform-owned fields (active, EdLink linkage, setup state, the
 * emergency override) are changed only by their own audited routes.
 */
const EDITABLE_SCHOOL_FIELDS = [
    'school_name', 'timezone', 'school_hours_start', 'school_hours_end', 'geo_boundary', 'allowed_ssids',
    'teacher_allow_custom_policies', 'teacher_allow_full_access_exceptions',
    'teacher_exception_allowed_apps', 'teacher_exception_allowed_categories', 'teacher_exception_allow_music_apps',
    'teacher_max_exception_duration_minutes', 'teacher_max_exceptions_per_day'
];
const School = require('../models/School');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const mongoose = require('mongoose');
const logger = require('../utils/logger')('AdminSchool');

router.use(authMiddleware, isAdmin);

/**
 * Get a single school by MongoDB _id
 *
 * @route GET /api/admin/schools/:id
 * @access Admin only
 *
 * @description Fetches school details including populated district information.
 * Validates that the admin has access to the requested school.
 *
 * @param {string} id - School's MongoDB _id
 * @returns {Object} School object with populated district_id
 * @returns {200} Success - School object
 * @returns {403} Access denied - Admin cannot access this school
 * @returns {404} School not found
 * @returns {500} Server error
 */
router.get('/:id', async (req, res) => {
    try {
        const school = await School.findById(req.params.id)
            .populate('district_id', 'district_name');

        if (!school) {
            return res.status(404).json({ message: 'School not found.' });
        }

        // Verify this admin has access to this school
        const userSchoolId = req.user.schoolMongoId;
        if (!userSchoolId || school._id.toString() !== userSchoolId.toString()) {
            return res.status(403).json({ message: 'Access denied to this school.' });
        }

        res.status(200).json(school);
    } catch (error) {
        logger.error('Error fetching school', error);
        res.status(500).json({ message: 'Server error fetching school.' });
    }
});

/**
 * Update a school's configuration
 *
 * @route PATCH /api/admin/schools/:id
 * @access Admin only
 *
 * @description Updates school configuration fields. Protected fields (_id, district_id,
 * school_id) cannot be modified. Validates admin access to the school.
 *
 * @param {string} id - School's MongoDB _id
 * @body {Object} updates - Fields to update (varies, but cannot include _id, district_id, school_id)
 * @returns {Object} Updated school object
 * @returns {200} Success - School updated
 * @returns {403} Access denied - Admin cannot access this school
 * @returns {404} School not found
 * @returns {500} Server error
 */
router.patch('/:id', async (req, res) => {
    try {
        const schoolId = req.params.id;
        const updates = req.body;

        // Verify this admin has access to this school
        const userSchoolId = req.user.schoolMongoId;
        if (!userSchoolId || schoolId !== userSchoolId.toString()) {
            return res.status(403).json({ message: 'Access denied to this school.' });
        }

        const school = await School.findById(schoolId);

        if (!school) {
            return res.status(404).json({ message: 'School not found.' });
        }

        // Apply only the fields a school admin owns. This used to copy every key
        // except three, so an admin could reactivate a school a super admin had
        // switched off (`active`), flip EdLink bookkeeping, or turn on the
        // emergency override (`is_policy_override_active`) without the audit row
        // and student push that /api/admin/actions/emergency-override sends.
        for (const field of EDITABLE_SCHOOL_FIELDS) {
            if (updates[field] !== undefined) school[field] = updates[field];
        }

        await school.save();

        res.status(200).json(school);
    } catch (error) {
        logger.error('Error updating school', error);
        res.status(500).json({ message: 'Server error updating school.' });
    }
});

module.exports = router;

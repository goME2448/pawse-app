/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminPolicyRoutes.js
 * @description Admin policy management endpoints - create and manage app blocking policies
 * @route /api/admin/policies
 */

const express = require('express');
const router = express.Router();

/** Policy fields an admin may change through PUT. Everything else is server-owned. */
const EDITABLE_POLICY_FIELDS = ['name', 'description', 'mode', 'rules', 'active'];
const Policy = require('../models/Policy');
const School = require('../models/School');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const logger = require('../utils/logger')('Policy');

/**
 * Middleware to validate school access
 *
 * @description Validates that the requested schoolId matches the admin's school
 * and attaches the school's MongoDB ObjectId to the request for use in downstream handlers.
 *
 * @middleware
 * @returns {403} Forbidden - Admin cannot access resources for this school
 * @returns {404} School not found with provided schoolId
 */
const validateSchoolIdForPolicy = async (req, res, next) => {
    if (req.user.schoolId !== req.params.schoolId) {
        return res.status(403).json({ message: 'Forbidden: You may not access resources for this school.' });
    }
    const school = await School.findOne({ school_id: req.params.schoolId });
    if (!school) {
        return res.status(404).json({ message: 'School not found with the provided schoolId.' });
    }
    req.schoolObjectId = school._id;
    next();
};

// All routes in this file will be protected and validated
router.use('/schools/:schoolId/policies', authMiddleware, isAdmin, validateSchoolIdForPolicy);

/**
 * Get all policies for a school
 *
 * @route GET /api/admin/policies/schools/:schoolId/policies
 * @access Admin only
 *
 * @description Fetches all policies for the specified school, sorted alphabetically by name.
 *
 * @param {string} schoolId - School's public school_id (validated by middleware)
 * @returns {Array} Array of Policy objects
 * @returns {200} Success - Array of policies
 * @returns {403} Forbidden - Admin cannot access this school
 * @returns {404} School not found
 * @returns {500} Server error
 */
router.get('/schools/:schoolId/policies', async (req, res) => {
    try {
        const policies = await Policy.find({ school_id: req.schoolObjectId }).sort({ name: 1 });
        res.status(200).json(policies);
    } catch (error) {
        logger.error('Error fetching policies', error);
        res.status(500).json({ message: 'Server error fetching policies.' });
    }
});

/**
 * Get a single policy by UUID
 *
 * @route GET /api/admin/policies/schools/:schoolId/policies/:policyId
 * @access Admin only
 *
 * @description Fetches a specific policy by its UUID for the specified school.
 *
 * @param {string} schoolId - School's public school_id (validated by middleware)
 * @param {string} policyId - Policy's UUID
 * @returns {Object} Policy object
 * @returns {200} Success - Policy object
 * @returns {403} Forbidden - Admin cannot access this school
 * @returns {404} Policy or school not found
 * @returns {500} Server error
 */
router.get('/schools/:schoolId/policies/:policyId', async (req, res) => {
    try {
        const policy = await Policy.findOne({
            policy_id: req.params.policyId,
            school_id: req.schoolObjectId
        });
        if (!policy) {
            return res.status(404).json({ message: 'Policy not found.' });
        }
        res.status(200).json(policy);
    } catch (error) {
        logger.error('Error fetching policy', error);
        res.status(500).json({ message: 'Server error fetching policy.' });
    }
});

/**
 * Create a new policy
 *
 * @route POST /api/admin/policies/schools/:schoolId/policies
 * @access Admin only
 *
 * @description Creates a new app blocking policy for the specified school.
 * Policies can operate in two modes: 'allow_specific' (allowlist) or 'block_specific' (blocklist).
 *
 * @param {string} schoolId - School's public school_id (validated by middleware)
 * @body {string} name - Policy name (required)
 * @body {string} description - Policy description (optional)
 * @body {string} mode - 'allow_specific' or 'block_specific' (required)
 * @body {Object} rules - Policy rules with appKeys and categoryKeys (required)
 * @body {boolean} active - Whether policy is active (optional, defaults to true)
 * @returns {Object} Created policy object
 * @returns {201} Success - Policy created
 * @returns {400} Validation error or missing required fields
 * @returns {403} Forbidden - Admin cannot access this school
 * @returns {404} School not found
 * @returns {409} Conflict creating policy (duplicate)
 * @returns {500} Server error
 */
router.post('/schools/:schoolId/policies', async (req, res) => {
    try {
        const {
            name,
            description,
            mode,
            rules,
            active
        } = req.body;

        // Validation: name, mode, and rules are required
        if (!name || !mode || !rules) {
            return res.status(400).json({
                message: 'Policy name, mode, and rules are required.'
            });
        }

        // Validate mode
        if (!['allow_specific', 'block_specific'].includes(mode)) {
            return res.status(400).json({
                message: 'Mode must be either "allow_specific" or "block_specific".'
            });
        }

        const newPolicy = new Policy({
            school_id: req.schoolObjectId,
            name,
            description,
            mode,
            rules,
            active: active !== undefined ? active : true
        });

        await newPolicy.save();
        logger.info(`Policy created: "${newPolicy.name}"`, { policyId: newPolicy.policy_id, mode, school: req.params.schoolId, admin: req.user.userId });
        res.status(201).json(newPolicy);

    } catch (error) {
        logger.error('Error creating policy', error);
        if (error.name === 'ValidationError') {
            return res.status(400).json({ message: 'Invalid policy data. Please check the required fields.' });
        }
        if (error.code === 11000) {
            return res.status(409).json({ message: 'A policy with this name already exists.' });
        }
        res.status(500).json({ message: 'Server error creating policy.' });
    }
});

/**
 * Update a policy by UUID
 *
 * @route PUT /api/admin/policies/schools/:schoolId/policies/:policyId
 * @access Admin only
 *
 * @description Updates an existing policy with new values. All fields in the request
 * body will be updated. Mode validation is performed if mode is being changed.
 *
 * @param {string} schoolId - School's public school_id (validated by middleware)
 * @param {string} policyId - Policy's UUID
 * @body {string} name - Policy name (optional)
 * @body {string} description - Policy description (optional)
 * @body {string} mode - 'allow_specific' or 'block_specific' (optional)
 * @body {Object} rules - Policy rules (optional)
 * @body {boolean} active - Whether policy is active (optional)
 * @returns {Object} Updated policy object
 * @returns {200} Success - Policy updated
 * @returns {400} Validation error or invalid mode
 * @returns {403} Forbidden - Admin cannot access this school
 * @returns {404} Policy or school not found
 * @returns {500} Server error
 */
router.put('/schools/:schoolId/policies/:policyId', async (req, res) => {
    try {
        const { policyId } = req.params;

        // Only the fields an admin edits. The body used to be spread into $set
        // wholesale, which let an admin move a policy into another school
        // (school_id) or promote it into every teacher's recommended list there
        // (is_recommended).
        const updatePayload = {};
        for (const field of EDITABLE_POLICY_FIELDS) {
            if (req.body[field] !== undefined) updatePayload[field] = req.body[field];
        }

        // Validate mode if provided
        if (updatePayload.mode && !['allow_specific', 'block_specific'].includes(updatePayload.mode)) {
            return res.status(400).json({
                message: 'Mode must be either "allow_specific" or "block_specific".'
            });
        }

        const updatedPolicy = await Policy.findOneAndUpdate(
            { policy_id: policyId, school_id: req.schoolObjectId },
            { $set: updatePayload },
            { new: true, runValidators: true }
        );

        if (!updatedPolicy) {
            return res.status(404).json({ message: 'Policy not found.' });
        }
        logger.info(`Policy updated: "${updatedPolicy.name}"`, { policyId: policyId, fields: Object.keys(updatePayload), admin: req.user.userId });
        res.status(200).json(updatedPolicy);

    } catch (error) {
        logger.error('Error updating policy', error);
        if (error.name === 'ValidationError') {
            return res.status(400).json({ message: 'Invalid policy data. Please check the required fields.' });
        }
        res.status(500).json({ message: 'Server error updating policy.' });
    }
});

/**
 * Delete a policy by UUID
 *
 * @route DELETE /api/admin/policies/schools/:schoolId/policies/:policyId
 * @access Admin only
 *
 * @description Deletes a policy permanently. Note: This does not check if the policy
 * is currently assigned to any periods or classes.
 *
 * @param {string} schoolId - School's public school_id (validated by middleware)
 * @param {string} policyId - Policy's UUID
 * @returns {204} Success - Policy deleted (no content)
 * @returns {403} Forbidden - Admin cannot access this school
 * @returns {404} Policy or school not found
 * @returns {500} Server error
 */
router.delete('/schools/:schoolId/policies/:policyId', async (req, res) => {
    try {
        const { policyId } = req.params;

        const result = await Policy.findOneAndDelete({
            policy_id: policyId,
            school_id: req.schoolObjectId
        });

        if (!result) {
            return res.status(404).json({ message: 'Policy not found.' });
        }
        logger.info(`Policy deleted: "${result.name}"`, { policyId, school: req.params.schoolId, admin: req.user.userId });
        res.status(204).send();

    } catch (error) {
        logger.error('Error deleting policy', error);
        res.status(500).json({ message: 'Server error deleting policy.' });
    }
});


module.exports = router;

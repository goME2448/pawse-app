/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminPeriodRoutes.js
 * @description Admin period management endpoints - bell schedule configuration
 * @route /api/admin/periods
 */

const express = require('express');
const router = express.Router();
const Period = require('../models/Period');
const ClassInstance = require('../models/ClassInstance');
const Policy = require('../models/Policy');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const mongoose = require('mongoose');
const { getTemplate, getTemplateList } = require('../services/periodTemplates');
const validateObjectId = require('../middleware/validateObjectId');
const logger = require('../utils/logger')('AdminPeriod');
const { findForeignReference } = require('../utils/schoolReferences');

// All routes require authentication and admin privileges
router.use(authMiddleware, isAdmin);

// ============================================
// PERIOD-POLICY ASSIGNMENT ROUTES (must come before /:id routes)
// ============================================

/**
 * Get all periods with their assigned policies
 *
 * @route GET /api/admin/periods/with-policies
 * @access Admin only
 *
 * @description Retrieves all active periods for the admin's school with their assigned
 * policies and sessions populated. Used by policy management UI to display period-policy
 * assignments.
 *
 * @returns {Array} Array of Period objects with populated policy_id and session_ids
 * @returns {200} Success - Array of periods
 * @returns {500} Server error
 */
router.get('/with-policies', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const periods = await Period.find({
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            is_active: true
        })
            .populate('policy_id', 'name description mode rules active')
            .populate('session_ids', 'name start_date end_date')
            .sort({ sort_order: 1, start_time: 1 });

        res.status(200).json(periods);
    } catch (error) {
        logger.error('Error fetching periods with policies', error);
        res.status(500).json({ message: 'Server error fetching periods.' });
    }
});

/**
 * Get periods filtered by type
 *
 * @route GET /api/admin/periods/by-type/:type
 * @access Admin only
 *
 * @description Retrieves periods filtered by type (class, passing, lunch, etc.)
 *
 * @param {string} type - Period type to filter by (class, passing, lunch, study_hall, assembly, other)
 *
 * @returns {Array} Array of Period objects matching the specified type
 * @returns {200} Success - Array of periods
 * @returns {500} Server error
 */
router.get('/by-type/:type', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { type } = req.params;

        const periods = await Period.find({
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            type,
            is_active: true
        })
            .populate('session_ids', 'name start_date end_date')
            .sort({ sort_order: 1, start_time: 1 });

        res.status(200).json(periods);
    } catch (error) {
        logger.error('Error fetching periods by type', error);
        res.status(500).json({ message: 'Server error fetching periods.' });
    }
});

// ============================================
// BASIC PERIOD CRUD ROUTES
// ============================================

/**
 * Get all periods for the admin's school
 *
 * @route GET /api/admin/periods
 * @access Admin only
 *
 * @description Retrieves all active periods for the authenticated admin's school.
 * Periods are sorted by sort_order and start_time.
 *
 * @returns {Array} Array of Period objects with populated session_ids
 * @returns {200} Success - Array of periods
 * @returns {500} Server error
 */
router.get('/', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const periods = await Period.find({
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            is_active: true
        })
            .populate('session_ids', 'name start_date end_date')
            .sort({ sort_order: 1, start_time: 1 });

        res.status(200).json(periods);
    } catch (error) {
        logger.error('Error fetching periods', error);
        res.status(500).json({ message: 'Server error fetching periods.' });
    }
});

/**
 * Get a single period by ID
 *
 * @route GET /api/admin/periods/:id
 * @access Admin only
 *
 * @description Retrieves a specific period by its MongoDB ID. Verifies the period
 * belongs to the admin's school.
 *
 * @param {string} id - Period MongoDB ID
 *
 * @returns {Object} Period object with populated session_ids
 * @returns {200} Success - Period object
 * @returns {404} Period not found
 * @returns {500} Server error
 */
router.get('/:id', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const period = await Period.findOne({
            _id: req.params.id,
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        }).populate('session_ids', 'name start_date end_date');

        if (!period) {
            return res.status(404).json({ message: 'Period not found.' });
        }

        res.status(200).json(period);
    } catch (error) {
        logger.error('Error fetching period', error);
        res.status(500).json({ message: 'Server error fetching period.' });
    }
});

// ============================================
// PERIOD TEMPLATE ROUTES
// ============================================

/**
 * Get list of available period templates
 *
 * @route GET /api/admin/periods/templates/list
 * @access Admin only
 *
 * @description Returns a list of pre-configured period schedule templates
 * (e.g., "Standard 8-Period Day", "Block Schedule A/B", etc.)
 *
 * @returns {Array} Array of template objects with id, name, and description
 * @returns {200} Success - Array of template summaries
 * @returns {500} Server error
 */
router.get('/templates/list', async (req, res) => {
    try {
        const templates = getTemplateList();
        res.status(200).json(templates);
    } catch (error) {
        logger.error('Error fetching template list', error);
        res.status(500).json({ message: 'Server error fetching templates.' });
    }
});

/**
 * Create periods from template
 *
 * @route POST /api/admin/periods/template
 * @access Admin only
 *
 * @description Creates multiple periods based on a predefined template schedule.
 * All periods are marked as manually created (is_manual_override: true).
 *
 * @param {Object} req.body - Request body
 * @param {string} req.body.template - Template ID from periodTemplates service
 * @param {Array<string>} [req.body.session_ids] - Optional session IDs to assign to periods
 *
 * @returns {Object} Result object with created periods
 * @returns {201} Success - Created periods array
 * @returns {400} Missing template ID
 * @returns {404} Template not found
 * @returns {500} Server error
 */
router.post('/template', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { template, session_ids } = req.body;

        if (!template) {
            return res.status(400).json({
                message: 'Template ID is required.'
            });
        }

        // Any terms the new periods are linked to must be this school's own.
        const foreign = await findForeignReference(schoolMongoId, { session_ids });
        if (foreign) {
            return res.status(foreign.status).json({ message: foreign.message });
        }

        // Get the template configuration
        const templateConfig = getTemplate(template);
        if (!templateConfig) {
            return res.status(404).json({
                message: `Template '${template}' not found.`
            });
        }

        // Create all periods from template
        const createdPeriods = [];
        for (const periodData of templateConfig.periods) {
            const newPeriod = new Period({
                ...periodData,
                school_id: schoolMongoId,
                school_ids: [schoolMongoId],
                session_ids: session_ids || [],
                is_active: true,
                is_edlink_managed: false,
                is_manual_override: true
            });

            await newPeriod.save();
            createdPeriods.push(newPeriod);
        }

        // Populate sessions before returning
        const populatedPeriods = await Period.find({
            _id: { $in: createdPeriods.map(p => p._id) }
        }).populate('session_ids', 'name start_date end_date');

        res.status(201).json({
            message: `Created ${createdPeriods.length} periods from template '${templateConfig.name}'`,
            periods: populatedPeriods,
            template_name: templateConfig.name
        });
    } catch (error) {
        logger.error('Error creating periods from template', error);
        res.status(500).json({ message: 'Server error creating periods from template.' });
    }
});

/**
 * Create a new period (manual creation)
 *
 * @route POST /api/admin/periods
 * @access Admin only
 *
 * @description Creates a new period manually. Validates time format (HH:mm, 24-hour).
 *
 * @param {Object} req.body - Request body
 * @param {string} req.body.name - Period name (e.g., "1st Period", "Lunch")
 * @param {string} [req.body.description] - Period description
 * @param {string} req.body.start_time - Start time in HH:mm format (24-hour)
 * @param {string} req.body.end_time - End time in HH:mm format (24-hour)
 * @param {string} [req.body.type='class'] - Period type (class, passing, lunch, study_hall, assembly, other)
 * @param {Array<string>} [req.body.flags] - Period flags
 * @param {number} [req.body.sort_order=0] - Sort order for display
 * @param {Array<string>} [req.body.session_ids] - Session IDs this period applies to
 *
 * @returns {Object} Created Period object
 * @returns {201} Success - Created period
 * @returns {400} Missing required fields, invalid time format, or session_ids not a list of ids
 * @returns {404} A session is not this school's
 * @returns {409} Period with this name already exists
 * @returns {500} Server error
 */
router.post('/', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const {
            name,
            description,
            start_time,
            end_time,
            type,
            flags,
            sort_order,
            session_ids
        } = req.body;

        if (!name || !start_time || !end_time) {
            return res.status(400).json({
                message: 'Name, start_time, and end_time are required.'
            });
        }

        // Validate time format (HH:mm)
        const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
        if (!timeRegex.test(start_time) || !timeRegex.test(end_time)) {
            return res.status(400).json({
                message: 'Invalid time format. Use HH:mm (24-hour format).'
            });
        }

        // Terms must be this school's: the response populates them by name
        const foreign = await findForeignReference(schoolMongoId, { session_ids });
        if (foreign) {
            return res.status(foreign.status).json({ message: foreign.message });
        }

        const newPeriod = new Period({
            name,
            description,
            start_time,
            end_time,
            type: type || 'class',
            flags: flags || [],
            sort_order: sort_order || 0,
            school_id: schoolMongoId,
            school_ids: [schoolMongoId],
            session_ids: session_ids || [],
            is_active: true,
            is_edlink_managed: false,
            is_manual_override: true
        });

        await newPeriod.save();

        // Populate before returning
        await newPeriod.populate('session_ids', 'name start_date end_date');

        res.status(201).json(newPeriod);
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: 'A period with this name already exists.'
            });
        }
        logger.error('Error creating period', error);
        res.status(500).json({ message: 'Server error creating period.' });
    }
});

/**
 * Update a period
 *
 * @route PATCH /api/admin/periods/:id
 * @access Admin only
 *
 * @description Updates an existing period. EdLink-managed periods without manual override
 * cannot be modified. If an EdLink-managed period is updated, it's marked as manually overridden.
 *
 * @param {string} id - Period MongoDB ID
 * @param {Object} req.body - Fields to update
 * @param {string} [req.body.name] - Period name
 * @param {string} [req.body.description] - Period description
 * @param {string} [req.body.start_time] - Start time in HH:mm format (24-hour)
 * @param {string} [req.body.end_time] - End time in HH:mm format (24-hour)
 * @param {string} [req.body.type] - Period type
 * @param {Array<string>} [req.body.flags] - Period flags
 * @param {number} [req.body.sort_order] - Sort order
 * @param {Array<string>} [req.body.session_ids] - Session IDs
 * @param {boolean} [req.body.is_active] - Active status
 *
 * @returns {Object} Updated Period object
 * @returns {200} Success - Updated period
 * @returns {400} Invalid time format, or session_ids not a list of ids
 * @returns {403} Cannot modify EdLink-managed period
 * @returns {404} Period not found, or a session is not this school's
 * @returns {500} Server error
 */
router.patch('/:id', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const {
            name,
            description,
            start_time,
            end_time,
            type,
            flags,
            sort_order,
            session_ids,
            is_active
        } = req.body;

        const period = await Period.findOne({
            _id: req.params.id,
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        });

        if (!period) {
            return res.status(404).json({ message: 'Period not found.' });
        }

        // Check if EdLink-managed
        if (period.is_edlink_managed && !period.is_manual_override) {
            return res.status(403).json({
                message: 'Cannot modify EdLink-managed period. EdLink sync will overwrite changes.'
            });
        }

        // Validate time format if provided
        const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
        if (start_time && !timeRegex.test(start_time)) {
            return res.status(400).json({
                message: 'Invalid start_time format. Use HH:mm (24-hour format).'
            });
        }
        if (end_time && !timeRegex.test(end_time)) {
            return res.status(400).json({
                message: 'Invalid end_time format. Use HH:mm (24-hour format).'
            });
        }

        // Terms must be this school's: the response populates them by name
        const foreign = await findForeignReference(schoolMongoId, { session_ids });
        if (foreign) {
            return res.status(foreign.status).json({ message: foreign.message });
        }

        // Update fields if provided
        if (name !== undefined) period.name = name;
        if (description !== undefined) period.description = description;
        if (start_time !== undefined) period.start_time = start_time;
        if (end_time !== undefined) period.end_time = end_time;
        if (type !== undefined) period.type = type;
        if (flags !== undefined) period.flags = flags;
        if (sort_order !== undefined) period.sort_order = sort_order;
        if (session_ids !== undefined) period.session_ids = session_ids;
        if (is_active !== undefined) period.is_active = is_active;

        // Mark as manually overridden if it was EdLink-managed
        if (period.is_edlink_managed) {
            period.is_manual_override = true;
        }

        await period.save();

        // Populate before returning
        await period.populate('session_ids', 'name start_date end_date');

        res.status(200).json(period);
    } catch (error) {
        logger.error('Error updating period', error);
        res.status(500).json({ message: 'Server error updating period.' });
    }
});

/**
 * Delete a period
 *
 * @route DELETE /api/admin/periods/:id
 * @access Admin only
 *
 * @description Deletes a period. EdLink-managed periods without manual override cannot
 * be deleted (will be restored on next sync). Cannot delete periods that are in use by
 * class instances.
 *
 * @param {string} id - Period MongoDB ID
 *
 * @returns {void} No content on success
 * @returns {204} Success - Period deleted
 * @returns {403} Cannot delete EdLink-managed period
 * @returns {404} Period not found
 * @returns {409} Period is in use by class instances
 * @returns {500} Server error
 */
router.delete('/:id', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const period = await Period.findOne({
            _id: req.params.id,
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        });

        if (!period) {
            return res.status(404).json({ message: 'Period not found.' });
        }

        // Check if EdLink-managed
        if (period.is_edlink_managed && !period.is_manual_override) {
            return res.status(403).json({
                message: 'Cannot delete EdLink-managed period. It will be restored on next sync.'
            });
        }

        // Check if period is used in any class instances
        const classInstanceCount = await ClassInstance.countDocuments({
            period_ids: req.params.id
        });

        if (classInstanceCount > 0) {
            return res.status(409).json({
                message: `Cannot delete period. It is used by ${classInstanceCount} class instance(s).`
            });
        }

        await Period.findByIdAndDelete(req.params.id);

        res.status(204).send();
    } catch (error) {
        logger.error('Error deleting period', error);
        res.status(500).json({ message: 'Server error deleting period.' });
    }
});

/**
 * Bulk assign a policy to multiple periods
 *
 * @route PUT /api/admin/periods/bulk-assign-policy
 * @access Admin only
 *
 * @description Assigns an app restriction policy to multiple periods at once.
 * Useful for quickly applying the same policy to all instructional periods.
 *
 * @param {Object} req.body - Request body
 * @param {string} req.body.policy_id - Policy MongoDB ID to assign
 * @param {Array<string>} [req.body.period_ids] - Specific period IDs to update (if not provided, updates all periods)
 * @param {boolean} [req.body.include_non_instructional=false] - Whether to include non-instructional periods
 *
 * @returns {Object} Result object with count of updated periods
 * @returns {200} Success - Policy assigned to periods
 * @returns {400} Missing policy_id
 * @returns {404} Policy not found
 * @returns {500} Server error
 */
router.put('/bulk-assign-policy', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { policy_id, period_ids, include_non_instructional = false } = req.body;

        if (!policy_id) {
            return res.status(400).json({
                message: 'Policy ID is required.'
            });
        }

        // Verify the policy exists and belongs to this school
        const policy = await Policy.findOne({
            _id: policy_id,
            school_id: schoolMongoId,
            active: true
        });

        if (!policy) {
            return res.status(404).json({
                message: 'Policy not found or not active.'
            });
        }

        // Build the query for periods to update
        const query = {
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            is_active: true
        };

        // If specific period IDs provided, filter to those
        if (period_ids && period_ids.length > 0) {
            query._id = { $in: period_ids.map(id => new mongoose.Types.ObjectId(id)) };
        }

        // Unless explicitly including non-instructional, filter them out
        if (!include_non_instructional) {
            query.type = { $nin: ['passing', 'lunch', 'break', 'free'] };
        }

        // Update all matching periods
        const result = await Period.updateMany(query, {
            $set: { policy_id: policy_id }
        });

        res.status(200).json({
            message: `Policy assigned to ${result.modifiedCount} period(s).`,
            modifiedCount: result.modifiedCount
        });
    } catch (error) {
        logger.error('Error bulk assigning policy', error);
        res.status(500).json({ message: 'Server error bulk assigning policy.' });
    }
});

/**
 * Assign a policy to a period
 *
 * @route PUT /api/admin/periods/:id/policy
 * @access Admin only
 *
 * @description Assigns an app restriction policy to a specific period. The policy
 * determines which apps are blocked/allowed during this period.
 *
 * @param {string} id - Period MongoDB ID
 * @param {Object} req.body - Request body
 * @param {string} req.body.policy_id - Policy MongoDB ID to assign
 *
 * @returns {Object} Result object with updated period
 * @returns {200} Success - Policy assigned
 * @returns {400} Missing policy_id
 * @returns {404} Period or policy not found
 * @returns {500} Server error
 */
router.put('/:id/policy', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { policy_id } = req.body;

        if (!policy_id) {
            return res.status(400).json({
                message: 'Policy ID is required.'
            });
        }

        // Verify the period exists and belongs to this school
        const period = await Period.findOne({
            _id: req.params.id,
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        });

        if (!period) {
            return res.status(404).json({ message: 'Period not found.' });
        }

        // Verify the policy exists and belongs to this school
        const policy = await Policy.findOne({
            _id: policy_id,
            school_id: schoolMongoId,
            active: true
        });

        if (!policy) {
            return res.status(404).json({
                message: 'Policy not found or not active.'
            });
        }

        // Assign the policy
        period.policy_id = policy_id;
        await period.save();

        // Return the updated period with populated policy
        await period.populate('policy_id', 'name description mode rules active');

        res.status(200).json({
            message: 'Policy assigned successfully.',
            period
        });
    } catch (error) {
        logger.error('Error assigning policy to period', error);
        res.status(500).json({ message: 'Server error assigning policy.' });
    }
});

/**
 * Remove policy assignment from a period
 *
 * @route DELETE /api/admin/periods/:id/policy
 * @access Admin only
 *
 * @description Removes the policy assignment from a period, setting policy_id to null.
 * The period will have no app restrictions applied.
 *
 * @param {string} id - Period MongoDB ID
 *
 * @returns {Object} Result object with updated period
 * @returns {200} Success - Policy assignment removed
 * @returns {404} Period not found
 * @returns {500} Server error
 */
router.delete('/:id/policy', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        // Verify the period exists and belongs to this school
        const period = await Period.findOne({
            _id: req.params.id,
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        });

        if (!period) {
            return res.status(404).json({ message: 'Period not found.' });
        }

        // Remove the policy assignment
        period.policy_id = null;
        await period.save();

        res.status(200).json({
            message: 'Policy assignment removed successfully.',
            period
        });
    } catch (error) {
        logger.error('Error removing policy from period', error);
        res.status(500).json({ message: 'Server error removing policy.' });
    }
});

module.exports = router;
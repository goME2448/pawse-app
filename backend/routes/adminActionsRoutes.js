/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminActionsRoutes.js
 * @description Admin action endpoints - emergency override for school-wide policy bypass
 * @route /api/admin/actions
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isTeacherOrAdmin } = require('../middleware/roleMiddleware');
const School = require('../models/School');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const pushNotificationService = require('../services/pushNotificationService');
const logger = require('../utils/logger')('AdminActions');

// Both teachers and admins can toggle emergency override in emergency situations
router.use(authMiddleware, isTeacherOrAdmin);

/**
 * Toggle emergency override for the school
 *
 * Emergency override immediately disables all app restriction policies for ALL students
 * at the school. This is intended for emergency situations (fire drills, lockdowns, etc.)
 * where students need unrestricted access to their phones.
 *
 * @route PUT /api/admin/actions/emergency-override
 * @access Teacher or Admin
 *
 * @body {boolean} isActive - Whether to activate (true) or deactivate (false) the override
 * @returns {Object} Updated override status with affected student count
 * @returns {200} Success - Override status updated
 * @returns {400} Invalid request body
 * @returns {404} School not found
 * @returns {500} Server error
 *
 * @example
 * // Activate emergency override
 * PUT /api/admin/actions/emergency-override
 * { "isActive": true }
 *
 * @example
 * // Deactivate emergency override
 * PUT /api/admin/actions/emergency-override
 * { "isActive": false }
 */
router.put('/emergency-override', async (req, res) => {
    try {
        const { isActive } = req.body;
        const adminId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;

        // Validate request
        if (typeof isActive !== 'boolean') {
            return res.status(400).json({
                success: false,
                message: 'isActive must be a boolean value'
            });
        }

        if (!schoolId) {
            return res.status(400).json({
                success: false,
                message: 'No school configured for this admin'
            });
        }

        // Check current state first to prevent duplicate notifications
        // This handles race conditions where multiple admins try to toggle at the same time
        const currentSchool = await School.findById(schoolId)
            .select('school_name is_policy_override_active')
            .lean();

        if (!currentSchool) {
            return res.status(404).json({
                success: false,
                message: 'School not found'
            });
        }

        // If already in the requested state, return success without re-notifying
        if (currentSchool.is_policy_override_active === isActive) {
            logger.info(`Already ${isActive ? 'active' : 'inactive'} for school ${currentSchool.school_name}. Skipping duplicate toggle.`);
            return res.status(200).json({
                success: true,
                message: `Emergency override is already ${isActive ? 'active' : 'inactive'}`,
                data: {
                    emergencyOverrideActive: isActive,
                    studentsNotified: 0,
                    alreadyInState: true
                }
            });
        }

        // Update school emergency override status
        const school = await School.findByIdAndUpdate(
            schoolId,
            { is_policy_override_active: isActive },
            { new: true }
        ).select('school_name is_policy_override_active');

        // Note: school should always exist here since we checked earlier,
        // but keep this as a safety check for race conditions
        if (!school) {
            return res.status(404).json({
                success: false,
                message: 'School not found'
            });
        }

        // Create audit log entry
        await new AuditLog({
            performing_user_id: adminId,
            school_id: schoolId,
            action_type: isActive ? 'EMERGENCY_OVERRIDE_ACTIVATED' : 'EMERGENCY_OVERRIDE_DEACTIVATED',
            details: {
                school_name: school.school_name,
                override_active: isActive,
                activated_by: adminId
            }
        }).save();

        // Find all students at this school to notify
        const students = await User.find({
            school_id: schoolId,
            user_type: 'student',
            account_status: 'active'
        }).select('_id').lean();

        const studentIds = students.map(s => s._id);
        let notifiedCount = 0;

        // Send notifications to all student devices
        if (studentIds.length > 0) {
            logger.info(`Sending notifications to ${studentIds.length} students at school ${schoolId}`);

            // Send TIME-SENSITIVE visible notification first
            // This has priority 10 and breaks through Focus/DND modes
            // It will also wake the app even if it was force-quit
            const title = isActive ? '🚨 Emergency Mode Active' : '✓ Emergency Mode Ended';
            const body = isActive
                ? 'All app restrictions have been lifted. Your phone is now unrestricted.'
                : 'Normal app restrictions have been restored.';

            await pushNotificationService.sendVisibleNotification(
                studentIds,
                title,
                body,
                {
                    timeSensitive: true,
                    data: {
                        action: 'EMERGENCY_OVERRIDE',
                        overrideActive: isActive
                    }
                }
            );

            // Also send silent sync notification as backup
            // This triggers a full policy sync when the app processes it
            await pushNotificationService.sendSyncNotification(studentIds);

            // Send Live Activity updates to lock screens
            const liveActivityCount = await pushNotificationService.sendEmergencyOverrideLiveActivity(studentIds, isActive);
            logger.info(`Live Activity updates sent to ${liveActivityCount} devices.`);

            notifiedCount = studentIds.length;
        }

        logger.info(`${isActive ? 'Activated' : 'Deactivated'} for school ${school.school_name} by admin ${adminId}. Notified ${notifiedCount} students.`);

        res.status(200).json({
            success: true,
            message: `Emergency override ${isActive ? 'activated' : 'deactivated'} successfully`,
            data: {
                emergencyOverrideActive: school.is_policy_override_active,
                studentsNotified: notifiedCount
            }
        });

    } catch (error) {
        logger.error('Error toggling override', error);
        res.status(500).json({
            success: false,
            message: 'Server error toggling emergency override'
        });
    }
});

/**
 * Get current emergency override status
 *
 * @route GET /api/admin/actions/emergency-override
 * @access Teacher or Admin
 *
 * @returns {Object} Current override status
 * @returns {200} Success
 * @returns {404} School not found
 * @returns {500} Server error
 */
router.get('/emergency-override', async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;

        if (!schoolId) {
            return res.status(400).json({
                success: false,
                message: 'No school configured for this admin'
            });
        }

        const school = await School.findById(schoolId)
            .select('is_policy_override_active')
            .lean();

        if (!school) {
            return res.status(404).json({
                success: false,
                message: 'School not found'
            });
        }

        res.status(200).json({
            success: true,
            data: {
                emergencyOverrideActive: school.is_policy_override_active || false
            }
        });

    } catch (error) {
        logger.error('Error getting override status', error);
        res.status(500).json({
            success: false,
            message: 'Server error getting emergency override status'
        });
    }
});

module.exports = router;

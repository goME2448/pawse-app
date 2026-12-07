/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file accommodationRoutes.js
 * @description API endpoints for managing student accommodations (IEP/504, medical, assistive tech).
 *              Teachers can request accommodations, admins approve/deny.
 *              ADDITIVE ONLY - accommodations can only grant additional permissions.
 * @route /api/accommodations
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isTeacher, isAdmin, isTeacherOrAdmin } = require('../middleware/roleMiddleware');
const StudentAccommodation = require('../models/StudentAccommodation');
const User = require('../models/User');
const Enrollment = require('../models/Enrollment');
const AuditLog = require('../models/AuditLog');
const validateObjectId = require('../middleware/validateObjectId');
const logger = require('../utils/logger')('Accommodation');

// ==================== TEACHER ENDPOINTS ====================

/**
 * Request a new accommodation for a student
 *
 * Teachers can submit accommodation requests which require admin approval.
 * The teacher must have the student enrolled in one of their classes.
 *
 * @route POST /api/accommodations/request
 * @access Protected (Teacher only)
 * @param {string} req.body.student_id - Student MongoDB ID
 * @param {string} req.body.accommodation_type - Type: iep_504, medical, assistive_tech, other
 * @param {Object} req.body.allowed_rules - Apps/categories to allow
 * @param {string} req.body.request_reason - Justification for the request
 * @param {string} [req.body.suggested_expiry_date] - Suggested expiry (admin can override)
 * @returns {Object} Created accommodation request
 */
router.post('/request', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;
        const {
            student_id,
            accommodation_type,
            allowed_rules,
            request_reason,
            suggested_expiry_date
        } = req.body;

        // Validate required fields
        if (!student_id || !accommodation_type || !allowed_rules || !request_reason) {
            return res.status(400).json({
                success: false,
                message: 'Missing required fields: student_id, accommodation_type, allowed_rules, request_reason'
            });
        }

        // Validate allowed_rules has at least one item
        const hasCategories = allowed_rules.category_keys?.length > 0;
        const hasApps = allowed_rules.app_keys?.length > 0;
        if (!hasCategories && !hasApps) {
            return res.status(400).json({
                success: false,
                message: 'Accommodation must allow at least one category or app'
            });
        }

        // Verify teacher has this student in one of their classes
        const teacherClassIds = await Enrollment.find({
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        }).distinct('class_instance_id');

        const studentEnrollment = await Enrollment.findOne({
            person_id: student_id,
            class_instance_id: { $in: teacherClassIds },
            role: 'student',
            state: 'active'
        });

        if (!studentEnrollment) {
            return res.status(403).json({
                success: false,
                message: 'Student not found in your classes'
            });
        }

        // Verify student belongs to same school
        const student = await User.findById(student_id).select('school_id first_name last_name').lean();
        if (!student || !student.school_id.equals(schoolId)) {
            return res.status(403).json({
                success: false,
                message: 'Student not found in your school'
            });
        }

        // Check for existing pending request for same student
        const existingPending = await StudentAccommodation.findOne({
            student_id,
            school_id: schoolId,
            status: 'pending'
        });

        if (existingPending) {
            return res.status(409).json({
                success: false,
                message: 'A pending accommodation request already exists for this student'
            });
        }

        // Create the accommodation request (convert snake_case to camelCase)
        const accommodation = new StudentAccommodation({
            school_id: schoolId,
            student_id,
            accommodation_type,
            allowed_rules: {
                categoryKeys: allowed_rules.category_keys || [],
                appKeys: allowed_rules.app_keys || []
            },
            requested_by: teacherId,
            request_reason,
            status: 'pending'
        });

        await accommodation.save();

        // Create audit log
        await new AuditLog({
            action_type: 'ACCOMMODATION_REQUESTED',
            performing_user_id: teacherId,
            target_user_id: student_id,
            school_id: schoolId,
            details: {
                accommodation_id: accommodation._id,
                accommodation_type,
                request_reason: request_reason.substring(0, 200)
            }
        }).save();

        logger.info(`Teacher ${teacherId} requested accommodation for student ${student_id}`);

        res.status(201).json({
            success: true,
            data: accommodation,
            message: 'Accommodation request submitted for admin review'
        });

    } catch (error) {
        logger.error('Error creating request', error);
        if (error.name === 'ValidationError') {
            return res.status(400).json({
                success: false,
                message: 'Invalid accommodation data. Please check the required fields.'
            });
        }
        res.status(500).json({
            success: false,
            message: 'Server error creating accommodation request'
        });
    }
});

/**
 * Get teacher's own accommodation requests
 *
 * @route GET /api/accommodations/my-requests
 * @access Protected (Teacher only)
 * @param {string} [req.query.status] - Filter by status (pending, approved, denied, etc.)
 * @returns {Object} List of teacher's requests
 */
router.get('/my-requests', authMiddleware, isTeacher, async (req, res) => {
    try {
        const teacherId = req.user.mongoId;
        const { status } = req.query;

        const query = { requested_by: teacherId };
        if (status) {
            query.status = status;
        }

        const requests = await StudentAccommodation.find(query)
            .populate('student_id', 'first_name last_name')
            .sort({ requested_at: -1 })
            .lean();

        res.status(200).json({
            success: true,
            data: requests
        });

    } catch (error) {
        logger.error('Error fetching teacher requests', error);
        res.status(500).json({
            success: false,
            message: 'Server error fetching requests'
        });
    }
});

/**
 * Get active accommodations for a specific student
 *
 * Available to teachers who have the student in their classes.
 *
 * @route GET /api/accommodations/student/:studentId
 * @access Protected (Teacher or Admin)
 * @param {string} req.params.studentId - Student MongoDB ID
 * @returns {Object} Active accommodations for the student
 */
router.get('/student/:studentId', authMiddleware, isTeacherOrAdmin, validateObjectId('studentId'), async (req, res) => {
    try {
        const userId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;
        const { studentId } = req.params;
        const isAdmin = req.user.userType === 'admin';

        // If teacher, verify they have access to this student
        if (!isAdmin) {
            const teacherClassIds = await Enrollment.find({
                person_id: userId,
                role: 'teacher',
                state: 'active'
            }).distinct('class_instance_id');

            const studentEnrollment = await Enrollment.findOne({
                person_id: studentId,
                class_instance_id: { $in: teacherClassIds },
                role: 'student',
                state: 'active'
            });

            if (!studentEnrollment) {
                return res.status(403).json({
                    success: false,
                    message: 'Student not found in your classes'
                });
            }
        }

        const accommodations = await StudentAccommodation.find({
            student_id: studentId,
            school_id: schoolId,
            status: { $in: ['pending', 'approved'] }
        })
        .populate('requested_by', 'first_name last_name')
        .populate('reviewed_by', 'first_name last_name')
        .sort({ status: 1, requested_at: -1 })
        .lean();

        res.status(200).json({
            success: true,
            data: accommodations
        });

    } catch (error) {
        logger.error('Error fetching student accommodations', error);
        res.status(500).json({
            success: false,
            message: 'Server error fetching accommodations'
        });
    }
});

// ==================== ADMIN ENDPOINTS ====================

/**
 * Get pending accommodation requests for the school
 *
 * @route GET /api/accommodations/pending
 * @access Protected (Admin only)
 * @returns {Object} List of pending requests
 */
router.get('/pending', authMiddleware, isAdmin, async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;

        const pending = await StudentAccommodation.findPendingForSchool(schoolId);

        res.status(200).json({
            success: true,
            data: pending,
            count: pending.length
        });

    } catch (error) {
        logger.error('Error fetching pending', error);
        res.status(500).json({
            success: false,
            message: 'Server error fetching pending requests'
        });
    }
});

/**
 * Get student IDs with active accommodations
 * Used for visual indicators in class rosters
 *
 * @route GET /api/accommodations/active-student-ids
 * @access Protected (Teacher or Admin)
 * @returns {Object} Array of student IDs with active accommodations
 */
router.get('/active-student-ids', authMiddleware, isTeacherOrAdmin, async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;
        const now = new Date();

        const activeAccommodations = await StudentAccommodation.find({
            school_id: schoolId,
            status: 'approved',
            effective_date: { $lte: now },
            expiry_date: { $gt: now }
        }).select('student_id').lean();

        const studentIds = activeAccommodations.map(a => a.student_id.toString());

        res.status(200).json({
            success: true,
            studentIds
        });

    } catch (error) {
        logger.error('Error fetching active student IDs', error);
        res.status(500).json({
            success: false,
            message: 'Server error fetching active student IDs'
        });
    }
});

/**
 * Get pending accommodation count for navigation badge
 *
 * @route GET /api/accommodations/pending-count
 * @access Protected (Admin only)
 * @returns {Object} Count of pending requests
 */
router.get('/pending-count', authMiddleware, isAdmin, async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;

        const count = await StudentAccommodation.countDocuments({
            school_id: schoolId,
            status: 'pending'
        });

        res.status(200).json({
            success: true,
            count
        });

    } catch (error) {
        logger.error('Error counting pending', error);
        res.status(500).json({
            success: false,
            message: 'Server error counting pending requests'
        });
    }
});

/**
 * Get active accommodations for the school
 *
 * @route GET /api/accommodations/active
 * @access Protected (Admin only)
 * @returns {Object} List of active accommodations
 */
router.get('/active', authMiddleware, isAdmin, async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;
        const now = new Date();

        const active = await StudentAccommodation.find({
            school_id: schoolId,
            status: 'approved',
            effective_date: { $lte: now },
            expiry_date: { $gt: now }
        })
        .populate('student_id', 'first_name last_name')
        .populate('requested_by', 'first_name last_name')
        .sort({ expiry_date: 1 })
        .lean();

        res.status(200).json({
            success: true,
            data: active,
            count: active.length
        });

    } catch (error) {
        logger.error('Error fetching active', error);
        res.status(500).json({
            success: false,
            message: 'Server error fetching active accommodations'
        });
    }
});

/**
 * Get all accommodations for the school (with filters)
 *
 * @route GET /api/accommodations/all
 * @access Protected (Admin only)
 * @param {string} [req.query.status] - Filter by status
 * @param {string} [req.query.type] - Filter by accommodation_type
 * @param {string} [req.query.teacher_id] - Filter by requesting teacher
 * @returns {Object} List of accommodations
 */
router.get('/all', authMiddleware, isAdmin, async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;
        const { status, type, teacher_id } = req.query;

        const query = { school_id: schoolId };
        if (status) query.status = status;
        if (type) query.accommodation_type = type;
        if (teacher_id) query.requested_by = teacher_id;

        const accommodations = await StudentAccommodation.find(query)
            .populate('student_id', 'first_name last_name')
            .populate('requested_by', 'first_name last_name')
            .populate('reviewed_by', 'first_name last_name')
            .sort({ createdAt: -1 })
            .lean();

        res.status(200).json({
            success: true,
            data: accommodations,
            count: accommodations.length
        });

    } catch (error) {
        logger.error('Error fetching all', error);
        res.status(500).json({
            success: false,
            message: 'Server error fetching accommodations'
        });
    }
});

/**
 * Get all device-exempt students for the school
 *
 * Returns students who have been marked as exempt from Pawse device requirements
 * (typically because they don't have a smartphone). Teachers set exemptions,
 * admins can view them here for oversight.
 *
 * @route GET /api/accommodations/device-exempt
 * @access Protected (Admin only)
 * @returns {Object} List of device-exempt students
 */
router.get('/device-exempt', authMiddleware, isAdmin, async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;

        const exemptStudents = await User.find({
            school_id: schoolId,
            user_type: 'student',
            device_exempt: true
        })
        .select('first_name last_name student_details device_exempt device_exempt_reason device_exempt_by device_exempt_at')
        .populate('device_exempt_by', 'first_name last_name')
        .sort({ device_exempt_at: -1 })
        .lean();

        res.status(200).json({
            success: true,
            data: exemptStudents,
            count: exemptStudents.length
        });

    } catch (error) {
        logger.error('Error fetching device-exempt students', error);
        res.status(500).json({
            success: false,
            message: 'Server error fetching device-exempt students'
        });
    }
});

/**
 * Get single accommodation details
 *
 * @route GET /api/accommodations/:id
 * @access Protected (Admin only)
 * @param {string} req.params.id - Accommodation MongoDB ID
 * @returns {Object} Accommodation details with full history
 */
router.get('/:id', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    try {
        const schoolId = req.user.schoolMongoId;
        const { id } = req.params;

        const accommodation = await StudentAccommodation.findOne({
            _id: id,
            school_id: schoolId
        })
        .populate('student_id', 'first_name last_name email_address')
        .populate('requested_by', 'first_name last_name email_address')
        .populate('reviewed_by', 'first_name last_name')
        .populate('history.performed_by', 'first_name last_name')
        .lean();

        if (!accommodation) {
            return res.status(404).json({
                success: false,
                message: 'Accommodation not found'
            });
        }

        res.status(200).json({
            success: true,
            data: accommodation
        });

    } catch (error) {
        logger.error('Error fetching accommodation', error);
        res.status(500).json({
            success: false,
            message: 'Server error fetching accommodation'
        });
    }
});

/**
 * Approve an accommodation request
 *
 * @route PUT /api/accommodations/:id/approve
 * @access Protected (Admin only)
 * @param {string} req.params.id - Accommodation MongoDB ID
 * @param {string} req.body.expiry_date - When accommodation expires (required)
 * @param {string} [req.body.review_notes] - Admin review notes
 * @returns {Object} Updated accommodation
 */
router.put('/:id/approve', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    try {
        const adminId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;
        const { id } = req.params;
        const { review_notes, expiry_date } = req.body;

        // Validate required fields
        if (!expiry_date) {
            return res.status(400).json({
                success: false,
                message: 'Missing required field: expiry_date'
            });
        }

        const accommodation = await StudentAccommodation.findOne({
            _id: id,
            school_id: schoolId,
            status: 'pending'
        });

        if (!accommodation) {
            return res.status(404).json({
                success: false,
                message: 'Pending accommodation not found'
            });
        }

        // Use the instance method to approve
        await accommodation.approve(adminId, {
            review_notes,
            effective_date: new Date(),
            expiry_date: new Date(expiry_date)
        });

        // Create audit log
        await new AuditLog({
            action_type: 'ACCOMMODATION_APPROVED',
            performing_user_id: adminId,
            target_user_id: accommodation.student_id,
            school_id: schoolId,
            details: {
                accommodation_id: accommodation._id,
                accommodation_type: accommodation.accommodation_type,
                expiry_date
            }
        }).save();

        logger.info(`Admin ${adminId} approved accommodation ${id}`);

        res.status(200).json({
            success: true,
            data: accommodation,
            message: 'Accommodation approved and now active'
        });

    } catch (error) {
        logger.error('Error approving', error);
        res.status(500).json({
            success: false,
            message: 'Server error approving accommodation'
        });
    }
});

/**
 * Deny an accommodation request
 *
 * @route PUT /api/accommodations/:id/deny
 * @access Protected (Admin only)
 * @param {string} req.params.id - Accommodation MongoDB ID
 * @param {string} req.body.denial_reason - Reason for denial (required)
 * @param {string} [req.body.review_notes] - Additional notes
 * @returns {Object} Updated accommodation
 */
router.put('/:id/deny', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    try {
        const adminId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;
        const { id } = req.params;
        const { denial_reason, review_notes } = req.body;

        if (!denial_reason) {
            return res.status(400).json({
                success: false,
                message: 'Denial reason is required'
            });
        }

        const accommodation = await StudentAccommodation.findOne({
            _id: id,
            school_id: schoolId,
            status: 'pending'
        });

        if (!accommodation) {
            return res.status(404).json({
                success: false,
                message: 'Pending accommodation not found'
            });
        }

        await accommodation.deny(adminId, denial_reason, review_notes);

        // Create audit log
        await new AuditLog({
            action_type: 'ACCOMMODATION_DENIED',
            performing_user_id: adminId,
            target_user_id: accommodation.student_id,
            school_id: schoolId,
            details: {
                accommodation_id: accommodation._id,
                denial_reason: denial_reason.substring(0, 200)
            }
        }).save();

        logger.info(`Admin ${adminId} denied accommodation ${id}`);

        res.status(200).json({
            success: true,
            data: accommodation,
            message: 'Accommodation request denied'
        });

    } catch (error) {
        logger.error('Error denying', error);
        res.status(500).json({
            success: false,
            message: 'Server error denying accommodation'
        });
    }
});

/**
 * Revoke an active accommodation
 *
 * @route PUT /api/accommodations/:id/revoke
 * @access Protected (Admin only)
 * @param {string} req.params.id - Accommodation MongoDB ID
 * @param {string} req.body.reason - Reason for revocation (required)
 * @returns {Object} Updated accommodation
 */
router.put('/:id/revoke', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    try {
        const adminId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;
        const { id } = req.params;
        const { reason } = req.body;

        const accommodation = await StudentAccommodation.findOne({
            _id: id,
            school_id: schoolId,
            status: 'approved'
        });

        if (!accommodation) {
            return res.status(404).json({
                success: false,
                message: 'Active accommodation not found'
            });
        }

        await accommodation.revoke(adminId, reason);

        // Create audit log
        await new AuditLog({
            action_type: 'ACCOMMODATION_REVOKED',
            performing_user_id: adminId,
            target_user_id: accommodation.student_id,
            school_id: schoolId,
            details: {
                accommodation_id: accommodation._id,
                reason: reason.substring(0, 200)
            }
        }).save();

        logger.info(`Admin ${adminId} revoked accommodation ${id}`);

        res.status(200).json({
            success: true,
            data: accommodation,
            message: 'Accommodation revoked'
        });

    } catch (error) {
        logger.error('Error revoking', error);
        res.status(500).json({
            success: false,
            message: 'Server error revoking accommodation'
        });
    }
});

/**
 * Renew an accommodation with new expiry date
 *
 * @route PUT /api/accommodations/:id/renew
 * @access Protected (Admin only)
 * @param {string} req.params.id - Accommodation MongoDB ID
 * @param {string} req.body.expiry_date - New expiry date
 * @param {string} [req.body.review_reminder_date] - New review reminder date
 * @returns {Object} Updated accommodation
 */
router.put('/:id/renew', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    try {
        const adminId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;
        const { id } = req.params;
        const { expiry_date, review_reminder_date } = req.body;

        if (!expiry_date) {
            return res.status(400).json({
                success: false,
                message: 'New expiry date is required'
            });
        }

        const accommodation = await StudentAccommodation.findOne({
            _id: id,
            school_id: schoolId,
            status: 'approved'
        });

        if (!accommodation) {
            return res.status(404).json({
                success: false,
                message: 'Active accommodation not found'
            });
        }

        await accommodation.renew(
            adminId,
            new Date(expiry_date),
            review_reminder_date ? new Date(review_reminder_date) : null
        );

        // Create audit log
        await new AuditLog({
            action_type: 'ACCOMMODATION_RENEWED',
            performing_user_id: adminId,
            target_user_id: accommodation.student_id,
            school_id: schoolId,
            details: {
                accommodation_id: accommodation._id,
                new_expiry_date: expiry_date
            }
        }).save();

        logger.info(`Admin ${adminId} renewed accommodation ${id}`);

        res.status(200).json({
            success: true,
            data: accommodation,
            message: 'Accommodation renewed'
        });

    } catch (error) {
        logger.error('Error renewing', error);
        res.status(500).json({
            success: false,
            message: 'Server error renewing accommodation'
        });
    }
});

module.exports = router;

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file enrollmentRoutes.js
 * @description Enrollment management endpoints - student-class assignments
 * @route /api/enrollments
 */

const express = require('express');
const router = express.Router();
const Enrollment = require('../models/Enrollment');
const ClassInstance = require('../models/ClassInstance');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const mongoose = require('mongoose');
const validateObjectId = require('../middleware/validateObjectId');
const logger = require('../utils/logger')('Enrollment');

// All routes require admin authentication
router.use(authMiddleware, isAdmin);

/**
 * Get all enrollments for school
 *
 * @route GET /api/enrollments
 * @access Admin only
 *
 * @description Retrieves recent enrollments for all classes in the admin's school.
 * Limited to 100 most recent enrollments for performance.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 *
 * @returns {Array<Object>} 200 - Array of enrollments with populated person and class data
 * @returns {Object} 500 - Server error
 *
 * @note Returns max 100 enrollments, sorted by most recent first
 */
router.get('/', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        // Find all class instances in this school
        const schoolClassIds = await ClassInstance.find(
            { school_id: schoolMongoId },
            '_id'
        ).lean();
        const classIds = schoolClassIds.map(c => c._id);

        // Get enrollments for those classes
        const enrollments = await Enrollment.find({
            class_instance_id: { $in: classIds }
        })
            .populate('person_id', 'first_name last_name email_address user_type grade_levels')
            .populate('class_instance_id', 'name state')
            .sort({ updatedAt: -1 })
            .limit(100); // Limit for performance

        res.status(200).json(enrollments);
    } catch (error) {
        logger.error('Error fetching enrollments', error);
        res.status(500).json({ message: 'Server error fetching enrollments.' });
    }
});

/**
 * Get enrollments for specific class
 *
 * @route GET /api/enrollments/by-class/:classInstanceId
 * @access Admin only
 *
 * @description Retrieves all enrollments for a specific class instance,
 * with populated person details sorted by role and name.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.classInstanceId - ClassInstance MongoDB ID
 *
 * @returns {Array<Object>} 200 - Array of enrollments with person details
 * @returns {Object} 404 - Class instance not found
 * @returns {Object} 500 - Server error
 */
router.get('/by-class/:classInstanceId', validateObjectId('classInstanceId'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        // Verify the class belongs to this school
        const classInstance = await ClassInstance.findOne({
            _id: req.params.classInstanceId,
            school_id: schoolMongoId
        });

        if (!classInstance) {
            return res.status(404).json({ message: 'Class instance not found.' });
        }

        const enrollments = await Enrollment.find({
            class_instance_id: req.params.classInstanceId
        })
            .populate({
                path: 'person_id',
                select: 'first_name last_name email_address user_type grade_levels student_details'
            })
            .sort({ role: 1, 'person_id.last_name': 1 });

        res.status(200).json(enrollments);
    } catch (error) {
        logger.error('Error fetching enrollments by class', error);
        res.status(500).json({ message: 'Server error fetching enrollments.' });
    }
});

/**
 * Get enrollments for specific person
 *
 * @route GET /api/enrollments/by-person/:personId
 * @access Admin only
 *
 * @description Retrieves all enrollments for a specific person (student or teacher),
 * with deeply populated class, course, period, and session information.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.personId - User MongoDB ID
 *
 * @returns {Array<Object>} 200 - Array of enrollments with nested populated data
 * @returns {Object} 404 - Person not found in school
 * @returns {Object} 500 - Server error
 */
router.get('/by-person/:personId', validateObjectId('personId'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        // Verify the person belongs to this school
        const person = await User.findOne({
            _id: req.params.personId,
            $or: [
                { school_id: schoolMongoId },
                { primary_school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        });

        if (!person) {
            return res.status(404).json({ message: 'Person not found in this school.' });
        }

        const enrollments = await Enrollment.find({
            person_id: req.params.personId
        })
            .populate({
                path: 'class_instance_id',
                select: 'name state course_id period_ids session_ids',
                populate: [
                    { path: 'course_id', select: 'name code subject' },
                    { path: 'period_ids', select: 'name start_time end_time' },
                    { path: 'session_ids', select: 'name start_date end_date' }
                ]
            })
            .sort({ state: 1, updatedAt: -1 });

        res.status(200).json(enrollments);
    } catch (error) {
        logger.error('Error fetching enrollments by person', error);
        res.status(500).json({ message: 'Server error fetching enrollments.' });
    }
});

/**
 * Get single enrollment by ID
 *
 * @route GET /api/enrollments/:id
 * @access Admin only
 *
 * @description Retrieves a specific enrollment with populated person and class data.
 * Verifies enrollment belongs to admin's school.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.id - Enrollment MongoDB ID
 *
 * @returns {Object} 200 - Enrollment with populated data
 * @returns {Object} 403 - Access denied (enrollment not in admin's school)
 * @returns {Object} 404 - Enrollment not found
 * @returns {Object} 500 - Server error
 */
router.get('/:id', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const enrollment = await Enrollment.findById(req.params.id)
            .populate('person_id', 'first_name last_name email_address user_type grade_levels')
            .populate({
                path: 'class_instance_id',
                select: 'name state school_id course_id',
                populate: { path: 'course_id', select: 'name code subject' }
            });

        if (!enrollment) {
            return res.status(404).json({ message: 'Enrollment not found.' });
        }

        // Verify the enrollment's class belongs to this school
        if (enrollment.class_instance_id.school_id.toString() !== schoolMongoId.toString()) {
            return res.status(403).json({ message: 'Access denied.' });
        }

        res.status(200).json(enrollment);
    } catch (error) {
        logger.error('Error fetching enrollment', error);
        res.status(500).json({ message: 'Server error fetching enrollment.' });
    }
});

/**
 * Create new enrollment (manual enrollment)
 *
 * @route POST /api/enrollments
 * @access Admin only
 *
 * @description Creates a new enrollment manually (not from EdLink sync).
 * Validates person and class exist and belong to school. Prevents duplicate enrollments.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {Object} req.body - Request body
 * @param {string} req.body.person_id - User MongoDB ID (required)
 * @param {string} req.body.class_instance_id - ClassInstance MongoDB ID (required)
 * @param {string} req.body.role - Role (student/teacher/teaching_assistant) (required)
 * @param {string} [req.body.state=active] - Enrollment state
 * @param {boolean} [req.body.primary=false] - Whether this is primary enrollment
 * @param {Date} [req.body.start_date] - Enrollment start date
 * @param {Date} [req.body.end_date] - Enrollment end date
 *
 * @returns {Object} 201 - Created enrollment with populated data
 * @returns {Object} 400 - Missing required fields
 * @returns {Object} 404 - Person or class not found
 * @returns {Object} 409 - Enrollment already exists
 * @returns {Object} 500 - Server error
 */
router.post('/', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const {
            person_id,
            class_instance_id,
            role,
            state,
            primary,
            start_date,
            end_date
        } = req.body;

        if (!person_id || !class_instance_id || !role) {
            return res.status(400).json({
                message: 'person_id, class_instance_id, and role are required.'
            });
        }

        // Verify the class belongs to this school
        const classInstance = await ClassInstance.findOne({
            _id: class_instance_id,
            school_id: schoolMongoId
        });

        if (!classInstance) {
            return res.status(404).json({ message: 'Class instance not found.' });
        }

        // Verify the person exists and belongs to this school
        const person = await User.findOne({
            _id: person_id,
            $or: [
                { school_id: schoolMongoId },
                { primary_school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        });

        if (!person) {
            return res.status(404).json({ message: 'Person not found in this school.' });
        }

        // Check if enrollment already exists
        const existingEnrollment = await Enrollment.findOne({
            person_id,
            class_instance_id
        });

        if (existingEnrollment) {
            return res.status(409).json({
                message: 'Enrollment already exists for this person and class.'
            });
        }

        const newEnrollment = new Enrollment({
            person_id,
            class_instance_id,
            role,
            state: state || 'active',
            primary: primary || false,
            start_date: start_date ? new Date(start_date) : null,
            end_date: end_date ? new Date(end_date) : null,
            is_edlink_managed: false,
            is_manual_override: true
        });

        await newEnrollment.save();

        // Populate before returning
        await newEnrollment.populate('person_id', 'first_name last_name email_address user_type');
        await newEnrollment.populate('class_instance_id', 'name state');

        res.status(201).json(newEnrollment);
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: 'Enrollment already exists for this person and class.'
            });
        }
        logger.error('Error creating enrollment', error);
        res.status(500).json({ message: 'Server error creating enrollment.' });
    }
});

/**
 * Update enrollment
 *
 * @route PATCH /api/enrollments/:id
 * @access Admin only
 *
 * @description Updates an existing enrollment. Prevents modification of EdLink-managed
 * enrollments unless manually overridden. Marks enrollment as manually overridden if
 * it was EdLink-managed.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.id - Enrollment MongoDB ID
 * @param {Object} req.body - Fields to update
 * @param {string} [req.body.role] - Role
 * @param {string} [req.body.state] - Enrollment state
 * @param {boolean} [req.body.primary] - Primary enrollment flag
 * @param {Date} [req.body.start_date] - Start date
 * @param {Date} [req.body.end_date] - End date
 *
 * @returns {Object} 200 - Updated enrollment with populated data
 * @returns {Object} 403 - Enrollment is EdLink-managed and cannot be modified, or access denied
 * @returns {Object} 404 - Enrollment not found
 * @returns {Object} 500 - Server error
 *
 * @note Marking as manual override allows modification but may conflict with sync
 */
router.patch('/:id', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const {
            role,
            state,
            primary,
            start_date,
            end_date
        } = req.body;

        const enrollment = await Enrollment.findById(req.params.id)
            .populate('class_instance_id', 'school_id');

        if (!enrollment) {
            return res.status(404).json({ message: 'Enrollment not found.' });
        }

        // Verify the enrollment's class belongs to this school
        if (enrollment.class_instance_id.school_id.toString() !== schoolMongoId.toString()) {
            return res.status(403).json({ message: 'Access denied.' });
        }

        // Check if EdLink-managed
        if (enrollment.is_edlink_managed && !enrollment.is_manual_override) {
            return res.status(403).json({
                message: 'Cannot modify EdLink-managed enrollment. EdLink sync will overwrite changes.'
            });
        }

        // Update fields if provided
        if (role !== undefined) enrollment.role = role;
        if (state !== undefined) enrollment.state = state;
        if (primary !== undefined) enrollment.primary = primary;
        if (start_date !== undefined) enrollment.start_date = start_date ? new Date(start_date) : null;
        if (end_date !== undefined) enrollment.end_date = end_date ? new Date(end_date) : null;

        // Mark as manually overridden if it was EdLink-managed
        if (enrollment.is_edlink_managed) {
            enrollment.is_manual_override = true;
        }

        await enrollment.save();

        // Populate before returning
        await enrollment.populate('person_id', 'first_name last_name email_address user_type');
        await enrollment.populate('class_instance_id', 'name state');

        res.status(200).json(enrollment);
    } catch (error) {
        logger.error('Error updating enrollment', error);
        res.status(500).json({ message: 'Server error updating enrollment.' });
    }
});

/**
 * Delete enrollment
 *
 * @route DELETE /api/enrollments/:id
 * @access Admin only
 *
 * @description Deletes an enrollment. Prevents deletion of EdLink-managed enrollments
 * (they would be restored on next sync).
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.id - Enrollment MongoDB ID
 *
 * @returns {void} 204 - Successfully deleted (no content)
 * @returns {Object} 403 - Enrollment is EdLink-managed and cannot be deleted, or access denied
 * @returns {Object} 404 - Enrollment not found
 * @returns {Object} 500 - Server error
 */
router.delete('/:id', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const enrollment = await Enrollment.findById(req.params.id)
            .populate('class_instance_id', 'school_id');

        if (!enrollment) {
            return res.status(404).json({ message: 'Enrollment not found.' });
        }

        // Verify the enrollment's class belongs to this school
        if (enrollment.class_instance_id.school_id.toString() !== schoolMongoId.toString()) {
            return res.status(403).json({ message: 'Access denied.' });
        }

        // Check if EdLink-managed
        if (enrollment.is_edlink_managed && !enrollment.is_manual_override) {
            return res.status(403).json({
                message: 'Cannot delete EdLink-managed enrollment. It will be restored on next sync.'
            });
        }

        await Enrollment.findByIdAndDelete(req.params.id);

        res.status(204).send();
    } catch (error) {
        logger.error('Error deleting enrollment', error);
        res.status(500).json({ message: 'Server error deleting enrollment.' });
    }
});

/**
 * Bulk enrollment operation
 *
 * @route POST /api/enrollments/bulk
 * @access Admin only
 *
 * @description Enrolls multiple people in a class instance simultaneously.
 * Validates all people exist and belong to school, skips existing enrollments,
 * and returns creation statistics.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {Object} req.body - Request body
 * @param {string} req.body.class_instance_id - ClassInstance MongoDB ID (required)
 * @param {Array<string>} req.body.person_ids - Array of User IDs to enroll (required)
 * @param {string} [req.body.role=student] - Role for all enrollments
 * @param {string} [req.body.state=active] - State for all enrollments
 *
 * @returns {Object} 201 - Bulk enrollment results
 * @returns {string} message - Summary message
 * @returns {number} created - Number of enrollments created
 * @returns {number} skipped - Number of people already enrolled
 * @returns {Array<Object>} enrollments - Created enrollment records
 * @returns {Object} 400 - Invalid or missing array parameters
 * @returns {Object} 404 - Class not found or one or more people not found
 * @returns {Object} 409 - All people already enrolled
 * @returns {Object} 500 - Server error
 */
router.post('/bulk', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { class_instance_id, person_ids, role, state } = req.body;

        if (!class_instance_id || !person_ids || !Array.isArray(person_ids) || person_ids.length === 0) {
            return res.status(400).json({
                message: 'class_instance_id and person_ids array are required.'
            });
        }

        // Verify the class belongs to this school
        const classInstance = await ClassInstance.findOne({
            _id: class_instance_id,
            school_id: schoolMongoId
        });

        if (!classInstance) {
            return res.status(404).json({ message: 'Class instance not found.' });
        }

        // Verify all people exist and belong to this school
        const people = await User.find({
            _id: { $in: person_ids },
            $or: [
                { school_id: schoolMongoId },
                { primary_school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        });

        if (people.length !== person_ids.length) {
            return res.status(404).json({
                message: 'One or more people not found in this school.'
            });
        }

        // Get existing enrollments to avoid duplicates
        const existingEnrollments = await Enrollment.find({
            class_instance_id,
            person_id: { $in: person_ids }
        });

        const existingPersonIds = existingEnrollments.map(e => e.person_id.toString());
        const newPersonIds = person_ids.filter(id => !existingPersonIds.includes(id.toString()));

        if (newPersonIds.length === 0) {
            return res.status(409).json({
                message: 'All specified people are already enrolled in this class.'
            });
        }

        // Create new enrollments
        const enrollmentsToCreate = newPersonIds.map(person_id => ({
            person_id,
            class_instance_id,
            role: role || 'student',
            state: state || 'active',
            is_edlink_managed: false,
            is_manual_override: true
        }));

        const newEnrollments = await Enrollment.insertMany(enrollmentsToCreate);

        res.status(201).json({
            message: `Successfully enrolled ${newEnrollments.length} people.`,
            created: newEnrollments.length,
            skipped: existingPersonIds.length,
            enrollments: newEnrollments
        });
    } catch (error) {
        logger.error('Error bulk enrolling', error);
        res.status(500).json({ message: 'Server error creating enrollments.' });
    }
});

/**
 * Get available students for class enrollment
 *
 * @route GET /api/enrollments/available-students/:classInstanceId
 * @access Admin only
 *
 * @description Returns list of active students in the school who are NOT currently
 * enrolled in the specified class. Useful for roster management UI to show available
 * students for enrollment.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.classInstanceId - ClassInstance MongoDB ID
 *
 * @returns {Array<Object>} 200 - Array of available students with basic info
 * @returns {string} _id - Student user ID
 * @returns {string} first_name - Student first name
 * @returns {string} last_name - Student last name
 * @returns {string} email_address - Student email
 * @returns {Array<string>} grade_levels - Student grade levels
 * @returns {Object} student_details - Additional student information
 * @returns {Object} 404 - Class instance not found
 * @returns {Object} 500 - Server error
 */
router.get('/available-students/:classInstanceId', validateObjectId('classInstanceId'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        // Verify the class belongs to this school
        const classInstance = await ClassInstance.findOne({
            _id: req.params.classInstanceId,
            school_id: schoolMongoId
        });

        if (!classInstance) {
            return res.status(404).json({ message: 'Class instance not found.' });
        }

        // Get all students in the school
        const allStudents = await User.find({
            $or: [
                { school_id: schoolMongoId },
                { primary_school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            user_type: 'student',
            account_status: 'active'
        }).select('first_name last_name email_address grade_levels student_details');

        // Get enrolled student IDs
        const enrolledStudents = await Enrollment.find({
            class_instance_id: req.params.classInstanceId,
            role: 'student'
        }).select('person_id');

        const enrolledStudentIds = enrolledStudents.map(e => e.person_id.toString());

        // Filter out enrolled students
        const availableStudents = allStudents.filter(
            student => !enrolledStudentIds.includes(student._id.toString())
        );

        res.status(200).json(availableStudents);
    } catch (error) {
        logger.error('Error fetching available students', error);
        res.status(500).json({ message: 'Server error fetching available students.' });
    }
});

module.exports = router;

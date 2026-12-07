/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file classInstanceRoutes.js
 * @description Class instance management endpoints - course sections and enrollment
 * @route /api/class-instances
 */

const express = require('express');
const router = express.Router();
const ClassInstance = require('../models/ClassInstance');
const Period = require('../models/Period');
const Session = require('../models/Session');
const Enrollment = require('../models/Enrollment');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const mongoose = require('mongoose');
const validateObjectId = require('../middleware/validateObjectId');
const logger = require('../utils/logger')('ClassInstance');
const { findForeignReference } = require('../utils/schoolReferences');

// All routes require admin authentication
router.use(authMiddleware, isAdmin);

/**
 * Get all class instances for school
 *
 * @route GET /api/class-instances
 * @access Admin only
 *
 * @description Retrieves all class instances for the authenticated admin's school,
 * enriched with course details, sessions, periods, and enrollment counts. Uses bulk
 * enrollment query for performance optimization.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 *
 * @returns {Array<Object>} 200 - Array of class instances with enriched data
 * @returns {string} _id - Class instance MongoDB ID
 * @returns {string} name - Class name
 * @returns {Object} course_id - Populated course information
 * @returns {Array<Object>} session_ids - Populated session information
 * @returns {Array<Object>} period_ids - Populated period information
 * @returns {number} student_count - Number of enrolled students
 * @returns {Array<Object>} teachers - Array of teacher objects with name and role
 * @returns {Object} 500 - Server error
 */
router.get('/', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const classes = await ClassInstance.find({ school_id: schoolMongoId })
            .populate('course_id', 'name code subject')
            .populate('session_ids', 'name start_date end_date')
            .populate('period_ids', 'name start_time end_time type')
            .sort({ name: 1 })
            .lean();

        // Bulk fetch all enrollments for all classes in a single query
        const classIds = classes.map(c => c._id);
        const allEnrollments = await Enrollment.find({
            class_instance_id: { $in: classIds },
            state: 'active'
        })
            .populate('person_id', 'first_name last_name')
            .lean();

        // Group enrollments by class_instance_id
        const enrollmentsByClass = {};
        allEnrollments.forEach(enrollment => {
            const classId = enrollment.class_instance_id.toString();
            if (!enrollmentsByClass[classId]) {
                enrollmentsByClass[classId] = [];
            }
            enrollmentsByClass[classId].push(enrollment);
        });

        // Enrich each class with enrollment data
        const enrichedClasses = classes.map(classInstance => {
            const enrollments = enrollmentsByClass[classInstance._id.toString()] || [];
            const students = enrollments.filter(e => e.role === 'student');
            const teachers = enrollments.filter(e => e.role === 'teacher' || e.role === 'teaching_assistant');

            return {
                ...classInstance,
                student_count: students.length,
                teachers: teachers.map(t => ({
                    name: t.person_id ? `${t.person_id.first_name} ${t.person_id.last_name}` : 'Unknown',
                    role: t.role
                }))
            };
        });

        res.status(200).json(enrichedClasses);
    } catch (error) {
        logger.error('Error fetching class instances', error);
        res.status(500).json({ message: 'Server error fetching class instances.' });
    }
});

/**
 * Get all sessions for school
 *
 * @route GET /api/class-instances/sessions
 * @access Admin only
 *
 * @description Retrieves all academic sessions (terms/semesters) for the school,
 * with active status flags based on current date.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 *
 * @returns {Array<Object>} 200 - Array of sessions with active flags
 * @returns {string} _id - Session MongoDB ID
 * @returns {string} name - Session name (e.g., "Fall 2025")
 * @returns {Date} start_date - Session start date
 * @returns {Date} end_date - Session end date
 * @returns {boolean} is_active - Whether session is currently active
 * @returns {Object} 500 - Server error
 */
router.get('/sessions', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { getActiveSessionIds } = require('../utils/sessionUtils');

        const sessions = await Session.find({
            school_id: schoolMongoId
        })
            .select('name start_date end_date')
            .sort({ start_date: -1 })
            .lean();

        // Get active session IDs to mark which sessions are active
        const activeSessionIds = await getActiveSessionIds(schoolMongoId);

        // Mark which sessions are currently active
        const sessionsWithActiveFlag = sessions.map(session => ({
            ...session,
            is_active: activeSessionIds.some(id => id.toString() === session._id.toString())
        }));

        res.status(200).json(sessionsWithActiveFlag);
    } catch (error) {
        logger.error('Error fetching sessions', error);
        res.status(500).json({ message: 'Server error fetching sessions.' });
    }
});

/**
 * Get complete period-based roster view
 *
 * @route GET /api/class-instances/roster-by-period
 * @access Admin only
 *
 * @description Retrieves comprehensive roster data organized by periods. Returns
 * all active instructional periods with their associated classes and enrollments.
 * Useful for period-based policy management and reporting.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 *
 * @returns {Array<Object>} 200 - Array of periods with nested classes and enrollments
 * @returns {Object} period - Period information
 * @returns {Array<Object>} period.classes - Classes in this period
 * @returns {Array<Object>} period.classes[].students - Student enrollments with person details
 * @returns {Array<Object>} period.classes[].teachers - Teacher enrollments with person details
 * @returns {number} period.classes[].student_count - Count of students in class
 * @returns {number} period.classes[].teacher_count - Count of teachers in class
 * @returns {number} period.class_count - Total classes in period
 * @returns {Object} 500 - Server error
 *
 * @note Only includes active instructional periods (type: 'class')
 * @note Filters by active sessions automatically
 */
router.get('/roster-by-period', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { getActiveSessionIds } = require('../utils/sessionUtils');

        // Get active sessions for filtering
        const activeSessionIds = await getActiveSessionIds(schoolMongoId);
        logger.debug(`Active sessions: ${activeSessionIds.length}`);

        // Fetch all periods for this school
        const periods = await Period.find({
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            is_active: true,
            type: 'class' // Only show instructional periods
        })
            .populate('session_ids', 'name start_date end_date')
            .sort({ sort_order: 1, start_time: 1 })
            .lean();

        // For each period, fetch classes and their enrollments
        const periodsWithClasses = await Promise.all(periods.map(async (period) => {
            // Find all classes for this period
            const query = {
                school_id: schoolMongoId,
                period_ids: period._id,
                state: 'active'
            };

            // Only filter by session if we have active sessions
            if (activeSessionIds.length > 0) {
                query.session_ids = { $in: activeSessionIds };
            }

            const classes = await ClassInstance.find(query)
                .populate('course_id', 'name code subject description')
                .populate('session_ids', 'name start_date end_date')
                .sort({ name: 1 })
                .lean();

            // For each class, fetch enrollments
            const classesWithEnrollments = await Promise.all(classes.map(async (classInstance) => {
                const enrollments = await Enrollment.find({
                    class_instance_id: classInstance._id,
                    state: 'active'
                })
                    .populate({
                        path: 'person_id',
                        select: 'first_name last_name email_address user_type grade_levels'
                    })
                    .lean();

                // Separate students and teachers
                const students = enrollments.filter(e => e.role === 'student');
                const teachers = enrollments.filter(e => e.role === 'teacher' || e.role === 'teaching_assistant');

                return {
                    ...classInstance,
                    students,
                    teachers,
                    student_count: students.length,
                    teacher_count: teachers.length
                };
            }));

            return {
                ...period,
                classes: classesWithEnrollments,
                class_count: classesWithEnrollments.length
            };
        }));

        res.status(200).json(periodsWithClasses);
    } catch (error) {
        logger.error('Error fetching roster by period', error);
        res.status(500).json({ message: 'Server error fetching roster.' });
    }
});

/**
 * Get single class instance by ID
 *
 * @route GET /api/class-instances/:id
 * @access Admin only
 *
 * @description Retrieves detailed information for a specific class instance,
 * including populated course, session, and period data.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.id - Class instance MongoDB ID
 *
 * @returns {Object} 200 - Class instance with populated relationships
 * @returns {Object} 404 - Class instance not found
 * @returns {Object} 500 - Server error
 */
router.get('/:id', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const classInstance = await ClassInstance.findOne({
            _id: req.params.id,
            school_id: schoolMongoId
        })
            .populate('course_id', 'name code subject description grade_levels')
            .populate('session_ids', 'name start_date end_date')
            .populate('period_ids', 'name start_time end_time type sort_order');

        if (!classInstance) {
            return res.status(404).json({ message: 'Class instance not found.' });
        }

        res.status(200).json(classInstance);
    } catch (error) {
        logger.error('Error fetching class instance', error);
        res.status(500).json({ message: 'Server error fetching class instance.' });
    }
});

/**
 * Get enrollment roster for class instance
 *
 * @route GET /api/class-instances/:id/roster
 * @access Admin only
 *
 * @description Retrieves complete enrollment roster for a class instance,
 * separated into students and teachers with populated person details.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.id - Class instance MongoDB ID
 *
 * @returns {Object} 200 - Roster data with students and teachers
 * @returns {string} class_instance_id - Class instance MongoDB ID
 * @returns {string} class_name - Class name
 * @returns {Array<Object>} students - Array of student enrollments with person details
 * @returns {Array<Object>} teachers - Array of teacher enrollments with person details
 * @returns {number} total_students - Count of enrolled students
 * @returns {number} total_teachers - Count of enrolled teachers
 * @returns {Object} 404 - Class instance not found
 * @returns {Object} 500 - Server error
 */
router.get('/:id/roster', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        // Verify the class belongs to this school
        const classInstance = await ClassInstance.findOne({
            _id: req.params.id,
            school_id: schoolMongoId
        });

        if (!classInstance) {
            return res.status(404).json({ message: 'Class instance not found.' });
        }

        // Get all enrollments for this class
        const enrollments = await Enrollment.find({
            class_instance_id: req.params.id,
            state: 'active'
        })
            .populate({
                path: 'person_id',
                select: 'first_name last_name email_address user_type grade_levels student_details account_status'
            })
            .sort({ 'person_id.last_name': 1, 'person_id.first_name': 1 });

        // Separate by role
        const students = enrollments.filter(e => e.role === 'student');
        const teachers = enrollments.filter(e => e.role === 'teacher' || e.role === 'teaching_assistant');

        res.status(200).json({
            class_instance_id: classInstance._id,
            class_name: classInstance.name,
            students,
            teachers,
            total_students: students.length,
            total_teachers: teachers.length
        });
    } catch (error) {
        logger.error('Error fetching class roster', error);
        res.status(500).json({ message: 'Server error fetching roster.' });
    }
});

/**
 * Create new class instance (manual creation)
 *
 * @route POST /api/class-instances
 * @access Admin only
 *
 * @description Creates a new class instance manually (not from EdLink sync).
 * Validates that referenced course, sessions, and periods exist and belong to school.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {Object} req.body - Request body
 * @param {string} req.body.name - Class name (required)
 * @param {string} [req.body.description] - Class description
 * @param {string} [req.body.course_id] - Reference to Course model
 * @param {Array<string>} [req.body.session_ids] - Array of Session IDs
 * @param {Array<string>} [req.body.period_ids] - Array of Period IDs
 * @param {string} [req.body.state=active] - Class state (active/inactive/archived)
 * @param {Array<string>} [req.body.grade_levels] - Grade levels for this class
 *
 * @returns {Object} 201 - Created class instance with populated relationships
 * @returns {Object} 400 - Missing required fields
 * @returns {Object} 404 - Referenced course, session, or period not found
 * @returns {Object} 500 - Server error
 */
router.post('/', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const {
            name,
            description,
            course_id,
            session_ids,
            period_ids,
            state,
            grade_levels
        } = req.body;

        if (!name) {
            return res.status(400).json({ message: 'Class name is required.' });
        }

        // Every linked course, term and bell period must be this school's own.
        const foreign = await findForeignReference(schoolMongoId, { course_id, session_ids, period_ids });
        if (foreign) {
            return res.status(foreign.status).json({ message: foreign.message });
        }

        const newClass = new ClassInstance({
            name,
            description,
            school_id: schoolMongoId,
            course_id: course_id || null,
            session_ids: session_ids || [],
            period_ids: period_ids || [],
            state: state || 'active',
            grade_levels: grade_levels || [],
            is_edlink_managed: false,
            is_manual_override: true
        });

        await newClass.save();

        // Populate before returning
        await newClass.populate('course_id', 'name code subject');
        await newClass.populate('session_ids', 'name start_date end_date');
        await newClass.populate('period_ids', 'name start_time end_time type');

        res.status(201).json(newClass);
    } catch (error) {
        logger.error('Error creating class instance', error);
        res.status(500).json({ message: 'Server error creating class instance.' });
    }
});

/**
 * Update class instance
 *
 * @route PATCH /api/class-instances/:id
 * @access Admin only
 *
 * @description Updates an existing class instance. Prevents modification of
 * EdLink-managed classes unless manually overridden. Marks class as manually
 * overridden if it was EdLink-managed.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.id - Class instance MongoDB ID
 * @param {Object} req.body - Fields to update
 * @param {string} [req.body.name] - Class name
 * @param {string} [req.body.description] - Class description
 * @param {string} [req.body.course_id] - Reference to Course model
 * @param {Array<string>} [req.body.session_ids] - Array of Session IDs
 * @param {Array<string>} [req.body.period_ids] - Array of Period IDs
 * @param {string} [req.body.state] - Class state
 * @param {Array<string>} [req.body.grade_levels] - Grade levels
 *
 * @returns {Object} 200 - Updated class instance with populated relationships
 * @returns {Object} 403 - Class is EdLink-managed and cannot be modified
 * @returns {Object} 404 - Class instance not found
 * @returns {Object} 500 - Server error
 *
 * @note Marking as manual override allows modification but may conflict with sync
 */
router.patch('/:id', validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const {
            name,
            description,
            course_id,
            session_ids,
            period_ids,
            state,
            grade_levels
        } = req.body;

        // Find the class instance
        const classInstance = await ClassInstance.findOne({
            _id: req.params.id,
            school_id: schoolMongoId
        });

        if (!classInstance) {
            return res.status(404).json({ message: 'Class instance not found.' });
        }

        // Check if EdLink-managed
        if (classInstance.is_edlink_managed && !classInstance.is_manual_override) {
            return res.status(403).json({
                message: 'Cannot modify EdLink-managed class instance. EdLink sync will overwrite changes.'
            });
        }

        // Every linked course, term and bell period must be this school's own;
        // the response populates them, so a foreign id read back another
        // school's names and times.
        const foreign = await findForeignReference(schoolMongoId, { course_id, session_ids, period_ids });
        if (foreign) {
            return res.status(foreign.status).json({ message: foreign.message });
        }

        // Update fields if provided
        if (name !== undefined) classInstance.name = name;
        if (description !== undefined) classInstance.description = description;
        if (course_id !== undefined) classInstance.course_id = course_id;
        if (session_ids !== undefined) classInstance.session_ids = session_ids;
        if (period_ids !== undefined) classInstance.period_ids = period_ids;
        if (state !== undefined) classInstance.state = state;
        if (grade_levels !== undefined) classInstance.grade_levels = grade_levels;

        // Mark as manually overridden if it was EdLink-managed
        if (classInstance.is_edlink_managed) {
            classInstance.is_manual_override = true;
        }

        await classInstance.save();

        // Populate before returning
        await classInstance.populate('course_id', 'name code subject');
        await classInstance.populate('session_ids', 'name start_date end_date');
        await classInstance.populate('period_ids', 'name start_time end_time type');

        res.status(200).json(classInstance);
    } catch (error) {
        logger.error('Error updating class instance', error);
        res.status(500).json({ message: 'Server error updating class instance.' });
    }
});

/**
 * Delete class instance
 *
 * @route DELETE /api/class-instances/:id
 * @access Admin only
 *
 * @description Deletes a class instance and all associated enrollments. Uses
 * transaction to ensure atomicity. Prevents deletion of EdLink-managed classes
 * (they would be restored on next sync).
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.id - Class instance MongoDB ID
 *
 * @returns {void} 204 - Successfully deleted (no content)
 * @returns {Object} 403 - Class is EdLink-managed and cannot be deleted
 * @returns {Object} 404 - Class instance not found
 * @returns {Object} 500 - Server error
 *
 * @note Deletion also removes all enrollments for the class
 * @note Uses MongoDB transaction for data consistency
 */
router.delete('/:id', validateObjectId('id'), async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const classInstance = await ClassInstance.findOne({
            _id: req.params.id,
            school_id: schoolMongoId
        });

        if (!classInstance) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ message: 'Class instance not found.' });
        }

        // Check if EdLink-managed
        if (classInstance.is_edlink_managed && !classInstance.is_manual_override) {
            await session.abortTransaction();
            session.endSession();
            return res.status(403).json({
                message: 'Cannot delete EdLink-managed class instance. It will be restored on next sync.'
            });
        }

        // Delete all enrollments for this class
        await Enrollment.deleteMany({ class_instance_id: req.params.id }, { session });

        // Delete the class instance
        await ClassInstance.findByIdAndDelete(req.params.id, { session });

        await session.commitTransaction();
        session.endSession();

        res.status(204).send();
    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        logger.error('Error deleting class instance', error);
        res.status(500).json({ message: 'Server error deleting class instance.' });
    }
});

/**
 * Bulk assign classes to periods
 *
 * @route POST /api/class-instances/bulk-assign
 * @access Admin only
 *
 * @description Assigns multiple class instances to specified periods in a single
 * operation. Validates all classes belong to school and all periods exist.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {Object} req.body - Request body
 * @param {Array<string>} req.body.class_ids - Array of ClassInstance IDs to update
 * @param {Array<string>} req.body.period_ids - Array of Period IDs to assign
 *
 * @returns {Object} 200 - Bulk update results
 * @returns {string} message - Summary message
 * @returns {number} modified_count - Number of classes actually modified
 * @returns {number} matched_count - Number of classes matched by query
 * @returns {Object} 400 - Invalid or missing array parameters
 * @returns {Object} 404 - One or more classes or periods not found
 * @returns {Object} 500 - Server error
 */
router.post('/bulk-assign', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { class_ids, period_ids } = req.body;

        if (!class_ids || !Array.isArray(class_ids) || class_ids.length === 0) {
            return res.status(400).json({
                message: 'class_ids array is required and must not be empty.'
            });
        }

        if (!period_ids || !Array.isArray(period_ids)) {
            return res.status(400).json({
                message: 'period_ids array is required.'
            });
        }

        // Validate all classes belong to this school
        const classes = await ClassInstance.find({
            _id: { $in: class_ids },
            school_id: schoolMongoId
        });

        if (classes.length !== class_ids.length) {
            return res.status(404).json({
                message: 'One or more class instances not found or do not belong to your school.'
            });
        }

        // Every period must be this school's own (it used to check only that
        // the ids existed, in any school).
        const foreign = await findForeignReference(schoolMongoId, { period_ids });
        if (foreign) {
            return res.status(foreign.status).json({ message: foreign.message });
        }

        // Perform bulk update
        const result = await ClassInstance.updateMany(
            {
                _id: { $in: class_ids },
                school_id: schoolMongoId
            },
            {
                $set: { period_ids: period_ids },
                $setOnInsert: { is_manual_override: true }
            }
        );

        res.status(200).json({
            message: `Updated ${result.modifiedCount} class instances`,
            modified_count: result.modifiedCount,
            matched_count: result.matchedCount
        });
    } catch (error) {
        logger.error('Error bulk assigning classes', error);
        res.status(500).json({ message: 'Server error bulk assigning classes.' });
    }
});

/**
 * Get classes by session
 *
 * @route GET /api/class-instances/by-session/:sessionId
 * @access Admin only
 *
 * @description Retrieves all active class instances for a specific session,
 * with populated course and period information.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.sessionId - Session MongoDB ID
 *
 * @returns {Array<Object>} 200 - Array of class instances in the session
 * @returns {Object} 500 - Server error
 */
router.get('/by-session/:sessionId', validateObjectId('sessionId'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const classes = await ClassInstance.find({
            school_id: schoolMongoId,
            session_ids: req.params.sessionId,
            state: 'active'
        })
            .populate('course_id', 'name code subject')
            .populate('period_ids', 'name start_time end_time type')
            .sort({ name: 1 });

        res.status(200).json(classes);
    } catch (error) {
        logger.error('Error fetching classes by session', error);
        res.status(500).json({ message: 'Server error fetching classes.' });
    }
});

/**
 * Get classes by period
 *
 * @route GET /api/class-instances/by-period/:periodId
 * @access Admin only
 *
 * @description Retrieves all active class instances for a specific period.
 * Automatically filters by active sessions unless a specific session is provided
 * via query parameter.
 *
 * @param {Object} req.user - Authenticated user from authMiddleware
 * @param {string} req.user.schoolMongoId - Admin's school MongoDB ID
 * @param {string} req.params.periodId - Period MongoDB ID
 * @param {string} [req.query.sessionId] - Optional session filter
 *
 * @returns {Array<Object>} 200 - Array of class instances in the period
 * @returns {Object} 500 - Server error
 *
 * @note Filters by active sessions if no sessionId query parameter provided
 */
router.get('/by-period/:periodId', validateObjectId('periodId'), async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { sessionId } = req.query; // Optional session filter from query params
        const { getActiveSessionIds } = require('../utils/sessionUtils');

        const query = {
            school_id: schoolMongoId,
            period_ids: req.params.periodId,
            state: 'active'
        };

        // If specific session requested, filter by it
        if (sessionId) {
            query.session_ids = sessionId;
            logger.debug(`Filtering by session: ${sessionId}`);
        } else {
            // Otherwise, use active sessions for filtering
            const activeSessionIds = await getActiveSessionIds(schoolMongoId);
            logger.debug(`Active sessions: ${activeSessionIds.length}`);

            // Only filter by session if we have active sessions
            if (activeSessionIds.length > 0) {
                query.session_ids = { $in: activeSessionIds };
            }
        }

        const classes = await ClassInstance.find(query)
            .populate('course_id', 'name code subject')
            .populate('session_ids', 'name start_date end_date')
            .populate('school_id', 'school_name')
            .sort({ name: 1 });

        logger.debug(`Found ${classes.length} classes for period ${req.params.periodId}`);

        res.status(200).json(classes);
    } catch (error) {
        logger.error('Error fetching classes by period', error);
        res.status(500).json({ message: 'Server error fetching classes.' });
    }
});

module.exports = router;

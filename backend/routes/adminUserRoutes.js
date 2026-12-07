/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminUserRoutes.js
 * @description Admin user management endpoints - CRUD operations for users
 * @route /api/admin/users
 */

const express = require('express');
const router = express.Router();

/**
 * Filter for the users an admin may CHANGE: those whose home school is the
 * admin's.
 *
 * EdLink's district sync gives a person who works at several schools a
 * `school_ids` list naming all of them, while their tokens are scoped to their
 * home `school_id`. Reads match `school_ids` too, so a shared person shows up in
 * every roster they belong to. Writes must not: matching writes on `school_ids`
 * let an admin of school A promote a teacher whose home is school B to admin,
 * redirect their email, send the reset link, and sign in as an admin of B.
 *
 * @function homedAtSchool
 * @param {string|ObjectId} schoolMongoId - The admin's school, from the token
 * @returns {Object} Mongo filter fragment
 */
const homedAtSchool = (schoolMongoId) => ({
    $or: [
        { school_id: schoolMongoId },
        { primary_school_id: schoolMongoId }
    ]
});

/** Account types an admin manages through the staff routes. */
const STAFF_TYPES = ['admin', 'teacher'];
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const emailService = require('../services/emailService');
const User = require('../models/User');
const School = require('../models/School');
const Enrollment = require('../models/Enrollment');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const mongoose = require('mongoose');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const Device = require('../models/Device');
const { revokeAllTokensForUser, revokeSessionsForUsers } = require('../utils/tokenService');
const { generateUniqueCode, regenerateStudentCode } = require('../utils/onboardingCodeService');
const validateObjectId = require('../middleware/validateObjectId');
const { compareByName } = require('../utils/fieldEncryption');
const logger = require('../utils/logger')('AdminUser');

/**
 * Get all users for admin's school with pagination support
 *
 * @route GET /api/admin/users
 * @access Admin only
 *
 * @description Fetches users (teachers, admins, students) associated with the
 * admin's school. Supports legacy and new multi-school architecture.
 * Supports pagination and filtering by user type.
 *
 * @query {number} page - Page number (1-indexed, default: 1)
 * @query {number} limit - Items per page (default: 100, max: 1000)
 * @query {string} userType - Filter by user type ('student', 'teacher', 'admin')
 * @returns {Object} Paginated response with users array and metadata
 * @returns {200} Success - Paginated users sorted by last name, first name
 * @returns {400} Admin not associated with a school
 * @returns {500} Server error
 */
router.get('/', authMiddleware, isAdmin, async (req, res) => {
    try {
        const schoolMongoId = req.user.schoolMongoId;
        const { page = 1, limit = 100, userType } = req.query;

        // Validate and sanitize pagination params
        const pageNum = Math.max(1, parseInt(page) || 1);
        const limitNum = Math.min(10000, Math.max(1, parseInt(limit) || 100));
        const skip = (pageNum - 1) * limitNum;

        logger.debug(`Received schoolMongoId from JWT: ${schoolMongoId}`);

        if (!schoolMongoId) {
            return res.status(400).json({ message: 'Admin user is not associated with a school.' });
        }

        // Build query with optional user type filter
        const baseQuery = {
            $or: [
                { school_id: schoolMongoId }, // Legacy field
                { primary_school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        };

        if (userType && ['student', 'teacher', 'admin'].includes(userType)) {
            baseQuery.user_type = userType;
        }

        // Names are stored encrypted, so the database cannot order by them: load
        // the school's matching users, sort by name here, then cut the page.
        const allUsers = await User.find(baseQuery)
            .select('user_id first_name middle_name last_name email_address user_type account_status student_details grade_levels is_edlink_managed edlink_identifiers edlink_person_id')
            .lean();
        allUsers.sort(compareByName);
        const totalCount = allUsers.length;
        const users = allUsers.slice(skip, skip + limitNum);

        logger.debug(`Found ${users.length} users (page ${pageNum}/${Math.ceil(totalCount / limitNum)}) for this school`);

        res.status(200).json({
            data: users,
            pagination: {
                page: pageNum,
                limit: limitNum,
                total: totalCount,
                totalPages: Math.ceil(totalCount / limitNum)
            }
        });

    } catch (error) {
        logger.error('Error fetching users', error);
        res.status(500).json({ message: 'Server error fetching users.' });
    }
});

/**
 * Search for students in admin's school
 *
 * @route GET /api/admin/users/search-students
 * @access Admin only
 *
 * @description Searches for students by first name, last name, or school student ID.
 * Returns up to 20 results sorted alphabetically.
 *
 * @query {string} search - Search query (min 2 characters)
 * @returns {Array} Array of matching students with flattened fields
 * @returns {200} Success - Array of student results
 * @returns {400} Search query too short
 * @returns {500} Server error
 */
router.get('/search-students', authMiddleware, isAdmin, async (req, res) => {
    try {
        const { search } = req.query;
        const schoolMongoId = req.user.schoolMongoId;

        if (!search || search.trim().length < 2) {
            return res.status(400).json({ message: 'Search query must be at least 2 characters long.' });
        }

        const needle = search.trim().toLowerCase();
        const contains = value => typeof value === 'string' && value.toLowerCase().includes(needle);

        // Names are stored encrypted, so the database cannot search them: load
        // the school's students and match on the decrypted names here.
        const schoolStudents = await User.find({
            $or: [
                { school_id: schoolMongoId },
                { primary_school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            user_type: 'student'
        })
            .select('_id user_id first_name last_name student_details grade_levels')
            .lean();

        const students = schoolStudents
            .filter(student => contains(student.first_name)
                || contains(student.last_name)
                || contains(student.student_details?.student_id_school))
            .sort(compareByName)
            .slice(0, 20);

        const flattenedResults = students.map(student => ({
            id: student._id,
            userId: student.user_id,
            firstName: student.first_name,
            lastName: student.last_name,
            studentIdSchool: student.student_details?.student_id_school || null,
            gradeLevel: student.student_details?.grade_level || null,
            gradeLevels: student.grade_levels || []
        }));

        res.status(200).json(flattenedResults);
    } catch (error) {
        logger.error('Error searching students', error);
        res.status(500).json({ message: 'Server error searching students.' });
    }
});

/**
 * Delete all students from admin's school
 *
 * @route DELETE /api/admin/users/all-students
 * @access Admin only
 *
 * @description Deletes ALL students from the admin's school along with their enrollments.
 * Uses a transaction to ensure data consistency. This is a destructive operation.
 *
 * @returns {Object} Success message with deletion count
 * @returns {200} Success - Students and enrollments deleted
 * @returns {400} Admin not associated with a school
 * @returns {500} Server error or transaction rollback
 */
router.delete('/all-students', authMiddleware, isAdmin, async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const schoolMongoId = req.user.schoolMongoId;

        if (!schoolMongoId) {
            return res.status(400).json({ message: 'Admin user is not associated with a school.' });
        }

        // Find all students for this school
        const students = await User.find({
            ...homedAtSchool(schoolMongoId),
            user_type: 'student'
        }, '_id', { session });

        const studentIds = students.map(s => s._id);

        // Delete all enrollments for these students
        await Enrollment.deleteMany(
            { person_id: { $in: studentIds } },
            { session }
        );

        // Delete all students
        const studentDeletionResult = await User.deleteMany({
            _id: { $in: studentIds }
        }, { session });

        await session.commitTransaction();
        session.endSession();

        const responseMessage = `Successfully deleted ${studentDeletionResult.deletedCount} student(s) from your school and their enrollments.`;
        logger.info(responseMessage);
        res.status(200).json({ message: responseMessage, deletedCount: studentDeletionResult.deletedCount });

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        logger.error('Error deleting all students', error);
        res.status(500).json({ message: 'Server error while deleting students.' });
    }
});

/**
 * Create a new user (teacher or admin)
 *
 * @route POST /api/admin/users
 * @access Admin only
 *
 * @description Creates a new teacher or admin user in the admin's school. Generates a
 * password reset token and sends a setup email invitation.
 *
 * @body {string} firstName - User's first name
 * @body {string} lastName - User's last name
 * @body {string} email - User's email address
 * @body {string} userType - 'admin' or 'teacher'
 * @body {string} account_status - Account status (e.g., 'pending_verification')
 * @returns {Object} Created user object (without password)
 * @returns {201} Success - User created and invitation sent
 * @returns {400} Missing required fields or invalid user type
 * @returns {409} User with email already exists
 * @returns {500} Server error
 */
router.post('/', authMiddleware, isAdmin, async (req, res) => {
    try {
        const { firstName, lastName, email, userType, account_status } = req.body;
        const schoolMongoId = req.user.schoolMongoId;

        if (!firstName || !lastName || !email || !userType || !account_status) {
            return res.status(400).json({ message: 'Missing required fields.' });
        }
        if (!['admin', 'teacher'].includes(userType)) {
            return res.status(400).json({ message: 'User role must be "admin" or "teacher".' });
        }

        const existingUser = await User.findOne({ email_address: email.toLowerCase() });
        if (existingUser) {
            return res.status(409).json({ message: 'A user with this email already exists.' });
        }

        const resetToken = crypto.randomBytes(32).toString('hex');
        const passwordResetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
        const passwordResetExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

        const newUser = new User({
            first_name: firstName,
            last_name: lastName,
            email_address: email.toLowerCase(),
            user_type: userType,
            auth_method: 'invite',
            school_id: schoolMongoId, // Legacy field
            primary_school_id: schoolMongoId,
            school_ids: [schoolMongoId],
            account_status: 'pending_verification',
            password_reset_token: passwordResetToken,
            password_reset_expires: passwordResetExpires,
            is_edlink_managed: false,
            is_manual_override: true
        });

        await newUser.save();
        await emailService.sendPasswordSetupEmail(newUser.email_address, resetToken, userType);

        res.status(201).json({
            _id: newUser._id,
            first_name: newUser.first_name,
            last_name: newUser.last_name,
            email_address: newUser.email_address,
            user_type: newUser.user_type,
            account_status: newUser.account_status
        });

    } catch (error) {
        logger.error('Error creating user', error);
        res.status(500).json({ message: 'Server error creating user.' });
    }
});

/**
 * Send password reset link to user
 *
 * @route POST /api/admin/users/:id/send-reset
 * @access Admin only
 *
 * @description Generates a password reset token for a user and sends a reset email.
 * Cannot be used for student accounts.
 *
 * @param {string} id - User's MongoDB _id
 * @returns {Object} Success message with email address
 * @returns {200} Success - Reset link sent
 * @returns {400} Cannot send to student accounts
 * @returns {404} User not found in admin's school
 * @returns {500} Server error
 */
router.post('/:id/send-reset', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    try {
        const schoolMongoId = req.user.schoolMongoId;

        const user = await User.findOne({
            _id: req.params.id,
            ...homedAtSchool(schoolMongoId)
        });

        if (!user) {
            return res.status(404).json({ message: 'User not found in your school.' });
        }
        if (user.user_type === 'student') {
            return res.status(400).json({ message: 'Cannot send password resets to student accounts.' });
        }

        const resetToken = crypto.randomBytes(32).toString('hex');
        user.password_reset_token = crypto.createHash('sha256').update(resetToken).digest('hex');
        user.password_reset_expires = new Date(Date.now() + 24 * 60 * 60 * 1000);

        await user.save();
        await emailService.sendPasswordResetEmail(user.email_address, resetToken);

        res.status(200).json({ message: `Password reset link sent to ${user.email_address}.` });
    } catch (error) {
        logger.error('Error sending password reset', error);
        res.status(500).json({ message: 'Server error sending password reset.' });
    }
});

/**
 * Create a new student
 *
 * @route POST /api/admin/users/student
 * @access Admin only
 *
 * @description Creates a new student with a unique onboarding code. Students authenticate
 * using their school student ID and this code.
 *
 * @body {string} firstName - Student's first name
 * @body {string} lastName - Student's last name
 * @body {string} studentIdSchool - School's student ID for this student
 * @body {string} gradeLevel - Student's grade level (e.g., '9', '10', 'K')
 * @returns {Object} Created student object with onboarding code
 * @returns {201} Success - Student created
 * @returns {400} Missing required fields
 * @returns {409} Student with ID already exists in school
 * @returns {500} Server error
 */
router.post('/student', authMiddleware, isAdmin, async (req, res) => {
    try {
        const { firstName, lastName, studentIdSchool, gradeLevel } = req.body;
        const schoolMongoId = req.user.schoolMongoId;

        if (!firstName || !lastName || !studentIdSchool || !gradeLevel) {
            return res.status(400).json({ message: 'Missing required student fields.' });
        }

        const existingStudent = await User.findOne({
            'student_details.student_id_school': studentIdSchool,
            $or: [
                { school_id: schoolMongoId },
                { primary_school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ]
        });

        if (existingStudent) {
            return res.status(409).json({ message: 'A student with this ID already exists in this school.' });
        }

        const onboardingCode = await generateUniqueCode();

        const newStudent = new User({
            first_name: firstName,
            last_name: lastName,
            school_id: schoolMongoId, // Legacy field
            primary_school_id: schoolMongoId,
            school_ids: [schoolMongoId],
            user_type: 'student',
            auth_method: 'student_identifier',
            account_status: 'pending_verification',
            grade_levels: [gradeLevel], // New field (array)
            student_details: {
                student_id_school: studentIdSchool,
                grade_level: gradeLevel, // Legacy field
                onboarding_code: onboardingCode,
                onboarding_code_used: false,
            },
            is_edlink_managed: false,
            is_manual_override: true
        });

        await newStudent.save();
        res.status(201).json({
            _id: newStudent._id,
            first_name: newStudent.first_name,
            last_name: newStudent.last_name,
            user_type: newStudent.user_type,
            account_status: newStudent.account_status,
            student_details: {
                student_id_school: newStudent.student_details.student_id_school,
                grade_level: newStudent.student_details.grade_level,
                onboarding_code: newStudent.student_details.onboarding_code
            }
        });

    } catch (error) {
        logger.error('Error creating student', error);
        res.status(500).json({ message: 'Server error creating student.' });
    }
});

/**
 * Update an existing user (teacher or admin)
 *
 * @route PUT /api/admin/users/:id
 * @access Admin only
 *
 * @description Updates details for a teacher or admin user. Email uniqueness is enforced.
 *
 * @param {string} id - User's MongoDB _id
 * @body {string} firstName - User's first name
 * @body {string} lastName - User's last name
 * @body {string} email - User's email address
 * @body {string} userType - 'admin' or 'teacher'
 * @body {string} account_status - Account status
 * @returns {Object} Updated user object (without password)
 * @returns {200} Success - User updated
 * @returns {400} Missing required fields
 * @returns {404} User not found or no permission
 * @returns {409} Another user with email exists
 * @returns {500} Server error
 */
router.put('/:id', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    try {
        const { id } = req.params;
        const { firstName, lastName, email, userType, account_status } = req.body;
        const schoolMongoId = req.user.schoolMongoId;

        if (!firstName || !lastName || !email || !userType || !account_status) {
            return res.status(400).json({ message: 'Missing required fields.' });
        }

        if (!['admin', 'teacher'].includes(userType)) {
            return res.status(400).json({ message: 'User role must be "admin" or "teacher".' });
        }

        const existingUserWithEmail = await User.findOne({ email_address: email.toLowerCase(), _id: { $ne: id } });
        if (existingUserWithEmail) {
            return res.status(409).json({ message: 'Another user with this email already exists.' });
        }

        const updatedUser = await User.findOneAndUpdate(
            {
                _id: id,
                // Staff only: this route must not turn a student into an admin,
                // and must never reach a super admin.
                user_type: { $in: STAFF_TYPES },
                ...homedAtSchool(schoolMongoId)
            },
            {
                $set: {
                    first_name: firstName,
                    last_name: lastName,
                    email_address: email.toLowerCase(),
                    user_type: userType,
                    account_status: account_status
                }
            },
            { new: true }
        ).select('first_name last_name email_address user_type account_status');

        if (!updatedUser) {
            return res.status(404).json({ message: 'User not found or you do not have permission to edit this user.' });
        }

        res.status(200).json(updatedUser);

    } catch (error) {
        logger.error('Error updating user', error);
        res.status(500).json({ message: 'Server error updating user.' });
    }
});

/**
 * Update an existing student
 *
 * @route PUT /api/admin/users/student/:id
 * @access Admin only
 *
 * @description Updates student details including name, grade level, and account status.
 * Updates both legacy and new grade_levels fields.
 *
 * @param {string} id - Student's MongoDB _id
 * @body {string} firstName - Student's first name
 * @body {string} lastName - Student's last name
 * @body {string} gradeLevel - Student's grade level
 * @body {string} account_status - Account status
 * @returns {Object} Updated student object
 * @returns {200} Success - Student updated
 * @returns {400} Missing required fields
 * @returns {404} Student not found or no permission
 * @returns {500} Server error
 */
router.put('/student/:id', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    try {
        const { id } = req.params;
        const { firstName, lastName, gradeLevel, account_status } = req.body;
        const schoolMongoId = req.user.schoolMongoId;

        if (!firstName || !lastName || !gradeLevel || !account_status) {
            return res.status(400).json({ message: 'Missing required student fields.' });
        }

        const updatedStudent = await User.findOneAndUpdate(
            {
                _id: id,
                user_type: 'student',
                ...homedAtSchool(schoolMongoId)
            },
            {
                $set: {
                    first_name: firstName,
                    last_name: lastName,
                    'student_details.grade_level': gradeLevel,
                    grade_levels: [gradeLevel], // Update new field
                    account_status: account_status
                }
            },
            { new: true }
        ).select('first_name last_name user_type account_status student_details.grade_level');

        if (!updatedStudent) {
            return res.status(404).json({ message: 'Student not found or you do not have permission to edit this user.' });
        }

        // Suspending or deactivating an account has to end the session, not just
        // change a field. Student access tokens are long-lived, so without this the
        // student keeps full API access until the token expires (up to 30 days).
        if (account_status === 'suspended' || account_status === 'deactivated') {
            await revokeAllTokensForUser(id, `admin_set_status_${account_status}`);
            logger.info('Revoked student sessions after status change', {
                studentId: id,
                status: account_status,
                byAdmin: req.user.mongoId
            });
        }

        res.status(200).json(updatedStudent);

    } catch (error) {
        logger.error('Error updating student', error);
        res.status(500).json({ message: 'Server error updating student.' });
    }
});

/**
 * Delete a user
 *
 * @route DELETE /api/admin/users/:id
 * @access Admin only
 *
 * @description Deletes a user and all associated enrollments. Uses a transaction
 * to ensure data consistency.
 *
 * @param {string} id - User's MongoDB _id
 * @returns {204} Success - User and enrollments deleted
 * @returns {404} User not found or no permission
 * @returns {500} Server error or transaction rollback
 */
router.delete('/:id', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { id } = req.params;
        const schoolMongoId = req.user.schoolMongoId;

        const result = await User.findOneAndDelete({
            _id: id,
            user_type: { $in: [...STAFF_TYPES, 'student'] },
            ...homedAtSchool(schoolMongoId)
        }, { session });

        if (!result) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ message: 'User not found or you do not have permission to delete this user.' });
        }

        // Delete all enrollments for this user
        await Enrollment.deleteMany({ person_id: id }, { session });

        await session.commitTransaction();
        session.endSession();

        res.status(204).send();

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        logger.error('Error deleting user', error);
        res.status(500).json({ message: 'Server error deleting user.' });
    }
});

/**
 * Regenerate onboarding code for student
 *
 * @route POST /api/admin/users/student/:id/regenerate-code
 * @access Admin only
 *
 * @description Generates a new onboarding code for a student and invalidates the old one.
 * Used when a student needs to re-register their device or lost their code.
 *
 * @param {string} id - Student's MongoDB _id
 * @returns {Object} Success message with new onboarding code and updated student
 * @returns {200} Success - New code generated
 * @returns {404} Student not found in admin's school
 * @returns {500} Server error
 */
router.post('/student/:id/regenerate-code', authMiddleware, isAdmin, validateObjectId('id'), async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { id } = req.params;
        const schoolMongoId = req.user.schoolMongoId;

        const student = await User.findOne({
            _id: id,
            user_type: 'student',
            ...homedAtSchool(schoolMongoId)
        }).session(session);

        if (!student) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ message: 'Student not found in your school.' });
        }

        // Revoke all existing device enrollments
        const revokedEnrollments = await DeviceEnrollment.find({ user_id: student._id }).session(session);
        await DeviceEnrollment.updateMany(
            { user_id: student._id },
            { enrollment_status: 'revoked' },
            { session }
        );

        // Log the old phone out: delete refresh tokens and invalidate access
        // tokens already issued.
        await revokeSessionsForUsers([student._id], 'admin regenerated code', session);

        // Mark devices as unenrolled
        const deviceIds = revokedEnrollments.map(e => e.device_id);
        if (deviceIds.length > 0) {
            await Device.updateMany(
                { _id: { $in: deviceIds } },
                {
                    $set: { management_status: 'unenrolled' },
                    $unset: { active_enrollment_id: '' }
                },
                { session }
            );
        }

        // Regenerate onboarding code
        const newOnboardingCode = await regenerateStudentCode(
            student,
            req.user.mongoId,
            'Admin-initiated code regeneration',
            session
        );

        await session.commitTransaction();
        session.endSession();

        res.status(200).json({
            message: `New onboarding code generated for ${student.first_name} ${student.last_name}.`,
            student: student,
            newOnboardingCode: newOnboardingCode
        });

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        logger.error('Error regenerating onboarding code', error);
        res.status(500).json({ message: 'Server error while regenerating code.' });
    }
});

/**
 * Get unique grade levels for school
 *
 * @route GET /api/admin/users/unique-grade-levels
 * @access Admin only
 *
 * @description Fetches a unique, sorted list of all grade levels present in the
 * admin's school. Used for filtering and dropdown options.
 *
 * @returns {Array} Array of grade level strings, sorted numerically/alphabetically
 * @returns {200} Success - Array of grade levels
 * @returns {500} Server error
 */
router.get('/unique-grade-levels', authMiddleware, isAdmin, async (req, res) => {
    try {
        const schoolMongoId = req.user.schoolMongoId;

        // Get students from this school
        const students = await User.find({
            $or: [
                { school_id: schoolMongoId },
                { primary_school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            user_type: 'student'
        }).select('grade_levels student_details.grade_level');

        // Collect all unique grade levels from both new and legacy fields
        const gradesSet = new Set();
        students.forEach(student => {
            // Add from new field (array)
            if (student.grade_levels && student.grade_levels.length > 0) {
                student.grade_levels.forEach(grade => {
                    if (grade) gradesSet.add(grade);
                });
            }
            // Add from legacy field
            if (student.student_details?.grade_level) {
                gradesSet.add(student.student_details.grade_level);
            }
        });

        const grades = Array.from(gradesSet);

        // Sort the grades numerically/lexicographically
        const sortedGrades = grades.sort((a, b) => {
            const numA = parseInt(a, 10);
            const numB = parseInt(b, 10);
            if (!isNaN(numA) && !isNaN(numB)) {
                return numA - numB;
            }
            return a.localeCompare(b);
        });

        res.status(200).json(sortedGrades);

    } catch (error) {
        logger.error('Error fetching unique grade levels', error);
        res.status(500).json({ message: 'Server error fetching grade levels.' });
    }
});

module.exports = router;

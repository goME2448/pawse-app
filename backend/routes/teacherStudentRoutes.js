/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file teacherStudentRoutes.js
 * @description Teacher student management endpoints - onboarding code regeneration and roster printing
 * @route /api/teacher/students
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isTeacher } = require('../middleware/roleMiddleware');
const User = require('../models/User');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const Device = require('../models/Device');
const Enrollment = require('../models/Enrollment');
const ClassInstance = require('../models/ClassInstance');
const mongoose = require('mongoose');
const { batchRegenerateStudentCodes } = require('../utils/onboardingCodeService');
const { revokeSessionsForUsers } = require('../utils/tokenService');
const logger = require('../utils/logger')('TeacherStudent');
const ComplianceNote = require('../models/ComplianceNote');
const { findForeignReference } = require('../utils/schoolReferences');

/**
 * POST /api/teacher/students/classes/:classId/regenerate-codes
 *
 * Bulk regenerate onboarding codes for selected students in a class
 * This is used when students lose their codes or need to re-enroll their devices
 *
 * Process:
 * 1. Verify teacher has access to the class
 * 2. Verify all students are enrolled in the class
 * 3. Revoke all existing device enrollments for selected students
 * 4. Delete all refresh tokens (force logout)
 * 5. Mark devices as unenrolled
 * 6. Generate new onboarding codes for each student
 *
 * @auth Teacher JWT required
 * @param {String} classId - ClassInstance MongoDB _id
 * @body {String[]} studentIds - Array of student MongoDB _ids to regenerate codes for
 * @returns {Object} { message, regeneratedCodes: [{ studentId, code, firstName, lastName }] }
 */
router.post('/classes/:classId/regenerate-codes', authMiddleware, isTeacher, async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { classId } = req.params;
        const { studentIds } = req.body;
        const teacherId = req.user.mongoId;

        // Validate input
        if (!studentIds || !Array.isArray(studentIds) || studentIds.length === 0) {
            await session.abortTransaction();
            session.endSession();
            return res.status(400).json({ message: 'studentIds array is required and must not be empty.' });
        }

        // Verify teacher has access to this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        });

        if (!teacherEnrollment) {
            await session.abortTransaction();
            session.endSession();
            return res.status(403).json({ message: 'Forbidden: You are not the teacher for this class.' });
        }

        // Verify all students are actually enrolled in this class
        const studentEnrollments = await Enrollment.find({
            class_instance_id: classId,
            person_id: { $in: studentIds },
            role: 'student',
            state: 'active'
        }).lean();

        if (studentEnrollments.length !== studentIds.length) {
            await session.abortTransaction();
            session.endSession();
            return res.status(400).json({
                message: 'One or more students are not enrolled in this class.',
                requested: studentIds.length,
                found: studentEnrollments.length
            });
        }

        // Fetch student documents
        const students = await User.find({
            _id: { $in: studentIds },
            user_type: 'student'
        }).session(session);

        if (students.length !== studentIds.length) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ message: 'One or more students not found.' });
        }

        // Revoke all existing device enrollments for these students
        const revokedEnrollments = await DeviceEnrollment.find({ user_id: { $in: studentIds } }).session(session);
        await DeviceEnrollment.updateMany(
            { user_id: { $in: studentIds } },
            { enrollment_status: 'revoked' },
            { session }
        );

        // Log the old phones out: delete refresh tokens and invalidate
        // access tokens already issued.
        await revokeSessionsForUsers(studentIds, 'teacher regenerated codes', session);

        // Clear device references to revoked enrollments and mark as unenrolled
        const deviceIds = revokedEnrollments.map(e => e.device_id);
        await Device.updateMany(
            { _id: { $in: deviceIds } },
            {
                $set: { management_status: 'unenrolled' },
                $unset: { active_enrollment_id: '' }
            },
            { session }
        );

        // Batch regenerate onboarding codes
        const regeneratedCodes = await batchRegenerateStudentCodes(
            students,
            teacherId,
            'Bulk code regeneration via teacher portal',
            session
        );

        await session.commitTransaction();
        session.endSession();

        res.status(200).json({
            message: `Successfully regenerated ${regeneratedCodes.length} onboarding codes.`,
            regeneratedCodes: regeneratedCodes
        });

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        logger.error('Error bulk regenerating onboarding codes', error);
        res.status(500).json({ message: 'Server error regenerating codes.' });
    }
});

/**
 * GET /api/teacher/students/classes/:classId/roster/print
 *
 * Get print-optimized roster data with onboarding codes
 * Used by teacher portal to generate printable roster sheets for students
 *
 * Features:
 * - Alphabetically sorted by last name, first name
 * - Includes onboarding codes for student registration
 * - Shows pending status (students who haven't registered yet)
 * - Optional filter to show only pending students
 *
 * @auth Teacher JWT required
 * @param {String} classId - ClassInstance MongoDB _id
 * @query {String} onlyPending - 'true' to filter to only students who haven't registered (optional)
 * @returns {Object} Print-ready roster data with class info and student list
 *
 * Response structure:
 * {
 *   className: 'Algebra I',
 *   courseCode: 'MATH-101',
 *   schoolName: 'Lincoln High School',
 *   teacherName: 'Jane Smith',
 *   periods: [{ name: 'Period 1', startTime: '08:00', endTime: '08:50' }],
 *   generatedDate: '2026-01-07T10:30:00.000Z',
 *   students: [
 *     {
 *       _id: '507f...',
 *       firstName: 'John',
 *       lastName: 'Doe',
 *       studentIdSchool: '123456',
 *       gradeLevel: '9',
 *       onboardingCode: 'ABCD1234',
 *       isPending: true,
 *       accountStatus: 'pending_setup'
 *     }
 *   ],
 *   totalStudents: 24
 * }
 */
router.get('/classes/:classId/roster/print', authMiddleware, isTeacher, async (req, res) => {
    try {
        const { classId } = req.params;
        const teacherId = req.user.mongoId;
        const { onlyPending } = req.query;

        // Verify teacher has access to this class
        const teacherEnrollment = await Enrollment.findOne({
            class_instance_id: classId,
            person_id: teacherId,
            role: 'teacher',
            state: 'active'
        });

        if (!teacherEnrollment) {
            return res.status(403).json({ message: 'Forbidden: You are not the teacher for this class.' });
        }

        // Get class details with populated references
        const classInstance = await ClassInstance.findById(classId)
            .populate('course_id', 'name code subject')
            .populate('period_ids', 'name start_time end_time')
            .populate('school_id', 'school_name')
            .lean();

        if (!classInstance) {
            return res.status(404).json({ message: 'Class not found.' });
        }

        // Get all student enrollments for this class
        const studentEnrollments = await Enrollment.find({
            class_instance_id: classId,
            role: 'student',
            state: 'active'
        })
            .populate({
                path: 'person_id',
                select: 'first_name last_name student_details account_status grade_levels'
            })
            .lean();

        // Format student data for printing
        let students = studentEnrollments.map(enrollment => {
            const student = enrollment.person_id;

            // Determine if student is pending registration
            const isPending = student.account_status === 'pending_setup' ||
                            student.account_status === 'pending_verification' ||
                            !student.student_details?.onboarding_code_used;

            return {
                _id: student._id,
                firstName: student.first_name,
                lastName: student.last_name,
                studentIdSchool: student.student_details?.student_id_school,
                gradeLevel: student.grade_levels?.[0] || student.student_details?.grade_level,
                onboardingCode: student.student_details?.onboarding_code,
                isPending: isPending,
                accountStatus: student.account_status
            };
        }).sort((a, b) => {
            // Sort alphabetically by last name, then first name
            const lastNameCompare = (a.lastName || '').localeCompare(b.lastName || '');
            if (lastNameCompare !== 0) return lastNameCompare;
            return (a.firstName || '').localeCompare(b.firstName || '');
        });

        // Filter to only pending students if requested
        if (onlyPending === 'true') {
            students = students.filter(s => s.isPending);
        }

        // Format period information
        const periods = classInstance.period_ids?.map(period => ({
            name: period.name,
            startTime: period.start_time,
            endTime: period.end_time
        })) || [];

        // Get teacher name
        const teacher = await User.findById(teacherId).select('first_name last_name').lean();

        res.status(200).json({
            className: classInstance.course_id?.name || classInstance.name,
            courseCode: classInstance.course_id?.code,
            schoolName: classInstance.school_id?.school_name,
            teacherName: teacher ? `${teacher.first_name} ${teacher.last_name}` : 'Unknown',
            periods: periods,
            generatedDate: new Date().toISOString(),
            students: students,
            totalStudents: students.length
        });

    } catch (error) {
        logger.error('Error fetching print roster', error);
        res.status(500).json({ message: 'Server error fetching roster.' });
    }
});

/**
 * @route   POST /api/teacher/students/:studentId/compliance-note
 * @desc    Teacher submits a compliance note for a student
 * @access  Private (teacher only)
 * @note    An optional classInstanceId must be one of the teacher's own classes
 *          and an optional periodId one of the school's periods (404 otherwise).
 */
router.post('/:studentId/compliance-note', authMiddleware, isTeacher, async (req, res) => {
    try {
        const { studentId } = req.params;
        const { note, classInstanceId, periodId } = req.body;

        const trimmedNote = (note || '').trim();
        if (!trimmedNote) {
            return res.status(400).json({ message: 'Note text is required.' });
        }
        if (trimmedNote.length > 500) {
            return res.status(400).json({ message: 'Note exceeds 500 character limit.' });
        }

        // Verify teacher has this student in at least one class
        const teacherClasses = await Enrollment.find({
            person_id: req.user.mongoId,
            role: 'teacher',
            state: 'active',
        }).distinct('class_instance_id');

        if (teacherClasses.length === 0) {
            return res.status(403).json({ message: 'You are not authorized to flag this student.' });
        }

        const studentEnrollment = await Enrollment.findOne({
            person_id: studentId,
            role: 'student',
            state: 'active',
            class_instance_id: { $in: teacherClasses },
        });

        if (!studentEnrollment) {
            return res.status(403).json({ message: 'You are not authorized to flag this student.' });
        }

        // The note may name only one of this teacher's classes and one of the
        // school's periods: the notes list reads both back by name.
        const named = value => value !== undefined && value !== null && value !== '';
        if ((named(classInstanceId) && typeof classInstanceId !== 'string')
            || (named(periodId) && typeof periodId !== 'string')) {
            return res.status(400).json({ message: 'classInstanceId and periodId must be ids.' });
        }
        if (named(classInstanceId) && !teacherClasses.some(id => String(id) === classInstanceId)) {
            return res.status(404).json({ message: 'Class not found.' });
        }
        if (named(periodId)) {
            const foreign = await findForeignReference(req.user.schoolMongoId, { period_ids: [periodId] });
            if (foreign) {
                return res.status(foreign.status).json({ message: foreign.status === 404 ? 'Period not found.' : foreign.message });
            }
        }

        const complianceNote = await ComplianceNote.create({
            student_id: studentId,
            school_id: req.user.schoolMongoId,
            teacher_id: req.user.mongoId,
            class_instance_id: classInstanceId || null,
            period_id: periodId || null,
            note: trimmedNote,
        });

        res.status(201).json(complianceNote);
    } catch (error) {
        logger.error('Error creating compliance note', error);
        res.status(500).json({ message: 'Server error creating compliance note.' });
    }
});

/**
 * @route   GET /api/teacher/students/:studentId/compliance-notes
 * @desc    Get active (non-dismissed) compliance notes for a student
 * @access  Private (teacher only)
 */
router.get('/:studentId/compliance-notes', authMiddleware, isTeacher, async (req, res) => {
    try {
        const notes = await ComplianceNote.find({
            student_id: req.params.studentId,
            school_id: req.user.schoolMongoId,
            dismissed_at: null,
        })
            .populate('teacher_id', 'first_name last_name')
            .populate('class_instance_id', 'name')
            .populate('period_id', 'name')
            .sort({ created_at: -1 })
            .lean();

        const formatted = notes.map(n => ({
            _id: n._id,
            note: n.note,
            teacherName: n.teacher_id ? `${n.teacher_id.first_name} ${n.teacher_id.last_name}` : 'Unknown',
            className: n.class_instance_id?.name || null,
            periodName: n.period_id?.name || null,
            createdAt: n.created_at,
        }));

        res.status(200).json(formatted);
    } catch (error) {
        logger.error('Error fetching compliance notes', error);
        res.status(500).json({ message: 'Server error fetching compliance notes.' });
    }
});

module.exports = router;

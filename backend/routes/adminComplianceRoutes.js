/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminComplianceRoutes.js
 * @description Admin compliance monitoring endpoints - real-time device compliance status
 * @route /api/admin/compliance
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isTeacherOrAdmin } = require('../middleware/roleMiddleware');
const School = require('../models/School');
const User = require('../models/User');
const Enrollment = require('../models/Enrollment');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const ComplianceNote = require('../models/ComplianceNote');
const logger = require('../utils/logger')('AdminCompliance');
const { compareByName } = require('../utils/fieldEncryption');

/**
 * GET /api/admin/compliance/schools/:schoolId/status
 *
 * Get real-time compliance status for students with pagination support
 * Returns pre-calculated compliance status from DeviceEnrollment.current_compliance_status
 *
 * Optional filtering by classInstanceId to see compliance for a specific class
 *
 * @auth Teacher or Admin JWT required
 * @param {String} schoolId - School's application UUID (not MongoDB _id)
 * @query {String} classInstanceId - Optional MongoDB _id of ClassInstance to filter by
 * @query {Number} page - Page number (1-indexed, default: 1)
 * @query {Number} limit - Items per page (default: 100, max: 500)
 * @returns {Object} Paginated response with compliance status objects
 *
 * Response structure:
 * {
 *   data: [
 *     {
 *       userId: 'edlink-uuid',
 *       firstName: 'John',
 *       lastName: 'Doe',
 *       gradeLevel: '9',
 *       status: 'Compliant'|'Warning'|'Non-Compliant'|'Unknown',
 *       reason: 'Device responding normally.'|'Missed 1 heartbeat(s)'|etc.
 *     }
 *   ],
 *   pagination: {
 *     page: 1,
 *     limit: 100,
 *     total: 500,
 *     totalPages: 5
 *   }
 * }
 */
router.get('/schools/:schoolId/status', authMiddleware, isTeacherOrAdmin, async (req, res) => {
    try {
        const { schoolId } = req.params; // This is the application UUID
        const { classInstanceId } = req.query; // Optional: filter by specific class

        // Find school by application UUID
        const school = await School.findOne({ school_id: schoolId });
        if (!school) {
            return res.status(404).json({ message: 'School not found.' });
        }

        // Verify the requesting user belongs to this school
        if (school._id.toString() !== req.user.schoolMongoId?.toString()) {
            return res.status(403).json({ message: 'Access denied. You do not have permission to view this school\'s compliance data.' });
        }

        // Build student query, optionally filtered by class
        let studentQuery = { school_id: school._id, user_type: 'student' };

        if (classInstanceId) {
            // Get all students enrolled in this class
            const enrollments = await Enrollment.find({
                class_instance_id: classInstanceId,
                role: 'student',
                state: 'active'
            }).select('person_id').lean();

            if (enrollments.length > 0) {
                studentQuery._id = { $in: enrollments.map(e => e.person_id) };
            } else {
                // No students in class, return empty array
                return res.status(200).json([]);
            }
        }

        // Fetch all students for the school
        // Names are stored encrypted; order them here, not in the database.
        const students = (await User.find(studentQuery)
            .select('first_name last_name user_id student_details')
            .lean())
            .sort(compareByName);

        if (students.length === 0) {
            return res.status(200).json({ data: [] });
        }

        const studentIds = students.map(s => s._id);

        // Fetch compliance status from active device enrollments (single efficient query)
        const enrollments = await DeviceEnrollment.find({
            user_id: { $in: studentIds },
            enrollment_status: 'active'
        }).select('user_id current_compliance_status').lean();

        // Create map for O(1) lookups
        const enrollmentStatusMap = new Map(
            enrollments.map(e => [e.user_id.toString(), e.current_compliance_status])
        );

        // Map internal status to display labels
        const displayLabel = (status) => {
            const labels = {
                'Compliant': 'Active',
                'Unverified': 'Unresponsive',
            };
            return labels[status] || status;
        };

        // Fetch active compliance notes for students on this page
        const studentMongoIds = students.map(s => s._id);
        const activeNotes = await ComplianceNote.find({
            school_id: school._id,
            student_id: { $in: studentMongoIds },
            dismissed_at: null,
        })
            .populate('teacher_id', 'first_name last_name')
            .populate('class_instance_id', 'name')
            .populate('period_id', 'name')
            .lean();

        const notesMap = new Map();
        for (const n of activeNotes) {
            const key = n.student_id.toString();
            if (!notesMap.has(key)) notesMap.set(key, []);
            notesMap.get(key).push({
                _id: n._id,
                note: n.note,
                teacherName: n.teacher_id ? `${n.teacher_id.first_name} ${n.teacher_id.last_name}` : 'Unknown',
                className: n.class_instance_id?.name || null,
                periodName: n.period_id?.name || null,
                createdAt: n.created_at,
            });
        }

        // Build response payload with compliance status
        const responsePayload = students.map(student => {
            const statusInfo = enrollmentStatusMap.get(student._id.toString());

            return {
                userId: student.user_id,
                firstName: student.first_name,
                lastName: student.last_name,
                gradeLevel: student.student_details?.grade_level,
                status: displayLabel(statusInfo?.status || 'Unknown'),
                reason: statusInfo?.reason || 'No heartbeat data available for this device.',
                activeNotes: notesMap.get(student._id.toString()) || [],
            };
        });

        res.status(200).json({ data: responsePayload });

    } catch (error) {
        logger.error('Error fetching compliance status', error);
        res.status(500).json({ message: 'Server error fetching compliance status.' });
    }
});

/**
 * @route   PATCH /api/admin/compliance/notes/:noteId/dismiss
 * @desc    Admin dismisses a compliance note
 * @access  Private (admin only)
 */
router.patch('/notes/:noteId/dismiss', authMiddleware, isTeacherOrAdmin, async (req, res) => {
    try {
        const note = await ComplianceNote.findById(req.params.noteId);

        if (!note) {
            return res.status(404).json({ message: 'Note not found.' });
        }

        if (note.school_id.toString() !== req.user.schoolMongoId?.toString()) {
            return res.status(403).json({ message: 'Not authorized to dismiss this note.' });
        }

        note.dismissed_at = new Date();
        note.dismissed_by = req.user.mongoId;
        await note.save();

        res.status(200).json(note);
    } catch (error) {
        logger.error('Error dismissing compliance note', error);
        res.status(500).json({ message: 'Server error dismissing note.' });
    }
});

module.exports = router;

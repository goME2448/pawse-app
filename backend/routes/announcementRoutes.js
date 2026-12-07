/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file announcementRoutes.js
 * @description Routes for teacher and admin announcements to students.
 * @module routes/announcementRoutes
 */

const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { isTeacherOrAdmin } = require('../middleware/roleMiddleware');
const Announcement = require('../models/Announcement');
const Enrollment = require('../models/Enrollment');
const User = require('../models/User');
const ClassInstance = require('../models/ClassInstance');
const { sendVisibleNotification } = require('../services/pushNotificationService');
const logger = require('../utils/logger')('Announcements');

/**
 * POST /api/announcements — Create and send an announcement.
 *
 * Teachers can target their own classes (target_type = "class").
 * Admins can target school-wide or by grade.
 *
 * @route POST /api/announcements
 * @param {string} body - Announcement text (max 500 chars)
 * @param {string} target_type - "class" | "grade" | "school"
 * @param {string[]} [target_class_ids] - ClassInstance IDs (required when target_type = "class")
 * @param {string[]} [target_grades] - Grade levels (required when target_type = "grade")
 * @param {string} [expires_at] - ISO date string (defaults to 7 days from now)
 * @returns {Object} { message, announcement }
 */
router.post('/', authMiddleware, isTeacherOrAdmin, async (req, res) => {
    try {
        const { body, target_type, target_class_ids, target_grades, expires_at } = req.body;
        const senderId = req.user.mongoId;
        const senderType = req.user.userType;
        const schoolId = req.user.schoolMongoId;

        // Validate required fields
        if (!body || !body.trim()) {
            return res.status(400).json({ message: 'Announcement body is required.' });
        }
        if (!target_type) {
            return res.status(400).json({ message: 'target_type is required.' });
        }

        // Teachers can only target their own classes
        if (senderType === 'teacher') {
            if (target_type !== 'class') {
                return res.status(403).json({ message: 'Teachers can only send announcements to their own classes.' });
            }
            if (!target_class_ids || target_class_ids.length === 0) {
                return res.status(400).json({ message: 'target_class_ids required for class announcements.' });
            }

            // Verify teacher is enrolled in all target classes (scoped by school)
            const teacherEnrollments = await Enrollment.find({
                person_id: senderId,
                class_instance_id: { $in: target_class_ids },
                role: 'teacher',
                state: 'active'
            });

            if (teacherEnrollments.length !== target_class_ids.length) {
                return res.status(403).json({ message: 'You can only send announcements to your own classes.' });
            }
        }

        // Admins: validate target_type
        if (senderType === 'admin') {
            if (target_type === 'grade' && (!target_grades || target_grades.length === 0)) {
                return res.status(400).json({ message: 'target_grades required for grade announcements.' });
            }
        }

        // Every targeted class must belong to the sender's school. Only teachers
        // were checked (against their enrollments), so an admin could push a
        // lock-screen notification, titled with a name they choose, to another
        // school's students.
        if (target_type === 'class') {
            if (!Array.isArray(target_class_ids) || target_class_ids.length === 0
                || !target_class_ids.every(id => mongoose.isValidObjectId(id))) {
                return res.status(400).json({ message: 'target_class_ids must be a list of class IDs.' });
            }
            const uniqueClassIds = [...new Set(target_class_ids.map(String))];
            const classesInSchool = await ClassInstance.countDocuments({ _id: { $in: uniqueClassIds }, school_id: schoolId });
            if (classesInSchool !== uniqueClassIds.length) {
                return res.status(403).json({ message: 'You can only send announcements to classes in your school.' });
            }
        }

        // Get sender display name
        const sender = await User.findById(senderId, 'first_name last_name');
        const senderName = sender ? `${sender.first_name} ${sender.last_name}` : 'Unknown';

        // Create the announcement
        const announcement = await Announcement.create({
            school_id: schoolId,
            sender_id: senderId,
            sender_type: senderType,
            sender_name: senderName,
            body: body.trim(),
            target_type,
            target_class_ids: target_type === 'class' ? target_class_ids : [],
            target_grades: target_type === 'grade' ? target_grades : [],
            expires_at: expires_at || undefined,
        });

        // Resolve target student IDs for push notification
        let studentIds = [];
        try {
            if (target_type === 'class') {
                const enrollments = await Enrollment.find({
                    class_instance_id: { $in: target_class_ids },
                    role: 'student',
                    state: 'active'
                });
                studentIds = [...new Set(enrollments.map(e => e.person_id))];
            } else if (target_type === 'grade') {
                const students = await User.find({
                    school_id: schoolId,
                    user_type: 'student',
                    account_status: 'active',
                    'student_details.grade_level': { $in: target_grades }
                }, '_id');
                studentIds = students.map(s => s._id);
            } else {
                const students = await User.find({
                    school_id: schoolId,
                    user_type: 'student',
                    account_status: 'active'
                }, '_id');
                studentIds = students.map(s => s._id);
            }

            // Build push notification text
            let pushTitle;
            if (senderType === 'teacher' && target_type === 'class') {
                const classes = await ClassInstance.find(
                    { _id: { $in: target_class_ids } },
                    'name'
                );
                const classNames = classes.map(c => c.name).join(', ');
                pushTitle = `${senderName} sent an announcement for ${classNames}`;
            } else {
                pushTitle = `School announcement from ${senderName}`;
            }

            if (studentIds.length > 0) {
                await sendVisibleNotification(
                    studentIds,
                    pushTitle,
                    'Head to Pawse to check it out',
                    { data: { action: 'ANNOUNCEMENT_RECEIVED', announcementId: announcement._id.toString() } }
                );
            }
        } catch (pushErr) {
            logger.error('Failed to send announcement push notifications', pushErr);
        }

        res.status(201).json({ message: 'Announcement sent.', announcement });
    } catch (err) {
        logger.error('Failed to create announcement', err);
        res.status(500).json({ message: 'Failed to send announcement.' });
    }
});

/**
 * GET /api/announcements/sent — List announcements sent by the current teacher/admin.
 *
 * Teachers see only their own. Admins see all at their school.
 *
 * @route GET /api/announcements/sent
 * @returns {Object} { announcements }
 */
router.get('/sent', authMiddleware, isTeacherOrAdmin, async (req, res) => {
    try {
        const userId = req.user.mongoId;
        const userType = req.user.userType;
        const schoolId = req.user.schoolMongoId;

        const query = { school_id: schoolId };

        if (userType === 'teacher') {
            query.sender_id = userId;
        }

        const announcements = await Announcement.find(query)
            .populate('target_class_ids', 'name')
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();

        res.json({ announcements });
    } catch (err) {
        logger.error('Failed to fetch sent announcements', err);
        res.status(500).json({ message: 'Failed to fetch sent announcements.' });
    }
});

/**
 * GET /api/announcements — List announcements for the current student.
 *
 * Returns non-expired announcements matching the student's school, classes, or grade.
 *
 * @route GET /api/announcements
 * @returns {Object} { announcements }
 */
router.get('/', authMiddleware, async (req, res) => {
    try {
        const studentId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;

        // Get student's grade and enrolled class IDs
        const student = await User.findById(studentId, 'student_details');
        const gradeLevel = student?.student_details?.grade_level;

        const enrollments = await Enrollment.find({
            person_id: studentId,
            role: 'student',
            state: 'active'
        }, 'class_instance_id');
        const classIds = enrollments.map(e => e.class_instance_id);

        // Build query: school-wide OR matching grade OR matching class
        const query = {
            school_id: schoolId,
            expires_at: { $gt: new Date() },
            $or: [
                { target_type: 'school' },
            ]
        };

        if (gradeLevel) {
            query.$or.push({ target_type: 'grade', target_grades: gradeLevel });
        }
        if (classIds.length > 0) {
            query.$or.push({ target_type: 'class', target_class_ids: { $in: classIds } });
        }

        const announcements = await Announcement.find(query)
            .populate('target_class_ids', 'name')
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();

        // Add a human-readable target label for display on student devices
        for (const a of announcements) {
            if (a.target_type === 'school') {
                a.target_label = 'School-wide';
            } else if (a.target_type === 'grade') {
                a.target_label = `Grade ${(a.target_grades || []).join(', ')}`;
            } else if (a.target_type === 'class' && a.target_class_ids?.length) {
                a.target_label = a.target_class_ids.map(c => c.name || 'Class').join(', ');
            }
        }

        res.json({ announcements });
    } catch (err) {
        logger.error('Failed to fetch announcements', err);
        res.status(500).json({ message: 'Failed to fetch announcements.' });
    }
});

/**
 * DELETE /api/announcements/:id — Recall/delete an announcement.
 *
 * Teachers can only delete their own. Admins can delete any at their school.
 *
 * @route DELETE /api/announcements/:id
 * @returns {Object} { message }
 */
router.delete('/:id', authMiddleware, isTeacherOrAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.mongoId;
        const userType = req.user.userType;
        const schoolId = req.user.schoolMongoId;

        const announcement = await Announcement.findById(id);
        if (!announcement) {
            return res.status(404).json({ message: 'Announcement not found.' });
        }

        if (announcement.school_id.toString() !== schoolId) {
            return res.status(403).json({ message: 'Forbidden.' });
        }

        if (userType === 'teacher' && announcement.sender_id.toString() !== userId) {
            return res.status(403).json({ message: 'You can only delete your own announcements.' });
        }

        await Announcement.findByIdAndDelete(id);
        res.json({ message: 'Announcement deleted.' });
    } catch (err) {
        logger.error('Failed to delete announcement', err);
        res.status(500).json({ message: 'Failed to delete announcement.' });
    }
});

module.exports = router;

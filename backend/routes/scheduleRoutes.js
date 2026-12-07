/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file scheduleRoutes.js
 * @description Student daily schedule endpoint - returns personalized class schedule
 * @route /api/schedule
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const School = require('../models/School');
const Period = require('../models/Period');
const Day = require('../models/Day');
const ClassInstance = require('../models/ClassInstance');
const Enrollment = require('../models/Enrollment');
const { formatInTimeZone } = require('date-fns-tz');
const logger = require('../utils/logger')('Schedule');

/**
 * GET /api/schedule/daily
 *
 * Get the daily schedule for the authenticated student
 * Returns their enrolled classes for today with period times and teacher info
 *
 * @auth Student JWT required
 * @returns {Object} Daily schedule with date and periods array
 *
 * Response structure:
 * {
 *   date: ISO8601 date string,
 *   periods: [
 *     {
 *       id: string,
 *       periodName: string (class name or period name),
 *       startTime: ISO8601 date string,
 *       endTime: ISO8601 date string,
 *       periodType: string,
 *       className: string (course name if available),
 *       teacherName: string (teacher's full name)
 *     }
 *   ]
 * }
 */
router.get('/daily', authMiddleware, async (req, res) => {
    try {
        const studentId = req.user.mongoId;
        const schoolId = req.user.schoolMongoId;

        // Fetch school with timezone
        const school = await School.findById(schoolId).select('timezone school_hours_start school_hours_end').lean();
        if (!school) {
            return res.status(404).json({ message: 'Associated school not found.' });
        }

        const schoolTimeZone = school.timezone || 'America/New_York';
        const nowUtc = new Date();
        const todayInSchoolTz = formatInTimeZone(nowUtc, schoolTimeZone, 'yyyy-MM-dd');
        const targetDateObj = new Date(todayInSchoolTz);

        // Get day entry for today
        const dayEntry = await Day.findOne({
            school_id: schoolId,
            date: targetDateObj
        }).lean();

        if (!dayEntry || !dayEntry.period_ids || dayEntry.period_ids.length === 0) {
            // No school today - return empty schedule
            return res.status(200).json({
                date: parseTimeInTimezone(todayInSchoolTz, '00:00', schoolTimeZone).toISOString(),
                periods: []
            });
        }

        // Get periods for today, sorted by start time
        const allPeriods = await Period.find({
            _id: { $in: dayEntry.period_ids },
            $or: [
                { school_id: schoolId },
                { school_ids: schoolId }
            ]
        }).sort({ sort_order: 1, start_time: 1 }).lean();

        // Deduplicate periods by name+start_time+end_time
        const seenPeriodKeys = new Set();
        const periods = allPeriods.filter(p => {
            const key = `${p.name}|${p.start_time}|${p.end_time}`;
            if (seenPeriodKeys.has(key)) return false;
            seenPeriodKeys.add(key);
            return true;
        });

        if (!periods || periods.length === 0) {
            return res.status(200).json({
                date: parseTimeInTimezone(todayInSchoolTz, '00:00', schoolTimeZone).toISOString(),
                periods: []
            });
        }

        // Get student's class enrollments
        const studentEnrollments = await Enrollment.find({
            person_id: studentId,
            role: 'student',
            state: 'active'
        }).lean();

        const classInstanceIds = studentEnrollments.map(e => e.class_instance_id);

        // Get period names for matching
        const periodNames = periods.map(p => p.name);

        // Find student's class instances that are assigned to today's periods
        const classInstances = await ClassInstance.find({
            _id: { $in: classInstanceIds },
            period_names: { $in: periodNames },
            state: 'active'
        })
            .populate('course_id', 'name subject')
            .lean();

        // Create map of period name -> class instance
        const periodToClassMap = new Map();
        classInstances.forEach(ci => {
            if (ci.period_names) {
                ci.period_names.forEach(name => {
                    periodToClassMap.set(name, ci);
                });
            }
        });

        // Get teachers for each class instance
        const teacherEnrollments = await Enrollment.find({
            class_instance_id: { $in: classInstances.map(c => c._id) },
            role: 'teacher',
            state: 'active'
        })
            .populate('person_id', 'first_name last_name')
            .lean();

        // Create map of class instance id -> teacher name
        const classToTeacherMap = new Map();
        teacherEnrollments.forEach(te => {
            if (te.person_id && te.class_instance_id) {
                const teacherName = `${te.person_id.first_name} ${te.person_id.last_name}`;
                classToTeacherMap.set(te.class_instance_id.toString(), teacherName);
            }
        });

        // Build the schedule
        const formattedPeriods = periods.map(period => {
            const startDateTime = parseTimeInTimezone(todayInSchoolTz, period.start_time, schoolTimeZone);
            const endDateTime = parseTimeInTimezone(todayInSchoolTz, period.end_time, schoolTimeZone);

            const classInstance = periodToClassMap.get(period.name);

            // Determine display name
            let displayName = period.name;
            let className = null;
            let teacherName = null;

            if (classInstance) {
                // Use course name if available, otherwise class instance name
                if (classInstance.course_id?.name) {
                    displayName = classInstance.course_id.name;
                    className = classInstance.course_id.name;
                } else if (classInstance.name) {
                    displayName = classInstance.name;
                    className = classInstance.name;
                }

                // Get teacher name
                teacherName = classToTeacherMap.get(classInstance._id.toString()) || null;
            }

            return {
                id: period.period_id,
                periodName: displayName,
                startTime: startDateTime.toISOString(),
                endTime: endDateTime.toISOString(),
                periodType: period.type || 'class',
                className: className,
                teacherName: teacherName
            };
        });

        res.status(200).json({
            date: parseTimeInTimezone(todayInSchoolTz, '00:00', schoolTimeZone).toISOString(),
            periods: formattedPeriods,
            schoolTimezone: schoolTimeZone
        });

    } catch (error) {
        logger.error('Error fetching daily schedule', error);
        res.status(500).json({ message: 'Server error fetching schedule.' });
    }
});

/**
 * Helper function to parse a date and time string in a specific timezone
 * and return a UTC Date object
 *
 * @param {string} dateStr - Date in 'yyyy-MM-dd' format
 * @param {string} timeStr - Time in 'HH:mm' format
 * @param {string} timezone - IANA timezone string
 * @returns {Date} UTC Date object
 */
function parseTimeInTimezone(dateStr, timeStr, timezone) {
    // Create UTC date from the date/time components
    const utcDate = new Date(Date.UTC(
        parseInt(dateStr.substring(0, 4)),
        parseInt(dateStr.substring(5, 7)) - 1,
        parseInt(dateStr.substring(8, 10)),
        parseInt(timeStr.substring(0, 2)),
        parseInt(timeStr.substring(3, 5)),
        0
    ));

    // Get what time it would be in the target timezone at this UTC time
    const zonedStr = formatInTimeZone(utcDate, timezone, "yyyy-MM-dd'T'HH:mm:ss");
    const zonedParts = zonedStr.split(/[-T:]/);

    // Calculate the difference to find the offset
    const zonedMs = Date.UTC(
        parseInt(zonedParts[0]),
        parseInt(zonedParts[1]) - 1,
        parseInt(zonedParts[2]),
        parseInt(zonedParts[3]),
        parseInt(zonedParts[4]),
        parseInt(zonedParts[5])
    );

    const offsetMs = zonedMs - utcDate.getTime();

    // The target local time in the school timezone, converted to UTC
    const targetLocalMs = Date.UTC(
        parseInt(dateStr.substring(0, 4)),
        parseInt(dateStr.substring(5, 7)) - 1,
        parseInt(dateStr.substring(8, 10)),
        parseInt(timeStr.substring(0, 2)),
        parseInt(timeStr.substring(3, 5)),
        0
    );

    return new Date(targetLocalMs - offsetMs);
}

module.exports = router;

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminCalendarRoutes.js
 * @description Admin calendar management endpoints - school calendar and special schedules
 * @route /api/admin/calendar
 */

const express = require('express');
const router = express.Router();
const Day = require('../models/Day');
const Period = require('../models/Period');
const Calendar = require('../models/Calendar');
const Session = require('../models/Session');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const mongoose = require('mongoose');
const logger = require('../utils/logger')('AdminCalendar');

// All routes require authentication and admin privileges
router.use(authMiddleware, isAdmin);

/** Day fields an admin may edit. school_id, calendar_id and EdLink bookkeeping are server-owned. */
const EDITABLE_DAY_FIELDS = ['period_ids', 'flags', 'day_type', 'notes'];

/**
 * Keep only the editable day fields from a request body.
 *
 * @function pickDayUpdates
 * @param {Object} body - Untrusted update object
 * @returns {Object} The editable subset
 */
function pickDayUpdates(body) {
    const picked = {};
    for (const field of EDITABLE_DAY_FIELDS) {
        if (body && body[field] !== undefined) picked[field] = body[field];
    }
    return picked;
}

/**
 * Whether every id names a period belonging to this school.
 *
 * Without this a day could reference another school's periods, and the day
 * routes populate period names and times back to the caller.
 *
 * @async
 * @function periodsBelongToSchool
 * @param {Array} periodIds - Untrusted period ids
 * @param {ObjectId} schoolMongoId - The admin's school
 * @returns {Promise<boolean>} True if the list is valid and every period is the school's
 */
async function periodsBelongToSchool(periodIds, schoolMongoId) {
    if (!Array.isArray(periodIds)) return false;
    const unique = [...new Set(periodIds.map(String))];
    if (!unique.every(id => mongoose.Types.ObjectId.isValid(id))) return false;
    if (unique.length === 0) return true;
    const owned = await Period.countDocuments({
        _id: { $in: unique },
        $or: [{ school_id: schoolMongoId }, { school_ids: schoolMongoId }]
    });
    return owned === unique.length;
}

// ============================================
// CALENDAR VIEW ROUTES
// ============================================

/**
 * Get calendar view for date range
 *
 * @route GET /api/admin/calendar
 * @access Admin only
 *
 * @description Retrieves all days within a specified date range with populated periods
 * and calendar information. Returns days sorted by date with computed fields for school
 * day status and period count.
 *
 * @query {string} start_date - Start date in YYYY-MM-DD format (required)
 * @query {string} end_date - End date in YYYY-MM-DD format (required)
 *
 * @returns {Array} Array of Day objects with populated periods and calendars
 * @returns {200} Success - Array of days
 * @returns {400} Missing or invalid date parameters
 * @returns {500} Server error
 */
router.get('/', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { start_date, end_date } = req.query;

        if (!start_date || !end_date) {
            return res.status(400).json({
                message: 'start_date and end_date query parameters are required.'
            });
        }

        // Parse dates
        const startDate = new Date(start_date);
        const endDate = new Date(end_date);

        if (isNaN(startDate) || isNaN(endDate)) {
            return res.status(400).json({
                message: 'Invalid date format. Use YYYY-MM-DD.'
            });
        }

        // Fetch days in range
        const days = await Day.find({
            school_id: schoolMongoId,
            date: { $gte: startDate, $lte: endDate }
        })
            .populate({
                path: 'period_ids',
                select: 'name start_time end_time type day_type sort_order is_active'
            })
            .populate({
                path: 'calendar_id',
                select: 'name code'
            })
            .sort({ date: 1 })
            .lean();

        // Add computed fields
        const enhancedDays = days.map(day => ({
            ...day,
            is_school_day: day.period_ids && day.period_ids.length > 0 &&
                !day.flags.includes('holiday') &&
                !day.flags.includes('weekend'),
            period_count: day.period_ids ? day.period_ids.length : 0
        }));

        res.status(200).json(enhancedDays);
    } catch (error) {
        logger.error('Error fetching calendar', error);
        res.status(500).json({ message: 'Server error fetching calendar.' });
    }
});

// ============================================
// DAY POPULATION ROUTES
// ============================================

/**
 * Populate calendar for school year
 *
 * @route POST /api/admin/calendar/populate
 * @access Admin only
 *
 * @description Automatically populates the calendar with days for an entire school year.
 * Creates Day documents based on schedule type (same daily schedule, A/B block, or custom).
 * Automatically marks weekends and can handle A/B day alternation.
 *
 * @param {Object} req.body - Request body
 * @param {string} req.body.scheduleType - Schedule type: 'same_daily', 'ab_block', or 'custom'
 * @param {string} req.body.startDate - School year start date (YYYY-MM-DD)
 * @param {string} req.body.endDate - School year end date (YYYY-MM-DD)
 * @param {Object} [req.body.abConfig] - Custom A/B configuration (required if scheduleType='custom')
 * @param {Array<string>} [req.body.sessionIds] - Optional session IDs
 *
 * @returns {Object} Population summary with counts
 * @returns {201} Success - Calendar populated
 * @returns {400} Missing required fields, no periods found, or invalid date range
 * @returns {500} Server error
 */
router.post('/populate', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const {
            scheduleType,
            startDate,
            endDate,
            abConfig,
            sessionIds
        } = req.body;

        if (!scheduleType || !startDate || !endDate) {
            return res.status(400).json({
                message: 'scheduleType, startDate, and endDate are required.'
            });
        }

        const start = new Date(startDate);
        const end = new Date(endDate);

        if (isNaN(start) || isNaN(end) || start >= end) {
            return res.status(400).json({
                message: 'Invalid date range.'
            });
        }

        // Find or create calendar for this school
        let calendar = await Calendar.findOne({
            school_id: schoolMongoId,
            start_date: { $lte: end },
            end_date: { $gte: start }
        });

        if (!calendar) {
            // Create default calendar
            calendar = new Calendar({
                school_id: schoolMongoId,
                name: `School Year ${start.getFullYear()}-${end.getFullYear()}`,
                code: `SY${start.getFullYear()}`,
                start_date: start,
                end_date: end,
                type: 'standard',
                state: 'active'
            });
            await calendar.save();
        }

        // Get all periods for this school
        const periods = await Period.find({
            $or: [
                { school_id: schoolMongoId },
                { school_ids: schoolMongoId }
            ],
            is_active: true
        }).sort({ sort_order: 1 });

        if (periods.length === 0) {
            return res.status(400).json({
                message: 'No periods found for school. Create periods first.'
            });
        }

        // Generate days based on schedule type
        const createdDays = [];
        const currentDate = new Date(start);
        let abDayToggle = true; // For A/B schedule alternation

        while (currentDate <= end) {
            const dayOfWeek = currentDate.getDay(); // 0 = Sunday, 6 = Saturday

            // Skip weekends
            if (dayOfWeek === 0 || dayOfWeek === 6) {
                const day = new Day({
                    school_id: schoolMongoId,
                    calendar_id: calendar._id,
                    date: new Date(currentDate),
                    period_ids: [],
                    day_type: null,
                    flags: ['weekend'],
                    is_edlink_managed: false,
                    is_manual_override: true
                });
                await day.save();
                createdDays.push(day);
                currentDate.setDate(currentDate.getDate() + 1);
                continue;
            }

            let dayPeriods = [];
            let dayType = 'regular';

            if (scheduleType === 'same_daily') {
                // All periods every day
                dayPeriods = periods.filter(p => p.day_type === 'all').map(p => p._id);
                dayType = 'regular';
            } else if (scheduleType === 'ab_block') {
                // Alternating A/B days
                if (abDayToggle) {
                    dayPeriods = periods.filter(p => p.day_type === 'a' || p.day_type === 'all').map(p => p._id);
                    dayType = 'a';
                } else {
                    dayPeriods = periods.filter(p => p.day_type === 'b' || p.day_type === 'all').map(p => p._id);
                    dayType = 'b';
                }
                abDayToggle = !abDayToggle; // Toggle for next school day
            } else if (scheduleType === 'custom' && abConfig) {
                // Custom configuration provided
                const dayOfWeekMap = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
                const dayName = dayOfWeekMap[dayOfWeek];
                if (abConfig[dayName]) {
                    const configDayType = abConfig[dayName];
                    dayPeriods = periods.filter(p =>
                        p.day_type === configDayType || p.day_type === 'all'
                    ).map(p => p._id);
                    dayType = configDayType;
                }
            } else {
                // Default: all periods
                dayPeriods = periods.map(p => p._id);
                dayType = 'regular';
            }

            const day = new Day({
                school_id: schoolMongoId,
                calendar_id: calendar._id,
                date: new Date(currentDate),
                period_ids: dayPeriods,
                day_type: dayType,
                flags: [],
                is_edlink_managed: false,
                is_manual_override: true
            });

            await day.save();
            createdDays.push(day);
            currentDate.setDate(currentDate.getDate() + 1);
        }

        res.status(201).json({
            message: `Created ${createdDays.length} days`,
            days_created: createdDays.length,
            school_days: createdDays.filter(d => d.period_ids && d.period_ids.length > 0).length,
            weekend_days: createdDays.filter(d => d.flags.includes('weekend')).length,
            calendar_id: calendar._id,
            schedule_type: scheduleType
        });
    } catch (error) {
        logger.error('Error populating calendar', error);
        res.status(500).json({ message: 'Server error populating calendar.' });
    }
});

// ============================================
// BULK DAY EDITING ROUTES
// ============================================

/**
 * Bulk edit days
 *
 * @route POST /api/admin/calendar/bulk-edit
 * @access Admin only
 *
 * @description Applies updates to multiple days at once. Can target specific date ranges
 * or recurring patterns (e.g., all Mondays, all Fridays).
 *
 * @param {Object} req.body - Request body
 * @param {Object} req.body.updates - Updates to apply to matching days (MongoDB update object)
 * @param {Object} [req.body.dateRange] - Date range to target
 * @param {string} [req.body.dateRange.start] - Start date
 * @param {string} [req.body.dateRange.end] - End date
 * @param {string} [req.body.applyTo] - Pattern to target: 'all_mondays', 'all_tuesdays', etc.
 *
 * @returns {Object} Result summary with modified count
 * @returns {200} Success - Days updated
 * @returns {400} Missing updates object
 * @returns {500} Server error
 */
router.post('/bulk-edit', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { dateRange, applyTo } = req.body;

        if (!req.body.updates) {
            return res.status(400).json({
                message: 'updates object is required.'
            });
        }

        // The updates object used to go into $set as sent, so it could rewrite
        // school_id and move this school's days into another school's calendar.
        const updates = pickDayUpdates(req.body.updates);
        if (updates.period_ids !== undefined && !(await periodsBelongToSchool(updates.period_ids, schoolMongoId))) {
            return res.status(400).json({ message: 'period_ids must all be periods of your school.' });
        }

        let query = { school_id: schoolMongoId };

        // Build query based on applyTo
        if (applyTo && applyTo.startsWith('all_')) {
            // Pattern like "all_mondays", "all_fridays"
            const dayName = applyTo.replace('all_', '');
            const dayMap = {
                'mondays': 1,
                'tuesdays': 2,
                'wednesdays': 3,
                'thursdays': 4,
                'fridays': 5,
                'saturdays': 6,
                'sundays': 0
            };
            const dayOfWeek = dayMap[dayName];

            if (dayOfWeek !== undefined) {
                // Find all days matching this day of week
                const allDays = await Day.find({ school_id: schoolMongoId });
                const matchingDayIds = allDays.filter(day => {
                    return new Date(day.date).getDay() === dayOfWeek;
                }).map(day => day._id);

                query._id = { $in: matchingDayIds };
            }
        } else if (dateRange) {
            // Date range provided
            const { start, end } = dateRange;
            query.date = { $gte: new Date(start), $lte: new Date(end) };
        }

        // Perform bulk update
        const result = await Day.updateMany(query, { $set: updates });

        res.status(200).json({
            message: `Updated ${result.modifiedCount} days`,
            modified_count: result.modifiedCount
        });
    } catch (error) {
        logger.error('Error bulk editing days', error);
        res.status(500).json({ message: 'Server error bulk editing days.' });
    }
});

// ============================================
// INDIVIDUAL DAY ROUTES
// ============================================

/**
 * Get a specific day
 *
 * @route GET /api/admin/calendar/day/:date
 * @access Admin only
 *
 * @description Retrieves a specific day by date with populated periods.
 *
 * @param {string} date - Date in YYYY-MM-DD format
 *
 * @returns {Object} Day object with populated periods
 * @returns {200} Success - Day object
 * @returns {400} Invalid date format
 * @returns {404} Day not found
 * @returns {500} Server error
 */
router.get('/day/:date', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { date } = req.params;

        const targetDate = new Date(date);
        if (isNaN(targetDate)) {
            return res.status(400).json({ message: 'Invalid date format.' });
        }

        const day = await Day.findByDate(schoolMongoId, targetDate);

        if (!day) {
            return res.status(404).json({ message: 'Day not found.' });
        }

        res.status(200).json(day);
    } catch (error) {
        logger.error('Error fetching day', error);
        res.status(500).json({ message: 'Server error fetching day.' });
    }
});

/**
 * Update a specific day
 *
 * @route PATCH /api/admin/calendar/day/:dayId
 * @access Admin only
 *
 * @description Updates a specific day's properties. Automatically marks the day as
 * manually overridden. Cannot update _id, school_id, or calendar_id fields.
 *
 * @param {string} dayId - Day MongoDB ID
 * @param {Object} req.body - Fields to update (any Day model fields)
 *
 * @returns {Object} Updated Day object with populated periods
 * @returns {200} Success - Day updated
 * @returns {404} Day not found
 * @returns {500} Server error
 */
router.patch('/day/:dayId', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const { dayId } = req.params;
        const updates = pickDayUpdates(req.body);
        if (updates.period_ids !== undefined && !(await periodsBelongToSchool(updates.period_ids, schoolMongoId))) {
            return res.status(400).json({ message: 'period_ids must all be periods of your school.' });
        }

        const day = await Day.findOne({
            _id: dayId,
            school_id: schoolMongoId
        });

        if (!day) {
            return res.status(404).json({ message: 'Day not found.' });
        }

        Object.assign(day, updates);

        // Mark as manually overridden
        day.is_manual_override = true;

        await day.save();

        // Populate before returning
        await day.populate('period_ids', 'name start_time end_time type day_type');

        res.status(200).json(day);
    } catch (error) {
        logger.error('Error updating day', error);
        res.status(500).json({ message: 'Server error updating day.' });
    }
});

/**
 * Clear calendar (delete all manually created days)
 *
 * @route DELETE /api/admin/calendar/clear
 * @access Admin only
 *
 * @description Deletes all manually created days for the school. EdLink-managed days
 * are preserved. Used to reset the calendar before re-populating.
 *
 * @returns {Object} Result summary with deleted count
 * @returns {200} Success - Days deleted
 * @returns {500} Server error
 */
router.delete('/clear', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        const result = await Day.deleteMany({
            school_id: schoolMongoId,
            is_manual_override: true // Only delete manually created days
        });

        res.status(200).json({
            message: `Deleted ${result.deletedCount} days`,
            deleted_count: result.deletedCount
        });
    } catch (error) {
        logger.error('Error clearing calendar', error);
        res.status(500).json({ message: 'Server error clearing calendar.' });
    }
});

module.exports = router;

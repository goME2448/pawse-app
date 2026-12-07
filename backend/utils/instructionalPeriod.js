/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file instructionalPeriod.js
 * @description Single source of truth for resolving a school's current instructional period
 * @module utils/instructionalPeriod
 */

const School = require('../models/School');
const Day = require('../models/Day');
const Period = require('../models/Period');
const { formatInTimeZone } = require('date-fns-tz');

/**
 * Resolve the instructional period a school is in right now, calendar-aware.
 *
 * Unifies three previously hand-rolled copies of this lookup (the real-time
 * teacher notify in complianceRoutes, and the sweep job's ping pass and teacher
 * notify in complianceJobs) that had drifted on the `is_active` filter.
 *
 * Checks today's Day entry first (matches /api/policy/scheduled). Without this,
 * rotating schedules (A/B days, block schedules) would match the wrong periods.
 *
 * Deliberately does NOT filter by is_active — the Day's period_ids already scope
 * to the right periods, and the teacher dashboard does not filter by is_active
 * either. Filtering here caused silent failures where the dashboard showed the
 * period but notification code couldn't find it, so no TeacherNotification was
 * ever created. (Compliance audit V10: the routes version is the correct one.)
 *
 * @async
 * @function getCurrentInstructionalPeriod
 * @param {mongoose.Types.ObjectId|string} schoolId - School MongoDB _id
 * @returns {Promise<{period: Object, schoolTimeZone: string}|null>} The current
 *          instructional period (lean) and the school's timezone, or null when
 *          the school is missing or no instructional period is in session.
 */
async function getCurrentInstructionalPeriod(schoolId) {
    const school = await School.findById(schoolId).select('timezone').lean();
    if (!school) return null;

    const now = new Date();
    const schoolTimeZone = school.timezone || 'America/New_York';
    const currentTimeHHMM = formatInTimeZone(now, schoolTimeZone, 'HH:mm');

    const todayStr = formatInTimeZone(now, schoolTimeZone, 'yyyy-MM-dd');
    const dayEntry = await Day.findOne({
        school_id: schoolId,
        date: new Date(todayStr)
    }).lean();

    let periodFilter;
    if (dayEntry && dayEntry.period_ids && dayEntry.period_ids.length > 0) {
        // Today has a specific schedule — only match assigned periods
        periodFilter = { _id: { $in: dayEntry.period_ids } };
    } else {
        // No Day entry (school doesn't use calendar) — fall back to generic match
        periodFilter = {
            $or: [
                { school_id: schoolId },
                { school_ids: schoolId }
            ]
        };
    }

    const period = await Period.findOne({
        ...periodFilter,
        type: { $in: ['class', 'study_hall', 'assembly'] }, // Instructional types only
        start_time: { $lte: currentTimeHHMM },
        end_time: { $gt: currentTimeHHMM }
    }).lean();

    if (!period) return null;
    return { period, schoolTimeZone };
}

module.exports = { getCurrentInstructionalPeriod };

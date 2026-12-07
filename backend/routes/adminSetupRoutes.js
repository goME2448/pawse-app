/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminSetupRoutes.js
 * @description Admin setup wizard endpoints - school onboarding and configuration
 * @route /api/admin/setup
 */

const express = require('express');
const router = express.Router();
const Period = require('../models/Period');
const Day = require('../models/Day');
const ClassInstance = require('../models/ClassInstance');
const School = require('../models/School');
const authMiddleware = require('../middleware/authMiddleware');
const { isAdmin } = require('../middleware/roleMiddleware');
const mongoose = require('mongoose');
const logger = require('../utils/logger')('AdminSetup');

// All routes require authentication and admin privileges
router.use(authMiddleware, isAdmin);

/**
 * Map frontend period types to backend enum values
 *
 * @param {string} frontendType - Period type from frontend
 * @returns {string} Mapped period type for backend
 */
function mapPeriodType(frontendType) {
    const typeMap = {
        'flex': 'study_hall',
        'advisory': 'other',
        'collaboration': 'other'
    };

    return typeMap[frontendType] || frontendType;
}

/**
 * Get existing schedule data
 *
 * @route GET /api/admin/setup/data
 * @access Admin only
 *
 * @description Retrieves existing schedule data and transforms it into wizard format.
 * Used by the schedule management page to load existing configuration for editing.
 * Reconstructs bell schedules from Period documents and calendar assignments from Day documents.
 *
 * Data Returned:
 * - periodLibrary: Base period definitions (Passing, Lunch, etc.)
 * - bellSchedules: Array of schedule definitions with periods
 * - calendarAssignments: Date-to-schedule mappings
 * - classAssignments: Class-to-period assignments
 *
 * @returns {Object} Schedule configuration data
 * @returns {200} Success - Schedule data object
 * @returns {500} Server error
 */
router.get('/data', async (req, res) => {
    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);

        // Fetch only manually created periods (from wizard), not EdLink-managed ones
        const periods = await Period.find({
            school_id: schoolMongoId,
            is_active: true,
            is_manual_override: true
        }).lean();

        // Fetch only manually created days (from wizard), not EdLink-managed ones
        const days = await Day.find({
            school_id: schoolMongoId,
            is_manual_override: true
        }).lean();

        // Fetch all class instances with period assignments
        const classInstances = await ClassInstance.find({
            school_id: schoolMongoId,
            period_names: { $exists: true, $ne: [] }
        }).lean();

        // Transform periods into periodLibrary format
        // Extract unique period names/types from saved periods
        const periodLibrary = [];
        const seenPeriods = new Set();

        periods.forEach(period => {
            // Create a unique key based on name and type
            const key = `${period.name}|${period.type}`;
            if (!seenPeriods.has(key)) {
                seenPeriods.add(key);
                periodLibrary.push({
                    id: `period-${periodLibrary.length + 1}`,
                    name: period.name,
                    type: period.type
                });
            }
        });

        // Add default Passing and Lunch if not already present
        if (!seenPeriods.has('Passing|passing')) {
            periodLibrary.push({ id: 'default-passing', name: 'Passing', type: 'passing' });
        }
        if (!seenPeriods.has('Lunch|lunch')) {
            periodLibrary.push({ id: 'default-lunch', name: 'Lunch', type: 'lunch' });
        }

        // Group periods by description to reconstruct bell schedules
        // Description format: "${periodName} from ${scheduleName}"
        const scheduleGroups = {};
        periods.forEach(period => {
            // Extract schedule name from description like "1st Period from Regular Schedule"
            let scheduleName = 'Default Schedule';
            if (period.description) {
                const match = period.description.match(/ from (.+)$/);
                if (match) {
                    scheduleName = match[1];
                }
            }
            if (!scheduleGroups[scheduleName]) {
                scheduleGroups[scheduleName] = [];
            }
            scheduleGroups[scheduleName].push(period);
        });

        // Build bell schedules
        const bellSchedules = Object.entries(scheduleGroups).map(([name, periodList], index) => ({
            id: `schedule-${index + 1}`,
            name,
            periods: periodList
                .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
                .map(p => ({
                    period_name: p.name,
                    start_time: p.start_time,
                    end_time: p.end_time,
                    period_type: p.type,
                    sort_order: p.sort_order || 0
                }))
        }));

        // Build calendar assignments from days
        const calendarAssignments = {};
        days.forEach(day => {
            const dateStr = day.date.toISOString().split('T')[0];
            if (day.flags?.includes('holiday') || day.period_ids.length === 0) {
                calendarAssignments[dateStr] = 'NO_SCHOOL';
            } else {
                // Find which schedule this day uses (uses first period to match)
                const firstPeriodId = day.period_ids[0];
                const matchingPeriod = periods.find(p => p._id.toString() === firstPeriodId.toString());
                if (matchingPeriod) {
                    let scheduleName = 'Default Schedule';
                    if (matchingPeriod.description) {
                        const match = matchingPeriod.description.match(/ from (.+)$/);
                        if (match) {
                            scheduleName = match[1];
                        }
                    }
                    const scheduleIndex = Object.keys(scheduleGroups).indexOf(scheduleName);
                    if (scheduleIndex >= 0) {
                        calendarAssignments[dateStr] = `schedule-${scheduleIndex + 1}`;
                    }
                }
            }
        });

        // Build class assignments
        const classAssignments = {};
        classInstances.forEach(cls => {
            if (cls.period_names && cls.period_names.length > 0) {
                classAssignments[cls._id.toString()] = cls.period_names[0];
            }
        });

        const responseData = {
            periodLibrary,
            bellSchedules,
            calendarAssignments,
            classAssignments
        };


        res.status(200).json({
            success: true,
            data: responseData
        });

    } catch (error) {
        logger.error('Error fetching schedule data', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch schedule data',
        });
    }
});

/**
 * Update existing schedule data
 *
 * @route PUT /api/admin/setup/update
 * @access Admin only
 *
 * @description Updates existing schedule data (for post-setup management).
 * Deletes old manual periods/days and creates new ones based on updated wizard data.
 * Uses MongoDB transactions with retry logic for transient write conflicts.
 *
 * Transaction Flow:
 * 1. Delete existing manual override periods and days
 * 2. Create new Period documents from bell schedules
 * 3. Create new Day documents from calendar assignments
 * 4. Update ClassInstance documents with period assignments
 *
 * @param {Object} req.body - Setup wizard data
 * @param {Array} req.body.periodLibrary - Base period definitions
 * @param {Array} req.body.bellSchedules - Bell schedule definitions
 * @param {Object} req.body.calendarAssignments - Date-to-schedule mappings
 * @param {Object} req.body.classAssignments - Class-to-period mappings
 *
 * @returns {Object} Update summary with counts
 * @returns {200} Success - Schedule updated
 * @returns {500} Server error or transaction failure
 */
router.put('/update', async (req, res) => {
    let retries = 3;

    while (retries > 0) {
        const session = await mongoose.startSession();
        session.startTransaction();

        try {
            const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
            const {
                periodLibrary,
                bellSchedules,
                calendarAssignments,
                classAssignments
            } = req.body;

            // First, fetch existing periods to preserve policy_id assignments
            const existingPeriods = await Period.find({
                school_id: schoolMongoId,
                is_manual_override: true
            }).lean().session(session);

            // Build a map of period name+type -> policy_id for preservation
            const policyMap = {};
            existingPeriods.forEach(period => {
                if (period.policy_id) {
                    const key = `${period.name}|${period.type}`;
                    policyMap[key] = period.policy_id;
                }
            });

            // Delete existing manual override periods and days
            await Period.deleteMany({
                school_id: schoolMongoId,
                is_manual_override: true
            }).session(session);

            await Day.deleteMany({
                school_id: schoolMongoId,
                is_manual_override: true
            }).session(session);

        const results = {
            periods_created: 0,
            days_created: 0,
            classes_updated: 0
        };

        // Step 1: Create Period documents from bell schedules using bulk insert
        const scheduleMap = {};
        const periodsToInsert = [];
        const periodScheduleMapping = []; // Track which schedule each period belongs to

        for (const schedule of bellSchedules || []) {
            if (!schedule.periods || schedule.periods.length === 0) continue;

            scheduleMap[schedule.id] = []; // Will be filled after insert

            for (const periodDef of schedule.periods) {
                const periodName = periodDef.period_name || periodDef.name;
                const periodType = periodDef.period_type || periodDef.type || 'class';
                const mappedType = mapPeriodType(periodType);

                // Track the schedule ID for this period (by index)
                periodScheduleMapping.push(schedule.id);

                // Look up preserved policy_id for this period name+type
                const policyKey = `${periodName}|${mappedType}`;
                const preservedPolicyId = policyMap[policyKey] || null;

                periodsToInsert.push({
                    name: periodName,
                    start_time: periodDef.start_time,
                    end_time: periodDef.end_time,
                    type: mappedType,
                    description: `${periodName} from ${schedule.name}`,
                    school_id: schoolMongoId,
                    school_ids: [schoolMongoId],
                    is_active: true,
                    is_edlink_managed: false,
                    is_manual_override: true,
                    sort_order: periodDef.sort_order || 0,
                    session_ids: [],
                    policy_id: preservedPolicyId // Preserve existing policy assignment
                });
            }
        }

        // Bulk insert all periods at once
        if (periodsToInsert.length > 0) {
            const insertedPeriods = await Period.insertMany(periodsToInsert, { session });
            results.periods_created = insertedPeriods.length;

            // Map inserted period IDs back to schedules using the index mapping
            insertedPeriods.forEach((period, index) => {
                const scheduleId = periodScheduleMapping[index];
                if (scheduleMap[scheduleId]) {
                    scheduleMap[scheduleId].push(period._id);
                }
            });
        }

        // Step 2: Create Day documents from calendar assignments using bulk insert
        const calendar_id = schoolMongoId;
        const daysToInsert = [];

        for (const [dateStr, scheduleId] of Object.entries(calendarAssignments || {})) {
            const date = new Date(dateStr);

            if (isNaN(date.getTime())) {
                logger.warn(`Skipping invalid date: ${dateStr}`);
                continue;
            }

            if (scheduleId === 'NO_SCHOOL') {
                daysToInsert.push({
                    calendar_id,
                    school_id: schoolMongoId,
                    date,
                    period_ids: [],
                    flags: ['holiday'],
                    day_type: null,
                    is_edlink_managed: false,
                    is_manual_override: true
                });
                continue;
            }

            const periodIds = scheduleMap[scheduleId];
            if (!periodIds || periodIds.length === 0) {
                logger.warn(`Schedule ${scheduleId} not found for date ${dateStr}`);
                continue;
            }

            daysToInsert.push({
                calendar_id,
                school_id: schoolMongoId,
                date,
                period_ids: periodIds,
                day_type: 'regular',
                flags: [],
                is_edlink_managed: false,
                is_manual_override: true
            });
        }

        // Bulk insert all days at once
        if (daysToInsert.length > 0) {
            const insertedDays = await Day.insertMany(daysToInsert, { session });
            results.days_created = insertedDays.length;
        }

        // Step 3: Update ClassInstance documents with period assignments using bulkWrite
        const classUpdates = [];
        const assignedClassIds = [];
        for (const [classId, periodName] of Object.entries(classAssignments || {})) {
            if (!periodName) continue;

            assignedClassIds.push(new mongoose.Types.ObjectId(classId));
            classUpdates.push({
                updateOne: {
                    filter: {
                        _id: new mongoose.Types.ObjectId(classId),
                        school_id: schoolMongoId
                    },
                    update: { $set: { period_names: [periodName] } }
                }
            });
        }

        // Clear period_names for classes that were unassigned (previously had assignments but are no longer in classAssignments)
        await ClassInstance.updateMany(
            {
                school_id: schoolMongoId,
                period_names: { $exists: true, $ne: [] },
                ...(assignedClassIds.length > 0 ? { _id: { $nin: assignedClassIds } } : {})
            },
            { $set: { period_names: [] } },
            { session }
        );

        if (classUpdates.length > 0) {
            const bulkResult = await ClassInstance.bulkWrite(classUpdates, { session });
            results.classes_updated = bulkResult.modifiedCount;
        }

            await session.commitTransaction();
            session.endSession();

            // Success - return response and exit retry loop
            return res.status(200).json({
                success: true,
                message: 'Schedule updated successfully',
                data: results
            });

        } catch (error) {
            await session.abortTransaction();
            session.endSession();

            // Check if this is a transient transaction error (write conflict)
            if (error.errorLabels && error.errorLabels.includes('TransientTransactionError') && retries > 1) {
                retries--;
                const delay = (4 - retries) * 200; // Exponential backoff: 200ms, 400ms, 600ms
                logger.info(`Write conflict detected, retrying in ${delay}ms... (${retries} attempts remaining)`);
                await new Promise(resolve => setTimeout(resolve, delay));
                continue;
            }

            // Not a transient error or out of retries
            logger.error('Error updating schedule', error);
            return res.status(500).json({
                success: false,
                message: 'Failed to update schedule'
            });
        }
    }
});

/**
 * Complete setup wizard
 *
 * @route POST /api/admin/setup/complete
 * @access Admin only
 *
 * @description Completes the initial setup wizard by persisting all wizard data.
 * Uses MongoDB transaction to ensure atomic operation. Marks school as setup_completed.
 *
 * Transaction Flow:
 * 1. Validate input (at least one bell schedule required)
 * 2. Create Period documents from bell schedules
 * 3. Create Day documents from calendar assignments
 * 4. Update ClassInstance documents with period assignments
 * 5. Mark school.schedule_setup_completed = true
 *
 * @param {Object} req.body - Setup wizard data
 * @param {Array} req.body.periodLibrary - Base period definitions
 * @param {Array} req.body.bellSchedules - Bell schedule definitions (required, min 1)
 * @param {Object} req.body.calendarAssignments - Date-to-schedule mappings
 * @param {Object} req.body.classAssignments - Class-to-period mappings
 *
 * @returns {Object} Completion summary with counts
 * @returns {200} Success - Setup completed
 * @returns {400} Missing required bell schedules
 * @returns {500} Server error or transaction failure
 */
router.post('/complete', async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const schoolMongoId = new mongoose.Types.ObjectId(req.user.schoolMongoId);
        const {
            periodLibrary,
            bellSchedules,
            calendarAssignments,
            classAssignments
        } = req.body;

        // Validate input
        if (!bellSchedules || bellSchedules.length === 0) {
            await session.abortTransaction();
            return res.status(400).json({
                message: 'At least one bell schedule is required.'
            });
        }

        const results = {
            periods_created: 0,
            days_created: 0,
            classes_updated: 0
        };

        // Step 1: Create Period documents from bell schedules using bulk insert
        const scheduleMap = {};
        const periodsToInsert = [];
        const periodScheduleMapping = []; // Track which schedule each period belongs to

        for (const schedule of bellSchedules) {
            if (!schedule.periods || schedule.periods.length === 0) continue;

            scheduleMap[schedule.id] = []; // Will be filled after insert

            for (const periodDef of schedule.periods) {
                const periodName = periodDef.period_name || periodDef.name;
                const periodType = periodDef.period_type || periodDef.type || 'class';

                // Track the schedule ID for this period (by index)
                periodScheduleMapping.push(schedule.id);

                periodsToInsert.push({
                    name: periodName,
                    start_time: periodDef.start_time,
                    end_time: periodDef.end_time,
                    type: mapPeriodType(periodType),
                    description: `${periodName} from ${schedule.name}`,
                    school_id: schoolMongoId,
                    school_ids: [schoolMongoId],
                    is_active: true,
                    is_edlink_managed: false,
                    is_manual_override: true,
                    sort_order: periodDef.sort_order || 0,
                    session_ids: []
                });
            }
        }

        // Bulk insert all periods at once
        if (periodsToInsert.length > 0) {
            const insertedPeriods = await Period.insertMany(periodsToInsert, { session });
            results.periods_created = insertedPeriods.length;

            // Map inserted period IDs back to schedules using the index mapping
            insertedPeriods.forEach((period, index) => {
                const scheduleId = periodScheduleMapping[index];
                if (scheduleMap[scheduleId]) {
                    scheduleMap[scheduleId].push(period._id);
                }
            });
        }

        // Step 2: Create Day documents from calendar assignments using bulk insert
        const calendar_id = schoolMongoId;
        const daysToInsert = [];

        for (const [dateStr, scheduleId] of Object.entries(calendarAssignments || {})) {
            const date = new Date(dateStr);

            if (isNaN(date.getTime())) {
                logger.warn(`Skipping invalid date: ${dateStr}`);
                continue;
            }

            if (scheduleId === 'NO_SCHOOL') {
                daysToInsert.push({
                    calendar_id,
                    school_id: schoolMongoId,
                    date,
                    period_ids: [],
                    flags: ['holiday'],
                    day_type: null,
                    is_edlink_managed: false,
                    is_manual_override: true
                });
                continue;
            }

            const periodIds = scheduleMap[scheduleId];
            if (!periodIds || periodIds.length === 0) {
                logger.warn(`Schedule ${scheduleId} not found for date ${dateStr}`);
                continue;
            }

            daysToInsert.push({
                calendar_id,
                school_id: schoolMongoId,
                date,
                period_ids: periodIds,
                day_type: 'regular',
                flags: [],
                is_edlink_managed: false,
                is_manual_override: true
            });
        }

        // Bulk insert all days at once
        if (daysToInsert.length > 0) {
            const insertedDays = await Day.insertMany(daysToInsert, { session });
            results.days_created = insertedDays.length;
        }

        // Step 3: Update ClassInstance documents with period assignments using bulkWrite
        const classUpdates = [];
        const assignedClassIds = [];
        for (const [classId, periodName] of Object.entries(classAssignments || {})) {
            if (!periodName) continue;

            assignedClassIds.push(new mongoose.Types.ObjectId(classId));
            classUpdates.push({
                updateOne: {
                    filter: {
                        _id: new mongoose.Types.ObjectId(classId),
                        school_id: schoolMongoId
                    },
                    update: { $set: { period_names: [periodName] } }
                }
            });
        }

        // Clear period_names for classes that were unassigned
        await ClassInstance.updateMany(
            {
                school_id: schoolMongoId,
                period_names: { $exists: true, $ne: [] },
                ...(assignedClassIds.length > 0 ? { _id: { $nin: assignedClassIds } } : {})
            },
            { $set: { period_names: [] } },
            { session }
        );

        if (classUpdates.length > 0) {
            const bulkResult = await ClassInstance.bulkWrite(classUpdates, { session });
            results.classes_updated = bulkResult.modifiedCount;
        }

        // Step 4: Mark school setup as complete
        await School.findByIdAndUpdate(
            schoolMongoId,
            { schedule_setup_completed: true },
            { session }
        );

        await session.commitTransaction();

        res.status(200).json({
            success: true,
            message: 'Setup wizard completed successfully',
            data: results
        });

    } catch (error) {
        await session.abortTransaction();
        logger.error('Error completing setup wizard', error);
        res.status(500).json({
            success: false,
            message: 'Failed to complete setup wizard',
        });
    } finally {
        session.endSession();
    }
});

module.exports = router;

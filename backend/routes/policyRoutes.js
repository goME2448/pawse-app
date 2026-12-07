/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file policyRoutes.js
 * @description Student policy resolution system - determines current app restrictions based on time, class, and exceptions
 * @route /api/policy
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const User = require('../models/User');
const School = require('../models/School');
const Policy = require('../models/Policy');
const TeacherException = require('../models/TeacherException');
const Day = require('../models/Day');
const Period = require('../models/Period');
const ClassInstance = require('../models/ClassInstance');
const Enrollment = require('../models/Enrollment');
const TeacherPolicy = require('../models/TeacherPolicy');
const StudentAccommodation = require('../models/StudentAccommodation');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const DomainCategoryMap = require('../models/DomainCategoryMap');
const { formatInTimeZone } = require('date-fns-tz');
const logger = require('../utils/logger')('PolicyRoutes');

/**
 * Music streaming apps that can be grouped under "Music Apps" label
 * Must match the POLICY_APP_KEYS_MUSIC in portal/src/config/policyItems.js
 */
const MUSIC_APPS = [
    'Spotify',
    'Apple Music',
    'SoundCloud',
    'Tidal',
    'Youtube Music',
    'Amazon Music',
    'Pandora',
    'iHeartRadio',
    'SiriusXM',
];

/**
 * Format allowed items for display in iOS app
 * Consolidates music apps into "Music Apps" when all are present
 *
 * @param {string[]} categoryKeys - Array of allowed category keys
 * @param {string[]} appKeys - Array of allowed app keys
 * @returns {string} Formatted description (e.g., "Music Apps", "Social, Games")
 */
function formatAllowedItems(categoryKeys = [], appKeys = []) {
    const hasAllMusicApps = MUSIC_APPS.every(app => appKeys.includes(app));
    const nonMusicApps = appKeys.filter(app => !MUSIC_APPS.includes(app));

    const items = [...categoryKeys];
    if (hasAllMusicApps) items.push('Music Apps');
    items.push(...nonMusicApps);

    if (items.length === 0) return 'specific apps';
    if (items.length <= 3) return items.join(', ');
    return items.slice(0, 3).join(', ') + ` +${items.length - 3} more`;
}

/**
 * Format exception reason for iOS display
 * Includes what was allowed and time remaining until exception expires
 * (Note: This is different from class period time - exception may expire sooner)
 *
 * @param {Object} exception - Exception object with type, rules, expiry_time
 * @returns {string} Formatted reason string with duration
 */
function formatExceptionReason(exception) {
    if (!exception) return null;

    const now = new Date();
    const expiryTime = new Date(exception.expiry_time);
    const remainingMs = expiryTime.getTime() - now.getTime();
    const remainingMinutes = Math.max(0, Math.floor(remainingMs / 60000));
    const durationText = remainingMinutes >= 60
        ? `${Math.floor(remainingMinutes / 60)}h ${remainingMinutes % 60}m`
        : `${remainingMinutes}m`;

    if (exception.exception_type === 'allow_all') {
        return `Full access for ${durationText}`;
    } else if (exception.exception_type === 'allow_specific' && exception.rules) {
        const allowedText = formatAllowedItems(exception.rules.categoryKeys, exception.rules.appKeys);
        return `${allowedText} for ${durationText}`;
    }

    return exception.reason || 'Exception active';
}

/**
 * Get current EdLink Period and ClassInstance for a student
 *
 * This function resolves the student's current class assignment by:
 * 1. Getting today's Day entry to find which periods are scheduled for today
 * 2. Finding the active Period that matches the current time from today's scheduled periods
 * 3. Finding the student's enrolled ClassInstances that match the period by name
 * 4. Returns the period and class info for policy resolution
 *
 * @param {Object} school - School document with timezone
 * @param {ObjectId} studentMongoId - Student's MongoDB _id
 * @returns {Promise<Object>} { period, classInstance, enrollment }
 */
async function getCurrentEdLinkPeriod(school, studentMongoId) {
    const schoolTimeZone = school.timezone || 'America/New_York';
    const nowUtc = new Date();
    const currentTimeHHMM = formatInTimeZone(nowUtc, schoolTimeZone, 'HH:mm');
    const todayInSchoolTz = formatInTimeZone(nowUtc, schoolTimeZone, 'yyyy-MM-dd');
    const targetDateObj = new Date(todayInSchoolTz);

    // Step 1: Get today's Day entry to find scheduled periods
    const dayEntry = await Day.findOne({
        school_id: school._id,
        date: targetDateObj
    }).lean();

    if (!dayEntry || !dayEntry.period_ids || dayEntry.period_ids.length === 0) {
        // No school today or no periods scheduled
        return { period: null, classInstance: null, enrollment: null };
    }

    // Step 2: Find the current period from today's scheduled periods
    const currentPeriod = await Period.findOne({
        _id: { $in: dayEntry.period_ids },
        $or: [
            { school_id: school._id },
            { school_ids: school._id }
        ],
        start_time: { $lte: currentTimeHHMM },
        end_time: { $gt: currentTimeHHMM }
    }).populate('policy_id').lean();

    if (!currentPeriod) {
        return { period: null, classInstance: null, enrollment: null };
    }

    // Step 3: Get student's enrolled class instances
    const studentEnrollments = await Enrollment.find({
        person_id: studentMongoId,
        role: 'student',
        state: 'active'
    }).lean();

    if (!studentEnrollments.length) {
        return { period: currentPeriod, classInstance: null, enrollment: null };
    }

    const classInstanceIds = studentEnrollments.map(e => e.class_instance_id);

    // Step 4: Find student's class that matches this period by name (same as schedule endpoint)
    const matchingClassInstance = await ClassInstance.findOne({
        _id: { $in: classInstanceIds },
        period_names: currentPeriod.name,
        state: 'active'
    }).lean();

    if (!matchingClassInstance) {
        return { period: currentPeriod, classInstance: null, enrollment: null };
    }

    // Find the specific enrollment for this class
    const enrollment = studentEnrollments.find(
        e => e.class_instance_id.toString() === matchingClassInstance._id.toString()
    );

    return {
        period: currentPeriod,
        classInstance: matchingClassInstance,
        enrollment: enrollment || null
    };
}

/**
 * GET /api/policy/current
 *
 * Resolve current policy for authenticated student
 * Called by iOS app every 30 seconds to determine which apps to restrict
 *
 * Policy Resolution Priority (highest to lowest):
 * 1. Outside School Hours → allow all
 * 2. Non-Instructional Period (lunch, passing, etc.) → allow all
 * 3. No Period Active → allow all
 * 4. Emergency Override → allow all
 * 5. Teacher Exception (allow_all) → allow all
 * 6. Class-Wide Exception (allow_all) → allow all
 * 7. Teacher Exception (allow_specific) → merge with base policy
 * 8. Class-Wide Exception (allow_specific) → merge with base policy
 * 9. Base Policy → from ClassInstance.assigned_teacher_policy_id → ClassInstance.policy_id → Period.policy_id
 *
 * @auth Student JWT required
 * @returns {Object} Policy resolution result with status, rules, and metadata
 *
 * Response structure:
 * {
 *   status: 'allowed'|'restricted',
 *   reason: 'policy_in_effect'|'outside_school_hours'|'exception_active'|etc.,
 *   policyName: 'Period 1'|'Full Access Exception'|etc.,
 *   policyId: ObjectId|null,
 *   exceptionId: String|null,
 *   finalRules: { block: {...}, allow: {...} }|null,
 *   expiresAt: Date|null,
 *   allowedSSIDs: ['SchoolWiFi'],
 *   currentPeriod: { name, type, startTimeLocal, endTimeLocal, date }|null
 * }
 */
router.get('/current', authMiddleware, async (req, res) => {
    try {
        const { mongoId: studentMongoId, schoolMongoId } = req.user;
        const nowUtc = new Date();

        // Fetch school settings
        const school = await School.findById(schoolMongoId).select('timezone is_policy_override_active school_hours_start school_hours_end allowed_ssids').lean();

        if (!school) return res.status(404).json({ message: 'Associated school not found.' });

        // Check for emergency override (school-wide unrestricted mode)
        if (school.is_policy_override_active) {
            return res.status(200).json({ status: 'allowed', reason: 'emergency_override_active', policyName: 'Emergency Override Active' });
        }

        // Check for full exemption accommodation (complete bypass of all restrictions)
        const fullExemption = await StudentAccommodation.findOne({
            student_id: studentMongoId,
            accommodation_type: 'full_exemption',
            status: 'approved',
            effective_date: { $lte: nowUtc },
            expiry_date: { $gt: nowUtc }
        }).lean();

        if (fullExemption) {
            logger.info(`Student ${studentMongoId} has active full exemption accommodation. Forcing 'allowed'.`);
            return res.status(200).json({
                status: 'allowed',
                reason: 'full_exemption',
                policyName: 'Full Exemption Accommodation',
                accommodationId: fullExemption._id
            });
        }

        const schoolTimeZone = school.timezone;
        const currentTimeHHMM = formatInTimeZone(nowUtc, schoolTimeZone, 'HH:mm');
        const todayInSchoolTz = formatInTimeZone(nowUtc, schoolTimeZone, 'yyyy-MM-dd');

        // PRIORITY 2: Check if outside school hours (safety net)
        if (currentTimeHHMM < school.school_hours_start || currentTimeHHMM >= school.school_hours_end) {
            logger.debug(`Safety Net: Outside school hours (${currentTimeHHMM}). Forcing 'allowed'.`);
            return res.status(200).json({
                status: 'allowed',
                reason: 'outside_school_hours',
                policyName: 'Outside School Hours',
                policyId: null,
                exceptionId: null,
                finalRules: null,
                expiresAt: null,
                currentPeriod: null,
                schoolHours: { start: school.school_hours_start, end: school.school_hours_end, timezone: school.timezone }
            });
        }

        // We are inside school hours - get current period and class assignment
        const edlinkData = await getCurrentEdLinkPeriod(school, studentMongoId);
        const currentPeriod = edlinkData.period;
        const currentClassInstance = edlinkData.classInstance;
        let basePolicy = null;
        let periodName = null;

        if (currentPeriod) {
            periodName = currentPeriod.name;

            // PRIORITY 3: Check if period is non-instructional (lunch, passing, etc.)
            if (currentPeriod && ['passing', 'lunch', 'break', 'free'].includes(currentPeriod.type)) {
                logger.debug(`Safety Net: In non-instructional period ('${currentPeriod.type}'). Forcing 'allowed'.`);
                return res.status(200).json({
                    status: 'allowed',
                    reason: 'non_instructional_period',
                    policyName: currentPeriod.name,
                    policyId: null,
                    exceptionId: null,
                    finalRules: null,
                    expiresAt: null,
                    currentPeriod: {
                        name: currentPeriod.name,
                        type: currentPeriod.type,
                        startTimeLocal: currentPeriod.start_time,
                        endTimeLocal: currentPeriod.end_time,
                        date: todayInSchoolTz
                    },
                    schoolHours: { start: school.school_hours_start, end: school.school_hours_end, timezone: school.timezone }
                });
            }

            // Resolve base policy using 3-tier hierarchy:
            // 1. ClassInstance.assigned_teacher_policy_id (teacher's custom policy)
            // 2. ClassInstance.policy_id (admin class-level override)
            // 3. Period.policy_id (admin period default)
            if (edlinkData.classInstance?.assigned_teacher_policy_id) {
                // Teacher has assigned a custom policy to this class
                const teacherPolicy = await TeacherPolicy.findById(edlinkData.classInstance.assigned_teacher_policy_id).lean();
                if (teacherPolicy) {
                    basePolicy = {
                        _id: teacherPolicy._id,
                        name: teacherPolicy.name,
                        mode: teacherPolicy.mode,
                        rules: teacherPolicy.rules,
                        active: teacherPolicy.active
                    };
                    logger.debug(`Using teacher-assigned policy: ${basePolicy.name}`);
                }
            } else if (edlinkData.classInstance?.policy_id) {
                // Admin has set a class-specific policy override
                basePolicy = await Policy.findById(edlinkData.classInstance.policy_id).lean();
                logger.debug(`Using admin class-level policy override: ${basePolicy?.name}`);
            } else if (currentPeriod.policy_id) {
                // Use period's default policy (already populated from query)
                basePolicy = currentPeriod.policy_id;
                logger.debug(`Using period-assigned policy (admin default): ${basePolicy?.name}`);
            }

            if (!basePolicy) {
                // No policy assigned to this period or class - default to permissive
                logger.debug(`No policy assigned to period '${currentPeriod.name}'. Allowing all.`);
                return res.status(200).json({
                    status: 'allowed',
                    reason: 'no_policy_assigned',
                    policyName: `${currentPeriod.name} (No Policy)`,
                    policyId: null,
                    exceptionId: null,
                    finalRules: null,
                    expiresAt: null,
                    currentPeriod: {
                        name: currentPeriod.name,
                        type: currentPeriod.type,
                        startTimeLocal: currentPeriod.start_time,
                        endTimeLocal: currentPeriod.end_time,
                        date: todayInSchoolTz
                    },
                    schoolHours: { start: school.school_hours_start, end: school.school_hours_end, timezone: schoolTimeZone }
                });
            }
        } else {
            // No period active right now - student is between classes
            logger.debug('No period found. Allowing unrestricted access.');
            return res.status(200).json({
                status: 'allowed',
                reason: 'no_period_active',
                policyName: 'Between Classes',
                policyId: null,
                exceptionId: null,
                finalRules: null,
                expiresAt: null,
                currentPeriod: null,
                schoolHours: { start: school.school_hours_start, end: school.school_hours_end, timezone: schoolTimeZone }
            });
        }

        // Check for class-wide exception on the ClassInstance
        let classWideException = null;
        if (currentClassInstance?.class_wide_exception) {
            const now = new Date();
            if (new Date(currentClassInstance.class_wide_exception.expiry_time) > now) {
                classWideException = currentClassInstance.class_wide_exception;
                logger.debug(`Found active class-wide exception for class: ${currentClassInstance.name}`);
            }
        }

        // Check for active teacher exception for this specific student
        const activeException = await TeacherException.findOne({
            student_id: studentMongoId,
            expiry_time: { $gt: nowUtc }
        }).sort({ createdAt: -1 }); // Get most recent if multiple exist

        // Handle 'allow_all' exceptions (both individual and class-wide)
        if (activeException?.exception_type === 'allow_all') {
            return res.status(200).json({ status: 'allowed', reason: 'teacher_exception_allow_all', policyName: 'Teacher Exception (Allow All)' });
        }

        // Merge base policy with exception rules
        // Both class-wide AND individual exceptions can be active simultaneously and should be merged
        let finalRules = JSON.parse(JSON.stringify(basePolicy.rules)); // Deep copy to avoid mutation
        let policyName = currentClassInstance?.name || basePolicy.name;
        let exceptionId = null;
        let hasActiveException = false;

        // Check for allow_all exceptions first (either type grants full access)
        if (classWideException?.exception_type === 'allow_all') {
            return res.status(200).json({ status: 'allowed', reason: 'class_wide_exception_allow_all', policyName: 'Class Exception (Allow All)' });
        }
        if (activeException?.exception_type === 'allow_all') {
            return res.status(200).json({ status: 'allowed', reason: 'teacher_exception_allow_all', policyName: 'Teacher Exception (Allow All)' });
        }

        // Apply class-wide exception FIRST (if allow_specific)
        if (classWideException?.exception_type === 'allow_specific' && classWideException.rules) {
            hasActiveException = true;
            exceptionId = `class_${classWideException._id}`;
            policyName = `${policyName} (Class Override)`;

            // Merge class-wide exception's allowed categories with base policy
            const allowedCategories = new Set([...finalRules.allow.categoryKeys, ...(classWideException.rules.categoryKeys || [])]);
            finalRules.allow.categoryKeys = Array.from(allowedCategories);

            // Merge class-wide exception's allowed apps with base policy
            const allowedApps = new Set([...finalRules.allow.appKeys, ...(classWideException.rules.appKeys || [])]);
            finalRules.allow.appKeys = Array.from(allowedApps);
        }

        // ALSO apply individual exception (merges with class-wide, doesn't replace)
        if (activeException?.exception_type === 'allow_specific' && activeException.rules) {
            hasActiveException = true;
            exceptionId = activeException._id?.toString() || exceptionId;
            policyName = `${policyName} (Override Active)`;

            // Merge individual exception's allowed categories
            const allowedCategories = new Set([...finalRules.allow.categoryKeys, ...(activeException.rules.categoryKeys || [])]);
            finalRules.allow.categoryKeys = Array.from(allowedCategories);

            // Merge individual exception's allowed apps
            const allowedApps = new Set([...finalRules.allow.appKeys, ...(activeException.rules.appKeys || [])]);
            finalRules.allow.appKeys = Array.from(allowedApps);
        }

        // PRIORITY 8: Apply Student Accommodations (IEP/504, medical, assistive tech)
        // Accommodations are ADDITIVE ONLY - they can only add allowed apps/categories
        const activeAccommodations = await StudentAccommodation.findActiveForStudent(
            studentMongoId,
            currentPeriod?._id,
            currentClassInstance?._id
        );

        if (activeAccommodations.length > 0) {
            for (const accommodation of activeAccommodations) {
                // Merge accommodation's allowed categories
                if (accommodation.allowed_rules?.categoryKeys?.length > 0) {
                    const allowedCategories = new Set([
                        ...finalRules.allow.categoryKeys,
                        ...accommodation.allowed_rules.categoryKeys
                    ]);
                    finalRules.allow.categoryKeys = Array.from(allowedCategories);
                }

                // Merge accommodation's allowed apps
                if (accommodation.allowed_rules?.appKeys?.length > 0) {
                    const allowedApps = new Set([
                        ...finalRules.allow.appKeys,
                        ...accommodation.allowed_rules.appKeys
                    ]);
                    finalRules.allow.appKeys = Array.from(allowedApps);
                }
            }
            logger.debug(`Applied ${activeAccommodations.length} accommodation(s) for student ${studentMongoId}`);
        }

        // Determine final status based on whether there are blocking rules
        const finalStatus = (basePolicy.rules?.block?.appKeys?.length > 0 || basePolicy.rules?.block?.categoryKeys?.length > 0)
            ? 'restricted'
            : 'allowed';

        // Build currentPeriod response object
        const currentPeriodResponse = currentPeriod ? {
            name: periodName,
            type: currentPeriod.type,
            startTimeLocal: currentPeriod.start_time,
            endTimeLocal: currentPeriod.end_time,
            date: todayInSchoolTz
        } : null;

        // Return final policy resolution
        res.status(200).json({
            status: finalStatus,
            reason: 'policy_in_effect',
            policyName: periodName,
            policyId: basePolicy.policy_id,
            exceptionId: exceptionId,
            finalRules: finalRules,
            expiresAt: activeException ? activeException.expiry_time : null,
            allowedSSIDs: school.allowed_ssids || [],
            currentPeriod: currentPeriodResponse
        });

    } catch (error) {
        logger.error('Error fetching current policy', error);
        res.status(500).json({ message: "Server error fetching current policy." });
    }
});

/**
 * GET /api/policy/scheduled
 *
 * Get full day's scheduled policies for authenticated student
 * Called by iOS app to set up DeviceActivityMonitor schedules for the entire day
 *
 * This endpoint returns ALL periods for today with their pre-resolved policies,
 * allowing the iOS app to schedule each period with the correct restrictions
 * without needing to call back to the server during period transitions.
 *
 * Policy Resolution (per period):
 * 1. Find student's enrolled class for this period (by period_names match)
 * 2. Resolve effective policy: teacher policy → class policy → period policy
 * 3. Apply any active exceptions
 *
 * @auth Student JWT required
 * @returns {Object} Full day's schedule with pre-resolved policies
 */
router.get('/scheduled', authMiddleware, async (req, res) => {
    try {
        const { mongoId: studentMongoId, schoolMongoId } = req.user;
        const nowUtc = new Date();

        // Verify device enrollment is still active (catches reset onboarding scenarios)
        const activeEnrollment = await DeviceEnrollment.findOne({
            user_id: studentMongoId,
            enrollment_status: 'active'
        }).lean();

        if (!activeEnrollment) {
            logger.info(`No active enrollment for student ${studentMongoId}.`);
            return res.status(403).json({
                message: 'Device enrollment not found or has been reset. Please re-enroll your device.',
                code: 'ENROLLMENT_RESET'
            });
        }

        // Fetch school settings (including geo_boundary for geofencing)
        const school = await School.findById(schoolMongoId)
            .select('timezone is_policy_override_active school_hours_start school_hours_end allowed_ssids geo_boundary')
            .lean();

        if (!school) {
            return res.status(404).json({ message: 'Associated school not found.' });
        }

        const schoolTimeZone = school.timezone || 'America/New_York';
        const todayInSchoolTz = formatInTimeZone(nowUtc, schoolTimeZone, 'yyyy-MM-dd');
        const targetDateObj = new Date(todayInSchoolTz);

        // Check for emergency override (school-wide unrestricted mode)
        if (school.is_policy_override_active) {
            return res.status(200).json({
                scheduled_policies: [],
                active_exception: null,
                emergency_override: true,
                school_hours: {
                    start: school.school_hours_start,
                    end: school.school_hours_end,
                    timezone: schoolTimeZone
                },
                date: todayInSchoolTz,
                geo_boundary: school.geo_boundary || null
            });
        }

        // Check for full exemption accommodation (complete bypass of all restrictions)
        const fullExemption = await StudentAccommodation.findOne({
            student_id: studentMongoId,
            accommodation_type: 'full_exemption',
            status: 'approved',
            effective_date: { $lte: nowUtc },
            expiry_date: { $gt: nowUtc }
        }).lean();

        if (fullExemption) {
            logger.info(`Student ${studentMongoId} has active full exemption accommodation.`);
            return res.status(200).json({
                scheduled_policies: [],
                active_exception: null,
                full_exemption: true,
                accommodation_id: fullExemption._id,
                school_hours: {
                    start: school.school_hours_start,
                    end: school.school_hours_end,
                    timezone: schoolTimeZone
                },
                date: todayInSchoolTz,
                geo_boundary: school.geo_boundary || null
            });
        }

        // Get today's Day entry
        const dayEntry = await Day.findOne({
            school_id: school._id,
            date: targetDateObj
        }).lean();

        if (!dayEntry || !dayEntry.period_ids || dayEntry.period_ids.length === 0) {
            // No school today
            return res.status(200).json({
                scheduled_policies: [],
                active_exception: null,
                emergency_override: false,
                school_hours: {
                    start: school.school_hours_start,
                    end: school.school_hours_end,
                    timezone: schoolTimeZone
                },
                date: todayInSchoolTz,
                no_school: true,
                geo_boundary: school.geo_boundary || null
            });
        }

        // Get all periods for today with their policies
        const periods = await Period.find({
            _id: { $in: dayEntry.period_ids },
            $or: [
                { school_id: school._id },
                { school_ids: school._id }
            ]
        })
            .populate('policy_id')
            .sort({ start_time: 1 })
            .lean();

        // Get student's enrollments
        const studentEnrollments = await Enrollment.find({
            person_id: studentMongoId,
            role: 'student',
            state: 'active'
        }).lean();

        const classInstanceIds = studentEnrollments.map(e => e.class_instance_id);

        // Get all class instances the student is enrolled in
        const classInstances = await ClassInstance.find({
            _id: { $in: classInstanceIds },
            state: 'active'
        })
            .populate('policy_id')
            .populate('assigned_teacher_policy_id')
            .lean();

        // Create a map of period name -> class instance for quick lookup
        const periodToClassMap = new Map();
        classInstances.forEach(ci => {
            if (ci.period_names) {
                ci.period_names.forEach(periodName => {
                    periodToClassMap.set(periodName, ci);
                });
            }
        });

        // Check for active teacher exception
        const activeException = await TeacherException.findOne({
            student_id: studentMongoId,
            exception_type: { $in: ['allow_all', 'allow_specific'] },
            expiry_time: { $gt: nowUtc }
        }).sort({ createdAt: -1 }).lean();

        // Fetch all active accommodations for this student (IEP/504, medical, assistive tech)
        const allActiveAccommodations = await StudentAccommodation.find({
            student_id: studentMongoId,
            status: 'approved',
            effective_date: { $lte: nowUtc },
            expiry_date: { $gt: nowUtc }
        }).lean();

        // Build scheduled policies for each period
        const scheduledPolicies = periods.map(period => {
            const classInstance = periodToClassMap.get(period.name);

            // Determine if this is an instructional period
            const isNonInstructional = ['passing', 'lunch', 'break', 'free'].includes(period.type);

            // Resolve effective policy using 3-tier hierarchy
            let effectivePolicy = null;
            let policySource = null;

            if (!isNonInstructional) {
                if (classInstance?.assigned_teacher_policy_id) {
                    effectivePolicy = classInstance.assigned_teacher_policy_id;
                    policySource = 'teacher';
                } else if (classInstance?.policy_id) {
                    effectivePolicy = classInstance.policy_id;
                    policySource = 'class';
                } else if (period.policy_id) {
                    effectivePolicy = period.policy_id;
                    policySource = 'period';
                }
            }

            // Build final rules (considering both class-wide and individual exceptions)
            // Exceptions are MERGED, not replaced - both can be active simultaneously
            let finalRules = null;
            let isRestricted = false;
            let exceptionApplied = false;

            if (effectivePolicy && effectivePolicy.rules) {
                finalRules = JSON.parse(JSON.stringify(effectivePolicy.rules));
                isRestricted = (finalRules.block?.appKeys?.length > 0 || finalRules.block?.categoryKeys?.length > 0);

                // Check for class-wide exception FIRST (applies to whole class)
                if (classInstance?.class_wide_exception) {
                    const classException = classInstance.class_wide_exception;
                    if (new Date(classException.expiry_time) > nowUtc) {
                        exceptionApplied = true;

                        if (classException.exception_type === 'allow_all') {
                            isRestricted = false;
                            finalRules = null;
                        } else if (classException.exception_type === 'allow_specific' && classException.rules) {
                            const allowedCategories = new Set([
                                ...(finalRules.allow?.categoryKeys || []),
                                ...(classException.rules.categoryKeys || [])
                            ]);
                            const allowedApps = new Set([
                                ...(finalRules.allow?.appKeys || []),
                                ...(classException.rules.appKeys || [])
                            ]);
                            finalRules.allow.categoryKeys = Array.from(allowedCategories);
                            finalRules.allow.appKeys = Array.from(allowedApps);
                        }
                    }
                }

                // ALSO apply individual exception (merges with class-wide, doesn't replace)
                if (activeException && finalRules) {
                    exceptionApplied = true;

                    if (activeException.exception_type === 'allow_all') {
                        // Allow all - no restrictions
                        isRestricted = false;
                        finalRules = null;
                    } else if (activeException.exception_type === 'allow_specific' && activeException.rules) {
                        // Merge exception's allowed items with current rules
                        const allowedCategories = new Set([
                            ...(finalRules.allow?.categoryKeys || []),
                            ...(activeException.rules.categoryKeys || [])
                        ]);
                        const allowedApps = new Set([
                            ...(finalRules.allow?.appKeys || []),
                            ...(activeException.rules.appKeys || [])
                        ]);
                        finalRules.allow.categoryKeys = Array.from(allowedCategories);
                        finalRules.allow.appKeys = Array.from(allowedApps);
                    }
                } else if (activeException && !finalRules) {
                    // Class-wide was allow_all, individual exception doesn't matter
                    exceptionApplied = true;
                }

                // Apply student accommodations (IEP/504, medical, assistive tech)
                // Accommodations are ADDITIVE ONLY - they can only add allowed apps/categories
                if (finalRules && allActiveAccommodations.length > 0) {
                    // Filter accommodations that apply to this period
                    const applicableAccommodations = allActiveAccommodations.filter(acc => {
                        if (acc.applies_to_all_periods) return true;
                        if (acc.period_ids?.some(p => p.toString() === period._id.toString())) return true;
                        if (classInstance && acc.class_instance_ids?.some(c => c.toString() === classInstance._id.toString())) return true;
                        return false;
                    });

                    for (const accommodation of applicableAccommodations) {
                        // Merge accommodation's allowed categories
                        if (accommodation.allowed_rules?.categoryKeys?.length > 0) {
                            const allowedCategories = new Set([
                                ...(finalRules.allow?.categoryKeys || []),
                                ...accommodation.allowed_rules.categoryKeys
                            ]);
                            finalRules.allow.categoryKeys = Array.from(allowedCategories);
                        }

                        // Merge accommodation's allowed apps
                        if (accommodation.allowed_rules?.appKeys?.length > 0) {
                            const allowedApps = new Set([
                                ...(finalRules.allow?.appKeys || []),
                                ...accommodation.allowed_rules.appKeys
                            ]);
                            finalRules.allow.appKeys = Array.from(allowedApps);
                        }
                    }
                }
            }

            return {
                period_id: period._id.toString(),
                period_name: period.name,
                period_type: period.type,
                start_time: period.start_time,
                end_time: period.end_time,
                is_restricted: isRestricted,
                policy_name: effectivePolicy?.name || null,
                policy_source: policySource,
                final_rules: finalRules,
                class_name: classInstance?.name || null,
                exception_applied: exceptionApplied
            };
        });

        // Build active exception info for response (individual exceptions)
        let activeExceptionInfo = null;
        if (activeException) {
            activeExceptionInfo = {
                type: activeException.exception_type,
                reason: formatExceptionReason(activeException),
                expires_at: activeException.expiry_time,
                rules: activeException.exception_type === 'allow_specific' ? activeException.rules : null
            };
        }

        // Find any active class-wide exceptions and get the earliest expiry time
        // This allows iOS to schedule the exception expiry for instant re-restriction
        let classWideExceptionInfo = null;
        const activeClassWideExceptions = classInstances
            .filter(ci => ci.class_wide_exception && new Date(ci.class_wide_exception.expiry_time) > nowUtc)
            .map(ci => ci.class_wide_exception);

        if (activeClassWideExceptions.length > 0) {
            // Get the earliest expiry time across all class-wide exceptions
            const earliestExpiry = activeClassWideExceptions.reduce((earliest, exc) => {
                const expiryTime = new Date(exc.expiry_time);
                return !earliest || expiryTime < earliest ? expiryTime : earliest;
            }, null);

            const firstException = activeClassWideExceptions[0];
            classWideExceptionInfo = {
                type: firstException.exception_type,
                reason: formatExceptionReason(firstException),
                expires_at: earliestExpiry,
                rules: firstException.exception_type === 'allow_specific' ? firstException.rules : null
            };
        }

        // Use the exception with the EARLIEST expiry time for iOS scheduling
        // When it expires, iOS will re-sync and get updated state
        let effectiveException = null;
        if (activeExceptionInfo && classWideExceptionInfo) {
            // Both exist - use the one expiring soonest
            const individualExpiry = new Date(activeExceptionInfo.expires_at);
            const classWideExpiry = new Date(classWideExceptionInfo.expires_at);
            effectiveException = individualExpiry <= classWideExpiry ? activeExceptionInfo : classWideExceptionInfo;
        } else {
            effectiveException = activeExceptionInfo || classWideExceptionInfo;
        }

        res.status(200).json({
            scheduled_policies: scheduledPolicies,
            active_exception: effectiveException,
            emergency_override: false,
            school_hours: {
                start: school.school_hours_start,
                end: school.school_hours_end,
                timezone: schoolTimeZone
            },
            date: todayInSchoolTz,
            allowed_ssids: school.allowed_ssids || [],
            geo_boundary: school.geo_boundary || null
        });

    } catch (error) {
        logger.error('Error fetching scheduled policies', error);
        res.status(500).json({ message: "Server error fetching scheduled policies." });
    }
});

/**
 * GET /api/policy/domain-map
 *
 * Returns the global domain-to-category mapping used by PawseTunnel
 * for DNS-based compliance monitoring. Supports ETag caching —
 * client sends If-None-Match with cached version, receives 304 if unchanged.
 *
 * @access Student only (JWT auth)
 */
router.get('/domain-map', authMiddleware, async (req, res) => {
    try {
        const domainMap = await DomainCategoryMap.findOne().lean();
        if (!domainMap) {
            return res.status(404).json({ message: 'Domain map not configured.' });
        }

        // ETag support — client can cache and only re-fetch when version changes
        const etag = `"${domainMap.version}"`;
        if (req.headers['if-none-match'] === etag) {
            return res.status(304).end();
        }

        res.set('ETag', etag);
        res.status(200).json({
            version: domainMap.version,
            categories: domainMap.categories
        });
    } catch (error) {
        logger.error('Error fetching domain map', error);
        res.status(500).json({ message: 'Server error.' });
    }
});

module.exports = router;

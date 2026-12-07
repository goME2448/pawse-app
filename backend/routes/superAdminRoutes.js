/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file superAdminRoutes.js
 * @description Super admin endpoints - district management and global settings
 * @route /api/super-admin
 */

const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');

const authMiddleware = require('../middleware/authMiddleware');
const { isSuperAdmin } = require('../middleware/roleMiddleware');

const User = require('../models/User');
const School = require('../models/School');
const District = require('../models/District');
const AuditLog = require('../models/AuditLog');
const emailService = require('../services/emailService');
const { seedRecommendedPolicies } = require('../services/policyTemplates');
const crypto = require('crypto')
const logger = require('../utils/logger')('SuperAdmin');
const { compareByName } = require('../utils/fieldEncryption');
const DeviceEnrollment = require('../models/DeviceEnrollment');
const EdLinkIntegration = require('../models/EdLinkIntegration');
const { formatInTimeZone } = require('date-fns-tz');

/**
 * Checks if a school is currently in session based on its timezone and configured hours.
 */
function isSchoolInSession(school, now) {
    if (!school.timezone || !school.school_hours_start || !school.school_hours_end) return false;
    const timeInSchoolTz = formatInTimeZone(now, school.timezone, 'HH:mm');
    return timeInSchoolTz >= school.school_hours_start && timeInSchoolTz < school.school_hours_end;
}

/**
 * Computes health status for a school based on four dimensions.
 * Worst dimension wins (any red → school is red).
 */
function computeSchoolHealth({ complianceRate, syncAgeHours, syncStatus, hasEdLink, heartbeatRate, enrollmentRate, isInSession }) {
    const reasons = [];
    let worst = 'healthy';

    if (complianceRate !== null) {
        if (complianceRate < 70) { reasons.push('compliance'); worst = 'issues'; }
        else if (complianceRate < 85) { reasons.push('compliance'); if (worst !== 'issues') worst = 'warning'; }
    }

    if (hasEdLink) {
        if (syncStatus === 'error' || syncAgeHours > 48) {
            reasons.push('sync'); worst = 'issues';
        } else if (syncStatus === 'paused' || syncStatus === 'disconnected' || syncAgeHours > 12) {
            reasons.push('sync'); if (worst !== 'issues') worst = 'warning';
        }
    }

    if (isInSession && heartbeatRate !== null) {
        if (heartbeatRate < 80) { reasons.push('heartbeat'); worst = 'issues'; }
        else if (heartbeatRate < 90) { reasons.push('heartbeat'); if (worst !== 'issues') worst = 'warning'; }
    }

    if (enrollmentRate !== null) {
        if (enrollmentRate < 80) { reasons.push('enrollment'); worst = 'issues'; }
        else if (enrollmentRate < 90) { reasons.push('enrollment'); if (worst !== 'issues') worst = 'warning'; }
    }

    return { status: worst, statusReasons: reasons };
}

router.use(authMiddleware, isSuperAdmin);

/**
 * @route   GET /api/super-admin/stats
 * @desc    Get platform statistics (districts, schools, admins, students)
 * @access  Private (super admin only)
 * @returns {200} Object with platform counts
 * @returns {500} If server error
 */
router.get('/stats', async (req, res) => {
    try {
        const [districtCount, schoolCount, adminCount, studentCount] = await Promise.all([
            District.countDocuments(),
            School.countDocuments(),
            User.countDocuments({ user_type: 'admin', account_status: 'active' }),
            User.countDocuments({ user_type: 'student', account_status: 'active' })
        ]);

        res.status(200).json({
            districts: districtCount,
            schools: schoolCount,
            activeAdmins: adminCount,
            activeStudents: studentCount,
        });

    } catch (error) {
        logger.error('Error fetching platform stats', error);
        res.status(500).json({ message: 'Server error fetching platform statistics.' });
    }
});

/**
 * @route   GET /api/super-admin/audit-logs
 * @desc    Get audit logs for super admin actions
 * @access  Private (super admin only)
 * @param   {number} limit - Max number of logs to return (default: 20)
 * @returns {200} Array of audit logs with user population
 * @returns {500} If server error
 */
router.get('/audit-logs', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit, 10) || 20;

        const superAdmins = await User.find({ user_type: 'super_admin' }).select('_id').lean();
        const superAdminIds = superAdmins.map(admin => admin._id);

        const logs = await AuditLog.find({
            performing_user_id: { $in: superAdminIds }
        })
            .sort({ timestamp_utc: -1 })
            .limit(limit)
            .populate('performing_user_id', 'first_name last_name email_address')
            .populate('target_user_id', 'first_name last_name email_address')
            .lean();
            
        res.status(200).json(logs);
    } catch (error) {
        logger.error('Error fetching super admin audit logs', error);
        res.status(500).json({ message: 'Server error fetching audit logs.' });
    }
});

/**
 * @route   GET /api/super-admin/platform-health
 * @desc    Comprehensive platform health data for Command Center dashboard
 * @access  Private (super admin only)
 * @returns {200} Platform metrics, school health, trends, activity
 * @returns {500} If server error
 */
router.get('/platform-health', async (req, res) => {
    try {
        const now = new Date();
        const thirtyMinAgo = new Date(now.getTime() - 30 * 60 * 1000);
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        const [
            enrollmentStats,
            studentStats,
            studentsThisMonth,
            schools,
            edlinkIntegrations,
            superAdmins
        ] = await Promise.all([
            DeviceEnrollment.aggregate([
                { $match: { enrollment_status: 'active' } },
                { $group: {
                    _id: '$school_id',
                    totalDevices: { $sum: 1 },
                    compliant: { $sum: { $cond: [{ $eq: ['$current_compliance_status.status', 'Compliant'] }, 1, 0] } },
                    warning: { $sum: { $cond: [{ $eq: ['$current_compliance_status.status', 'Warning'] }, 1, 0] } },
                    nonCompliant: { $sum: { $cond: [{ $eq: ['$current_compliance_status.status', 'Non-Compliant'] }, 1, 0] } },
                    setupComplete: { $sum: { $cond: [{ $ne: ['$last_heartbeat_utc', null] }, 1, 0] } },
                    recentHeartbeat: { $sum: { $cond: [{ $gte: ['$last_heartbeat_utc', thirtyMinAgo] }, 1, 0] } },
                    latestHeartbeat: { $max: '$last_heartbeat_utc' },
                    firstEnrolled: { $min: '$createdAt' }
                }}
            ]),

            User.aggregate([
                { $match: { user_type: 'student', account_status: { $nin: ['deactivated', 'suspended'] } } },
                { $group: { _id: '$school_id', count: { $sum: 1 } } }
            ]),

            User.countDocuments({
                user_type: 'student',
                account_status: { $nin: ['deactivated', 'suspended'] },
                createdAt: { $gte: startOfMonth }
            }),

            School.find({ active: true })
                .populate('district_id', 'district_name')
                .select('school_name district_id timezone school_hours_start school_hours_end')
                .lean(),

            EdLinkIntegration.find({})
                .select('school_id school_ids last_sync_at sync_status')
                .lean(),

            User.find({ user_type: 'super_admin' }).select('_id').lean()
        ]);

        // Fetch recent activity (depends on superAdmins result)
        const recentActivity = await AuditLog.find({
            $or: [
                { performing_user_id: { $in: superAdmins.map(a => a._id) } },
                { performing_user_id: null }
            ]
        })
            .sort({ timestamp_utc: -1 })
            .limit(10)
            .populate('performing_user_id', 'first_name last_name user_id')
            .lean();

        // --- Build lookup maps ---
        const enrollmentBySchool = new Map();
        for (const e of enrollmentStats) {
            enrollmentBySchool.set(e._id.toString(), e);
        }

        const studentsBySchool = new Map();
        for (const s of studentStats) {
            studentsBySchool.set(s._id.toString(), s.count);
        }

        const edlinkBySchool = new Map();
        for (const integration of edlinkIntegrations) {
            const schoolIds = [
                ...(integration.school_id ? [integration.school_id.toString()] : []),
                ...(integration.school_ids || []).map(id => id.toString())
            ];
            for (const sid of schoolIds) {
                edlinkBySchool.set(sid, integration);
            }
        }

        // --- Compute per-school health ---
        let platformCompliant = 0, platformEnforceable = 0;
        let totalDevices = 0, totalSetupComplete = 0;
        let heartbeatNumerator = 0, heartbeatDenominator = 0;
        let schoolsNewThisMonth = 0;
        const attentionBreakdown = { compliance: 0, sync: 0, heartbeat: 0, enrollment: 0 };

        const schoolRows = schools.map(school => {
            const sid = school._id.toString();
            const enrollment = enrollmentBySchool.get(sid) || {
                totalDevices: 0, compliant: 0, warning: 0, nonCompliant: 0,
                setupComplete: 0, recentHeartbeat: 0, latestHeartbeat: null, firstEnrolled: null
            };
            const students = studentsBySchool.get(sid) || 0;
            const edlink = edlinkBySchool.get(sid) || null;
            const inSession = isSchoolInSession(school, now);

            const enforceable = enrollment.compliant + enrollment.warning + enrollment.nonCompliant;
            const complianceRate = enforceable > 0
                ? Math.round((enrollment.compliant / enforceable) * 100) : null;

            const syncAgeHours = edlink?.last_sync_at
                ? (now - new Date(edlink.last_sync_at)) / (1000 * 60 * 60) : null;

            const heartbeatRate = (inSession && enrollment.totalDevices > 0)
                ? Math.round((enrollment.recentHeartbeat / enrollment.totalDevices) * 100) : null;

            const enrollmentRate = students > 0
                ? Math.round((enrollment.totalDevices / students) * 100) : null;

            const { status, statusReasons } = computeSchoolHealth({
                complianceRate,
                syncAgeHours: syncAgeHours ?? Infinity,
                syncStatus: edlink?.sync_status,
                hasEdLink: !!edlink,
                heartbeatRate,
                enrollmentRate,
                isInSession: inSession
            });

            platformCompliant += enrollment.compliant;
            platformEnforceable += enforceable;
            totalDevices += enrollment.totalDevices;
            totalSetupComplete += enrollment.setupComplete;
            if (inSession) {
                heartbeatNumerator += enrollment.recentHeartbeat;
                heartbeatDenominator += enrollment.totalDevices;
            }
            if (enrollment.firstEnrolled && enrollment.firstEnrolled >= startOfMonth) {
                schoolsNewThisMonth++;
            }

            if (status !== 'healthy') {
                for (const reason of statusReasons) {
                    attentionBreakdown[reason]++;
                }
            }

            return {
                id: school._id,
                name: school.school_name,
                districtName: school.district_id?.district_name || 'Unknown',
                students,
                devices: enrollment.totalDevices,
                deviceRate: enrollmentRate,
                complianceRate,
                lastSyncAt: edlink?.last_sync_at || null,
                syncStatus: edlink?.sync_status || null,
                lastHeartbeat: enrollment.latestHeartbeat || null,
                status,
                statusReasons
            };
        });

        const statusOrder = { issues: 0, warning: 1, healthy: 2 };
        schoolRows.sort((a, b) => (statusOrder[a.status] ?? 3) - (statusOrder[b.status] ?? 3));

        // --- Platform-wide metrics ---
        const totalStudents = studentStats.reduce((sum, s) => sum + s.count, 0);
        const activeSchools = schools.length;
        const platformComplianceRate = platformEnforceable > 0
            ? Math.round((platformCompliant / platformEnforceable) * 100) : null;
        const platformHeartbeatRate = heartbeatDenominator > 0
            ? Math.round((heartbeatNumerator / heartbeatDenominator) * 100) : null;
        const needsAttention = schoolRows.filter(s => s.status !== 'healthy').length;

        // --- Category mapping for activity feed ---
        const categoryMap = {
            SUPER_ADMIN_CREATE_ADMIN: 'config',
            SUPER_ADMIN_UPDATE_ADMIN: 'config',
            SUPER_ADMIN_DELETE_ADMIN: 'config',
            SUPER_ADMIN_UPDATE_SCHOOL: 'config',
            ADMIN_UPDATE_SCHOOL_SETTINGS: 'config',
            SUPER_ADMIN_CREATE_DISTRICT: 'growth',
            SUPER_ADMIN_CREATE_SCHOOL: 'growth',
            EDLINK_SYNC_TRIGGERED: 'success',
            PASSWORD_RESET_COMPLETED: 'success',
            EMERGENCY_OVERRIDE_ACTIVATED: 'warning',
            EMERGENCY_OVERRIDE_DEACTIVATED: 'warning',
            SUPER_ADMIN_DELETE_SCHOOL: 'warning',
            SUPER_ADMIN_DELETE_DISTRICT: 'warning',
        };

        const formattedActivity = recentActivity.map(log => ({
            action: log.action_type,
            details: log.details || {},
            actorId: log.performing_user_id?._id || null,
            actorUserId: log.performing_user_id?.user_id || null,
            actorName: log.performing_user_id
                ? `${log.performing_user_id.first_name} ${log.performing_user_id.last_name}`
                : null,
            timestamp: log.timestamp_utc,
            category: categoryMap[log.action_type] || 'default'
        }));

        // --- Build response ---
        res.status(200).json({
            metrics: {
                activeSchools,
                activeSchoolsDelta: schoolsNewThisMonth,
                totalStudents,
                totalStudentsDelta: studentsThisMonth,
                complianceRate: platformComplianceRate,
                complianceRateDelta: null,
                enrolledDevices: totalDevices,
                deviceEnrollmentRate: totalStudents > 0
                    ? Math.round((totalDevices / totalStudents) * 100) : 0,
                heartbeatRate: platformHeartbeatRate,
                needsAttention,
                attentionBreakdown
            },
            schools: schoolRows,
            complianceTrend: {
                today: platformComplianceRate,
                history: null
            },
            onboardingFunnel: {
                students: totalStudents,
                devicesEnrolled: totalDevices,
                setupComplete: totalSetupComplete
            },
            recentActivity: formattedActivity
        });

    } catch (error) {
        logger.error('Error fetching platform health data', error);
        res.status(500).json({ message: 'Server error fetching platform health data.' });
    }
});

/**
 * @route   POST /api/super-admin/districts
 * @desc    Create a new district
 * @access  Private (super admin only)
 * @param   {string} district_name - Name of the district
 * @returns {201} Created district object
 * @returns {400} If district_name missing
 * @returns {500} If server error
 * @note    Logs action to audit log
 */
router.post('/districts', async (req, res) => {
    try {
        const { district_name } = req.body;
        if (!district_name) {
            return res.status(400).json({ message: 'District name is required.' });
        }
        const newDistrict = new District({ district_name });
        await newDistrict.save();

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            action_type: 'SUPER_ADMIN_CREATE_DISTRICT',
            details: { districtName: newDistrict.district_name, districtId: newDistrict._id }
        }).save();

        res.status(201).json(newDistrict);
    } catch (error) {
        logger.error('Error creating district', error);
        res.status(500).json({ message: 'Server error creating district.' });
    }
});

/**
 * @route   GET /api/super-admin/districts
 * @desc    Get all districts
 * @access  Private (super admin only)
 * @returns {200} Array of districts sorted by name
 * @returns {500} If server error
 */
router.get('/districts', async (req, res) => {
    try {
        const districts = await District.find().sort({ district_name: 1 });
        res.status(200).json(districts);
    } catch (error) {
        logger.error('Error fetching districts', error);
        res.status(500).json({ message: 'Server error fetching districts.' });
    }
});

/**
 * @route   PUT /api/super-admin/districts/:id
 * @desc    Update district information
 * @access  Private (super admin only)
 * @param   {string} district_name - Updated district name
 * @returns {200} Updated district object
 * @returns {400} If district_name missing
 * @returns {404} If district not found
 * @returns {500} If server error
 * @note    Logs action to audit log
 */
router.put('/districts/:id', async (req, res) => {
    try {
        const { district_name } = req.body;
        if (!district_name) return res.status(400).json({ message: 'District name is required.' });

        const updatedDistrict = await District.findByIdAndUpdate(req.params.id, { district_name }, { new: true });
        if (!updatedDistrict) return res.status(404).json({ message: 'District not found.' });

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            action_type: 'SUPER_ADMIN_UPDATE_DISTRICT',
            details: { districtName: updatedDistrict.district_name, districtId: updatedDistrict._id }
        }).save();

        res.status(200).json(updatedDistrict);
    } catch (error) {
        logger.error('Error updating district', error);
        res.status(500).json({ message: 'Server error updating district.' });
    }
});

/**
 * @route   DELETE /api/super-admin/districts/:id
 * @desc    Delete a district (with validation)
 * @access  Private (super admin only)
 * @returns {204} District deleted successfully
 * @returns {404} If district not found
 * @returns {409} If district has associated schools
 * @returns {500} If server error
 * @note    Prevents deletion if schools are linked - requires re-assignment first
 * @note    Logs action to audit log
 */
router.delete('/districts/:id', async (req, res) => {
    try {
        const districtId = req.params.id;
        // Smart Deletion Check: Ensure no schools are linked to this district
        const associatedSchools = await School.find({ district_id: districtId });
        if (associatedSchools.length > 0) {
            return res.status(409).json({ message: `Cannot delete district. It is associated with ${associatedSchools.length} school(s). Please re-assign or delete them first.` });
        }

        const deletedDistrict = await District.findByIdAndDelete(districtId);
        if (!deletedDistrict) return res.status(404).json({ message: 'District not found.' });

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            action_type: 'SUPER_ADMIN_DELETE_DISTRICT',
            details: { districtName: deletedDistrict.district_name, districtId: deletedDistrict._id }
        }).save();

        res.status(204).send();
    } catch (error) {
        logger.error('Error deleting district', error);
        res.status(500).json({ message: 'Server error deleting district.' });
    }
});

/**
 * @route   POST /api/super-admin/schools
 * @desc    Create a new school
 * @access  Private (super admin only)
 * @param   {string} district_id - District MongoDB ID
 * @param   {string} school_name - School name
 * @param   {string} timezone - School timezone
 * @param   {string} school_hours_start - Start time (HH:MM format)
 * @param   {string} school_hours_end - End time (HH:MM format)
 * @returns {201} Created school object
 * @returns {400} If required fields missing
 * @returns {500} If server error
 * @note    Logs action to audit log
 */
router.post('/schools', async (req, res) => {
    try {
        const { district_id, school_name, timezone, school_hours_start, school_hours_end } = req.body;
        if (!district_id || !school_name || !timezone || !school_hours_start || !school_hours_end) {
            return res.status(400).json({ message: 'Missing required fields for school creation.' });
        }
        const newSchool = new School({ district_id, school_name, timezone, school_hours_start, school_hours_end });
        await newSchool.save();

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            school_id: newSchool._id,
            action_type: 'SUPER_ADMIN_CREATE_SCHOOL',
            details: { schoolName: newSchool.school_name, schoolId: newSchool._id }
        }).save();

        // Seed recommended policy templates for the new school
        try {
            await seedRecommendedPolicies(newSchool._id);
        } catch (policyError) {
            logger.error(`Failed to seed policies for school ${newSchool._id}: ${policyError.message}`);
        }

        res.status(201).json(newSchool);
    } catch (error) {
        logger.error('Error creating school', error);
        res.status(500).json({ message: 'Server error creating school.' });
    }
});

/**
 * @route   GET /api/super-admin/schools
 * @desc    Get all schools with district information
 * @access  Private (super admin only)
 * @returns {200} Array of schools sorted by name with district population
 * @returns {500} If server error
 */
router.get('/schools', async (req, res) => {
    try {
        const schools = await School.find()
            .select('school_name school_id timezone district_id active')
            .populate('district_id', 'district_name')
            .sort({ school_name: 1 });
        res.status(200).json(schools);
    } catch (error) {
        logger.error('Error fetching schools', error);
        res.status(500).json({ message: 'Server error fetching schools.' });
    }
});

/**
 * @route   PUT /api/super-admin/schools/:id
 * @desc    Update school information
 * @access  Private (super admin only)
 * @returns {200} Updated school object
 * @returns {404} If school not found
 * @returns {500} If server error
 * @note    Logs action to audit log with change details
 */
router.put('/schools/:id', async (req, res) => {
    try {
        const allowedFields = ['school_name', 'district_id', 'timezone', 'school_hours_start', 'school_hours_end', 'active', 'geo_boundary'];
        const updateData = {};
        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updateData[field] = req.body[field];
            }
        }
        const updatedSchool = await School.findByIdAndUpdate(req.params.id, updateData, { new: true });
        if (!updatedSchool) return res.status(404).json({ message: 'School not found.' });

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            school_id: updatedSchool._id,
            action_type: 'SUPER_ADMIN_UPDATE_SCHOOL',
            details: { schoolName: updatedSchool.school_name, schoolId: updatedSchool._id, changes: req.body }
        }).save();

        res.status(200).json(updatedSchool);
    } catch (error) {
        logger.error('Error updating school', error);
        res.status(500).json({ message: 'Server error updating school.' });
    }
});

/**
 * @route   DELETE /api/super-admin/schools/:id
 * @desc    Delete a school (with validation)
 * @access  Private (super admin only)
 * @returns {204} School deleted successfully
 * @returns {404} If school not found
 * @returns {409} If school has associated users
 * @returns {500} If server error
 * @note    Prevents deletion if users are linked - requires re-assignment first
 * @note    Logs action to audit log
 */
router.delete('/schools/:id', async (req, res) => {
    try {
        const schoolId = req.params.id;
        // Smart Deletion Check: Ensure no users are linked to this school
        const associatedUsers = await User.find({ school_id: schoolId });
        if (associatedUsers.length > 0) {
            return res.status(409).json({ message: `Cannot delete school. It is associated with ${associatedUsers.length} user(s). Please re-assign or delete them first.` });
        }

        const deletedSchool = await School.findByIdAndDelete(schoolId);
        if (!deletedSchool) return res.status(404).json({ message: 'School not found.' });

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            action_type: 'SUPER_ADMIN_DELETE_SCHOOL',
            details: { schoolName: deletedSchool.school_name, schoolId: deletedSchool._id }
        }).save();

        res.status(204).send();
    } catch (error) {
        logger.error('Error deleting school', error);
        res.status(500).json({ message: 'Server error deleting school.' });
    }
});

/**
 * @route   POST /api/super-admin/admins
 * @desc    Create new admin user and send invite email
 * @access  Private (super admin only)
 * @param   {string} firstName - Admin first name
 * @param   {string} lastName - Admin last name
 * @param   {string} email - Admin email address
 * @returns {201} Created admin user object (without sensitive fields)
 * @returns {400} If required fields missing
 * @returns {409} If email already exists
 * @returns {500} If server error
 * @note    Generates secure invite token (7 day expiry)
 * @note    Sends password setup email to admin
 * @note    Admin will complete EdLink connection to associate with schools
 * @note    Logs action to audit log
 */
router.post('/admins', async (req, res) => {
    try {
        logger.debug('Create admin request body', req.body);
        const { firstName, lastName, email } = req.body;
        if (!firstName || !lastName || !email) {
            logger.debug('Missing fields', { firstName: !!firstName, lastName: !!lastName, email: !!email });
            return res.status(400).json({ message: 'Missing required fields for admin creation.' });
        }

        const existingUser = await User.findOne({ email_address: email.toLowerCase() });
        if (existingUser) return res.status(409).json({ message: 'A user with this email already exists.' });

        // 1. Generate a secure, URL-safe invite token
        const inviteToken = crypto.randomBytes(32).toString('hex');
        // 2. Hash the token before storing it in the DB for security
        const hashedInviteToken = crypto.createHash('sha256').update(inviteToken).digest('hex');
        // 3. Set an expiry date (7 days for invite tokens)
        const inviteTokenExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        const newAdmin = new User({
            first_name: firstName,
            last_name: lastName,
            email_address: email.toLowerCase(),
            user_type: 'admin',
            auth_method: 'invite',
            account_status: 'pending_verification', // Status is pending until they set a password
            invite_token: hashedInviteToken,
            invite_token_expires: inviteTokenExpires,
            invited_by: req.user.mongoId
            // NOTE: school_id, primary_school_id, school_ids will be populated when admin connects EdLink
        });

        await newAdmin.save();

        // 4. Send the invitation email with the UN-HASHED token
        await emailService.sendPasswordSetupEmail(newAdmin.email_address, inviteToken);

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            target_user_id: newAdmin._id,
            action_type: 'SUPER_ADMIN_CREATE_ADMIN',
            details: { adminEmail: newAdmin.email_address, adminId: newAdmin._id }
        }).save();

        res.status(201).json({
            _id: newAdmin._id,
            first_name: newAdmin.first_name,
            last_name: newAdmin.last_name,
            email_address: newAdmin.email_address,
            user_type: newAdmin.user_type,
            account_status: newAdmin.account_status
        });

    } catch (error) {
        logger.error('Error creating admin invite', error);
        res.status(500).json({ message: 'Server error creating admin.' });
    }
});

/**
 * @route   GET /api/super-admin/admins
 * @desc    Get all admin users
 * @access  Private (super admin only)
 * @returns {200} Array of admin users sorted by last name with school population
 * @returns {500} If server error
 */
router.get('/admins', async (req, res) => {
    try {
        const admins = await User.find({ user_type: 'admin' })
            .select('first_name last_name email_address school_id account_status user_type invite_token invite_token_expires')
            .populate({
                path: 'school_id',
                select: 'school_name school_id district_id',
                populate: { path: 'district_id', select: 'district_name' }
            });
        // Names are stored encrypted; order them here, not in the database.
        admins.sort(compareByName);

        const now = new Date();
        const adminsWithInviteStatus = admins.map(admin => {
            const obj = admin.toObject();
            if (obj.account_status === 'active') {
                obj.invite_status = 'accepted';
            } else if (obj.account_status === 'suspended') {
                obj.invite_status = 'suspended';
            } else if (obj.invite_token && obj.invite_token_expires) {
                obj.invite_status = now > obj.invite_token_expires ? 'expired' : 'sent';
            } else {
                obj.invite_status = 'unknown';
            }
            delete obj.invite_token;
            delete obj.invite_token_expires;
            return obj;
        });

        res.status(200).json(adminsWithInviteStatus);
    } catch (error) {
        logger.error('Error fetching admins', error);
        res.status(500).json({ message: 'Server error fetching admins.' });
    }
});

/**
 * @route   PUT /api/super-admin/admins/:id
 * @desc    Update admin user information
 * @access  Private (super admin only)
 * @param   {string} firstName - Updated first name
 * @param   {string} lastName - Updated last name
 * @param   {string} email - Updated email address
 * @param   {string} schoolId - School UUID (optional)
 * @param   {string} account_status - Account status
 * @returns {200} Updated admin user object
 * @returns {404} If admin or school not found
 * @returns {500} If server error
 * @note    School assignment is optional for admins pending EdLink connection
 * @note    Logs action to audit log
 */
router.put('/admins/:id', async (req, res) => {
    try {
        const { firstName, lastName, email, schoolId, account_status } = req.body;

        const updateData = {
            first_name: firstName,
            last_name: lastName,
            email_address: email,
            account_status: account_status
        };

        // Only update school if schoolId is provided (optional for admins pending EdLink connection)
        if (schoolId) {
            const school = await School.findOne({ school_id: schoolId });
            if (!school) return res.status(404).json({ message: 'Assigned school not found.' });
            updateData.school_id = school._id;
            updateData.primary_school_id = school._id;
            updateData.school_ids = [school._id];
        }

        const updatedAdmin = await User.findOneAndUpdate(
            { _id: req.params.id, user_type: 'admin' },
            updateData,
            { new: true }
        )
            .select('first_name last_name email_address school_id account_status user_type')
            .populate('school_id', 'school_name school_id');

        if (!updatedAdmin) return res.status(404).json({ message: 'Admin not found.' });

        // Names are encrypted on the user record, so the audit row records that
        // they changed, not what they changed to (it used to copy the whole
        // request body, names in plain text).
        const changes = { ...req.body };
        for (const field of ['firstName', 'lastName']) {
            if (field in changes) changes[field] = '[changed]';
        }
        await new AuditLog({
            performing_user_id: req.user.mongoId,
            target_user_id: updatedAdmin._id,
            school_id: updatedAdmin.school_id,
            action_type: 'SUPER_ADMIN_UPDATE_ADMIN',
            details: { adminEmail: updatedAdmin.email_address, adminId: updatedAdmin._id, changes }
        }).save();

        res.status(200).json(updatedAdmin);
    } catch (error) {
        logger.error('Error updating admin', error);
        res.status(500).json({ message: 'Server error updating admin.' });
    }
});

/**
 * @route   POST /api/super-admin/admins/:id/send-reset
 * @desc    Send password reset email to admin user
 * @access  Private (super admin only)
 * @returns {200} Reset link sent successfully
 * @returns {404} If admin user not found
 * @returns {500} If server error
 * @note    Generates secure reset token (24 hour expiry)
 */
router.post('/admins/:id/send-reset', async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user || user.user_type !== 'admin') {
            return res.status(404).json({ message: 'Admin user not found.' });
        }

        const resetToken = crypto.randomBytes(32).toString('hex');
        user.password_reset_token = crypto.createHash('sha256').update(resetToken).digest('hex');
        user.password_reset_expires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        await user.save();
        await emailService.sendPasswordResetEmail(user.email_address, resetToken);

        res.status(200).json({ message: `Password reset link sent to ${user.email_address}.` });
    } catch (error) {
        logger.error('Error sending password reset', error);
        res.status(500).json({ message: 'Server error sending password reset.' });
    }
});

/**
 * @route   DELETE /api/super-admin/admins/:id
 * @desc    Delete admin user
 * @access  Private (super admin only)
 * @returns {204} Admin deleted successfully
 * @returns {404} If admin not found
 * @returns {500} If server error
 * @note    Logs action to audit log
 */
router.delete('/admins/:id', async (req, res) => {
    try {
        const deletedAdmin = await User.findOneAndDelete({ _id: req.params.id, user_type: 'admin' });
        if (!deletedAdmin) return res.status(404).json({ message: 'Admin not found.' });

        await new AuditLog({
            performing_user_id: req.user.mongoId,
            target_user_id: deletedAdmin._id,
            school_id: deletedAdmin.school_id,
            action_type: 'SUPER_ADMIN_DELETE_ADMIN',
            details: { adminEmail: deletedAdmin.email_address, adminId: deletedAdmin._id }
        }).save();

        res.status(204).send();
    } catch (error) {
        logger.error('Error deleting admin', error);
        res.status(500).json({ message: 'Server error deleting admin.' });
    }
});

module.exports = router;
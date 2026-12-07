/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherNotification.js
 * @description Teacher notification model for compliance alerts and student violations.
 *              Tracks unread notifications with 7-day auto-cleanup after being read.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const logger = require('../utils/logger')('TeacherNotification');
const { encryptedFieldsPlugin } = require('../utils/fieldEncryption');

const teacherNotificationSchema = new Schema({
    teacher_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        required: true,
        index: true
    },
    student_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    class_instance_id: {
        type: Schema.Types.ObjectId,
        ref: 'ClassInstance'
    },
    period_id: {
        type: Schema.Types.ObjectId,
        ref: 'Period'
    },
    notification_type: {
        type: String,
        required: true,
        enum: [
            'compliance_warning',      // Student missed 1 ping (10-20 min unresponsive)
            'compliance_violation',    // Student Non-Compliant (20+ min or hard failure)
            'tampering_detected',      // VPN, geofence violation, spoofing
            'permissions_revoked',     // Screen Time permissions disabled
            'device_offline',          // Device went offline during class
            'exception_expiring',      // Teacher-granted exception about to expire
            'late_arrival'             // Student arrived on campus late
        ],
        index: true
    },
    severity: {
        type: String,
        enum: ['info', 'warning', 'critical'],
        default: 'warning'
    },
    title: {
        type: String,
        required: true
    },
    message: {
        type: String,
        required: true
    },
    details: {
        type: Schema.Types.Mixed  // Additional context (violation reason, device info, etc.)
    },
    is_read: {
        type: Boolean,
        default: false,
        index: true
    },
    read_at: {
        type: Date
    },
    dismissed_at: {
        type: Date
    },
    // Resolution tracking for compliance notifications
    resolution_status: {
        type: String,
        enum: ['unresolved', 'resolved', 'excused'],
        default: 'unresolved'
    },
    resolved_at: {
        type: Date
    },
    resolved_by: {
        type: String,
        enum: ['student', 'teacher', 'admin', 'system', 'period_end'],
        default: null
    }
}, {
    timestamps: true
});

// Compound index for teacher's unread notifications query
teacherNotificationSchema.index({ teacher_id: 1, is_read: 1, createdAt: -1 });

// Index for finding unresolved notifications for a student
teacherNotificationSchema.index({ student_id: 1, resolution_status: 1, createdAt: -1 });

// TTL index: auto-delete read notifications after 7 days
// Only deletes documents where read_at is set (dismissed notifications)
teacherNotificationSchema.index(
    { "dismissed_at": 1 },
    { expireAfterSeconds: 604800, partialFilterExpression: { dismissed_at: { $exists: true } } }
);

// TTL index: auto-delete all notifications older than 30 days regardless of read status
teacherNotificationSchema.index({ "createdAt": 1 }, { expireAfterSeconds: 2592000 });

/**
 * Static method to create a compliance violation notification
 * @param {Object} params - Notification parameters
 * @returns {Promise<TeacherNotification>} Created notification
 */
teacherNotificationSchema.statics.createComplianceAlert = async function({
    teacherId,
    schoolId,
    studentId,
    studentName,
    classInstanceId,
    periodId,
    periodName,
    violationType,
    reason
}) {
    const typeMap = {
        'Warning': { type: 'compliance_warning', severity: 'warning' },
        'Non-Compliant': { type: 'compliance_violation', severity: 'critical' },
        // Unverified = device unresponsive; deliberately NOT compliance_violation,
        // which would title the alert "is non-compliant" — a claim we can't make.
        'Unverified': { type: 'device_offline', severity: 'warning' },
        'tampering': { type: 'tampering_detected', severity: 'critical' },
        'permissions': { type: 'permissions_revoked', severity: 'critical' },
        'offline': { type: 'device_offline', severity: 'warning' },
        'late_arrival': { type: 'late_arrival', severity: 'info' }
    };

    const config = typeMap[violationType] || { type: 'compliance_violation', severity: 'warning' };

    const titles = {
        'compliance_warning': `${studentName} may need attention`,
        'compliance_violation': `${studentName} is non-compliant`,
        'tampering_detected': `Tampering detected: ${studentName}`,
        'permissions_revoked': `${studentName} disabled Screen Time`,
        'device_offline': `${studentName}'s device is offline`,
        'late_arrival': `${studentName} arrived late`
    };

    return this.create({
        teacher_id: teacherId,
        school_id: schoolId,
        student_id: studentId,
        class_instance_id: classInstanceId,
        period_id: periodId,
        notification_type: config.type,
        severity: config.severity,
        title: titles[config.type] || `Compliance alert: ${studentName}`,
        message: reason || 'Student device is not responding to compliance checks.',
        // The student is identified by student_id; no plaintext copy of the name.
        details: {
            period_name: periodName,
            violation_type: violationType,
            detected_at: new Date()
        }
    });
};

/**
 * Static method to resolve all unresolved compliance notifications for a student
 * Called when student's compliance status returns to Compliant
 *
 * @param {Object} params - Resolution parameters
 * @param {ObjectId} params.studentId - Student's user ID
 * @param {ObjectId} [params.schoolId] - Optional school ID to scope resolution
 * @param {string} [params.resolvedBy='student'] - Who/what triggered the resolution
 * @returns {Promise<{modifiedCount: number}>} Number of notifications resolved
 */
teacherNotificationSchema.statics.resolveComplianceNotifications = async function({
    studentId,
    schoolId,
    resolvedBy = 'student'
}) {
    const query = {
        student_id: studentId,
        resolution_status: 'unresolved',
        notification_type: {
            $in: [
                'compliance_warning',
                'compliance_violation',
                'tampering_detected',
                'permissions_revoked',
                'device_offline'
            ]
        }
    };

    if (schoolId) {
        query.school_id = schoolId;
    }

    const result = await this.updateMany(
        query,
        {
            $set: {
                resolution_status: 'resolved',
                resolved_at: new Date(),
                resolved_by: resolvedBy
            }
        }
    );

    if (result.modifiedCount > 0) {
        logger.info(`Resolved ${result.modifiedCount} compliance notification(s) for student ${studentId}`);
    }

    return result;
};

/**
 * Static method to resolve notifications at period end
 * Called by the compliance job when a period ends to auto-resolve
 * any notifications that weren't explicitly resolved
 *
 * @param {Object} params - Resolution parameters
 * @param {ObjectId} params.periodId - Period ID that ended
 * @param {ObjectId} params.schoolId - School ID
 * @returns {Promise<{modifiedCount: number}>} Number of notifications resolved
 */
teacherNotificationSchema.statics.resolveNotificationsForPeriodEnd = async function({
    periodId,
    schoolId
}) {
    const result = await this.updateMany(
        {
            school_id: schoolId,
            period_id: periodId,
            resolution_status: 'unresolved'
        },
        {
            $set: {
                resolution_status: 'resolved',
                resolved_at: new Date(),
                resolved_by: 'period_end'
            }
        }
    );

    if (result.modifiedCount > 0) {
        logger.info(`Auto-resolved ${result.modifiedCount} notification(s) at period end`);
    }

    return result;
};

// Titles embed the student's name ("Zoe Adams disabled Screen Time"), so they
// are stored encrypted like the name itself. See utils/fieldEncryption.js.
teacherNotificationSchema.plugin(encryptedFieldsPlugin, {
    modelName: 'TeacherNotification',
    fields: ['title']
});

module.exports = mongoose.model('TeacherNotification', teacherNotificationSchema);

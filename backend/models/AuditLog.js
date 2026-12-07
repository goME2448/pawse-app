/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AuditLog.js
 * @description Audit trail for administrative actions with 7-year retention for FERPA compliance.
 *              Tracks super admin, admin, and teacher actions for compliance and security.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const auditLogSchema = new Schema({
    timestamp_utc: {
        type: Date,
        default: Date.now,
        required: true
    },
    performing_user_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: false,  // Optional for LOGIN_FAILED events where user may not exist
        index: true
    },
    target_user_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        index: true
    },
    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        required: false,
        index: true
    },
    action_type: {
        type: String,
        required: true,
        enum: [
            'SUPER_ADMIN_CREATE_DISTRICT',
            'SUPER_ADMIN_UPDATE_DISTRICT',
            'SUPER_ADMIN_DELETE_DISTRICT',
            'SUPER_ADMIN_CREATE_SCHOOL',
            'SUPER_ADMIN_UPDATE_SCHOOL',
            'SUPER_ADMIN_DELETE_SCHOOL',
            'SUPER_ADMIN_CREATE_ADMIN',
            'SUPER_ADMIN_UPDATE_ADMIN',
            'SUPER_ADMIN_DELETE_ADMIN',
            'ADMIN_UPDATE_SCHOOL_SETTINGS',
            'ADMIN_TOGGLE_EMERGENCY_OVERRIDE',
            'EMERGENCY_OVERRIDE_ACTIVATED',
            'EMERGENCY_OVERRIDE_DEACTIVATED',
            'ADMIN_EXCUSE_FULL_DAY',
            'TEACHER_LOGIN_SUCCESS',
            'ADMIN_LOGIN_SUCCESS',
            'ADD_STUDENT_TO_ROSTER',
            'REMOVE_STUDENT_FROM_ROSTER',
            'GRANT_INDIVIDUAL_EXCEPTION',
            'GRANT_CLASS_WIDE_EXCEPTION',
            'EXCUSE_STUDENT_ABSENCE',
            'ACCOMMODATION_REQUESTED',
            'ACCOMMODATION_APPROVED',
            'ACCOMMODATION_DENIED',
            'ACCOMMODATION_REVOKED',
            'ACCOMMODATION_RENEWED',
            'LOGIN_FAILED',
            'PASSWORD_CHANGED',
            'PASSWORD_RESET_REQUESTED',
            'PASSWORD_RESET_COMPLETED',
            'EDLINK_SYNC_TRIGGERED',
            'PASSKEY_REGISTERED',
            'PASSKEY_DELETED',
            'PASSKEY_LOGIN_SUCCESS'
        ],
        index: true
    },
    details: {
        type: Schema.Types.Mixed
    }
}, {
    timestamps: false
});

// TTL index: auto-delete logs older than 7 years (220,752,000 seconds) for FERPA compliance
auditLogSchema.index({ "timestamp_utc": 1 }, { expireAfterSeconds: 220752000 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
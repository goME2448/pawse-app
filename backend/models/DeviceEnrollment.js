/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DeviceEnrollment.js
 * @description Device-user enrollment records tracking compliance status and heartbeats.
 *              Critical for real-time compliance monitoring and policy enforcement.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const deviceEnrollmentSchema = new Schema({
    enrollment_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },
    user_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    device_id: {
        type: Schema.Types.ObjectId,
        ref: 'Device',
        required: true,
        index: true
    },
    school_id: {  // Enrollment is school-specific
        type: Schema.Types.ObjectId,
        ref: 'School',
        required: true,
        index: true
    },
    enrollment_status: {
        type: String,
        required: true,
        enum: ['pending_user_auth', 'pending_device_checkin', 'active', 'inactive', 'revoked'],
        default: 'pending_device_checkin',
        index: true
    },
    enrollment_date: { type: Date, default: Date.now },
    unenrollment_date: { type: Date },

    last_heartbeat_utc: { type: Date },
    /** Which process sent the most recent heartbeat: foreground app, notification extension, or background fetch */
    last_heartbeat_source: {
        type: String,
        enum: ['foreground', 'extension', 'background'],
        default: null
    },
    last_ping_sent_utc: { type: Date },
    missed_pings_count: { type: Number, default: 0 },

    // Daily Screen Time violation counter (resets overnight)
    screen_time_violations_today: { type: Number, default: 0 },
    screen_time_violations_date: { type: String },  // YYYY-MM-DD in school timezone

    current_compliance_status: {
        status: {
            type: String,
            enum: ['Compliant', 'Warning', 'Non-Compliant', 'Unverified', 'Unknown', 'Off-Campus', 'Pending'],
            default: 'Unknown'
        },
        reason: { type: String },
        last_checked_utc: { type: Date }
    },

    // Campus status tracking for arrival detection (no GPS stored)
    last_known_location: {
        timestamp: { type: Date },
        was_on_campus: { type: Boolean }
    },

    // Prevents duplicate arrival notifications on the same day
    campus_arrival_logged_date: { type: Date },

    verification_method: { type: String, enum: ['student_id_match', 'admin_approval', 'enrollment_code'] }

}, {
    timestamps: true
});

// Enforce one active enrollment per user+device combination
deviceEnrollmentSchema.index({ user_id: 1, device_id: 1, enrollment_status: 1 },
  { unique: true, partialFilterExpression: { enrollment_status: 'active' } });

// Legacy index for the ping-keyed timeout query. Escalation now keys on
// heartbeat age scoped to in-period students (served by the school_id and
// user_id indexes); retained to avoid a drop migration.
deviceEnrollmentSchema.index({
    last_ping_sent_utc: 1,
    last_heartbeat_utc: 1,
    enrollment_status: 1,
    'current_compliance_status.status': 1
});

// Used by: school-wide compliance status queries
deviceEnrollmentSchema.index({ school_id: 1, enrollment_status: 1 });

// Used by: heartbeat source queries (foreground/extension/background breakdown)
deviceEnrollmentSchema.index({ school_id: 1, enrollment_status: 1, last_heartbeat_source: 1 });

// Used by: batch user enrollment lookups (teacher dashboard, admin compliance)
deviceEnrollmentSchema.index({ user_id: 1, enrollment_status: 1 });

module.exports = mongoose.model('DeviceEnrollment', deviceEnrollmentSchema);
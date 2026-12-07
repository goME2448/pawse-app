/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceLog.js
 * @description Device compliance event logging with 90-day auto-cleanup.
 *              Tracks heartbeats, permission changes, and tampering detection.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const complianceLogSchema = new Schema({
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    school_id: { type: Schema.Types.ObjectId, ref: 'School', required: true, index: true },
    event_type: {
        type: String,
        required: true,
        // No enum restriction - iOS sends dynamic event types with timing/level info
        // e.g., "permissions_restored_after_30s_level_2", "permissions_disabled_detected"
        index: true
    },
    timestamp_utc: { type: Date, required: true, default: Date.now },
    device_info: { type: Schema.Types.Mixed }
}, { timestamps: true });

// TTL index: auto-delete logs older than 90 days (7,776,000 seconds)
complianceLogSchema.index({ "createdAt": 1 }, { expireAfterSeconds: 7776000 });

// Compound indexes for scalability (optimizes dashboard and compliance job queries)
// Used by: adminReportingRoutes.js dashboard, complianceJobs.js batch queries
complianceLogSchema.index({ school_id: 1, timestamp_utc: -1 });

// Used by: queries filtering by user and event type within time windows
complianceLogSchema.index({ user_id: 1, event_type: 1, timestamp_utc: -1 });

module.exports = mongoose.model('ComplianceLog', complianceLogSchema);
/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ClassInstance.js
 * @description Specific course offering model - defines WHERE/WHEN/WHO (EdLink Class entity)
 *
 * IMPORTANT DISTINCTION:
 * - Course: Template/catalog entry (e.g., "Algebra I")
 * - ClassInstance: Specific offering (e.g., "Algebra I - Period 2 - Fall 2025 - Mrs. Smith")
 *
 * TEACHER ASSIGNMENT:
 * Teachers are NOT directly referenced in this model. Instead, they are linked via
 * Enrollment records with role="teacher" and primary=true. This follows the EdLink pattern.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');
const classInstanceSchema = new Schema({
    // External identifier
    class_instance_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },

    // Multi-tenant isolation
    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        required: true,
        index: true
    },

    // EdLink integration (optional - allows manual class creation)
    // Note: Unique sparse index defined at schema level via classInstanceSchema.index()
    edlink_class_id: {
        type: String
    },
    is_edlink_managed: {
        type: Boolean,
        default: false,
        index: true
    },
    last_edlink_sync: {
        type: Date
    },

    // Course template reference (can be null for non-catalog classes)
    course_id: {
        type: Schema.Types.ObjectId,
        ref: 'Course',
        default: null
    },

    // Session/semester associations (can span multiple sessions)
    session_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'Session'
    }],

    // Period scheduling (two approaches - use one or both)
    period_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'Period'  // Fixed: Specific period references
    }],
    period_names: [{
        type: String   // Dynamic: Period name strings (e.g., ["Period 1", "Period 2"])
                       // Matched at runtime against periods active on current day
                       // Used when period times vary by day (rotating schedules)
    }],

    // Class-specific policy override (optional - admin assigned)
    // Policy hierarchy: assigned_teacher_policy_id → policy_id → Period.policy_id → School default
    policy_id: {
        type: Schema.Types.ObjectId,
        ref: 'Policy',
        default: null,
        index: true
    },

    // Teacher-assigned policy override (takes precedence over admin policy_id)
    assigned_teacher_policy_id: {
        type: Schema.Types.ObjectId,
        ref: 'TeacherPolicy',
        default: null,
        index: true
    },

    // Class identification
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        trim: true
    },

    // Class state/status
    state: {
        type: String,
        enum: ['active', 'archived', 'completed', 'inactive'],
        default: 'active',
        index: true
    },

    // Academic classification
    grade_levels: [{
        type: String  // Grade codes (e.g., ["09", "10", "11", "12"])
    }],

    // EdLink metadata storage
    properties: {
        type: Schema.Types.Mixed,  // Flexible EdLink-specific properties
        default: {}
    },
    identifiers: [{
        type: { type: String },    // Identifier type from SIS
        value: { type: String }    // Identifier value
    }],

    // Class-wide exception (temporary policy override for entire class)
    class_wide_exception: {
        reason: { type: String },
        expiry_time: { type: Date },
        exception_type: { type: String, enum: ['allow_specific', 'allow_all'] },
        rules: {
            categoryKeys: { type: [String], default: [] },
            appKeys: { type: [String], default: [] }
        },
        auto_delete_at: { type: Date }  // TTL field for automatic cleanup
    }

}, {
    timestamps: true
});

// Compound indexes for efficient queries
classInstanceSchema.index({ school_id: 1, state: 1 });
classInstanceSchema.index({ school_id: 1, session_ids: 1 });
classInstanceSchema.index({ course_id: 1, state: 1 });
classInstanceSchema.index({ edlink_class_id: 1 }, { unique: true, sparse: true });
classInstanceSchema.index({ school_id: 1, 'class_wide_exception.expiry_time': 1 }); // Compliance job queries

// TTL index: auto-delete expired class-wide exceptions
classInstanceSchema.index({ "class_wide_exception.auto_delete_at": 1 }, { expireAfterSeconds: 0 });

// Virtual for enrollment count (populated separately)
classInstanceSchema.virtual('enrollment_count', {
    ref: 'Enrollment',
    localField: '_id',
    foreignField: 'class_instance_id',
    count: true
});

module.exports = mongoose.model('ClassInstance', classInstanceSchema);

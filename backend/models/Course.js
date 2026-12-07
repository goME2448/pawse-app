/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Course.js
 * @description Course template model - defines WHAT is taught (EdLink-synced or manual)
 *
 * IMPORTANT DISTINCTION:
 * - Course: Template/plan of study (e.g., "Algebra I")
 * - ClassInstance: Specific offering (e.g., "Algebra I - Period 2 - Fall 2025 - Mr. Smith")
 * Courses define WHAT is taught. ClassInstances define WHERE/WHEN/WHO.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');
const courseSchema = new Schema({
    // External identifier
    course_id: {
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

    // EdLink integration (optional - allows manual courses)
    // Note: Unique sparse index defined at schema level via courseSchema.index()
    edlink_course_id: {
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

    // Course identification
    name: {
        type: String,
        required: true,
        trim: true
    },
    code: {
        type: String,  // Course code (e.g., "MATH101", "ENG9", "SCI-BIO")
        trim: true
    },
    description: {
        type: String,
        trim: true
    },

    // Academic classification
    grade_levels: [{
        type: String  // Grade codes (e.g., ["09", "10", "11", "12"])
    }],
    subject: {
        type: String,  // Subject area (e.g., "Mathematics", "English", "Science")
        trim: true
    },

    // Soft delete / active status
    is_active: {
        type: Boolean,
        default: true,
        index: true
    },

    // Non-instructional periods (Lunch, Study Hall, Homeroom, etc.)
    is_non_instructional: {
        type: Boolean,
        default: false
    },

    // EdLink metadata storage
    properties: {
        type: Schema.Types.Mixed,  // Flexible storage for EdLink-specific properties
        default: {}
    },
    identifiers: [{
        type: { type: String },    // Identifier type from SIS
        value: { type: String }    // Identifier value
    }]

}, {
    timestamps: true
});

// Indexes
courseSchema.index({ school_id: 1, name: 1 });
courseSchema.index({ school_id: 1, is_edlink_managed: 1 });
courseSchema.index({ school_id: 1, code: 1 });
courseSchema.index({ edlink_course_id: 1 }, { unique: true, sparse: true });

// Virtual for class instance count (populated separately)
courseSchema.virtual('instance_count', {
    ref: 'ClassInstance',
    localField: '_id',
    foreignField: 'course_id',
    count: true
});

module.exports = mongoose.model('Course', courseSchema);

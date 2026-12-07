/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Enrollment.js
 * @description User-to-ClassInstance junction table - tracks students, teachers, TAs in classes
 *
 * CRITICAL JUNCTION TABLE:
 * Connects Users (students, teachers, TAs) to ClassInstances with roles and state tracking.
 * Maps to EdLink "Enrollment" entity.
 *
 * Examples:
 * - Student "John Doe" in "Algebra I Period 2" → role="student", state="active"
 * - Teacher "Mrs. Smith" in "Algebra I Period 2" → role="teacher", primary=true
 * - TA "Jane Doe" in "Algebra I Period 2" → role="teaching_assistant"
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');
const enrollmentSchema = new Schema({
    // External identifier
    enrollment_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },

    // EdLink integration (optional - allows manual enrollments)
    // Note: Unique sparse index defined at schema level via enrollmentSchema.index()
    edlink_enrollment_id: {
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

    // Core relationship (WHO is in WHICH CLASS)
    person_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    class_instance_id: {
        type: Schema.Types.ObjectId,
        ref: 'ClassInstance',
        required: true,
        index: true
    },

    // Role in the class
    role: {
        type: String,
        enum: [
            'student',             // Regular student
            'teacher',             // Primary or secondary teacher
            'teaching_assistant',  // TA/aide
            'observer',            // Observer role
            'administrator',       // Admin access
            'designer',            // Course designer
            'grader',              // Grading-only access
            'other'                // Other role
        ],
        required: true,
        index: true
    },

    // Enrollment status/lifecycle
    state: {
        type: String,
        enum: [
            'active',      // Currently enrolled
            'dropped',     // Dropped the class
            'completed',   // Completed successfully
            'inactive',    // Temporarily inactive
            'withdrawn',   // Withdrawn from class
            'transferred'  // Transferred to another section
        ],
        default: 'active',
        index: true
    },

    // Primary teacher flag (null for students, true/false for teachers)
    primary: {
        type: Boolean,
        default: null
    },

    // Enrollment date range
    start_date: {
        type: Date,
        default: null
    },
    end_date: {
        type: Date,
        default: null
    },

    // EdLink metadata storage
    properties: {
        type: Schema.Types.Mixed,  // Flexible EdLink-specific properties
        default: {}
    },
    identifiers: [{
        type: { type: String },    // Identifier type from SIS
        value: { type: String }    // Identifier value
    }]

}, {
    timestamps: true
});

// Compound indexes for efficient queries
enrollmentSchema.index({ person_id: 1, class_instance_id: 1 }, { unique: true });
enrollmentSchema.index({ class_instance_id: 1, role: 1, state: 1 });
enrollmentSchema.index({ person_id: 1, role: 1, state: 1 });
enrollmentSchema.index({ edlink_enrollment_id: 1 }, { unique: true, sparse: true });

// Index for finding active enrollments
enrollmentSchema.index({ class_instance_id: 1, state: 1, role: 1 });
enrollmentSchema.index({ person_id: 1, state: 1 });

module.exports = mongoose.model('Enrollment', enrollmentSchema);

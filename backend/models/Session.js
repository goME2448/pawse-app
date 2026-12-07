/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Session.js
 * @description Academic session/term model (semesters, quarters) synced from EdLink
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const sessionSchema = new Schema({
    // External identifier
    session_id: {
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

    // EdLink source ID (unique indexed at schema level)
    edlink_session_id: {
        type: String,
        required: true
    },

    // Session name (e.g., "Fall 2025", "Spring Semester", "Q1 2025-2026")
    name: {
        type: String,
        required: true,
        trim: true
    },

    // Session date range
    start_date: {
        type: Date,
        required: true
    },
    end_date: {
        type: Date,
        required: true
    },

    // EdLink integration
    is_edlink_managed: {
        type: Boolean,
        default: false,
        index: true
    },

    // Soft delete / active status
    is_active: {
        type: Boolean,
        default: true,
        index: true
    },

    // EdLink sync tracking
    last_edlink_sync: {
        type: Date
    }

}, {
    timestamps: true
});

// Compound indexes for efficient queries
sessionSchema.index({ school_id: 1, is_active: 1 });
sessionSchema.index({ school_id: 1, start_date: 1, end_date: 1 });
sessionSchema.index({ edlink_session_id: 1 }, { unique: true });

module.exports = mongoose.model('Session', sessionSchema);

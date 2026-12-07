/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Period.js
 * @description Daily class period definitions with time slots, policy assignments, and block schedule support
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const periodSchema = new Schema({
    // External identifier
    period_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },

    // Multi-tenant isolation (EdLink periods can span multiple schools in a district)
    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        index: true
    },
    school_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'School'
    }],

    // EdLink integration (optional - allows manual period creation)
    // Note: Unique sparse index defined at schema level via periodSchema.index()
    edlink_period_id: {
        type: String
    },
    is_edlink_managed: {
        type: Boolean,
        default: false
    },
    is_manual_override: {
        type: Boolean,
        default: false
    },
    last_edlink_sync: {
        type: Date
    },

    // Period identification
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        trim: true
    },

    // Time slot (HH:mm format, 24-hour)
    start_time: {
        type: String,
        required: true
    },
    end_time: {
        type: String,
        required: true
    },

    // Display ordering
    sort_order: {
        type: Number,
        default: 0
    },

    // Period classification (from EdLink)
    type: {
        type: String,
        enum: ['class', 'lunch', 'passing', 'assembly', 'break', 'study_hall', 'free', 'other'],
        default: 'class'
    },
    flags: [{
        type: String  // EdLink flags: 'required', 'elective', etc.
    }],

    // Block schedule support
    // 'all' = runs every day (traditional schedule)
    // 'a', 'b', 'c', 'd' = specific rotation days (block schedule)
    day_type: {
        type: String,
        enum: ['all', 'a', 'b', 'c', 'd', null],
        default: 'all'
    },

    // Session associations (which academic terms this period applies to)
    session_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'Session'
    }],

    // Policy assignment for this period
    // Policy hierarchy: ClassInstance.policy_id → Period.policy_id → School default
    policy_id: {
        type: Schema.Types.ObjectId,
        ref: 'Policy',
        default: null
    },

    // Status
    is_active: {
        type: Boolean,
        default: true,
        index: true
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
periodSchema.index({ school_id: 1, is_active: 1 });
periodSchema.index({ school_id: 1, start_time: 1, end_time: 1 });
periodSchema.index({ school_ids: 1 }); // For multi-school queries
periodSchema.index({ edlink_period_id: 1 }, { unique: true, sparse: true });
periodSchema.index({ type: 1 }); // Filter by period type

module.exports = mongoose.model('Period', periodSchema);

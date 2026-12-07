/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Calendar.js
 * @description Academic calendar model - represents a school year with start/end dates
 *              and collection of Days. EdLink integration supported by 8 providers.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const CalendarSchema = new Schema({
    edlink_calendar_id: {
        type: String,
        unique: true,
        sparse: true,  // Allows null for manually created calendars
        index: true
    },

    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        required: true,
        index: true
    },

    name: {
        type: String,
        required: true
    },

    code: {
        type: String
    },

    start_date: {
        type: Date,
        required: true
    },

    end_date: {
        type: Date,
        required: true
    },

    state: {
        type: String,
        enum: ['active', 'inactive', 'archived'],
        default: 'active',
        index: true
    },

    type: {
        type: String,
        default: 'standard'
    },

    flags: [{  // e.g., ["attendance"] indicates used for tracking school days
        type: String
    }],

    is_edlink_managed: {
        type: Boolean,
        default: false,
        index: true
    },

    is_manual_override: {
        type: Boolean,
        default: false
    },

    last_edlink_sync: {
        type: Date
    },

    properties: {
        type: Schema.Types.Mixed
    }
}, {
    timestamps: true,
    collection: 'calendars'
});

// Compound indexes for common queries
CalendarSchema.index({ school_id: 1, state: 1 });
CalendarSchema.index({ school_id: 1, start_date: 1, end_date: 1 });

// Virtual for checking if calendar is currently active based on dates
CalendarSchema.virtual('is_current').get(function() {
    const now = new Date();
    return this.state === 'active' &&
           this.start_date <= now &&
           this.end_date >= now;
});

// Instance method to check if a date falls within this calendar
CalendarSchema.methods.containsDate = function(date) {
    return date >= this.start_date && date <= this.end_date;
};

// Static method to find active calendar for a school
CalendarSchema.statics.findActiveForSchool = async function(schoolId, referenceDate = new Date()) {
    return this.findOne({
        school_id: schoolId,
        state: 'active',
        start_date: { $lte: referenceDate },
        end_date: { $gte: referenceDate }
    }).sort({ start_date: -1 });  // Most recent if multiple
};

module.exports = mongoose.model('Calendar', CalendarSchema);

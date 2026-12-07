/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Day.js
 * @description Represents a specific calendar date within a school's academic calendar
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const DaySchema = new Schema({
    edlink_day_id: {
        type: String,
        unique: true,
        sparse: true,
        index: true
    },

    calendar_id: {
        type: Schema.Types.ObjectId,
        ref: 'Calendar',
        required: true,
        index: true
    },

    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        required: true,
        index: true
    },

    date: {
        type: Date,
        required: true,
        index: true
    },

    // Periods that occur on this day (enables block scheduling)
    period_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'Period'
    }],

    // Special day flags: holiday, weekend, inclement_weather, early_release, late_start, assembly, testing, break
    flags: [{
        type: String
    }],

    // Day type for block schedules: regular, a/b/c/d (rotation), early_release, half_day, assembly
    day_type: {
        type: String,
        enum: ['regular', 'a', 'b', 'c', 'd', 'early_release', 'half_day', 'assembly', null],
        default: 'regular'
    },

    notes: {
        type: String,
        trim: true
    },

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
    collection: 'days'
});

DaySchema.index({ school_id: 1, date: 1 });
DaySchema.index({ calendar_id: 1, date: 1 });
DaySchema.index({ school_id: 1, date: 1, flags: 1 });

DaySchema.virtual('is_school_day').get(function() {
    return this.period_ids &&
           this.period_ids.length > 0 &&
           !this.flags.includes('holiday') &&
           !this.flags.includes('weekend');
});

DaySchema.virtual('display_type').get(function() {
    if (this.flags.includes('holiday')) return 'Holiday';
    if (this.flags.includes('weekend')) return 'Weekend';
    if (this.flags.includes('inclement_weather')) return 'Inclement Weather';
    if (this.flags.includes('break')) return 'School Break';

    if (this.day_type === 'early_release') return 'Early Release';
    if (this.day_type === 'half_day') return 'Half Day';
    if (this.day_type === 'assembly') return 'Assembly Day';
    if (this.day_type === 'a') return 'A Day';
    if (this.day_type === 'b') return 'B Day';
    if (this.day_type === 'c') return 'C Day';
    if (this.day_type === 'd') return 'D Day';
    if (this.day_type === 'regular' && this.period_ids && this.period_ids.length > 0) return 'School Day';

    if (this.flags.includes('testing')) return 'Testing Day';
    if (this.flags.includes('late_start')) return 'Late Start';
    if (this.period_ids && this.period_ids.length > 0) return 'School Day';
    return 'No School';
});

DaySchema.methods.hasPeriod = function(periodId) {
    return this.period_ids.some(pid => pid.toString() === periodId.toString());
};

DaySchema.statics.findByDate = async function(schoolId, date) {
    const startOfDay = new Date(date);
    startOfDay.setUTCHours(0, 0, 0, 0);

    const endOfDay = new Date(date);
    endOfDay.setUTCHours(23, 59, 59, 999);

    return this.findOne({
        school_id: schoolId,
        date: { $gte: startOfDay, $lte: endOfDay }
    }).populate('period_ids', 'name start_time end_time type sort_order is_active');
};

DaySchema.statics.findInRange = async function(schoolId, startDate, endDate) {
    return this.find({
        school_id: schoolId,
        date: { $gte: startDate, $lte: endDate }
    })
    .populate('period_ids', 'name start_time end_time type sort_order is_active')
    .sort({ date: 1 });
};

DaySchema.statics.findSchoolDaysInRange = async function(schoolId, startDate, endDate) {
    return this.find({
        school_id: schoolId,
        date: { $gte: startDate, $lte: endDate },
        period_ids: { $exists: true, $not: { $size: 0 } },
        flags: { $nin: ['holiday', 'weekend'] }
    })
    .populate('period_ids', 'name start_time end_time type sort_order is_active')
    .sort({ date: 1 });
};

module.exports = mongoose.model('Day', DaySchema);

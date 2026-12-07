/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file School.js
 * @description Core multi-tenant school model with EdLink integration, timezone handling, and geofencing
 */
 
const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const schoolSchema = new Schema({
    school_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },
    district_id: {
        type: Schema.Types.ObjectId,
        ref: 'District',
        required: true,
        index: true
    },
    school_name: {
        type: String,
        required: true,
        trim: true,
        index: true
    },

    // Grades served by this school (e.g., ["PK", "KG", "01", "02", ..., "12"])
    grade_levels: [{
        type: String
    }],

    // School operating hours (HH:mm format, 24-hour)
    school_hours_start: {
        type: String,
        required: true,
        match: /^([01]\d|2[0-3]):([0-5]\d)$/
    },
    school_hours_end: {
        type: String,
        required: true,
        match: /^([01]\d|2[0-3]):([0-5]\d)$/
    },

    // IANA timezone for period enforcement (e.g., "America/New_York", "Europe/London")
    timezone: {
        type: String,
        required: true,
        index: true
    },

    // Geofencing: GeoJSON boundary for on-campus detection
    // Supports Polygon, MultiPolygon, or FeatureCollection
    geo_boundary: {
        type: Schema.Types.Mixed,
        required: false
    },
    // Soft delete flag
    active: {
        type: Boolean,
        default: true,
        index: true
    },

    // WiFi network names for on-campus detection
    allowed_ssids: {
        type: [String],
        default: []
    },

    // Emergency override: when true, all policies are disabled school-wide
    is_policy_override_active: {
        type: Boolean,
        default: false
    },

    // Teacher permission settings (admin-controlled)
    teacher_allow_custom_policies: {
        type: Boolean,
        default: true
    },
    teacher_allow_full_access_exceptions: {
        type: Boolean,
        default: true
    },
    // When teacher_allow_full_access_exceptions is false, these define
    // exactly which items teachers can grant exceptions for.
    teacher_exception_allowed_apps: {
        type: [String],
        enum: ['Calculator', 'Camera', 'Messages', 'Safari'],
        default: undefined
    },
    teacher_exception_allowed_categories: {
        type: [String],
        enum: [
            'Creativity', 'Education', 'Entertainment', 'Games',
            'Information & Reading', 'Productivity & Finance',
            'Shopping & Food', 'Social', 'Utilities'
        ],
        default: undefined
    },
    teacher_exception_allow_music_apps: {
        type: Boolean,
        default: false
    },
    teacher_max_exception_duration_minutes: {
        type: Number,
        default: 60
    },
    teacher_max_exceptions_per_day: {
        type: Number,
        default: 10
    },

    // EdLink Integration Status
    has_edlink_integration: {
        type: Boolean,
        default: false,
        index: true
    },
    // EdLink source ID for synced schools
    edlink_school_id: {
        type: String,
        sparse: true,
        unique: true,
        index: true
    },
    // True if school data is managed by EdLink (not manually created)
    is_edlink_managed: {
        type: Boolean,
        default: false,
        index: true
    },
    last_edlink_sync: {
        type: Date
    },

    // Setup wizard completion flag
    // Set to true after admin completes initial schedule setup
    schedule_setup_completed: {
        type: Boolean,
        default: false,
        index: true
    }
}, {
    timestamps: true
});

// TODO: Decide on geofencing strategy
// 2dsphere index disabled because it doesn't support FeatureCollections
// Options: 1) Restructure to use proper GeoJSON, 2) Remove geofencing entirely
// schoolSchema.index({ geo_boundary: '2dsphere' });

module.exports = mongoose.model('School', schoolSchema);
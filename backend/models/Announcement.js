/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Announcement.js
 * @description Announcement model for teacher and admin broadcasts to students.
 *              Supports class-level, grade-level, and school-wide targeting with TTL expiry.
 * @module models/Announcement
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const announcementSchema = new Schema({
    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        required: true,
        index: true
    },
    sender_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    sender_type: {
        type: String,
        required: true,
        enum: ['teacher', 'admin']
    },
    sender_name: {
        type: String,
        required: true
    },
    body: {
        type: String,
        required: true,
        maxlength: 500
    },
    target_type: {
        type: String,
        required: true,
        enum: ['class', 'grade', 'school']
    },
    target_class_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'ClassInstance'
    }],
    target_grades: [{
        type: String
    }],
    expires_at: {
        type: Date,
        required: true,
        default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    }
}, {
    timestamps: true
});

// Query: student announcements by school, sorted newest first
announcementSchema.index({ school_id: 1, createdAt: -1 });

// TTL: auto-delete expired announcements
announcementSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Announcement', announcementSchema);

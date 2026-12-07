/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceNote.js
 * @description Teacher-submitted compliance notes for students.
 *              Records observations of non-compliant behavior during class periods.
 *              Notes can be dismissed by admins once reviewed.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

/**
 * ComplianceNote schema
 *
 * Stores teacher-authored notes flagging student compliance issues.
 * Linked to a student, school, and optionally a class instance and period.
 * Dismissal fields allow admins to mark notes as reviewed.
 */
const complianceNoteSchema = new Schema({
    student_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    school_id: { type: Schema.Types.ObjectId, ref: 'School', required: true },
    teacher_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    class_instance_id: { type: Schema.Types.ObjectId, ref: 'ClassInstance' },
    period_id: { type: Schema.Types.ObjectId, ref: 'Period' },
    note: { type: String, required: true, maxlength: 500, trim: true },
    dismissed_at: { type: Date, default: null },
    dismissed_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, {
    timestamps: { createdAt: 'created_at', updatedAt: false },
});

// Compound index: optimizes queries for active (non-dismissed) notes per student at a school
complianceNoteSchema.index({ school_id: 1, student_id: 1, dismissed_at: 1 });

module.exports = mongoose.model('ComplianceNote', complianceNoteSchema);

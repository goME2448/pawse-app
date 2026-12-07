/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherException.js
 * @description Temporary policy exceptions granted by teachers to students.
 *              Allows teachers to override blocking policies for specific students/periods.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const exceptionRuleSetSchema = new Schema({
    categoryKeys: { type: [String], default: [] },
    appKeys: { type: [String], default: [] }
}, { _id: false });


const teacherExceptionSchema = new Schema({
    exception_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },
    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        required: true,
        index: true
    },
    teacher_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    student_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
        validate: {
            validator: async function(studentId) {
                const Enrollment = mongoose.model('Enrollment');
                // Find if teacher and student share any classes
                const sharedClass = await Enrollment.findOne({
                    class_instance_id: {
                        $in: await Enrollment.find({
                            person_id: this.teacher_id,
                            role: 'teacher',
                            state: 'active'
                        }).distinct('class_instance_id')
                    },
                    person_id: studentId,
                    role: 'student',
                    state: 'active'
                });
                return !!sharedClass;
            },
            message: 'Teacher must have an active enrollment in a class with the student'
        }
    },
    period_id: {
        type: Schema.Types.ObjectId,
        ref: 'Period',
        index: true
    },
    class_instance_id: {  // Not required for general, non-class-specific exceptions
        type: Schema.Types.ObjectId,
        ref: 'ClassInstance',
        index: true,
        required: false
    },
    start_time: {
        type: Date,
        default: Date.now
    },
    expiry_time: {
        type: Date,
        required: false,
    },
    exception_type: {
        type: String,
        required: true,
        enum: ['allow_specific', 'allow_all']
    },
    rules: {
        type: exceptionRuleSetSchema,
        required: function () { return this.exception_type === 'allow_specific'; }
    },

    reason: { type: String, trim: true },

    // Auto-computed deletion time (expiry_time + 24 hours)
    // Note: TTL index defined at schema level via teacherExceptionSchema.index()
    auto_delete_at: { type: Date }

}, { timestamps: true });

teacherExceptionSchema.pre('save', function (next) {
    if (this.expiry_time) {
        this.auto_delete_at = new Date(this.expiry_time.getTime() + 24 * 60 * 60 * 1000);
    } else {
        this.auto_delete_at = new Date(Date.now() + 24 * 60 * 60 * 1000);
    }
    next();
});

// TTL index: auto-delete exception when auto_delete_at is reached
teacherExceptionSchema.index({ "auto_delete_at": 1 }, { expireAfterSeconds: 0 });

// Compound indexes for scalability (optimizes dashboard and exception queries)
// Used by: adminReportingRoutes.js, teacherRoutes.js batch exception lookups
teacherExceptionSchema.index({ school_id: 1, expiry_time: 1 });

// Used by: batch student exception lookups (checking active exceptions for multiple students)
teacherExceptionSchema.index({ student_id: 1, expiry_time: 1 });

// Used by: exception type filtering with expiry
teacherExceptionSchema.index({ school_id: 1, exception_type: 1, expiry_time: 1 });

teacherExceptionSchema.path('expiry_time').validate(function (value) {
    return value > this.start_time;
}, 'Expiry time must be after start time.');

module.exports = mongoose.model('TeacherException', teacherExceptionSchema);
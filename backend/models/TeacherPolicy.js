/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherPolicy.js
 * @description Teacher-created custom policies - allows teachers to create and assign
 *              their own app blocking policies to classes they teach.
 */

const mongoose = require('mongoose');

const teacherPolicySchema = new mongoose.Schema({
    teacher_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
        validate: {
            validator: async function(teacherId) {
                const User = mongoose.model('User');
                const user = await User.findById(teacherId).select('user_type');
                return user && user.user_type === 'teacher';
            },
            message: 'teacher_id must reference a User with user_type="teacher"'
        }
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        default: ''
    },
    mode: {
        type: String,
        enum: ['allow_specific', 'block_specific'],
        required: true
    },
    rules: {
        type: {
            allow: {
                appKeys: [String],
                categoryKeys: [String]
            },
            block: {
                appKeys: [String],
                categoryKeys: [String]
            }
        },
        validate: [
            {
                // App keys are friendly names (e.g., "Spotify", "Apple Music", "Messages")
                // matching the iOS app's MappableItem keys - not bundle identifiers
                validator: function(rules) {
                    if (!rules || !rules.allow || !rules.allow.appKeys) return true;
                    // Allow alphanumeric, spaces, and common punctuation
                    const appNameRegex = /^[a-zA-Z0-9\s&\-_.]+$/;
                    return rules.allow.appKeys.every(key => typeof key === 'string' && key.length > 0 && appNameRegex.test(key));
                },
                message: 'Invalid app name in allow.appKeys'
            },
            {
                validator: function(rules) {
                    if (!rules || !rules.block || !rules.block.appKeys) return true;
                    const appNameRegex = /^[a-zA-Z0-9\s&\-_.]+$/;
                    return rules.block.appKeys.every(key => typeof key === 'string' && key.length > 0 && appNameRegex.test(key));
                },
                message: 'Invalid app name in block.appKeys'
            },
            {
                validator: function(rules) {
                    if (!rules || !rules.block || !rules.allow) return true;
                    const blockApps = new Set(rules.block.appKeys || []);
                    const allowApps = rules.allow.appKeys || [];
                    return !allowApps.some(app => blockApps.has(app));
                },
                message: 'Same app cannot be in both block and allow lists'
            }
        ]
    },
    active: {
        type: Boolean,
        default: true
    },
    assigned_classes: {
        type: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: 'ClassInstance'
        }],
        validate: {
            validator: async function(classIds) {
                if (!classIds || classIds.length === 0) return true;
                const Enrollment = mongoose.model('Enrollment');
                const enrollments = await Enrollment.find({
                    person_id: this.teacher_id,
                    class_instance_id: { $in: classIds },
                    role: 'teacher',
                    state: 'active'
                });
                return enrollments.length === classIds.length;
            },
            message: 'assigned_classes must be classes where the teacher has an active enrollment'
        }
    },
    created_at: {
        type: Date,
        default: Date.now
    },
    updated_at: {
        type: Date,
        default: Date.now
    }
});

teacherPolicySchema.pre('save', function(next) {
    this.updated_at = Date.now();
    next();
});

teacherPolicySchema.index({ teacher_id: 1, active: 1 });

const TeacherPolicy = mongoose.model('TeacherPolicy', teacherPolicySchema);

module.exports = TeacherPolicy;

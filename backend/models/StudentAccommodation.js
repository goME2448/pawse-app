/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file StudentAccommodation.js
 * @description Long-term accessibility accommodations for students with IEP/504 plans,
 *              medical needs, or assistive technology requirements.
 *              ADDITIVE ONLY - can only grant additional permissions, never restrict.
 *              Requires admin approval for abuse prevention.
 * @module models/StudentAccommodation
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

/**
 * Schema for allowed apps/categories (ADDITIVE ONLY)
 * These are merged with the base policy to grant additional access
 */
const accommodationRulesSchema = new Schema({
    categoryKeys: {
        type: [String],
        default: []
    },
    appKeys: {
        type: [String],
        default: []
    }
}, { _id: false });

/**
 * Schema for audit history entries
 */
const historyEntrySchema = new Schema({
    action: {
        type: String,
        required: true,
        enum: ['created', 'approved', 'denied', 'modified', 'renewed', 'revoked', 'expired']
    },
    performed_by: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    performed_at: {
        type: Date,
        default: Date.now
    },
    details: {
        type: Schema.Types.Mixed
    }
}, { _id: false });

/**
 * StudentAccommodation Schema
 *
 * Represents a long-term accessibility accommodation for a student.
 * Key features:
 * - ADDITIVE ONLY: Only allowed_rules, no block capability (prevents abuse)
 * - Requires admin approval before becoming active
 * - Documentation verification required
 * - Full audit trail for accountability
 * - Time-bounded with expiry dates
 */
const studentAccommodationSchema = new Schema({
    // ==================== IDENTIFIERS ====================

    accommodation_id: {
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
    student_id: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },

    // ==================== ACCOMMODATION TYPE ====================

    /**
     * Type of accommodation - validates legitimate use cases
     * - iep_504: IEP or 504 Plan (legally required)
     * - medical: Medical necessity (insulin pump, hearing aid app, etc.)
     * - assistive_tech: Assistive technology (screen reader, speech-to-text)
     * - full_exemption: Complete exemption from all restrictions (rare, requires strong justification)
     * - other: Other documented need (requires detailed justification)
     */
    accommodation_type: {
        type: String,
        required: [true, 'Accommodation type is required'],
        enum: {
            values: ['iep_504', 'medical', 'assistive_tech', 'full_exemption', 'other'],
            message: 'Invalid accommodation type: {VALUE}'
        },
        index: true
    },

    // ==================== ALLOWED RULES (ADDITIVE ONLY) ====================

    /**
     * Apps and categories to ALLOW beyond the base policy.
     * CRITICAL: This model has NO block rules - only additive permissions.
     * This is the core abuse prevention mechanism.
     * Note: For full_exemption type, allowed_rules can be empty.
     */
    allowed_rules: {
        type: accommodationRulesSchema,
        required: [true, 'Allowed rules are required'],
        validate: {
            validator: function(rules) {
                // Full exemption doesn't require specific apps/categories
                if (this.accommodation_type === 'full_exemption') {
                    return true;
                }
                // Otherwise must have at least one allowed item
                const hasCategories = rules.categoryKeys && rules.categoryKeys.length > 0;
                const hasApps = rules.appKeys && rules.appKeys.length > 0;
                return hasCategories || hasApps;
            },
            message: 'Accommodation must allow at least one category or app (unless full exemption)'
        }
    },

    // ==================== DOCUMENTATION (ABUSE PREVENTION) ====================

    /**
     * Admin must confirm documentation is on file before approval
     */
    documentation_confirmed: {
        type: Boolean,
        default: false
    },

    /**
     * Type of documentation on file
     * Required when status is 'approved'
     */
    documentation_type: {
        type: String,
        enum: ['iep_document', '504_plan', 'medical_note', 'parent_request', 'other']
    },

    /**
     * Admin notes about documentation verification
     */
    documentation_notes: {
        type: String,
        trim: true,
        maxlength: [500, 'Documentation notes cannot exceed 500 characters']
    },

    // ==================== WORKFLOW STATUS ====================

    /**
     * Accommodation status
     * - pending: Awaiting admin review (cannot affect policy)
     * - approved: Active and applying to student's policy
     * - denied: Admin rejected the request
     * - expired: Past expiry date (no longer active)
     * - revoked: Admin manually deactivated
     */
    status: {
        type: String,
        required: true,
        enum: ['pending', 'approved', 'denied', 'expired', 'revoked'],
        default: 'pending',
        index: true
    },

    // ==================== REQUEST DETAILS ====================

    /**
     * Teacher who submitted the request
     */
    requested_by: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: [true, 'Requested by is required'],
        index: true
    },

    /**
     * When the request was submitted
     */
    requested_at: {
        type: Date,
        default: Date.now,
        required: true
    },

    /**
     * Justification for the accommodation request
     * Must be detailed enough for admin review
     */
    request_reason: {
        type: String,
        required: [true, 'Request reason is required'],
        trim: true,
        minlength: [10, 'Request reason must be at least 10 characters'],
        maxlength: [1000, 'Request reason cannot exceed 1000 characters']
    },

    // ==================== REVIEW DETAILS ====================

    /**
     * Admin who approved/denied the request
     */
    reviewed_by: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        index: true
    },

    /**
     * When the review occurred
     */
    reviewed_at: {
        type: Date
    },

    /**
     * Admin notes about their review decision
     */
    review_notes: {
        type: String,
        trim: true,
        maxlength: [500, 'Review notes cannot exceed 500 characters']
    },

    /**
     * Reason for denial (required when status is 'denied')
     */
    denial_reason: {
        type: String,
        trim: true,
        maxlength: [500, 'Denial reason cannot exceed 500 characters']
    },

    // ==================== VALIDITY PERIOD ====================

    /**
     * When the accommodation becomes active
     */
    effective_date: {
        type: Date
    },

    /**
     * When the accommodation expires
     * Required for approved accommodations to ensure periodic review
     */
    expiry_date: {
        type: Date,
        validate: {
            validator: function(v) {
                if (!v || !this.effective_date) return true;
                return v > this.effective_date;
            },
            message: 'Expiry date must be after effective date'
        }
    },

    /**
     * Date to send reminder about upcoming expiry
     */
    review_reminder_date: {
        type: Date
    },

    // ==================== SCOPE (OPTIONAL) ====================

    /**
     * Whether accommodation applies to all periods/classes
     * If false, only applies to specified periods/classes
     */
    applies_to_all_periods: {
        type: Boolean,
        default: true
    },

    /**
     * Specific periods where accommodation applies (if not all)
     */
    period_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'Period'
    }],

    /**
     * Specific class instances where accommodation applies (if not all)
     */
    class_instance_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'ClassInstance'
    }],

    // ==================== AUDIT TRAIL ====================

    /**
     * Full history of all status changes and modifications
     */
    history: {
        type: [historyEntrySchema],
        default: []
    }

}, {
    timestamps: true
});

// ==================== INDEXES ====================

// Compound indexes for common queries
studentAccommodationSchema.index({ school_id: 1, status: 1 });
studentAccommodationSchema.index({ student_id: 1, status: 1 });
studentAccommodationSchema.index({ requested_by: 1, status: 1 });
studentAccommodationSchema.index({ expiry_date: 1, status: 1 });

// ==================== PRE-SAVE HOOKS ====================

/**
 * Add history entry on creation
 */
studentAccommodationSchema.pre('save', function(next) {
    if (this.isNew) {
        this.history.push({
            action: 'created',
            performed_by: this.requested_by,
            performed_at: new Date(),
            details: {
                accommodation_type: this.accommodation_type,
                request_reason: this.request_reason
            }
        });
    }
    next();
});

// ==================== STATIC METHODS ====================

/**
 * Find active accommodations for a student
 *
 * @async
 * @param {ObjectId} studentId - Student's MongoDB _id
 * @param {ObjectId} [periodId] - Optional period to filter by
 * @param {ObjectId} [classInstanceId] - Optional class instance to filter by
 * @returns {Promise<Array>} Active accommodations
 */
studentAccommodationSchema.statics.findActiveForStudent = async function(studentId, periodId = null, classInstanceId = null) {
    const now = new Date();

    const query = {
        student_id: studentId,
        status: 'approved',
        effective_date: { $lte: now },
        expiry_date: { $gt: now }
    };

    const accommodations = await this.find(query).lean();

    // Filter by scope if period or class specified
    return accommodations.filter(acc => {
        if (acc.applies_to_all_periods) return true;
        if (periodId && acc.period_ids?.some(p => p.equals(periodId))) return true;
        if (classInstanceId && acc.class_instance_ids?.some(c => c.equals(classInstanceId))) return true;
        return false;
    });
};

/**
 * Get pending accommodations for a school
 *
 * @async
 * @param {ObjectId} schoolId - School's MongoDB _id
 * @returns {Promise<Array>} Pending accommodations
 */
studentAccommodationSchema.statics.findPendingForSchool = async function(schoolId) {
    return this.find({
        school_id: schoolId,
        status: 'pending'
    })
    .populate('student_id', 'first_name last_name')
    .populate('requested_by', 'first_name last_name')
    .sort({ requested_at: 1 })
    .lean();
};

// ==================== INSTANCE METHODS ====================

/**
 * Approve the accommodation
 *
 * @param {ObjectId} adminId - Admin who is approving
 * @param {Object} approvalData - Approval details
 * @returns {Promise<StudentAccommodation>} Updated accommodation
 */
studentAccommodationSchema.methods.approve = async function(adminId, approvalData) {
    const {
        documentation_type,
        documentation_notes,
        review_notes,
        effective_date,
        expiry_date,
        review_reminder_date
    } = approvalData;

    this.status = 'approved';
    this.reviewed_by = adminId;
    this.reviewed_at = new Date();
    this.documentation_confirmed = true;
    this.documentation_type = documentation_type;
    this.documentation_notes = documentation_notes;
    this.review_notes = review_notes;
    this.effective_date = effective_date || new Date();
    this.expiry_date = expiry_date;
    this.review_reminder_date = review_reminder_date;

    this.history.push({
        action: 'approved',
        performed_by: adminId,
        performed_at: new Date(),
        details: {
            documentation_type,
            effective_date: this.effective_date,
            expiry_date
        }
    });

    return this.save();
};

/**
 * Deny the accommodation
 *
 * @param {ObjectId} adminId - Admin who is denying
 * @param {string} denialReason - Reason for denial
 * @param {string} [reviewNotes] - Additional notes
 * @returns {Promise<StudentAccommodation>} Updated accommodation
 */
studentAccommodationSchema.methods.deny = async function(adminId, denialReason, reviewNotes = null) {
    this.status = 'denied';
    this.reviewed_by = adminId;
    this.reviewed_at = new Date();
    this.denial_reason = denialReason;
    this.review_notes = reviewNotes;

    this.history.push({
        action: 'denied',
        performed_by: adminId,
        performed_at: new Date(),
        details: { denial_reason: denialReason }
    });

    return this.save();
};

/**
 * Revoke an active accommodation
 *
 * @param {ObjectId} adminId - Admin who is revoking
 * @param {string} reason - Reason for revocation
 * @returns {Promise<StudentAccommodation>} Updated accommodation
 */
studentAccommodationSchema.methods.revoke = async function(adminId, reason) {
    this.status = 'revoked';
    this.reviewed_by = adminId;
    this.reviewed_at = new Date();
    this.review_notes = reason;

    this.history.push({
        action: 'revoked',
        performed_by: adminId,
        performed_at: new Date(),
        details: { reason }
    });

    return this.save();
};

/**
 * Renew the accommodation with new expiry date
 *
 * @param {ObjectId} adminId - Admin who is renewing
 * @param {Date} newExpiryDate - New expiry date
 * @param {Date} [newReviewReminder] - New review reminder date
 * @returns {Promise<StudentAccommodation>} Updated accommodation
 */
studentAccommodationSchema.methods.renew = async function(adminId, newExpiryDate, newReviewReminder = null) {
    const oldExpiry = this.expiry_date;

    this.expiry_date = newExpiryDate;
    if (newReviewReminder) {
        this.review_reminder_date = newReviewReminder;
    }

    this.history.push({
        action: 'renewed',
        performed_by: adminId,
        performed_at: new Date(),
        details: {
            old_expiry_date: oldExpiry,
            new_expiry_date: newExpiryDate
        }
    });

    return this.save();
};

module.exports = mongoose.model('StudentAccommodation', studentAccommodationSchema);

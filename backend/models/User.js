/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file User.js
 * @description User model with multi-role support (student/teacher/admin), EdLink integration, and authentication
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');
const { encryptedFieldsPlugin } = require('../utils/fieldEncryption');

// Student-specific fields embedded in user document
const studentDetailsSchema = new Schema({
    // DEPRECATED: Migrate to edlink_identifiers array
    student_id_school: { type: String },
    grade_level: { type: String },
    onboarding_code: {
        type: String,
        sparse: true,
        unique: true,   
    },
    onboarding_code_used: {
        type: Boolean,
        default: false,
    },
}, { _id: false });

const userSchema = new Schema({
    user_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },
    email_address: {
        type: String,
        trim: true,
        lowercase: true,
        index: true,
        sparse: true,
        match: [/\S+@\S+\.\S+/, 'is invalid'],
        required: function () { return this.user_type !== 'student'; },
    },
    // Stored encrypted (see the plugin below). The plugin's setter trims, which
    // is why these carry no `trim: true` of their own.
    first_name: { type: String, required: true },
    middle_name: { type: String },
    last_name: { type: String, required: true },
    user_type: {
        type: String,
        required: true,
        enum: ['student', 'teacher', 'admin', 'super_admin'],
        index: true
    },
    auth_method: {
        type: String,
        required: true,
        enum: ['student_identifier', 'password', 'sso', 'invite']
    },
    account_status: {
        type: String,
        required: true,
        enum: ['pending_verification', 'pending_setup', 'active', 'suspended', 'deactivated'],
        default: 'pending_verification',
        index: true
    },

    /**
     * Monotonic counter used to revoke outstanding JWT access tokens.
     *
     * Student access tokens embed the value current at issue time as a `tv`
     * claim. Bumping this number invalidates every token issued before the bump,
     * which is what makes an otherwise-stateless JWT revocable ahead of its
     * natural expiry. See utils/tokenService.js.
     *
     * @note Only student tokens are version-checked — teacher/admin tokens are
     *       short-lived (8h) and revoking their refresh tokens is sufficient.
     */
    token_version: {
        type: Number,
        default: 0
    },
    password_hash: {
        type: String,
        required: function () { return this.auth_method === 'password'; },
        select: false
    },
    student_details: {
        type: studentDetailsSchema,
        required: function () { return this.user_type === 'student'; }
    },

    // Multi-school support for users in multiple schools (EdLink sync)
    school_ids: [{
        type: Schema.Types.ObjectId,
        ref: 'School'
    }],
    // Primary school for multi-school users
    // Auto-populated from school_id in pre-save hook for backward compatibility
    primary_school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        index: true
    },

    // Primary tenant identifier (CRITICAL for multi-tenancy)
    // Used extensively throughout the codebase
    school_id: {
        type: Schema.Types.ObjectId,
        ref: 'School',
        index: true
    },

    // EdLink academic data (minimal - for basic reporting only)
    grade_levels: [{
        type: String // e.g., ["09", "10"] for multi-grade students
    }],

    // NOTE: Demographics and address fields removed for data minimization
    // Pawse only stores data essential to phone restriction functionality

    enrollment_ids: [{ type: Schema.Types.ObjectId, ref: 'DeviceEnrollment' }],

    password_reset_token: { type: String, select: false },
    password_reset_expires: { type: Date, select: false },
    last_login: { type: Date },
    terms_accepted: { type: Boolean, default: false },
    consent_timestamp: { type: Date },
    failed_login_attempts: {
        type: Number,
        default: 0,
        select: false 
    },
    lock_until: {
        type: Date,
        select: false 
    },
    
    mfa_code: {
        type: String,
        select: false
    },
    mfa_code_expires: {
        type: Date,
        select: false
    },
    mfa_attempts: {
        type: Number,
        select: false
    },

    // Invite System Fields
    invite_token: {
        type: String,
        select: false,
        sparse: true,
        unique: true
    },
    invite_token_expires: {
        type: Date,
        select: false
    },
    invited_by: {
        type: Schema.Types.ObjectId,
        ref: 'User' // Super admin who sent the invite
    },
    invite_accepted_at: {
        type: Date
    },

    // EdLink Integration
    edlink_person_id: {
        type: String,
        sparse: true,
        unique: true,
        index: true
    },
    // Multiple identifiers from SIS (replaces student_details.student_id_school)
    // Types: 'sis_id', 'state_id', 'email', 'student_number', etc.
    edlink_identifiers: [{
        type: { type: String },
        value: { type: String }
    }],
    last_edlink_sync: {
        type: Date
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

    // Device Exemption (for students without smartphones)
    // Set by teachers, visible to admins in accommodations view
    device_exempt: {
        type: Boolean,
        default: false,
        index: true
    },
    device_exempt_reason: {
        type: String,
        trim: true
    },
    device_exempt_by: {
        type: Schema.Types.ObjectId,
        ref: 'User' // Teacher who set the exemption
    },
    device_exempt_at: {
        type: Date
    },

    // WebAuthn / Passkey credentials for passwordless authentication
    passkey_credentials: {
        type: [{
            credential_id: { type: String, required: true },
            public_key: { type: String, required: true },
            counter: { type: Number, required: true, default: 0 },
            transports: [{ type: String }],
            device_name: { type: String, default: 'Passkey' },
            created_at: { type: Date, default: Date.now },
            last_used_at: { type: Date }
        }],
        default: [],
        select: false
    },
    webauthn_challenge: { type: String, select: false },
    webauthn_challenge_expires: { type: Date, select: false },

    // Legal document acceptance tracking
    legal_acceptances: {
        terms: {
            accepted_at: { type: Date },
            version: { type: String }
        },
        dpa: {
            accepted_at: { type: Date },
            version: { type: String }
        },
        direct_notice: {
            accepted_at: { type: Date },
            version: { type: String }
        }
    }

}, {
    timestamps: true
});

// Compound indexes for common queries
userSchema.index({ school_id: 1, edlink_person_id: 1 }); // EdLink sync queries
userSchema.index({ school_id: 1, is_edlink_managed: 1 }); // Find EdLink vs manual users
userSchema.index({ primary_school_id: 1, user_type: 1 }); // Multi-school user queries
userSchema.index({ school_ids: 1 }); // Multi-school membership lookups
userSchema.index({ grade_levels: 1 }); // Grade-based filtering
userSchema.index({ school_id: 1, user_type: 1, device_exempt: 1 }); // Compliance job queries
userSchema.index({ 'passkey_credentials.credential_id': 1 }, { sparse: true }); // Passkey lookup

/**
 * Names are PII about minors, so they are stored as AES-256-GCM ciphertext keyed
 * by ENCRYPTION_KEY, and decrypted on every read path (hydrated documents,
 * `.lean()`, `.select()`, `populate()`, `toJSON()`). The database can no longer
 * filter, search or sort on a name: such a query throws, and the routes that
 * list people sort and search in memory instead.
 *
 * Existing plaintext rows keep reading correctly; convert them with
 * `node scripts/encryptUserNames.js --apply`.
 *
 * @see utils/fieldEncryption.js
 * @see docs/SECURITY.md — "Data protection"
 */
userSchema.plugin(encryptedFieldsPlugin, {
    modelName: 'User',
    fields: ['first_name', 'middle_name', 'last_name']
});

module.exports = mongoose.model('User', userSchema);
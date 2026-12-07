/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file EdLinkIntegration.js
 * @description EdLink OAuth integration metadata - tracks connection status, sync configuration,
 *              and statistics for SIS data synchronization. OAuth tokens are automatically
 *              encrypted at rest using AES-256-GCM.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const crypto = require('crypto');
const logger = require('../utils/logger')('EdLinkIntegration');

// Encryption configuration
const ENCRYPTION_KEY = process.env.EDLINK_TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET;
const ALGORITHM = 'aes-256-gcm';

if (!ENCRYPTION_KEY) {
    logger.warn('No EDLINK_TOKEN_ENCRYPTION_KEY found. EdLink tokens will not be encrypted!');
}

/**
 * Encrypt a token using AES-256-GCM
 * Format: IV:AUTHTAG:CIPHERTEXT (all hex-encoded)
 */
function encryptToken(plaintext) {
    if (!plaintext || !ENCRYPTION_KEY) return plaintext;

    // Check if already encrypted (starts with hex IV pattern)
    if (/^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i.test(plaintext)) {
        return plaintext; // Already encrypted, skip
    }

    const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
    const iv = crypto.randomBytes(12); // 96-bit IV for GCM

    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    let encrypted = cipher.update(plaintext, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag();

    // Return as IV:AUTHTAG:CIPHERTEXT
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

/**
 * Decrypt a token using AES-256-GCM
 */
function decryptToken(encryptedData) {
    if (!encryptedData || !ENCRYPTION_KEY) return encryptedData;

    // Check if encrypted format (IV:AUTHTAG:CIPHERTEXT)
    if (!/^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i.test(encryptedData)) {
        return encryptedData; // Not encrypted, return as-is
    }

    try {
        const [ivHex, authTagHex, encrypted] = encryptedData.split(':');

        const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
        const iv = Buffer.from(ivHex, 'hex');
        const authTag = Buffer.from(authTagHex, 'hex');

        const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
        decipher.setAuthTag(authTag);

        let decrypted = decipher.update(encrypted, 'hex', 'utf8');
        decrypted += decipher.final('utf8');

        return decrypted;
    } catch (error) {
        logger.error('Token decryption failed', error);
        return null; // Return null on decryption failure
    }
}

const edLinkIntegrationSchema = new Schema({
    school_id: {  // Primary school — populated after first sync creates schools
        type: Schema.Types.ObjectId,
        ref: 'School',
        unique: true,
        sparse: true,  // Allow multiple null values, enforce uniqueness for non-null
        index: true
    },
    school_ids: [{  // All schools linked to this integration (district-wide)
        type: Schema.Types.ObjectId,
        ref: 'School'
    }],
    edlink_integration_id: {
        type: String,
        required: true,
        index: true
    },

    connected_by_user_id: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    },

    access_token: {  // Encrypted before storage
        type: String,
        required: true
    },
    refresh_token: {
        type: String
    },
    token_expires_at: {
        type: Date
    },

    provider: {  // Normalized provider name (e.g., 'powerschool', 'infinitecampus')
        type: String,
        index: true
    },
    provider_info: {
        source_name: { type: String },  // e.g., "PowerSchool", "Infinite Campus"
        source_id: { type: String },
        district_id: { type: String },
        supports_periods: { type: Boolean, default: false },
        supports_calendars: { type: Boolean, default: false }
    },

    sync_status: {
        type: String,
        enum: ['active', 'error', 'paused', 'disconnected'],
        default: 'active',
        index: true
    },
    last_sync_at: {
        type: Date
    },
    last_sync_duration_ms: {
        type: Number
    },

    sync_config: {
        auto_sync_people: { type: Boolean, default: true },
        auto_sync_classes: { type: Boolean, default: true },
        auto_sync_periods: { type: Boolean, default: true },
        sync_interval_minutes: { type: Number, default: 1440 }
    },

    error_log: [{
        timestamp: { type: Date, default: Date.now },
        error_type: { type: String },
        error_message: { type: String },
        resolved: { type: Boolean, default: false }
    }],

    sync_stats: {
        total_syncs: { type: Number, default: 0 },
        successful_syncs: { type: Number, default: 0 },
        failed_syncs: { type: Number, default: 0 },
        last_sync_result: {
            students_synced: { type: Number, default: 0 },
            teachers_synced: { type: Number, default: 0 },
            classes_synced: { type: Number, default: 0 },
            periods_synced: { type: Number, default: 0 },
            sessions_synced: { type: Number, default: 0 },
            schools_synced: { type: Number, default: 0 }
        }
    }

}, {
    timestamps: true
});

edLinkIntegrationSchema.index({ school_id: 1, sync_status: 1 });
edLinkIntegrationSchema.index({ school_ids: 1 });
edLinkIntegrationSchema.index({ last_sync_at: 1 });

// Pre-save hook: Encrypt tokens before saving to database
edLinkIntegrationSchema.pre('save', function(next) {
    if (this.isModified('access_token') && this.access_token) {
        this.access_token = encryptToken(this.access_token);
    }
    if (this.isModified('refresh_token') && this.refresh_token) {
        this.refresh_token = encryptToken(this.refresh_token);
    }
    next();
});

// Post-init hook: Decrypt tokens after loading from database
edLinkIntegrationSchema.post('init', function(doc) {
    if (doc.access_token) {
        doc.access_token = decryptToken(doc.access_token);
    }
    if (doc.refresh_token) {
        doc.refresh_token = decryptToken(doc.refresh_token);
    }
});

module.exports = mongoose.model('EdLinkIntegration', edLinkIntegrationSchema);

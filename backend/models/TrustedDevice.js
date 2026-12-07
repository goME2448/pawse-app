/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TrustedDevice.js
 * @description "Remember this device" tokens for teacher/admin login convenience.
 *              30-day cookie-based device trust with automatic cleanup.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const trustedDeviceSchema = new Schema({
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    token: {  // Stored in user's cookie
        type: String,
        default: uuidv4,
        required: true,
        unique: true
    },
    expires_at: {  // 30 days from creation
        type: Date,
        required: true,
        default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    }
}, { timestamps: true });

// TTL index: auto-delete expired device trust records
trustedDeviceSchema.index({ "expires_at": 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('TrustedDevice', trustedDeviceSchema);
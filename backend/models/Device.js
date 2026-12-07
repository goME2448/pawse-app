/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Device.js
 * @description Physical device records (iOS/Android) with platform identifiers and push tokens.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const deviceSchema = new Schema({
    device_record_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },
    platform_device_id: {  // iOS: identifierForVendor, Android: Android ID (NOT IMEI/Serial)
        type: String,
        required: true,
        index: true
    },
    platform: {
        type: String,
        required: true,
        enum: ['ios', 'android'],
        index: true
    },
    device_model: { type: String, required: true },
    os_version: { type: String, required: true },
    push_token: { type: String, index: true },
    live_activity_push_token: { type: String, index: true, sparse: true },
    last_check_in: { type: Date, index: true },
    last_reconnect_at: { type: Date },
    management_status: {
        type: String,
        required: true,
        enum: ['pending_enrollment', 'enrolled', 'unenrolled', 'suspended'],
        default: 'pending_enrollment',
        index: true
    },
    active_enrollment_id: {  // Link to active DeviceEnrollment
        type: Schema.Types.ObjectId,
        ref: 'DeviceEnrollment',
        index: true,
        sparse: true
    },

    // Whether the device had an active cellular plan at enrollment (SIM detected)
    has_cellular_plan: {
        type: Boolean,
        default: true
    },

    // App Attest fields (iOS hardware-backed attestation)
    app_attest_key_id: { type: String, sparse: true },
    app_attest_public_key: { type: String },  // DER-encoded public key (base64)
    app_attest_counter: { type: Number, default: 0 },
    app_attest_verified_at: { type: Date },
    app_attest_environment: { type: String, enum: ['production', 'development'] },
    app_attest_challenge: { type: String },  // Temporary: pending challenge nonce
    app_attest_challenge_created_at: { type: Date },

}, {
    timestamps: true
});

// Enforce unique device per platform (one iOS device with ID X, one Android device with ID X is allowed)
deviceSchema.index({ platform: 1, platform_device_id: 1 }, { unique: true });

module.exports = mongoose.model('Device', deviceSchema);

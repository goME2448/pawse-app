/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file District.js
 * @description Mongoose model for school districts in multi-tenant organizational hierarchy
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const districtSchema = new Schema({
    district_id: {
        type: String,
        default: uuidv4,
        required: true,
        unique: true,
        index: true
    },
    district_name: {
        type: String,
        required: true,
        trim: true,
        index: true
    },
    active: {
        type: Boolean,
        default: true,
        index: true
    },
}, {
    timestamps: true
});

module.exports = mongoose.model('District', districtSchema);
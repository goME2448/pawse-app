/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Policy.js
 * @description App blocking policy model - defines which apps/categories are blocked or allowed
 *              during periods. Supports whitelist (allow_specific) and blacklist (block_specific) modes.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

const ruleSetSchema = new Schema({
    categoryKeys: { type: [String], default: [] },
    appKeys: { type: [String], default: [] }
}, { _id: false });

const policyRulesSchema = new Schema({
    block: { type: ruleSetSchema, default: () => ({}) },
    allow: { type: ruleSetSchema, default: () => ({}) }
}, { _id: false });

const policySchema = new Schema({
    policy_id: { type: String, default: uuidv4, required: true, unique: true, index: true },
    school_id: { type: Schema.Types.ObjectId, ref: 'School', required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    active: { type: Boolean, default: true, index: true },

    mode: {  // Whitelist (allow_specific) or blacklist (block_specific)
        type: String,
        enum: ['allow_specific', 'block_specific'],
        default: 'block_specific',
        required: true
    },

    // DEPRECATED: Legacy tag-based matching system (kept for backwards compatibility)
    color: { type: String, default: 'default' },
    tags: { type: [String], index: true, default: [] },
    priority: { type: Number, default: 0, index: true },

    rules: {
        type: policyRulesSchema,
        required: true,
        validate: {
            validator: function(rules) {
                if (!rules.block || !rules.allow) return true;
                const blockApps = new Set(rules.block.appKeys || []);
                const allowApps = rules.allow.appKeys || [];
                return !allowApps.some(app => blockApps.has(app));
            },
            message: 'Same app cannot be in both block and allow lists'
        }
    },

    /**
     * Whether this is a Pawse-recommended policy template.
     * Recommended policies are seeded automatically for new schools and
     * displayed with a badge in the admin portal.
     */
    is_recommended: { type: Boolean, default: false, index: true },

    /**
     * Theme color for recommended policies (hex color code).
     * Used in the admin portal to visually distinguish different policy templates.
     * Example: '#1890ff' for blue, '#fa541c' for orange-red
     */
    theme_color: { type: String, default: null },

    /**
     * Sort order for recommended policies (lower = appears first).
     * Used to control display order in the admin portal policy library.
     */
    sort_order: { type: Number, default: 999 },

    /**
     * Justification notes for each blocked/allowed item.
     * Keys are category or app keys, values are human-readable explanations.
     * Example: { "Social": "Blocks Instagram, TikTok, FaceTime - major distractions" }
     */
    recommendation_notes: { type: Map, of: String, default: () => new Map() }

}, {
    timestamps: true,
});

module.exports = mongoose.model('Policy', policySchema);
/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DomainCategoryMap.js
 * @description Global domain-to-category mapping for DNS-based compliance monitoring
 * @module models/DomainCategoryMap
 */

const mongoose = require('mongoose');

/**
 * Schema for the global domain-to-category mapping document.
 * There should be at most one document in this collection at a time.
 * The categories field maps policy category keys to { domains: [...], wildcards: [...] }.
 * Category keys must match the existing policy system keys exactly.
 */
const domainCategoryMapSchema = new mongoose.Schema({
    /** Semantic version string for the map (e.g. '2026-03-24-001') */
    version: { type: String, required: true },
    /**
     * Map of category key → { domains: string[], wildcards: string[] }.
     * Mixed type to allow flexible nested structure without strict sub-schema.
     */
    categories: { type: mongoose.Schema.Types.Mixed, required: true }
}, {
    timestamps: true
});

module.exports = mongoose.model('DomainCategoryMap', domainCategoryMapSchema);

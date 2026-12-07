/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file timeRoutes.js
 * @description Trusted time endpoint for iOS app time synchronization
 * @route /api/time
 */

const express = require('express');
const router = express.Router();

/**
 * GET /api/time
 *
 * Returns the current server time as a trusted time source.
 * Used by iOS app to detect device clock manipulation.
 *
 * @returns {Object} Server time in multiple formats
 *
 * Response:
 * {
 *   unixtime: number (seconds since epoch),
 *   iso: string (ISO 8601 format),
 *   utc_datetime: string (UTC datetime)
 * }
 */
router.get('/', (req, res) => {
    const now = new Date();
    res.status(200).json({
        unixtime: Math.floor(now.getTime() / 1000),
        iso: now.toISOString(),
        utc_datetime: now.toUTCString()
    });
});

module.exports = router;

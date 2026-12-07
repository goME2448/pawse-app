/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file developmentRoutes.js
 * @description Registers the developer-only route groups (/api/dev, /api/debug).
 * @module routes/developmentRoutes
 *
 * They are registered only when NODE_ENV is explicitly `development` or `test`.
 * The old gate was `NODE_ENV !== 'production'`, so a deploy that left NODE_ENV
 * unset exposed them, including unauthenticated routes that rewrite every
 * school's recommended policies. The route modules are required here, not at
 * the top of app.js, so nothing in them even loads elsewhere.
 */

const { isLocalEnvironment } = require('../utils/runtimeEnvironment');

/**
 * Mount the dev and debug routers on `app` when running locally.
 *
 * @function registerDevelopmentRoutes
 * @param {import('express').Express} app - The Express application
 * @returns {boolean} Whether the routes were registered
 */
function registerDevelopmentRoutes(app) {
    if (!isLocalEnvironment()) {
        return false;
    }
    app.use('/api/debug', require('./debugRoutes'));
    app.use('/api/dev', require('./devRoutes'));
    return true;
}

module.exports = { registerDevelopmentRoutes };

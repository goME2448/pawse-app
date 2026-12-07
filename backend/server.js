/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file server.js
 * @description Server entrypoint - connects to MongoDB, starts Express, and launches background jobs
 * @module server
 *
 * @architecture
 * This file is a thin entrypoint that:
 * 1. Imports the Express app from app.js (middleware + routes)
 * 2. Connects to MongoDB
 * 3. Starts the HTTP server
 * 4. Launches background jobs (compliance monitoring, EdLink sync)
 * 5. Handles graceful shutdown and process signals
 *
 * The Express app is separated into app.js so it can be imported independently
 * by test suites (Supertest) without starting the server or connecting to a database.
 *
 * **Environment Variables Required:**
 * - MONGO_URI: MongoDB connection string (REQUIRED)
 * - PORT: Server port (default: 10533)
 * - NODE_ENV: Environment mode ('production' disables /api/dev routes)
 *
 * @requires ./app
 * @requires mongoose
 */

const mongoose = require('mongoose');
const app = require('./app');
const logger = require('./utils/logger')('Server');

const PORT = process.env.PORT || 10533;

// ============================================================================
// BACKGROUND JOBS
// ============================================================================
const complianceJobs = require('./jobs/complianceJobs');
const edlinkSyncJobs = require('./jobs/edlinkSyncJobs');

// ============================================================================
// DATABASE CONNECTION & SERVER STARTUP
// ============================================================================

/**
 * MongoDB Connection String Validation
 *
 * MONGO_URI is the only required environment variable for server startup.
 * All other missing env vars will log warnings but allow server to start.
 */
const mongoURI = process.env.MONGO_URI;

if (!mongoURI) {
    logger.error('FATAL: MONGO_URI is not defined in .env file. Server cannot start without database connection.');
    process.exit(1);
}

/**
 * Increase MongoDB connection max listeners to prevent warning
 *
 * The compliance job and other background processes add event listeners
 * to the MongoDB connection. The default limit of 10 can be exceeded
 * during peak activity, causing Node.js to emit a warning.
 *
 * Setting to 100 provides headroom for:
 * - Compliance job queries (multiple concurrent)
 * - Regular API requests
 * - Background sync operations
 */
// Suppress EventEmitter warnings from concurrent MongoDB driver listeners.
// This is a warning threshold, not a performance setting — set once and forget.
mongoose.connection.setMaxListeners(100);
require('events').defaultMaxListeners = 100;

/**
 * Server Startup Sequence
 *
 * 1. Connect to MongoDB
 * 2. Start Express server on configured PORT
 * 3. Initialize compliance monitoring background job
 *
 * If MongoDB connection fails, process exits with code 1.
 */
// MongoDB connection options for scalability
// Connection pooling prevents connection exhaustion under high load
const mongooseOptions = {
    maxPoolSize: 100,          // Supports ~300-500 concurrent student syncs per instance
    minPoolSize: 10,           // Keep warm connections ready
    serverSelectionTimeoutMS: 5000,  // Fail fast if no server available
    socketTimeoutMS: 45000,    // Close inactive sockets after 45 seconds
    // Note: readPreference can be set to 'secondaryPreferred' when read replicas are added
};

mongoose.connect(mongoURI, mongooseOptions)
    .then(() => {
        logger.info('MongoDB connected', { pool: `min=${mongooseOptions.minPoolSize}, max=${mongooseOptions.maxPoolSize}` });
        app.listen(PORT, () => {
            logger.info(`Server running on port ${PORT}`, { env: process.env.NODE_ENV || 'development' });

            // Start compliance monitoring job (10-minute heartbeat checks)
            complianceJobs.start();

            // Start EdLink sync job (checks every 15 minutes for integrations due for sync)
            edlinkSyncJobs.start();
        });
    })
    .catch(err => {
        logger.error('MongoDB connection failed', err);
        process.exit(1);
    });

// ============================================================================
// GLOBAL ERROR HANDLERS
// ============================================================================

/**
 * Unhandled Promise Rejection Handler
 *
 * Catches promises that reject without a .catch() handler.
 * Logs the error but does not crash the server (Node.js 15+ behavior).
 *
 * @param {Error} reason - The rejection reason
 * @param {Promise} promise - The rejected promise
 */
process.on('unhandledRejection', (reason, promise) => {
    logger.error('Unhandled Rejection', reason instanceof Error ? reason : new Error(String(reason)));
    // Note: In production, consider sending to error tracking service (Sentry, etc.)
});

/**
 * Uncaught Exception Handler
 *
 * Catches synchronous errors that bubble up to the event loop.
 * Logs the error and exits gracefully - uncaught exceptions indicate
 * the app is in an undefined state and should restart.
 *
 * @param {Error} error - The uncaught exception
 */
process.on('uncaughtException', (error) => {
    logger.error('Uncaught Exception', error);
    // Perform graceful shutdown
    gracefulShutdown('uncaughtException');
});

// ============================================================================
// GRACEFUL SHUTDOWN
// ============================================================================

/**
 * Graceful Shutdown Handler
 *
 * Cleanly shuts down the server by:
 * 1. Stopping background jobs (compliance monitoring)
 * 2. Closing MongoDB connection
 * 3. Exiting the process
 *
 * @param {string} signal - The signal that triggered shutdown (SIGTERM, SIGINT, etc.)
 */
function gracefulShutdown(signal) {
    logger.info(`Received ${signal}, starting graceful shutdown...`);

    // Stop background jobs first
    complianceJobs.stop();
    edlinkSyncJobs.stop();

    // Close MongoDB connection
    mongoose.connection.close(false).then(() => {
        logger.info('MongoDB connection closed');
        process.exit(0);
    }).catch((err) => {
        logger.error('Error closing MongoDB connection', err);
        process.exit(1);
    });

    // Force exit after 10 seconds if graceful shutdown hangs
    setTimeout(() => {
        logger.error('Forceful shutdown after timeout');
        process.exit(1);
    }, 10000);
}

// Handle termination signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

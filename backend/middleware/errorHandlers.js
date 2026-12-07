/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file errorHandlers.js
 * @description The app's last two handlers: a JSON 404 for unknown routes and a
 *              JSON error handler that never sends a stack trace or an internal
 *              error message.
 * @module middleware/errorHandlers
 *
 * Without these, Express's built-in handler answered every error with an HTML
 * page that includes the full stack trace whenever NODE_ENV is not exactly
 * 'production': a malformed JSON body, a refused browser origin or a crash in a
 * route all showed file paths, line numbers and library versions.
 */

const http = require('http');
const logger = require('../utils/logger')('Error');

/**
 * Pick the status to answer with: the error's own 4xx/5xx status if it carries
 * one (body-parser and CORS errors do), otherwise 500.
 *
 * @function statusOf
 * @param {Error} err - The error passed to next()
 * @returns {number} HTTP status code
 */
function statusOf(err) {
    const status = Number(err && (err.status || err.statusCode));
    return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

/**
 * Register the JSON 404 and the final error handler. Call after every route.
 *
 * @function handleErrors
 * @param {import('express').Express} app - Express application
 * @returns {void}
 */
function handleErrors(app) {
    app.use((req, res) => {
        res.status(404).json({ success: false, message: 'Not found' });
    });

    // Express recognises an error handler by its four parameters, so `next`
    // must stay in the signature even though it is only used when headers are
    // already out.
    app.use((err, req, res, next) => {
        if (res.headersSent) {
            return next(err);
        }
        const status = statusOf(err);
        if (status >= 500) {
            logger.error(`Unhandled error on ${req.method} ${req.path}`, err);
        }
        // The client gets the standard phrase for the status, never err.message:
        // a body-parser message quotes the request, and a crash's message can
        // name hosts, paths or queries.
        const message = status >= 500 ? 'Internal server error' : (http.STATUS_CODES[status] || 'Bad request');
        return res.status(status).json({ success: false, message });
    });
}

module.exports = { handleErrors, statusOf };

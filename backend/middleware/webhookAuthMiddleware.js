/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file webhookAuthMiddleware.js
 * @description HMAC signature verification for inbound third-party webhooks.
 * @module middleware/webhookAuthMiddleware
 */

const crypto = require('crypto');
const logger = require('../utils/logger')('WebhookAuth');

/**
 * Compare two strings in constant time.
 *
 * `crypto.timingSafeEqual` throws when the buffers differ in length, which would
 * itself leak length information through the error path — so length is checked
 * first and a fixed-length comparison is still performed on mismatch.
 *
 * @function safeCompare
 * @param {string} a - First value
 * @param {string} b - Second value
 * @returns {boolean} True when the values are identical
 */
function safeCompare(a, b) {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) {
        // Still burn a comparison so timing does not distinguish
        // "wrong length" from "wrong content".
        crypto.timingSafeEqual(bufA, bufA);
        return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Build an Express middleware that authenticates a webhook via HMAC-SHA256.
 *
 * The signature is computed over the RAW request body, which `app.js` captures
 * onto `req.rawBody` during JSON parsing. Re-serializing `req.body` would not
 * reproduce the sender's bytes and the check would never match.
 *
 * Behaviour:
 * - Secret not configured -> 503. The endpoint FAILS CLOSED: a missing secret
 *   must never degrade into accepting unauthenticated traffic.
 * - Signature header absent or malformed -> 401.
 * - Signature mismatch -> 401.
 *
 * Accepted header forms: `<hex>` and `sha256=<hex>`.
 *
 * @function verifyWebhookSignature
 * @param {Object} options - Configuration
 * @param {string} options.headerName - Lowercase header carrying the signature
 * @param {string} options.secretEnvVar - Name of the env var holding the shared secret
 * @param {string} [options.provider='webhook'] - Label used in logs
 * @returns {Function} Express middleware
 *
 * @note The secret is read per-request rather than at module load so that
 *       configuration changes (and tests) take effect without a process restart.
 * @note EdLink's exact signature construction must be confirmed against
 *       https://ed.link/docs before this endpoint is given real side effects;
 *       HMAC-SHA256-hex over the raw body is the near-universal convention and
 *       is what this implements.
 *
 * @example
 * router.post('/webhooks',
 *   verifyWebhookSignature({
 *     headerName: 'x-edlink-signature',
 *     secretEnvVar: 'EDLINK_WEBHOOK_SECRET',
 *     provider: 'EdLink'
 *   }),
 *   handler
 * );
 */
function verifyWebhookSignature({ headerName, secretEnvVar, provider = 'webhook' }) {
    return (req, res, next) => {
        const secret = process.env[secretEnvVar];

        if (!secret) {
            logger.error(
                `${provider} webhook rejected: ${secretEnvVar} is not configured. ` +
                'Endpoint fails closed until a shared secret is set.'
            );
            return res.status(503).json({ message: 'Webhook endpoint is not configured.' });
        }

        const provided = req.headers[headerName];
        if (!provided || typeof provided !== 'string') {
            logger.warn(`${provider} webhook rejected: missing ${headerName} header`);
            return res.status(401).json({ message: 'Invalid webhook signature.' });
        }

        // Accept both `<hex>` and `sha256=<hex>`.
        const candidate = provided.startsWith('sha256=') ? provided.slice(7) : provided;

        // rawBody is populated by the express.json verify hook in app.js. An empty
        // body still has a well-defined signature, so fall back to an empty buffer
        // rather than accepting the request.
        const rawBody = Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.alloc(0);

        const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

        if (!safeCompare(candidate.toLowerCase(), expected)) {
            logger.warn(`${provider} webhook rejected: signature mismatch`);
            return res.status(401).json({ message: 'Invalid webhook signature.' });
        }

        return next();
    };
}

module.exports = { verifyWebhookSignature, safeCompare };

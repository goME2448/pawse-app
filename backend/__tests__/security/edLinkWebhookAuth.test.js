/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file edLinkWebhookAuth.test.js
 * @description Verifies the EdLink webhook endpoint authenticates callers via
 *              HMAC signature and fails closed when unconfigured.
 */

const crypto = require('crypto');

const SECRET = 'test-edlink-webhook-secret';

const { getApp } = require('../helpers/app');

let request;
beforeAll(() => {
    request = getApp();
});

/** Compute the signature EdLink is expected to send for a given payload. */
function sign(payload, secret = SECRET) {
    return crypto.createHmac('sha256', secret)
        .update(Buffer.from(JSON.stringify(payload), 'utf8'))
        .digest('hex');
}

describe('POST /api/edlink/webhooks - authentication', () => {
    const payload = { event: 'person.updated', id: 'evt_123' };

    afterEach(() => {
        delete process.env.EDLINK_WEBHOOK_SECRET;
    });

    it('rejects an unsigned request', async () => {
        process.env.EDLINK_WEBHOOK_SECRET = SECRET;

        const res = await request.post('/api/edlink/webhooks').send(payload);

        expect(res.status).toBe(401);
    });

    it('rejects a request with an incorrect signature', async () => {
        process.env.EDLINK_WEBHOOK_SECRET = SECRET;

        const res = await request
            .post('/api/edlink/webhooks')
            .set('x-edlink-signature', sign(payload, 'wrong-secret'))
            .send(payload);

        expect(res.status).toBe(401);
    });

    it('rejects a signature of the right shape but wrong content (tampered body)', async () => {
        process.env.EDLINK_WEBHOOK_SECRET = SECRET;

        const res = await request
            .post('/api/edlink/webhooks')
            .set('x-edlink-signature', sign({ event: 'person.deleted' }))
            .send(payload);

        expect(res.status).toBe(401);
    });

    it('accepts a correctly signed request', async () => {
        process.env.EDLINK_WEBHOOK_SECRET = SECRET;

        const res = await request
            .post('/api/edlink/webhooks')
            .set('x-edlink-signature', sign(payload))
            .send(payload);

        expect(res.status).toBe(200);
        expect(res.body.received).toBe(true);
    });

    it('accepts the sha256= prefixed signature form', async () => {
        process.env.EDLINK_WEBHOOK_SECRET = SECRET;

        const res = await request
            .post('/api/edlink/webhooks')
            .set('x-edlink-signature', `sha256=${sign(payload)}`)
            .send(payload);

        expect(res.status).toBe(200);
    });

    it('fails closed with 503 when no webhook secret is configured', async () => {
        // Endpoint must never accept unauthenticated traffic just because the
        // operator forgot to set the secret.
        const res = await request
            .post('/api/edlink/webhooks')
            .set('x-edlink-signature', sign(payload))
            .send(payload);

        expect(res.status).toBe(503);
    });

    it('does not leak the expected signature in the error body', async () => {
        process.env.EDLINK_WEBHOOK_SECRET = SECRET;

        const res = await request
            .post('/api/edlink/webhooks')
            .set('x-edlink-signature', 'deadbeef')
            .send(payload);

        expect(JSON.stringify(res.body)).not.toContain(sign(payload));
        expect(JSON.stringify(res.body)).not.toContain(SECRET);
    });
});

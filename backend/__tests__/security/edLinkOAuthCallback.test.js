/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file edLinkOAuthCallback.test.js
 * @description The legacy EdLink OAuth callback had no CSRF state validation and
 *              would exchange any attacker-supplied code using our client secret.
 *              Its initiator (POST /connect) is already disabled, so the callback
 *              is unreachable by any legitimate flow and must reject everything.
 */

const edLinkService = require('../../services/edLinkService');

const { getApp } = require('../helpers/app');

let request;
beforeAll(() => {
    request = getApp();
});

describe('GET /api/edlink/callback - deprecated OAuth callback is closed', () => {
    beforeEach(() => {
        edLinkService.exchangeCodeForToken = jest.fn();
    });

    it('rejects a callback bearing an authorization code', async () => {
        const res = await request.get('/api/edlink/callback').query({ code: 'attacker-supplied-code' });

        expect(res.status).toBe(410);
    });

    it('never exchanges an unsolicited code against our client secret', async () => {
        await request.get('/api/edlink/callback').query({ code: 'attacker-supplied-code', state: 'anything' });

        expect(edLinkService.exchangeCodeForToken).not.toHaveBeenCalled();
    });

    it('rejects consistently with POST /connect, which is already disabled', async () => {
        const callback = await request.get('/api/edlink/callback').query({ code: 'x' });

        // Both halves of the legacy manual OAuth flow must be shut, not just one.
        expect(callback.status).toBe(410);
    });
});

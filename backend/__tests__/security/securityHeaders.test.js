/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file securityHeaders.test.js
 * @description Verifies helmet security response headers are applied app-wide.
 */


const { getApp } = require('../helpers/app');

let request;
beforeAll(() => {
    request = getApp();
});

describe('Security response headers (helmet)', () => {
    it('sets X-Content-Type-Options: nosniff', async () => {
        const res = await request.get('/');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('sets X-Frame-Options to deny clickjacking', async () => {
        const res = await request.get('/');
        expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    });

    it('removes the X-Powered-By fingerprinting header', async () => {
        const res = await request.get('/');
        expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('sets a Referrer-Policy', async () => {
        const res = await request.get('/');
        expect(res.headers['referrer-policy']).toBeDefined();
    });

    it('sets HSTS so browsers pin TLS', async () => {
        const res = await request.get('/');
        expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
    });

    it('sets a Content-Security-Policy', async () => {
        const res = await request.get('/');
        expect(res.headers['content-security-policy']).toBeDefined();
    });

    it('allows cross-origin resource reads so the portal is not broken by CORP', async () => {
        // helmet defaults CORP to same-origin, which would block portal.pawseapp.com
        // from reading api responses. Must be explicitly relaxed for this API.
        const res = await request.get('/');
        expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    });

    it('applies headers to API routes, not just the health check', async () => {
        const res = await request.get('/api/time');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
    });
});

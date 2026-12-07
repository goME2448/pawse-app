/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file refreshRateLimit.test.js
 * @description The token-refresh endpoints must survive a whole school NATed
 *              behind one egress IP. The shared strictAuthLimiter (30 req /
 *              15 min, keyed by IP) would 429 most of a school's devices, and
 *              both mobile clients treat any 4xx on refresh as "session dead"
 *              and force a QR re-enrollment.
 */

const { buildRefreshKey, REFRESH_IP_MAX, REFRESH_TOKEN_MAX } = require('../../middleware/refreshRateLimit');

describe('Refresh endpoint rate limiting', () => {
    describe('key derivation', () => {
        it('buckets by the presented refresh token, not the shared school IP', () => {
            const deviceA = buildRefreshKey({ body: { refreshToken: 'token-a' }, ip: '203.0.113.9' });
            const deviceB = buildRefreshKey({ body: { refreshToken: 'token-b' }, ip: '203.0.113.9' });

            expect(deviceA).not.toBe(deviceB);
        });

        it('gives the same device the same bucket across requests', () => {
            const first = buildRefreshKey({ body: { refreshToken: 'token-a' }, ip: '203.0.113.9' });
            const second = buildRefreshKey({ body: { refreshToken: 'token-a' }, ip: '198.51.100.4' });

            expect(first).toBe(second);
        });

        it('does not use the raw refresh token as the bucket key', () => {
            // Keys land in logs and in-memory stores; the credential must not.
            const key = buildRefreshKey({ body: { refreshToken: 'super-secret-token' }, ip: '203.0.113.9' });

            expect(key).not.toContain('super-secret-token');
        });

        it('accepts the snake_case body field used by the teacher/admin endpoint', () => {
            const snake = buildRefreshKey({ body: { refresh_token: 'token-a' }, ip: '203.0.113.9' });
            const camel = buildRefreshKey({ body: { refreshToken: 'token-a' }, ip: '203.0.113.9' });

            expect(snake).toBe(camel);
        });

        it('falls back to the IP when no token is presented', () => {
            const key = buildRefreshKey({ body: {}, ip: '203.0.113.9' });

            expect(key).toContain('203.0.113.9');
        });

        it('normalizes the IP fallback through the library rather than using it raw', () => {
            // A raw req.ip key lets anyone with a routed IPv6 block pick a fresh
            // address per request and mint a fresh quota each time. The key must go
            // through express-rate-limit's subnet normalizer. The suite stubs that
            // helper with a `norm(...)` marker (see __tests__/helpers/mocks.js).
            const key = buildRefreshKey({ body: {}, ip: '2001:db8:1234:5678::1' });

            expect(key).toContain('norm(');
        });

        it('does not normalize away the distinction between different clients', () => {
            const first = buildRefreshKey({ body: {}, ip: '2001:db8:1234:5678::1' });
            const other = buildRefreshKey({ body: {}, ip: '2001:db8:9999:8888::1' });

            expect(first).not.toBe(other);
        });

        it('tolerates a missing body without throwing', () => {
            expect(() => buildRefreshKey({ ip: '203.0.113.9' })).not.toThrow();
        });
    });

    describe('ceilings', () => {
        it('allows enough per-IP volume for a NATed school', () => {
            // ~500 devices refreshing hourly is ~125 requests per 15-minute window
            // from a single school egress IP. The old shared ceiling was 30.
            expect(REFRESH_IP_MAX).toBeGreaterThan(500);
        });

        it('still caps how often one refresh token can be replayed', () => {
            expect(REFRESH_TOKEN_MAX).toBeLessThanOrEqual(20);
        });
    });
});

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file refreshTokenLifetimes.test.js
 * @description A rotated refresh token keeps its account's lifetime: 30 days for
 *              staff, 90 for students. Rotation gave every replacement the
 *              student lifetime, so once rotation was always on, a staff session
 *              stretched from 30 days to 90 on its first refresh.
 */

const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser, createRefreshToken } = require('../helpers/factories');
const RefreshToken = require('../../models/RefreshToken');

useTestDB();

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from now until the stored token with this value expires. */
async function daysLeft(token) {
    const row = await RefreshToken.findOne({ token });
    return (row.expires_at.getTime() - Date.now()) / DAY_MS;
}

describe('Rotated refresh tokens keep their account\'s lifetime', () => {
    let request;
    let school;
    let admin;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school, admin } = await createTestSchoolWithAdmin());
    });

    it('a staff replacement lasts 30 days, not 90', async () => {
        const refresh = await createRefreshToken({ user_id: admin._id, expires_at: new Date(Date.now() + 30 * DAY_MS) });

        const res = await request.post('/api/auth/refresh-token').send({ refresh_token: refresh.token });

        expect(res.status).toBe(200);
        const left = await daysLeft(res.body.refresh_token);
        expect(left).toBeGreaterThan(29.9);
        expect(left).toBeLessThanOrEqual(30);
    });

    it('a staff replacement handed to a racing second request also lasts 30 days', async () => {
        const refresh = await createRefreshToken({ user_id: admin._id, expires_at: new Date(Date.now() + 30 * DAY_MS) });

        await request.post('/api/auth/refresh-token').send({ refresh_token: refresh.token });
        const second = await request.post('/api/auth/refresh-token').send({ refresh_token: refresh.token });

        expect(second.status).toBe(200);
        expect(await daysLeft(second.body.refresh_token)).toBeLessThanOrEqual(30);
    });

    it('a student replacement still lasts 90 days', async () => {
        const student = await createUser({ user_type: 'student', school_id: school._id });
        const refresh = await createRefreshToken({ user_id: student._id, expires_at: new Date(Date.now() + 90 * DAY_MS) });

        const res = await request.post('/api/auth/refresh-student-token').send({ refreshToken: refresh.token });

        expect(res.status).toBe(200);
        expect(await daysLeft(res.body.refreshToken)).toBeGreaterThan(89.9);
    });
});

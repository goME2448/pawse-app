/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file refreshEndpointRoles.test.js
 * @description Each refresh route serves one kind of account. The student
 *              route never checked, so a teacher's or admin's refresh token
 *              presented there came back as an access token carrying the
 *              staff role but the student lifetime (30 days at the time),
 *              outliving every staff session limit.
 */

const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser, createRefreshToken } = require('../helpers/factories');
const RefreshToken = require('../../models/RefreshToken');

useTestDB();

describe('Refresh routes serve only their own kind of account', () => {
    let request;
    let school;
    let admin;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school, admin } = await createTestSchoolWithAdmin());
    });

    it('the student route refuses an admin\'s refresh token, and leaves it usable', async () => {
        const refresh = await createRefreshToken({ user_id: admin._id });

        const res = await request.post('/api/auth/refresh-student-token').send({ refreshToken: refresh.token });

        expect(res.status).toBe(403);
        expect(res.body.accessToken).toBeUndefined();
        expect((await RefreshToken.findById(refresh._id)).consumed_at).toBeFalsy();
    });

    it('the staff route refuses a student\'s refresh token', async () => {
        const student = await createUser({ user_type: 'student', school_id: school._id });
        const refresh = await createRefreshToken({ user_id: student._id });

        const res = await request.post('/api/auth/refresh-token').send({ refresh_token: refresh.token });

        expect(res.status).toBe(403);
        expect(res.body.access_token).toBeUndefined();
    });

    it('each still serves its own', async () => {
        const student = await createUser({ user_type: 'student', school_id: school._id });
        const studentRefresh = await createRefreshToken({ user_id: student._id });
        const adminRefresh = await createRefreshToken({ user_id: admin._id });

        const studentRes = await request.post('/api/auth/refresh-student-token').send({ refreshToken: studentRefresh.token });
        const adminRes = await request.post('/api/auth/refresh-token').send({ refresh_token: adminRefresh.token });

        expect(studentRes.status).toBe(200);
        expect(adminRes.status).toBe(200);
    });
});

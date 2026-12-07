/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file accessTokenShape.test.js
 * @description Only a real access token opens the API. The middleware refused
 *              MFA tokens by name but let the 10-minute onboarding token (which
 *              anyone holding a student's onboarding code receives) through as
 *              a login, and it accepted any HMAC algorithm the library allows
 *              rather than the one the backend signs with.
 */

const jwt = require('jsonwebtoken');
const { getApp } = require('../helpers/app');
const { TEST_SECRET } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');

useTestDB();

describe('The API accepts only HS256 access tokens', () => {
    let request;
    let teacher;
    let school;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school } = await createTestSchoolWithAdmin());
        teacher = await createUser({ user_type: 'teacher', school_id: school._id });
    });

    function accessPayload() {
        return {
            userId: teacher.user_id,
            mongoId: teacher._id.toString(),
            userType: 'teacher',
            schoolId: school.school_id,
            schoolMongoId: school._id.toString(),
            tv: 0
        };
    }

    it('refuses an onboarding token as a login', async () => {
        const onboarding = jwt.sign({ mongoId: teacher._id.toString(), purpose: 'onboarding' }, TEST_SECRET, { expiresIn: '10m' });

        const res = await request.get('/api/users/me').set('Authorization', `Bearer ${onboarding}`);

        expect(res.status).toBe(401);
    });

    it('refuses an access token carrying any purpose', async () => {
        const tagged = jwt.sign({ ...accessPayload(), purpose: 'anything' }, TEST_SECRET, { expiresIn: '1h' });

        const res = await request.get('/api/teacher/classes').set('Authorization', `Bearer ${tagged}`);

        expect(res.status).toBe(401);
    });

    it('refuses a token signed with another HMAC algorithm', async () => {
        const hs512 = jwt.sign(accessPayload(), TEST_SECRET, { algorithm: 'HS512', expiresIn: '1h' });

        const res = await request.get('/api/teacher/classes').set('Authorization', `Bearer ${hs512}`);

        expect(res.status).toBe(401);
    });

    it('still accepts an ordinary access token', async () => {
        const token = jwt.sign(accessPayload(), TEST_SECRET, { expiresIn: '1h' });

        const res = await request.get('/api/teacher/classes').set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
    });
});

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file sessionsEndEverywhere.test.js
 * @description Logging out, and setting a new password through a reset link,
 *              must end every session the account holds, including access
 *              tokens already issued. Both deleted the refresh tokens but left
 *              every access token working until it expired (8 hours for
 *              staff), so a password reset after a break-in did not lock the
 *              intruder out.
 */

const crypto = require('crypto');
const { getApp } = require('../helpers/app');
const { adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin } = require('../helpers/factories');
const User = require('../../models/User');

useTestDB();

describe('Ending a session ends every session', () => {
    let request;
    let school;
    let admin;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school, admin } = await createTestSchoolWithAdmin());
    });

    /** An access token as the backend issues it, carrying the revocation claim. */
    function liveToken() {
        return adminToken({
            userId: admin.user_id,
            mongoId: admin._id.toString(),
            schoolMongoId: school._id.toString(),
            schoolId: school.school_id,
            tv: admin.token_version || 0
        });
    }

    it('logging out refuses the access token that was just used', async () => {
        const token = liveToken();
        expect((await request.get('/api/users/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);

        const logout = await request.post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
        expect(logout.status).toBe(200);

        const after = await request.get('/api/users/me').set('Authorization', `Bearer ${token}`);
        expect(after.status).toBe(401);
        expect(after.body.message).toMatch(/revoked/i);
    });

    it('logging out on one device also refuses the other devices\' access tokens', async () => {
        const laptop = liveToken();
        const otherBrowser = liveToken();

        await request.post('/api/auth/logout').set('Authorization', `Bearer ${laptop}`);

        expect((await request.get('/api/users/me').set('Authorization', `Bearer ${otherBrowser}`)).status).toBe(401);
    });

    it('a password reset refuses every access token issued before it', async () => {
        const stolen = liveToken();
        expect((await request.get('/api/users/me').set('Authorization', `Bearer ${stolen}`)).status).toBe(200);
        const rawResetToken = 'reset-token-for-this-test';
        await User.updateOne({ _id: admin._id }, {
            password_reset_token: crypto.createHash('sha256').update(rawResetToken).digest('hex'),
            password_reset_expires: new Date(Date.now() + 60 * 60 * 1000)
        });

        const reset = await request
            .post('/api/auth/set-initial-password')
            .send({ token: rawResetToken, password: 'Brand.New-Password-9' });
        expect(reset.status).toBe(200);

        const old = await request.get('/api/users/me').set('Authorization', `Bearer ${stolen}`);
        expect(old.status).toBe(401);
        expect(old.body.message).toMatch(/revoked/i);

        // The session the reset itself hands out still works.
        const fresh = await request.get('/api/users/me').set('Authorization', `Bearer ${reset.body.accessToken}`);
        expect(fresh.status).toBe(200);
    });
});

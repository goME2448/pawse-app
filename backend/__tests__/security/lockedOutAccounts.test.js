/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file lockedOutAccounts.test.js
 * @description A suspended or deactivated account must be locked out of every
 *              way in: password login, an access token it already holds, a
 *              refresh token it already holds, device reconnect, and the
 *              password-reset flow, which used to set any account back to
 *              'active' and so let a suspended teacher un-suspend themselves.
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { getApp } = require('../helpers/app');
const { TEST_SECRET } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const {
    createTestSchoolWithAdmin, createUser, createRefreshToken, createDevice, createDeviceEnrollment
} = require('../helpers/factories');
const User = require('../../models/User');

useTestDB();

describe('Suspended and deactivated accounts are locked out', () => {
    let request;
    let school;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school } = await createTestSchoolWithAdmin());
    });

    /** An access token shaped exactly like the ones login issues. */
    function realAccessToken(user) {
        return jwt.sign({
            userId: user.user_id,
            mongoId: user._id,
            userType: user.user_type,
            schoolId: school.school_id,
            schoolMongoId: school._id,
            tv: user.token_version || 0
        }, TEST_SECRET, { expiresIn: '8h' });
    }

    describe.each(['suspended', 'deactivated'])('a %s teacher', (status) => {
        let teacher;

        beforeEach(async () => {
            teacher = await createUser({
                user_type: 'teacher',
                school_id: school._id,
                email_address: `teacher-${status}@pawseapp.com`,
                account_status: status
            });
        });

        it('cannot log in with the right password', async () => {
            const res = await request
                .post('/api/auth/login')
                .send({ email: teacher.email_address, password: 'TestPassword1!' });

            expect(res.status).toBe(403);
            expect(res.body.mfa_required).toBeUndefined();
            expect(res.body.mfaToken).toBeUndefined();
        });

        it('cannot keep using an access token issued before the suspension', async () => {
            const res = await request
                .get('/api/teacher/classes')
                .set('Authorization', `Bearer ${realAccessToken(teacher)}`);

            expect(res.status).toBe(401);
        });

        it('cannot refresh a session it already holds', async () => {
            const refresh = await createRefreshToken({ user_id: teacher._id });

            const res = await request
                .post('/api/auth/refresh-token')
                .send({ refresh_token: refresh.token });

            expect(res.status).toBe(403);
            expect(res.body.access_token).toBeUndefined();
        });

        it('is not sent a password-reset link', async () => {
            await request
                .post('/api/auth/forgot-password')
                .send({ email: teacher.email_address });

            const after = await User.findById(teacher._id).select('+password_reset_token');
            expect(after.password_reset_token).toBeUndefined();
        });

        it('cannot reactivate itself through a reset link it already holds', async () => {
            const rawToken = crypto.randomBytes(32).toString('hex');
            await User.updateOne({ _id: teacher._id }, {
                password_reset_token: crypto.createHash('sha256').update(rawToken).digest('hex'),
                password_reset_expires: new Date(Date.now() + 3600000)
            });

            const res = await request
                .post('/api/auth/set-initial-password')
                .send({ token: rawToken, password: 'NewPassword1!' });

            expect(res.status).toBe(403);
            expect(res.body.accessToken).toBeUndefined();
            const after = await User.findById(teacher._id);
            expect(after.account_status).toBe(status);
        });
    });

    describe('a deactivated student', () => {
        let student;
        let device;

        beforeEach(async () => {
            student = await createUser({ user_type: 'student', school_id: school._id, account_status: 'deactivated' });
            device = await createDevice({ platform: 'ios' });
            const enrollment = await createDeviceEnrollment({
                user_id: student._id,
                school_id: school._id,
                device_id: device._id
            });
            device.active_enrollment_id = enrollment._id;
            await device.save();
        });

        it('cannot mint a new session from its device id', async () => {
            const res = await request
                .post('/api/auth/reconnect-device')
                .send({ platform_device_id: device.platform_device_id, platform: 'ios' });

            expect(res.status).toBe(403);
            expect(res.body.accessToken).toBeUndefined();
        });

        it('cannot refresh a session it already holds', async () => {
            const refresh = await createRefreshToken({ user_id: student._id });

            const res = await request
                .post('/api/auth/refresh-student-token')
                .send({ refreshToken: refresh.token });

            expect(res.status).toBe(403);
            expect(res.body.accessToken).toBeUndefined();
        });
    });

    describe('active accounts are unaffected', () => {
        it('an active teacher still reaches the MFA step', async () => {
            const teacher = await createUser({
                user_type: 'teacher', school_id: school._id, email_address: 'active-teacher@pawseapp.com'
            });

            const res = await request
                .post('/api/auth/login')
                .send({ email: teacher.email_address, password: 'TestPassword1!' });

            expect(res.status).toBe(200);
        });

        it('an active teacher\'s access token still works', async () => {
            const teacher = await createUser({ user_type: 'teacher', school_id: school._id });

            const res = await request
                .get('/api/teacher/classes')
                .set('Authorization', `Bearer ${realAccessToken(teacher)}`);

            expect(res.status).toBe(200);
        });
    });
});

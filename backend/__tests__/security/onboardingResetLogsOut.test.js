/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file onboardingResetLogsOut.test.js
 * @description Resetting a student's onboarding (a new or lost phone) must log
 *              the old phone out. The teacher reset deleted the enrollment but
 *              kept the refresh token, so the old phone kept a working session
 *              for up to 90 days and could overwrite the new phone's push token;
 *              the batch paths skipped either the refresh tokens or the
 *              revocation of access tokens already issued.
 */

const mongoose = require('mongoose');
const { getApp } = require('../helpers/app');
const { teacherToken, adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createFullClassSetup } = require('../helpers/factories');
const { issueStudentAccessToken, issueRefreshToken } = require('../../utils/tokenService');
const RefreshToken = require('../../models/RefreshToken');

useTestDB();

describe('Resetting a student\'s onboarding logs the old phone out', () => {
    let request;
    let setup;
    let oldAccess;

    beforeAll(async () => {
        request = getApp();
        // These paths run in transactions; see deviceTransfer.test.js.
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    });

    beforeEach(async () => {
        setup = await createFullClassSetup();
        oldAccess = issueStudentAccessToken(setup.student, setup.school);
        await issueRefreshToken(setup.student._id);
    });

    const teacher = () => `Bearer ${teacherToken({
        userId: setup.teacher.user_id,
        mongoId: setup.teacher._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id
    })}`;
    const admin = () => `Bearer ${adminToken({
        mongoId: setup.admin._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id
    })}`;

    const paths = [
        ['teacher reset', () => request.post(`/api/teacher/students/${setup.student._id}/reset-onboarding`).set('Authorization', teacher())],
        ['teacher class regenerate', () => request.post(`/api/teacher/classes/${setup.classInstance._id}/regenerate-codes`)
            .set('Authorization', teacher()).send({ studentIds: [setup.student._id.toString()] })],
        ['teacher roster regenerate', () => request.post(`/api/teacher/students/classes/${setup.classInstance._id}/regenerate-codes`)
            .set('Authorization', teacher()).send({ studentIds: [setup.student._id.toString()] })],
        ['admin regenerate', () => request.post(`/api/admin/users/student/${setup.student._id}/regenerate-code`).set('Authorization', admin())]
    ];

    it.each(paths)('%s: the old refresh token is gone and the old access token refused', async (_label, reset) => {
        const before = await request.get('/api/users/me').set('Authorization', `Bearer ${oldAccess}`);
        expect(before.status).toBe(200);

        const res = await reset();

        expect(res.status).toBe(200);
        expect(await RefreshToken.countDocuments({ user_id: setup.student._id })).toBe(0);
        // Refused by the revocation check itself, not merely by a route that
        // happens to want an active device enrollment.
        const after = await request.get('/api/users/me').set('Authorization', `Bearer ${oldAccess}`);
        expect(after.status).toBe(401);
        expect(after.body.message).toMatch(/revoked/i);
    });
});

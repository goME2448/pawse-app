/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file suspensionRevokesSession.test.js
 * @description Suspending or deactivating a student from the admin portal must
 *              actually terminate that student's session. A revocation primitive
 *              nothing calls is not a revocation capability.
 */

const { getApp } = require('../helpers/app');
const jwt = require('jsonwebtoken');
const { TEST_SECRET, adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const User = require('../../models/User');
const RefreshToken = require('../../models/RefreshToken');

useTestDB();

let request;
beforeAll(() => {
    request = getApp();
});

const protectedUrl = '/api/admin/policies/schools/test-school/policies';

describe('Suspending a student revokes their session', () => {
    let school, admin, student;

    beforeEach(async () => {
        const bundle = await createTestSchoolWithAdmin();
        school = bundle.school;
        admin = bundle.admin;
        student = await createUser({
            user_type: 'student',
            school_id: school._id,
            account_status: 'active',
        });
    });

    function adminAuth() {
        return adminToken({
            userId: admin.user_id,
            mongoId: admin._id.toString(),
            schoolMongoId: school._id.toString(),
            schoolId: school.school_id,
            userType: 'admin',
            user_type: 'admin',
        });
    }

    function studentTokenFor(user) {
        return jwt.sign({
            userId: user.user_id,
            mongoId: user._id.toString(),
            schoolMongoId: school._id.toString(),
            schoolId: school.school_id,
            userType: 'student',
            tv: user.token_version || 0,
        }, TEST_SECRET, { expiresIn: '30d' });
    }

    async function updateStudent(status) {
        return request
            .put(`/api/admin/users/student/${student._id}`)
            .set('Authorization', `Bearer ${adminAuth()}`)
            .send({
                firstName: 'Test',
                lastName: 'Student',
                gradeLevel: '09',
                account_status: status,
            });
    }

    it('rejects the student\'s existing access token after suspension', async () => {
        const tokenBefore = studentTokenFor(student);

        const update = await updateStudent('suspended');
        expect(update.status).toBe(200);

        const res = await request
            .get(protectedUrl)
            .set('Authorization', `Bearer ${tokenBefore}`);

        expect(res.status).toBe(401);
    });

    it('deletes the suspended student\'s refresh tokens so they cannot mint a new one', async () => {
        await RefreshToken.create({
            token: 'student-refresh-before-suspension',
            user_id: student._id,
            expires_at: new Date(Date.now() + 86400000),
        });

        await updateStudent('suspended');

        expect(await RefreshToken.countDocuments({ user_id: student._id })).toBe(0);
    });

    it('also revokes on deactivation', async () => {
        const tokenBefore = studentTokenFor(student);

        await updateStudent('deactivated');

        const res = await request
            .get(protectedUrl)
            .set('Authorization', `Bearer ${tokenBefore}`);

        expect(res.status).toBe(401);
    });

    it('does NOT revoke when the edit leaves the account active', async () => {
        // A plain name/grade edit must not sign the student out.
        const tokenBefore = studentTokenFor(student);

        await updateStudent('active');

        const res = await request
            .get(protectedUrl)
            .set('Authorization', `Bearer ${tokenBefore}`);

        expect(res.status).not.toBe(401);
    });

    it('does not bump token_version on a no-op active edit', async () => {
        const before = (await User.findById(student._id)).token_version;

        await updateStudent('active');

        const after = (await User.findById(student._id)).token_version;
        expect(after).toBe(before);
    });
});

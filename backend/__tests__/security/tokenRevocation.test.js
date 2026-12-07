/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file tokenRevocation.test.js
 * @description Student access tokens carry a token_version claim so they can be
 *              revoked server-side before their natural expiry.
 */

const jwt = require('jsonwebtoken');
const { TEST_SECRET, adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const User = require('../../models/User');
const RefreshToken = require('../../models/RefreshToken');
const { revokeAllTokensForUser } = require('../../utils/tokenService');

useTestDB();

const { getApp } = require('../helpers/app');

let request;
beforeAll(() => {
    request = getApp();
});

// A route guarded by authMiddleware only, so the assertions below exercise the
// middleware rather than downstream RBAC. A 401 here means the token was rejected.
const protectedUrl = '/api/admin/policies/schools/test-school/policies';

describe('Student access token revocation', () => {
    let school, student;

    beforeEach(async () => {
        const bundle = await createTestSchoolWithAdmin();
        school = bundle.school;
        student = await createUser({
            user_id: 'student-revocation-test',
            user_type: 'student',
            school_id: school._id,
        });
    });

    /** Mint a student token the way authRoutes does, at a given token version. */
    function studentTokenAtVersion(tv) {
        return jwt.sign({
            userId: student.user_id,
            mongoId: student._id.toString(),
            schoolMongoId: school._id.toString(),
            schoolId: school.school_id,
            userType: 'student',
            tv,
        }, TEST_SECRET, { expiresIn: '30d' });
    }

    it('accepts a student token whose version matches the user record', async () => {
        const res = await request
            .get(protectedUrl)
            .set('Authorization', `Bearer ${studentTokenAtVersion(student.token_version)}`);

        expect(res.status).not.toBe(401);
    });

    it('rejects a student token issued before the version was bumped', async () => {
        const staleToken = studentTokenAtVersion(student.token_version);

        await revokeAllTokensForUser(student._id);

        const res = await request
            .get(protectedUrl)
            .set('Authorization', `Bearer ${staleToken}`);

        expect(res.status).toBe(401);
    });

    it('deletes the user\'s refresh tokens when revoking', async () => {
        await RefreshToken.create({
            token: 'refresh-to-be-revoked',
            user_id: student._id,
            expires_at: new Date(Date.now() + 86400000),
        });

        await revokeAllTokensForUser(student._id);

        const remaining = await RefreshToken.countDocuments({ user_id: student._id });
        expect(remaining).toBe(0);
    });

    it('does not revoke a different user\'s refresh tokens', async () => {
        const other = await createUser({
            user_id: 'other-student',
            user_type: 'student',
            school_id: school._id,
        });
        await RefreshToken.create({
            token: 'other-users-token',
            user_id: other._id,
            expires_at: new Date(Date.now() + 86400000),
        });

        await revokeAllTokensForUser(student._id);

        expect(await RefreshToken.countDocuments({ user_id: other._id })).toBe(1);
    });

    it('leaves legacy tokens without a tv claim working (backward compatible)', async () => {
        // Tokens minted before this change carry no tv claim. They must keep
        // working until natural expiry rather than logging every student out.
        const legacyToken = jwt.sign({
            userId: student.user_id,
            mongoId: student._id.toString(),
            schoolMongoId: school._id.toString(),
            schoolId: school.school_id,
            userType: 'student',
        }, TEST_SECRET, { expiresIn: '30d' });

        const res = await request
            .get(protectedUrl)
            .set('Authorization', `Bearer ${legacyToken}`);

        expect(res.status).not.toBe(401);
    });

    it('lets the student back in with a token issued after the revocation', async () => {
        // Revocation must terminate existing sessions without bricking the account —
        // re-enrolling or refreshing has to produce a working token again.
        const { issueStudentAccessToken } = require('../../utils/tokenService');
        await revokeAllTokensForUser(student._id);

        const reloaded = await User.findById(student._id);
        const freshToken = issueStudentAccessToken(reloaded, school);

        const res = await request
            .get(protectedUrl)
            .set('Authorization', `Bearer ${freshToken}`);

        expect(res.status).not.toBe(401);
    });

    it('stamps every issued student token with the current token_version', async () => {
        const { issueStudentAccessToken } = require('../../utils/tokenService');
        await revokeAllTokensForUser(student._id);
        const reloaded = await User.findById(student._id);

        const decoded = jwt.verify(issueStudentAccessToken(reloaded, school), TEST_SECRET);

        expect(decoded.tv).toBe(reloaded.token_version);
        expect(decoded.tv).toBeGreaterThan(0);
    });

    it('does not add a database lookup for admin tokens', async () => {
        // Admin/teacher tokens are short-lived (8h); they are not version-checked,
        // so an admin token referencing a non-existent user still authenticates.
        const res = await request
            .get(protectedUrl)
            .set('Authorization', `Bearer ${adminToken()}`);

        expect(res.status).not.toBe(401);
    });
});

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file sessionTokenDefaults.test.js
 * @description With no configuration at all, a student session uses a one-hour
 *              access token and refresh tokens rotate on every use. These used to
 *              default to 30 days and no rotation, which left a leaked student
 *              token usable for a month and a leaked refresh token usable for 90
 *              days alongside its owner.
 */

const jwt = require('jsonwebtoken');
const { TEST_SECRET } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithStudentEnrolled } = require('../helpers/factories');
const RefreshToken = require('../../models/RefreshToken');

useTestDB();

// Neither setting is configured in the test environment; assert that rather than
// assume it, so the test cannot pass because something upstream set them.
delete process.env.STUDENT_ACCESS_TOKEN_TTL;
delete process.env.REFRESH_TOKEN_ROTATION;

const { STUDENT_ACCESS_TOKEN_TTL, issueStudentAccessToken, issueRefreshToken, rotateRefreshToken } =
    require('../../utils/tokenService');

describe('Session token defaults', () => {
    let school;
    let student;

    beforeEach(async () => {
        ({ school, student } = await createTestSchoolWithStudentEnrolled());
    });

    it('issues student access tokens that live one hour', () => {
        const { iat, exp } = jwt.verify(issueStudentAccessToken(student, school), TEST_SECRET);

        expect(STUDENT_ACCESS_TOKEN_TTL).toBe('1h');
        expect(exp - iat).toBe(60 * 60);
    });

    it('rotates a refresh token on use with nothing configured', async () => {
        const original = await issueRefreshToken(student._id);

        const returned = await rotateRefreshToken(original);

        expect(returned.token).not.toBe(original.token);
        const retired = await RefreshToken.findById(original._id);
        expect(retired.consumed_at).toBeInstanceOf(Date);
    });

    it('has no switch to turn rotation off', async () => {
        process.env.REFRESH_TOKEN_ROTATION = 'false';
        try {
            const original = await issueRefreshToken(student._id);

            const returned = await rotateRefreshToken(original);

            expect(returned.token).not.toBe(original.token);
        } finally {
            delete process.env.REFRESH_TOKEN_ROTATION;
        }
    });
});

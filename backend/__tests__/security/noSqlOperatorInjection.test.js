/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file noSqlOperatorInjection.test.js
 * @description A JSON request body must not be able to smuggle a MongoDB query
 *              operator into a lookup. Both token-refresh endpoints used to pass
 *              the presented token straight into `RefreshToken.findOne({ token })`,
 *              so a body of `{"refreshToken": {"$ne": null}}` matched whichever
 *              refresh token was stored first and minted an access token for its
 *              owner, with no credential at all.
 */

const { getApp } = require('../helpers/app');
const jwt = require('jsonwebtoken');
const { TEST_SECRET } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const RefreshToken = require('../../models/RefreshToken');

useTestDB();

describe('NoSQL operator injection through JSON bodies', () => {
    let request;
    let school;
    let admin;
    let student;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school, admin } = await createTestSchoolWithAdmin());
        student = await createUser({ user_type: 'student', school_id: school._id });

        await RefreshToken.create({
            token: 'student-refresh-token',
            user_id: student._id,
            expires_at: new Date(Date.now() + 86400000)
        });
        await RefreshToken.create({
            token: 'admin-refresh-token',
            user_id: admin._id,
            expires_at: new Date(Date.now() + 86400000)
        });
    });

    describe('student refresh endpoint', () => {
        it('refuses an operator object in place of the refresh token', async () => {
            const res = await request
                .post('/api/auth/refresh-student-token')
                .send({ refreshToken: { $ne: null } });

            expect(res.status).toBe(400);
            expect(res.body.accessToken).toBeUndefined();
        });

        it('refuses a $regex probe that would let an attacker enumerate tokens', async () => {
            const res = await request
                .post('/api/auth/refresh-student-token')
                .send({ refreshToken: { $regex: '^student' } });

            expect(res.status).toBe(400);
            expect(res.body.accessToken).toBeUndefined();
        });

        it('still refreshes with a genuine token', async () => {
            const res = await request
                .post('/api/auth/refresh-student-token')
                .send({ refreshToken: 'student-refresh-token' });

            expect(res.status).toBe(200);
            const decoded = jwt.verify(res.body.accessToken, TEST_SECRET);
            expect(String(decoded.mongoId)).toBe(String(student._id));
        });
    });

    describe('staff refresh endpoint', () => {
        it('refuses an operator object in place of the refresh token', async () => {
            const res = await request
                .post('/api/auth/refresh-token')
                .send({ refresh_token: { $ne: null } });

            expect(res.status).toBe(400);
            expect(res.body.access_token).toBeUndefined();
        });

        it('refuses a $gt probe as well', async () => {
            const res = await request
                .post('/api/auth/refresh-token')
                .send({ refresh_token: { $gt: '' } });

            expect(res.status).toBe(400);
            expect(res.body.access_token).toBeUndefined();
        });
    });

    describe('the guard is app-wide, not per route', () => {
        it('rejects an operator key nested deep inside a body', async () => {
            const res = await request
                .post('/api/auth/login')
                .send({ email: 'someone@example.com', password: 'x', extra: { nested: [{ $where: '1' }] } });

            expect(res.status).toBe(400);
        });

        it('rejects an operator key in the query string', async () => {
            const res = await request
                .get('/api/time')
                .query({ $where: '1' });

            expect(res.status).toBe(400);
        });

        it('rejects an operator smuggled in through a JSON cookie', async () => {
            // cookie-parser decodes "j:"-prefixed cookies as JSON objects.
            const res = await request
                .post('/api/auth/login')
                .set('Cookie', 'trusted_device_token=j:{"$ne":null}')
                .send({ email: 'someone@example.com', password: 'x' });

            expect(res.status).toBe(400);
        });

        it('leaves ordinary bodies, including dollar signs inside VALUES, alone', async () => {
            const res = await request
                .post('/api/auth/login')
                .send({ email: 'nobody@example.com', password: 'pa$$word' });

            // Unknown account: whatever the login route says, it is not the guard's 400.
            expect(res.status).not.toBe(400);
        });
    });
});

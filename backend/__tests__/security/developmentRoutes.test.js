/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file developmentRoutes.test.js
 * @description Developer tools must not exist on a server unless NODE_ENV says,
 *              explicitly, that it is a developer's machine. Every check used to
 *              be `NODE_ENV !== 'production'`, so a deploy that forgot to set
 *              NODE_ENV mounted /api/dev with no login at all: rewrite every
 *              school's recommended policies, flip any school's setup flag, dump
 *              every teacher's enrollments across schools. It also left session
 *              cookies without `secure` and unmasked names and emails in logs.
 */

const express = require('express');
const supertest = require('supertest');
const { getApp } = require('../helpers/app');
const { adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin } = require('../helpers/factories');
const { registerDevelopmentRoutes } = require('../../routes/developmentRoutes');
const { pii } = require('../../utils/logger');

useTestDB();

/** Run `fn` with NODE_ENV set to `value` (undefined = unset), then restore it. */
async function withNodeEnv(value, fn) {
    const original = process.env.NODE_ENV;
    if (value === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = value;
    try {
        return await fn();
    } finally {
        process.env.NODE_ENV = original;
    }
}

describe('Developer routes', () => {
    beforeAll(() => {
        // Build the shared app while NODE_ENV is still 'test'.
        getApp();
    });

    describe.each([
        ['unset', undefined],
        ['misspelled', 'prodution'],
        ['an unfamiliar name', 'staging'],
        ['production', 'production']
    ])('when NODE_ENV is %s', (_label, value) => {
        it('are not registered at all', async () => {
            const app = express();
            const registered = await withNodeEnv(value, () => registerDevelopmentRoutes(app));

            expect(registered).toBe(false);
            const res = await supertest(app).post('/api/dev/seed-policies').send({ updateExisting: true });
            expect(res.status).toBe(404);
        });

        it('the test-school creator answers 404', async () => {
            const res = await withNodeEnv(value, () => getApp().post('/api/schools/test-setup'));

            expect(res.status).toBe(404);
        });

        it('names and emails in logs are masked', async () => {
            const masked = await withNodeEnv(value, () => [pii.name('Zoe Adams'), pii.email('zoe@school.edu')]);

            expect(masked).toEqual(['Z*** A***', 'z***@s***.edu']);
        });
    });

    it('a test that unsets NODE_ENV still cannot load the real env file', async () => {
        const result = await withNodeEnv(undefined, () => require('../../config/secrets').loadEnvironment());

        expect(result.loaded).toBe(false);
    });

    it('are registered when NODE_ENV is development', async () => {
        const registered = await withNodeEnv('development', () => registerDevelopmentRoutes(express()));

        expect(registered).toBe(true);
    });

    describe('even where they are registered', () => {
        let request;

        beforeAll(() => {
            request = getApp();
        });

        it('refuse the policy re-seeder without a login', async () => {
            const res = await request.post('/api/dev/seed-policies').send({ updateExisting: true });

            expect(res.status).toBe(401);
        });

        it('refuse the cross-school teacher dump to a school admin', async () => {
            const { school } = await createTestSchoolWithAdmin();

            const res = await request
                .get('/api/dev/teacher-debug/anyone@example.com')
                .set('Authorization', `Bearer ${adminToken({ schoolMongoId: school._id.toString() })}`);

            expect(res.status).toBe(403);
        });

        it('refuse to flip another school\'s setup flag', async () => {
            const { school: own } = await createTestSchoolWithAdmin();
            const { school: other } = await createTestSchoolWithAdmin();

            const res = await request
                .post('/api/dev/toggle-setup')
                .set('Authorization', `Bearer ${adminToken({ schoolMongoId: own._id.toString() })}`)
                .send({ schoolId: other._id.toString(), completed: true });

            expect(res.status).toBe(403);
        });
    });
});

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file devAdminPassword.test.js
 * @description The developer tools that bootstrap a local admin (the EdLink
 *              sandbox sync script and POST /api/dev/seed-edlink) fell back to
 *              the password "changeme" when DEV_ADMIN_PASSWORD was unset, so
 *              any database they were pointed at gained an active admin whose
 *              password is printed in the public source. The dev route also sent
 *              the password back in its response. Both now refuse to create the
 *              admin without a strong password from the environment.
 */

const fs = require('fs');
const path = require('path');
const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const { readDevAdmin } = require('../../utils/devAdmin');
const edLinkService = require('../../services/edLinkService');
const User = require('../../models/User');

useTestDB();

const BACKEND = path.join(__dirname, '..', '..');
const read = file => fs.readFileSync(path.join(BACKEND, file), 'utf8');
const STRONG = 'local.Dev-admin-42';

describe('The dev admin password', () => {
    const saved = {};

    beforeEach(() => {
        for (const key of ['DEV_ADMIN_EMAIL', 'DEV_ADMIN_PASSWORD', 'EDLINK_SANDBOX_TOKEN']) {
            saved[key] = process.env[key];
            delete process.env[key];
        }
    });

    afterEach(() => {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    });

    it('has no default in the source', () => {
        for (const file of ['devSyncSingleSchool.js', 'routes/devRoutes.js']) {
            expect(read(file)).not.toMatch(/changeme|DEV_ADMIN_PASSWORD\s*\|\|/);
        }
    });

    it('must come from the environment, and be strong', () => {
        expect(() => readDevAdmin({})).toThrow(/DEV_ADMIN_PASSWORD/);
        expect(() => readDevAdmin({ DEV_ADMIN_PASSWORD: 'changeme' })).toThrow(/DEV_ADMIN_PASSWORD/);
        expect(readDevAdmin({ DEV_ADMIN_PASSWORD: STRONG }).password).toBe(STRONG);
    });

    it('a refusal never echoes the weak password', () => {
        expect(() => readDevAdmin({ DEV_ADMIN_PASSWORD: 'hunter2' })).toThrow(expect.objectContaining({
            message: expect.not.stringContaining('hunter2')
        }));
    });

    it('the seed route creates no admin when it is unset', async () => {
        process.env.EDLINK_SANDBOX_TOKEN = 'sandbox-token-for-tests';

        const res = await getApp().post('/api/dev/seed-edlink');

        expect(res.status).toBe(400);
        expect(await User.countDocuments({ user_type: 'admin' })).toBe(0);
    });

    it('the seed route never sends the password back', async () => {
        process.env.EDLINK_SANDBOX_TOKEN = 'sandbox-token-for-tests';
        process.env.DEV_ADMIN_PASSWORD = STRONG;
        edLinkService.fullSync.mockResolvedValueOnce({
            schools: { allSchoolMongoIds: [] },
            people: {}, courses: {}, classes: {}, enrollments: {}, sessions: {}
        });

        const res = await getApp().post('/api/dev/seed-edlink');

        expect(res.status).toBe(200);
        expect(res.body.admin).toEqual({ email: 'dev@pawseapp.com' });
        expect(res.text).not.toContain(STRONG);
        expect(await User.countDocuments({ user_type: 'admin' })).toBe(1);
    });
});

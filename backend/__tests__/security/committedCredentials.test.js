/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file committedCredentials.test.js
 * @description No usable credential may live in the source. The super-admin
 *              seed script hashed (and logged) a fixed password, so anyone
 *              reading the public repository could sign in as super admin on
 *              any database it had been run against; a developer tool carried
 *              a real EdLink sandbox token in its examples.
 */

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { useTestDB } = require('../helpers/dbHooks');
const { readSeedInput, seedSuperAdmin } = require('../../scripts/seedSuperAdmin');
const User = require('../../models/User');

useTestDB();

const BACKEND = path.join(__dirname, '..', '..');
const read = file => fs.readFileSync(path.join(BACKEND, file), 'utf8');

describe('No credentials committed to the source', () => {
    it('the seed script hashes no password literal', () => {
        expect(read('scripts/seedSuperAdmin.js')).not.toMatch(/bcrypt\.hash\(\s*['"`]/);
    });

    it('the EdLink connection tester carries only a placeholder token', () => {
        // Real EdLink integration tokens are long opaque strings; the examples
        // must show a placeholder instead.
        const examples = read('testEdLinkConnection.js').match(/node testEdLinkConnection\.js [^\s']+|testConnection\('[^']*'\)/g);
        expect(examples.length).toBeGreaterThan(0);
        for (const example of examples) {
            expect(example).toMatch(/<[a-z_]+>/);
        }
    });
});

describe('Seeding the first super admin', () => {
    const strong = 'correct.Horse-7-battery';

    it.each([
        ['no email', { SUPER_ADMIN_PASSWORD: strong }],
        ['no password', { SUPER_ADMIN_EMAIL: 'ops@example.com' }],
        ['a short password', { SUPER_ADMIN_EMAIL: 'ops@example.com', SUPER_ADMIN_PASSWORD: 'Short-7' }],
        ['a password with no number', { SUPER_ADMIN_EMAIL: 'ops@example.com', SUPER_ADMIN_PASSWORD: 'no-digits-anywhere!' }]
    ])('refuses %s, without echoing the password', (_label, env) => {
        expect(() => readSeedInput(env)).toThrow();
        try { readSeedInput(env); } catch (error) {
            if (env.SUPER_ADMIN_PASSWORD) expect(error.message).not.toContain(env.SUPER_ADMIN_PASSWORD);
        }
    });

    it('creates the account with the supplied password and logs nothing secret', async () => {
        const spies = ['log', 'info', 'warn', 'error', 'debug'].map(method => jest.spyOn(console, method));

        const result = await seedSuperAdmin(readSeedInput({ SUPER_ADMIN_EMAIL: 'Ops@Example.com', SUPER_ADMIN_PASSWORD: strong }));

        expect(result.created).toBe(true);
        const admin = await User.findOne({ email_address: 'ops@example.com' }).select('+password_hash');
        expect(admin.user_type).toBe('super_admin');
        expect(await bcrypt.compare(strong, admin.password_hash)).toBe(true);
        const logged = spies.flatMap(spy => spy.mock.calls.flat()).map(String).join('\n');
        expect(logged).not.toContain(strong);
        spies.forEach(spy => spy.mockRestore());
    });

    it('does not overwrite an existing account', async () => {
        await seedSuperAdmin(readSeedInput({ SUPER_ADMIN_EMAIL: 'ops@example.com', SUPER_ADMIN_PASSWORD: strong }));

        const second = await seedSuperAdmin(readSeedInput({ SUPER_ADMIN_EMAIL: 'ops@example.com', SUPER_ADMIN_PASSWORD: `${strong}-2` }));

        expect(second.created).toBe(false);
        expect(await User.countDocuments({ email_address: 'ops@example.com' })).toBe(1);
        expect(mongoose.connection.readyState).toBe(1);
    });
});

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file refreshTokenRotation.test.js
 * @description Refresh-token rotation: consuming a refresh token issues a
 *              replacement and retires the old one. Always on; there is no
 *              switch to turn it off.
 */

const { useTestDB } = require('../helpers/dbHooks');
const { createUser } = require('../helpers/factories');
const RefreshToken = require('../../models/RefreshToken');

useTestDB();

const tokenService = require('../../utils/tokenService');

describe('Refresh token rotation', () => {
    let student;

    beforeEach(async () => {
        student = await createUser({ user_type: 'student' });
    });

    async function seedToken() {
        return RefreshToken.create({
            token: 'original-refresh-token',
            user_id: student._id,
            expires_at: new Date(Date.now() + 86400000),
        });
    }

    /**
     * Count the student's tokens that can still authenticate.
     *
     * Rotation retires a token by stamping `consumed_at` rather than deleting the
     * row, so the collection legitimately holds tombstones alongside live tokens.
     * The invariant worth asserting is how many can be *used*, not how many rows
     * exist. Matching on `null` also catches rows written before the field
     * existed, where it is absent entirely.
     */
    async function usableTokenCount() {
        return RefreshToken.countDocuments({ user_id: student._id, consumed_at: null });
    }

    describe('on every presentation', () => {
        it('returns a different token than the one presented', async () => {
            const { rotateRefreshToken } = tokenService;
            const original = await seedToken();

            const replacement = await rotateRefreshToken(original);

            expect(replacement.token).not.toBe('original-refresh-token');
        });

        it('retires the presented token', async () => {
            const { rotateRefreshToken } = tokenService;
            const original = await seedToken();

            await rotateRefreshToken(original);

            const retired = await RefreshToken.findOne({ token: 'original-refresh-token' });
            expect(retired.consumed_at).toBeInstanceOf(Date);
        });

        it('issues the replacement to the same user', async () => {
            const { rotateRefreshToken } = tokenService;
            const original = await seedToken();

            const replacement = await rotateRefreshToken(original);

            expect(replacement.user_id.toString()).toBe(student._id.toString());
        });

        it('settles two concurrent presentations on a single replacement', async () => {
            // Both requests read the same still-valid row before either claims it.
            // Without an atomic claim both would mint their OWN replacement, leaving
            // two live tokens where the user should have one. The reuse grace makes
            // the loser agree with the winner rather than fail (see
            // refreshTokenReuseGrace.test.js); what must never happen is divergence.
            const { rotateRefreshToken } = tokenService;
            const original = await seedToken();
            const secondReader = await RefreshToken.findById(original._id);

            const [first, second] = await Promise.all([
                rotateRefreshToken(original),
                rotateRefreshToken(secondReader),
            ]);

            expect(second.token).toBe(first.token);
        });

        it('leaves exactly one usable token behind after a concurrent presentation', async () => {
            const { rotateRefreshToken } = tokenService;
            const original = await seedToken();
            const secondReader = await RefreshToken.findById(original._id);

            await Promise.all([
                rotateRefreshToken(original),
                rotateRefreshToken(secondReader),
            ]);

            expect(await usableTokenCount()).toBe(1);
        });

        it('leaves exactly one usable token behind', async () => {
            const { rotateRefreshToken } = tokenService;
            const original = await seedToken();

            await rotateRefreshToken(original);

            expect(await usableTokenCount()).toBe(1);
        });
    });
});

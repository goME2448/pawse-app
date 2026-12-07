/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file refreshReplayMemory.test.js
 * @description A refresh token presented again after it was used ends every
 *              session the account has, because two parties held one token and
 *              the server cannot tell which is the thief (RFC 9700). That only
 *              works while the server remembers the used token. It forgot after
 *              a day: a second expiry index deleted used-token records 24 hours
 *              after use, so a phone that came back after a weekend, holding the
 *              token a thief had already used, got a plain refusal while the
 *              thief's session carried on. A used token is now remembered until
 *              its own expiry date, after which it could not be accepted anyway.
 *
 * @note MongoDB's expiry (TTL) monitor runs about once a minute, too slowly and
 *       unpredictably for a test. `sweepAsTheExpiryMonitorWould` reads the
 *       collection's real expiry indexes and deletes what they would delete, so
 *       the tests follow the indexes the model actually builds.
 */

const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithStudentEnrolled } = require('../helpers/factories');
const RefreshToken = require('../../models/RefreshToken');
const { issueRefreshToken } = require('../../utils/tokenService');

useTestDB();

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Delete what every expiry index on the collection would delete right now.
 *
 * @async
 * @function sweepAsTheExpiryMonitorWould
 * @returns {Promise<number>} How many expiry indexes the collection has
 */
async function sweepAsTheExpiryMonitorWould() {
    const indexes = (await RefreshToken.collection.indexes())
        .filter(index => typeof index.expireAfterSeconds === 'number');
    for (const index of indexes) {
        const [field] = Object.keys(index.key);
        await RefreshToken.collection.deleteMany({
            [field]: { $type: 'date', $lte: new Date(Date.now() - index.expireAfterSeconds * 1000) }
        });
    }
    return indexes.length;
}

/** POST the student refresh endpoint exactly as both clients do. */
const postRefresh = token => getApp().post('/api/auth/refresh-student-token').send({ refreshToken: token });

describe('A used refresh token is remembered until it expires', () => {
    let student;
    let refreshToken;

    beforeAll(async () => {
        await RefreshToken.init();
    });

    beforeEach(async () => {
        ({ student } = await createTestSchoolWithStudentEnrolled());
        refreshToken = await issueRefreshToken(student._id);
    });

    it('a replay three days after a thief used the token still ends the thief\'s session', async () => {
        const thief = await postRefresh(refreshToken.token);
        expect(thief.status).toBe(200);

        // Three days pass: the owner's phone was off over a long weekend.
        await RefreshToken.updateOne({ _id: refreshToken._id }, { $set: { consumed_at: new Date(Date.now() - 3 * DAY_MS) } });
        expect(await sweepAsTheExpiryMonitorWould()).toBeGreaterThan(0);

        const owner = await postRefresh(refreshToken.token);
        expect(owner.status).toBe(403);

        const thiefOnward = await postRefresh(thief.body.refreshToken);
        expect(thiefOnward.status).toBe(403);
        const me = await getApp().get('/api/users/me').set('Authorization', `Bearer ${thief.body.accessToken}`);
        expect(me.status).toBe(401);
    });

    it('still deletes a used token once its own expiry date has passed', async () => {
        await postRefresh(refreshToken.token);
        await RefreshToken.updateOne({ _id: refreshToken._id }, { $set: { expires_at: new Date(Date.now() - 1000) } });

        await sweepAsTheExpiryMonitorWould();

        expect(await RefreshToken.exists({ _id: refreshToken._id })).toBeNull();
        expect(await RefreshToken.countDocuments({ user_id: student._id })).toBe(1);
    });
});

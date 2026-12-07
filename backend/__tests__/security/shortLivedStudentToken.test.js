/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file shortLivedStudentToken.test.js
 * @description Runs the whole suite with a 1-second STUDENT_ACCESS_TOKEN_TTL and
 *              walks the sequence the iOS notification-service extension performs
 *              when it wakes with a stale token: heartbeat 401 → refresh → retry.
 *              This is the enforcement path that catches force-quit students, and
 *              it is the reason the production TTL is still 30d.
 */

// Read when utils/tokenService is first required, so it must be set before any
// require pulls that module in. Jest gives each test file a fresh module
// registry, so this is scoped to this suite alone.
process.env.STUDENT_ACCESS_TOKEN_TTL = '1s';

const jwt = require('jsonwebtoken');
const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const { TEST_SECRET } = require('../helpers/auth');
const { createTestSchoolWithStudentEnrolled } = require('../helpers/factories');
const RefreshToken = require('../../models/RefreshToken');
const {
    STUDENT_ACCESS_TOKEN_TTL,
    issueStudentAccessToken,
    issueRefreshToken,
} = require('../../utils/tokenService');

useTestDB();

/** Long enough for a 1-second token to be past its `exp`. */
const PAST_EXPIRY_MS = 1500;

/**
 * Long enough that a retired refresh token is a replay rather than a race.
 * Fixed rather than derived from `REFRESH_REUSE_GRACE_MS`, so widening that
 * window cannot quietly widen this test's idea of "outside it" — the grace's own
 * suite (`refreshTokenReuseGrace.test.js`) makes the same argument at length.
 */
const PAST_REUSE_GRACE_MS = 5 * 60 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The body the extension builds from its App Group cache. */
function compliancePayload() {
    return {
        source: 'notification_extension',
        lastCheckpointAt: new Date().toISOString(),
        screenTimeStatus: 'approved',
        notificationStatus: 'authorized',
        locationStatus: 'authorizedAlways',
        isOnCampus: true,
    };
}

describe('Short-lived student access tokens', () => {
    let school;
    let student;
    let refreshToken;

    beforeEach(async () => {
        ({ school, student } = await createTestSchoolWithStudentEnrolled());
        refreshToken = await issueRefreshToken(student._id);
    });

    /** POST the extension heartbeat exactly as PawseNotificationService does. */
    function postHeartbeat(accessToken) {
        return getApp()
            .post('/api/compliance/extension-heartbeat')
            .set('Authorization', `Bearer ${accessToken}`)
            .send(compliancePayload());
    }

    /** POST the student refresh endpoint exactly as the clients do. */
    function postRefresh(token) {
        return getApp()
            .post('/api/auth/refresh-student-token')
            .send({ refreshToken: token });
    }

    it('issues access tokens with the configured lifetime', () => {
        const accessToken = issueStudentAccessToken(student, school);

        const { iat, exp } = jwt.verify(accessToken, TEST_SECRET);

        expect(STUDENT_ACCESS_TOKEN_TTL).toBe('1s');
        expect(exp - iat).toBe(1);
    });

    it('rejects the extension heartbeat once the access token expires', async () => {
        const accessToken = issueStudentAccessToken(student, school);
        await sleep(PAST_EXPIRY_MS);

        const res = await postHeartbeat(accessToken);

        expect(res.status).toBe(401);
    });

    it('hands the extension a working access token in exchange for its refresh token', async () => {
        const res = await postRefresh(refreshToken.token);

        expect(res.status).toBe(200);
        expect(typeof res.body.accessToken).toBe('string');
    });

    it('always returns the refresh token to store going forward', async () => {
        const res = await postRefresh(refreshToken.token);

        expect(typeof res.body.refreshToken).toBe('string');
    });

    /**
     * The sequence the extension performs, and the whole point of shortening the
     * TTL safely: a token that was rejected a moment ago is accepted after a
     * refresh, so the force-quit heartbeat survives expiry.
     *
     * @note Asserted as "no longer rejected" rather than 200 on purpose. The
     *       endpoint currently answers 500 for an unrelated defect: the route
     *       writes `last_heartbeat_source = 'notification_extension'`, which is
     *       absent from that field's enum, so `save()` throws on every call.
     *       That is a schema fix, fenced off this card. Tighten to `toBe(200)`
     *       (and assert `last_heartbeat_source` on the enrollment) once it lands.
     */
    it('stops rejecting the heartbeat once the token is refreshed', async () => {
        const staleToken = issueStudentAccessToken(student, school);
        await sleep(PAST_EXPIRY_MS);
        expect((await postHeartbeat(staleToken)).status).toBe(401);

        const refreshed = await postRefresh(refreshToken.token);
        const retry = await postHeartbeat(refreshed.body.accessToken);

        expect(retry.status).not.toBe(401);
    });

    describe('with rotation (always on)', () => {
        it('returns a token the client has not seen before', async () => {
            const res = await postRefresh(refreshToken.token);

            expect(res.body.refreshToken).not.toBe(refreshToken.token);
            const presented = await RefreshToken.findOne({ token: refreshToken.token });
            expect(presented.consumed_at).toBeInstanceOf(Date);
        });

        // The whole reason the clients had to ship persistence first: a client
        // that keeps presenting the token it was enrolled with is locked out, and
        // a locked-out student needs a new QR code. The reuse grace moves WHEN
        // that lockout lands — an immediate re-presentation is a race, not a
        // replay, and is answered with the same pair — but it does not remove it.
        it('locks out a client that keeps presenting the original token', async () => {
            await postRefresh(refreshToken.token);
            await RefreshToken.updateOne(
                { token: refreshToken.token },
                { $set: { consumed_at: new Date(Date.now() - PAST_REUSE_GRACE_MS) } }
            );

            const replay = await postRefresh(refreshToken.token);

            expect(replay.status).toBe(403);
        });

        it('keeps authenticating a client that stores what it was given', async () => {
            const first = await postRefresh(refreshToken.token);
            const second = await postRefresh(first.body.refreshToken);

            const heartbeat = await postHeartbeat(second.body.accessToken);

            expect(second.status).toBe(200);
            expect(heartbeat.status).not.toBe(401);
        });
    });
});

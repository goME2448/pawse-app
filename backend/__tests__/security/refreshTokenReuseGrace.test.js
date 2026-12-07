/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file refreshTokenReuseGrace.test.js
 * @description The reuse grace that makes always-on refresh-token rotation safe.
 *              A refresh token presented twice inside the grace window returns the
 *              SAME replacement instead of tripping reuse detection; presented
 *              after the window it is still rejected, so the security control the
 *              grace bends is not switched off.
 *
 * @note Why the grace exists (from the July 2026 compliance audit): three
 *       independent producers of "retired token re-presented" appear the moment
 *       rotation is on — a response lost in flight, a retire-then-500 on the
 *       server, and the iOS main app racing the notification-service extension,
 *       which share one refresh token through the App Group. Without the grace
 *       the loser of any of those races takes a 403, and both clients read a 403
 *       on refresh as a dead session: a forced QR re-enrollment of a student who
 *       did nothing wrong.
 */

const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithStudentEnrolled } = require('../helpers/factories');
const RefreshToken = require('../../models/RefreshToken');

useTestDB();

const {
    REFRESH_REUSE_GRACE_MS,
    issueRefreshToken,
    revokeAllTokensForUser,
    rotateRefreshToken,
} = require('../../utils/tokenService');

/**
 * Elapsed times that bracket the window, in absolute seconds.
 *
 * Deliberately NOT derived from `REFRESH_REUSE_GRACE_MS`. A test that ages a
 * token by "the grace plus five seconds" moves whenever the constant moves, so
 * it stays green even if the window is widened to a week — it asserts internal
 * consistency rather than a policy. These are fixed points either side of the
 * 30-60 s band the audit rules on, so widening the window past a few minutes
 * breaks the outside case and narrowing it below half a minute breaks the inside
 * case.
 */
const INSIDE_WINDOW_MS = 30 * 1000;
const OUTSIDE_WINDOW_MS = 5 * 60 * 1000;

/**
 * Age a consumed token by a fixed elapsed time.
 *
 * Back-dating `consumed_at` in the database is how "time went by" is expressed
 * deterministically: the production comparison is `now - consumed_at`, so moving
 * the timestamp exercises the real branch without sleeping or faking the clock.
 *
 * @async
 * @function ageConsumedToken
 * @param {ObjectId} id - _id of the consumed RefreshToken row
 * @param {number} elapsedMs - How long ago the token should appear to have been consumed
 * @returns {Promise<void>}
 */
async function ageConsumedToken(id, elapsedMs) {
    await RefreshToken.updateOne(
        { _id: id },
        { $set: { consumed_at: new Date(Date.now() - elapsedMs) } }
    );
}

describe('Refresh token reuse grace', () => {
    let school;
    let student;
    let refreshToken;

    beforeEach(async () => {
        ({ school, student } = await createTestSchoolWithStudentEnrolled());
        refreshToken = await issueRefreshToken(student._id);
    });

    // The window is a security parameter, not a tuning knob: too short and the
    // races it exists to absorb come back, too long and a stolen token has a free
    // ride. The audit rules on 30-60 s, and this pins that band so widening it is
    // a deliberate edit here rather than a quiet one in the service.
    it('keeps the grace window inside the audited 30-60 second band', () => {
        expect(REFRESH_REUSE_GRACE_MS).toBeGreaterThanOrEqual(30 * 1000);
        expect(REFRESH_REUSE_GRACE_MS).toBeLessThanOrEqual(60 * 1000);
    });

    describe('at the service level', () => {
        it('returns the same replacement when the same token is presented twice inside the window', async () => {
            const first = await rotateRefreshToken(refreshToken);
            const stillHeldByTheClient = await RefreshToken.findById(refreshToken._id);

            const second = await rotateRefreshToken(stillHeldByTheClient);

            expect(second).not.toBeNull();
            expect(second.token).toBe(first.token);
        });

        // The re-presentation that matters is not the one a millisecond later —
        // it is a client that timed out, waited, and retried. Ageing the row
        // proves the window is genuinely tens of seconds wide rather than
        // "the same tick".
        it('still returns the same replacement half a minute after the token was retired', async () => {
            const first = await rotateRefreshToken(refreshToken);
            await ageConsumedToken(refreshToken._id, INSIDE_WINDOW_MS);
            const stillHeldByTheClient = await RefreshToken.findById(refreshToken._id);

            const second = await rotateRefreshToken(stillHeldByTheClient);

            expect(second).not.toBeNull();
            expect(second.token).toBe(first.token);
        });

        // The producer the audit calls decisive: on iOS the main app and the
        // notification-service extension share one refresh token through the App
        // Group, and nothing server-side tells them apart.
        it('hands both racers the same replacement when two presentations arrive at once', async () => {
            const secondReader = await RefreshToken.findById(refreshToken._id);

            const [first, second] = await Promise.all([
                rotateRefreshToken(refreshToken),
                rotateRefreshToken(secondReader),
            ]);

            expect(first).not.toBeNull();
            expect(second).not.toBeNull();
            expect(second.token).toBe(first.token);
        });

        it('leaves exactly one usable token behind after a graced replay', async () => {
            const secondReader = await RefreshToken.findById(refreshToken._id);

            await Promise.all([
                rotateRefreshToken(refreshToken),
                rotateRefreshToken(secondReader),
            ]);

            const usable = await RefreshToken.countDocuments({
                user_id: student._id,
                consumed_at: null,
            });
            expect(usable).toBe(1);
        });

        it('marks the presented token consumed and points it at its replacement', async () => {
            const replacement = await rotateRefreshToken(refreshToken);

            const consumed = await RefreshToken.findById(refreshToken._id);

            expect(consumed.consumed_at).toBeInstanceOf(Date);
            expect(consumed.replaced_by).toBe(replacement.token);
        });

        it('rejects the presented token once the window has passed', async () => {
            await rotateRefreshToken(refreshToken);
            await ageConsumedToken(refreshToken._id, OUTSIDE_WINDOW_MS);
            const stillHeldByTheClient = await RefreshToken.findById(refreshToken._id);

            const replayed = await rotateRefreshToken(stillHeldByTheClient);

            expect(replayed).toBeNull();
        });

        // A late replay mints nothing, and now also ends the replacement the
        // first rotation issued (it used to leave exactly that one usable).
        it('does not mint a second replacement for a replay outside the window, and ends the first', async () => {
            await rotateRefreshToken(refreshToken);
            await ageConsumedToken(refreshToken._id, OUTSIDE_WINDOW_MS);
            const stillHeldByTheClient = await RefreshToken.findById(refreshToken._id);

            await rotateRefreshToken(stillHeldByTheClient);

            const usable = await RefreshToken.countDocuments({
                user_id: student._id,
                consumed_at: null,
            });
            expect(usable).toBe(0);
        });

        // A replay answered with a token that is itself already retired is a 200
        // the client cannot use — it stops retrying, then fails an hour later,
        // detached from the cause. Follow the pointer to whatever is live now.
        it('returns a usable token when the replacement has itself been rotated', async () => {
            const first = await rotateRefreshToken(refreshToken);
            const second = await rotateRefreshToken(first);
            const stillHeldByTheClient = await RefreshToken.findById(refreshToken._id);

            const graced = await rotateRefreshToken(stillHeldByTheClient);

            expect(graced).not.toBeNull();
            expect(graced.consumed_at).toBeNull();
            expect(graced.token).toBe(second.token);
        });

        // Revocation deletes every row for the user, tombstones included, so the
        // grace must not resurrect a session an admin just terminated.
        it('rejects a replay inside the window once the session has been revoked', async () => {
            await rotateRefreshToken(refreshToken);
            const stillHeldByTheClient = await RefreshToken.findById(refreshToken._id);
            await revokeAllTokensForUser(student._id, 'test');

            const replayed = await rotateRefreshToken(stillHeldByTheClient);

            expect(replayed).toBeNull();
            expect(await RefreshToken.countDocuments({ user_id: student._id })).toBe(0);
        });
    });

    describe('at the student refresh endpoint', () => {
        /** POST the student refresh endpoint exactly as both clients do. */
        function postRefresh(token) {
            return getApp()
                .post('/api/auth/refresh-student-token')
                .send({ refreshToken: token });
        }

        /**
         * Two refreshes with the same token inside the window return the same pair.
         *
         * @note The refresh token is asserted identical because that is the value
         *       the client persists and the thing reuse detection keys on. The
         *       access tokens are asserted to carry the same session rather than
         *       to be byte-identical: they are signed independently, and `iat`
         *       has one-second resolution, so equality of the strings would be an
         *       accident of how fast the test ran.
         */
        it('returns the same pair for a re-presented token inside the window', async () => {
            const first = await postRefresh(refreshToken.token);
            const second = await postRefresh(refreshToken.token);

            expect(first.status).toBe(200);
            expect(second.status).toBe(200);
            expect(second.body.refreshToken).toBe(first.body.refreshToken);
        });

        it('issues both access tokens against the same student session', async () => {
            const first = await postRefresh(refreshToken.token);
            const second = await postRefresh(refreshToken.token);

            const claims = (token) => JSON.parse(
                Buffer.from(token.split('.')[1], 'base64url').toString('utf8')
            );
            expect(claims(second.body.accessToken).mongoId)
                .toBe(claims(first.body.accessToken).mongoId);
            expect(claims(second.body.accessToken).mongoId).toBe(String(student._id));
            expect(claims(second.body.accessToken).schoolId).toBe(school.school_id);
        });

        it('rejects the same token once the window has passed', async () => {
            await postRefresh(refreshToken.token);
            await ageConsumedToken(refreshToken._id, OUTSIDE_WINDOW_MS);

            const replay = await postRefresh(refreshToken.token);

            expect(replay.status).toBe(403);
        });

        // A late replay means two parties held one token, and the server cannot
        // tell which is the thief, so it ends every session: the replacement too,
        // and the access token issued with it. This test used to assert the
        // opposite ("keeps the replacement working after the original is
        // rejected"), which left a thief who refreshed first signed in.
        it('ends the replacement too once the original is replayed late', async () => {
            const first = await postRefresh(refreshToken.token);
            await ageConsumedToken(refreshToken._id, OUTSIDE_WINDOW_MS);
            const replay = await postRefresh(refreshToken.token);
            expect(replay.status).toBe(403);

            const onward = await postRefresh(first.body.refreshToken);
            expect(onward.status).toBe(403);

            const me = await getApp().get('/api/users/me').set('Authorization', `Bearer ${first.body.accessToken}`);
            expect(me.status).toBe(401);
            expect(me.body.message).toMatch(/revoked/i);
        });
    });
});

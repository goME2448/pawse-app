/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file dev-backend.js
 * @description Boots the real backend with refresh-token rotation ON, against an
 *              in-memory Mongo, and seeds one enrolled student for the Android
 *              rotation test to drive.
 * @module android/tools/rotation-auth-tests
 */

// Environment must be set before app.js runs, because config/secrets.js resolves
// it at require time. NODE_ENV=test is deliberate and load-bearing: it makes
// secrets.js load NO env file at all, so this harness cannot reach the real
// database, the real AWS account, or production APNs. See backend/config/secrets.js.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'rotation-harness-jwt-secret';
// Names are stored encrypted and the backend will not boot without a key.
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 0x5a).toString('base64');

const path = require('path');

const BACKEND = path.join(__dirname, '..', '..', '..', 'backend');

// This script lives under android/, which has no node_modules of its own, so
// Node would resolve `mongoose` against this directory and fail. Adding the
// backend's module directory lets the harness share the backend's exact
// dependency versions instead of vendoring a second copy under android/.
module.paths.unshift(path.join(BACKEND, 'node_modules'));

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

// The factories are plain mongoose/bcrypt/uuid helpers with no jest dependency,
// so reusing them keeps this harness's idea of a valid student in step with the
// backend suite's rather than duplicating (and drifting from) the schema.
const { createSchool, createUser } = require(path.join(BACKEND, '__tests__/helpers/factories'));
const { issueRefreshToken } = require(path.join(BACKEND, 'utils/tokenService'));

// Bind the loopback address explicitly rather than the wildcard. `listen(0)`
// binds the wildcard, which happily coexists with any unrelated local process
// already holding 127.0.0.1 on the same port (a leftover workerd/wrangler dev
// server is the known offender here). The kernel then routes to the MORE
// SPECIFIC binding and that other process answers our requests. Binding
// 127.0.0.1 makes the kernel refuse a taken port outright, so the port we get
// is genuinely ours. See backend/__tests__/helpers/app.js for the full story.
const LOOPBACK = '127.0.0.1';

/**
 * How many independent refresh tokens to seed.
 *
 * Must be at least the number of tests in TokenRotationLiveBackendTest, which
 * claims one each by index. Seeding spares is free — they are simply unused rows
 * in a database that is discarded when this process exits.
 */
const SEEDED_TOKEN_COUNT = 4;

let replSet;
let server;

/**
 * Start Mongo, seed one enrolled student, and start the API.
 *
 * @async
 * @function main
 * @returns {Promise<void>} Resolves once the handshake has been printed
 */
async function main() {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'rotation_harness' });

    const school = await createSchool();
    const student = await createUser({ user_type: 'student', school_id: school._id });

    // One refresh token per test, not one shared between them. Rotation retires a
    // token the first time it is presented, so a shared token would leave whichever
    // test ran second starting from a dead credential — a harness artifact that
    // looks exactly like the bug under test. Each test claims its own by index.
    const refreshTokens = [];
    for (let i = 0; i < SEEDED_TOKEN_COUNT; i += 1) {
        const issued = await issueRefreshToken(student._id);
        refreshTokens.push(issued.token);
    }

    // Required after mongoose.connect so the models the app requires bind to this
    // connection.
    const app = require(path.join(BACKEND, 'app'));

    await new Promise((resolve) => {
        server = app.listen(0, LOOPBACK, resolve);
    });

    // Single-line handshake on stdout; run.sh greps for the marker because the
    // app's logger writes to stdout too.
    process.stdout.write(`PAWSE_HANDSHAKE ${JSON.stringify({
        baseUrl: `http://${LOOPBACK}:${server.address().port}/`,
        refreshTokens,
        studentId: String(student._id)
    })}\n`);
}

/**
 * Tear down the API and Mongo, then exit.
 *
 * @async
 * @function shutdown
 * @returns {Promise<void>}
 */
async function shutdown() {
    try {
        if (server) {
            if (typeof server.closeAllConnections === 'function') {
                server.closeAllConnections();
            }
            await new Promise((resolve) => server.close(resolve));
        }
        if (mongoose.connection.readyState !== 0) {
            await mongoose.connection.close();
        }
        if (replSet) {
            await replSet.stop();
        }
    } finally {
        process.exit(0);
    }
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main().catch((error) => {
    process.stderr.write(`dev-backend failed to start: ${error && error.stack}\n`);
    process.exit(1);
});

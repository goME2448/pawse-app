/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file runtimeEnvironment.js
 * @description One answer to "is this a developer's machine?", failing safe.
 * @module utils/runtimeEnvironment
 *
 * Only an explicit NODE_ENV of `development` or `test` counts as local. An
 * unset, misspelled or unfamiliar value (`staging`, `prod`, '') is treated as
 * production, so a deploy that forgets NODE_ENV gets production behaviour:
 * no dev routes, secure cookies, masked PII in logs, info-level logging.
 * Every check used to be `NODE_ENV !== 'production'`, which failed open.
 */

const LOCAL_ENVIRONMENTS = ['development', 'test'];

/**
 * Whether the process is explicitly running on a developer's machine or in
 * the test suite. Read at call time, so tests can vary NODE_ENV.
 *
 * @function isLocalEnvironment
 * @returns {boolean} True only for NODE_ENV `development` or `test`
 */
function isLocalEnvironment() {
    return LOCAL_ENVIRONMENTS.includes(process.env.NODE_ENV);
}

module.exports = { isLocalEnvironment, LOCAL_ENVIRONMENTS };

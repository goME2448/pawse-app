/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file secrets.js
 * @description Single resolution point for the backend's environment file.
 * @module config/secrets
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const dotenv = require('dotenv');

/**
 * Default location for the backend environment file, outside any git working
 * tree. Deliberately not inside the repository: a secret that lives next to the
 * source is one `git add -f` or one careless archive away from being published.
 *
 * @constant {string}
 */
const DEFAULT_SECRETS_DIR = path.join(os.homedir(), '.config', 'pawse');

/**
 * Path to the environment file that used to live in the working tree. Still
 * honoured so a checkout that has not been migrated keeps running, but loading
 * from here emits a warning.
 *
 * @constant {string}
 */
const REPO_ENV_PATH = path.join(__dirname, '..', '.env');

/**
 * Decide which environment file to load.
 *
 * Resolution order:
 * 1. `PAWSE_ENV_FILE` — explicit override (CI, containers, one-off scripts)
 * 2. `~/.config/pawse/backend.env` — the relocated default
 * 3. `<backend>/.env` — legacy in-tree location, reported as `inWorkingTree`
 *
 * @function resolveEnvFile
 * @param {Object} [options] - Overrides, primarily for testing
 * @param {string} [options.secretsDir] - Directory holding the relocated file
 * @param {string} [options.repoEnvPath] - Path treated as the in-tree location
 * @returns {{path: string, source: string, inWorkingTree: boolean}|null}
 *          The chosen file, or null when no environment file exists
 */
function resolveEnvFile(options = {}) {
    const secretsDir = options.secretsDir || process.env.PAWSE_SECRETS_DIR || DEFAULT_SECRETS_DIR;
    const repoEnvPath = options.repoEnvPath || REPO_ENV_PATH;

    const candidates = [
        { path: process.env.PAWSE_ENV_FILE, source: 'PAWSE_ENV_FILE' },
        { path: path.join(secretsDir, 'backend.env'), source: 'secrets-dir' },
        { path: repoEnvPath, source: 'working-tree' }
    ];

    for (const candidate of candidates) {
        if (candidate.path && fs.existsSync(candidate.path)) {
            return {
                path: candidate.path,
                source: candidate.source,
                inWorkingTree: path.resolve(candidate.path) === path.resolve(repoEnvPath)
            };
        }
    }

    return null;
}

/**
 * Load the resolved environment file into `process.env`.
 *
 * Existing values always win — dotenv does not overwrite variables the process
 * was started with, so platform-injected configuration (Render, CI) takes
 * precedence over any file on disk.
 *
 * @function loadEnvironment
 * @param {Object} [options] - Passed through to {@link resolveEnvFile}
 * @returns {{loaded: boolean, path?: string, source?: string, reason?: string}}
 *          Outcome of the load attempt
 *
 * @note Under `NODE_ENV=test` no file is loaded at all. The test suite runs
 *       against an in-memory MongoDB with mocked external services; pulling the
 *       real environment file in would put a live Atlas connection string and
 *       live AWS credentials into every jest worker, one stray unmocked call
 *       away from touching production. Set `PAWSE_ALLOW_ENV_FILE_IN_TEST=true`
 *       to opt a specific run back in.
 */
function loadEnvironment(options = {}) {
    if (process.env.NODE_ENV === 'test' && process.env.PAWSE_ALLOW_ENV_FILE_IN_TEST !== 'true') {
        return { loaded: false, reason: 'skipped in test environment' };
    }

    const resolved = resolveEnvFile(options);
    if (!resolved) {
        return { loaded: false, reason: 'no environment file found' };
    }

    const result = dotenv.config({ path: resolved.path });
    if (result.error) {
        return { loaded: false, reason: result.error.message, path: resolved.path };
    }

    if (resolved.inWorkingTree) {
        // eslint-disable-next-line no-console
        console.warn(
            `[secrets] Loaded credentials from ${resolved.path}, which is inside the ` +
            'working tree. Move this file to ' + path.join(DEFAULT_SECRETS_DIR, 'backend.env') +
            ' so repository secrets cannot be committed or archived by accident.'
        );
    }

    return { loaded: true, path: resolved.path, source: resolved.source };
}

module.exports = {
    DEFAULT_SECRETS_DIR,
    REPO_ENV_PATH,
    resolveEnvFile,
    loadEnvironment
};

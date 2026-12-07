/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file secretsLoader.test.js
 * @description Resolution order for the backend's environment file, and the
 *              guard that keeps production credentials out of test processes.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const { resolveEnvFile, loadEnvironment } = require('../../config/secrets');

let tmpDir;

beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pawse-secrets-'));
});

afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.PAWSE_ENV_FILE;
});

/** Write an env file and return its path. */
function writeEnv(name, contents) {
    const file = path.join(tmpDir, name);
    fs.writeFileSync(file, contents);
    return file;
}

describe('Environment file resolution', () => {
    it('prefers an explicit PAWSE_ENV_FILE override', () => {
        const explicit = writeEnv('explicit.env', 'FOO=bar\n');
        process.env.PAWSE_ENV_FILE = explicit;

        const resolved = resolveEnvFile();

        expect(resolved.path).toBe(explicit);
        expect(resolved.source).toBe('PAWSE_ENV_FILE');
    });

    it('ignores PAWSE_ENV_FILE when it points at a missing file', () => {
        process.env.PAWSE_ENV_FILE = path.join(tmpDir, 'does-not-exist.env');

        const resolved = resolveEnvFile();

        expect(resolved === null || resolved.source !== 'PAWSE_ENV_FILE').toBe(true);
    });

    it('flags an in-tree .env as a working-tree secret', () => {
        const inTree = writeEnv('.env', 'FOO=bar\n');
        process.env.PAWSE_ENV_FILE = inTree;

        const resolved = resolveEnvFile({ repoEnvPath: inTree });

        expect(resolved.inWorkingTree).toBe(true);
    });

    it('does not flag a relocated env file as in-tree', () => {
        const relocated = writeEnv('backend.env', 'FOO=bar\n');
        process.env.PAWSE_ENV_FILE = relocated;

        const resolved = resolveEnvFile({ repoEnvPath: path.join(tmpDir, '.env') });

        expect(resolved.inWorkingTree).toBe(false);
    });
});

describe('Test-process credential guard', () => {
    it('refuses to load an env file when NODE_ENV is test', () => {
        // Loading backend/.env under jest historically pulled the live Atlas URI
        // and AWS keys into every test process.
        const secrets = writeEnv('prod.env', 'PAWSE_LEAK_CANARY=production-value\n');
        process.env.PAWSE_ENV_FILE = secrets;
        delete process.env.PAWSE_LEAK_CANARY;

        const result = loadEnvironment();

        expect(process.env.PAWSE_LEAK_CANARY).toBeUndefined();
        expect(result.loaded).toBe(false);
        expect(result.reason).toMatch(/test/i);
    });

    it('loads when the test guard is explicitly overridden', () => {
        const secrets = writeEnv('opt-in.env', 'PAWSE_LEAK_CANARY=explicitly-allowed\n');
        process.env.PAWSE_ENV_FILE = secrets;
        delete process.env.PAWSE_LEAK_CANARY;
        process.env.PAWSE_ALLOW_ENV_FILE_IN_TEST = 'true';

        try {
            const result = loadEnvironment();

            expect(result.loaded).toBe(true);
            expect(process.env.PAWSE_LEAK_CANARY).toBe('explicitly-allowed');
        } finally {
            delete process.env.PAWSE_ALLOW_ENV_FILE_IN_TEST;
            delete process.env.PAWSE_LEAK_CANARY;
        }
    });

    it('never overwrites a variable the process already has set', () => {
        const secrets = writeEnv('override.env', 'PAWSE_LEAK_CANARY=from-file\n');
        process.env.PAWSE_ENV_FILE = secrets;
        process.env.PAWSE_LEAK_CANARY = 'already-set';
        process.env.PAWSE_ALLOW_ENV_FILE_IN_TEST = 'true';

        try {
            loadEnvironment();

            expect(process.env.PAWSE_LEAK_CANARY).toBe('already-set');
        } finally {
            delete process.env.PAWSE_ALLOW_ENV_FILE_IN_TEST;
            delete process.env.PAWSE_LEAK_CANARY;
        }
    });
});

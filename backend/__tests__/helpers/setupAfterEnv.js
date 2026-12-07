/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file setupAfterEnv.js
 * @description Per-test-file lifecycle hooks that run inside the test framework
 * @module __tests__/helpers/setupAfterEnv
 */

const { closeApp } = require('./app');

/**
 * Close the persistent HTTP server that helpers/app.js binds for suites which
 * call getApp().
 *
 * This runs in the same module registry as the test file (Jest gives each test
 * file a fresh registry and shares it with setupFilesAfterEnv), so it sees the
 * exact server that test file opened. Suites that never call getApp() get a
 * no-op. Registered here rather than in each test file so all 33 HTTP suites
 * keep their existing `request = getApp()` in beforeAll with no per-file
 * boilerplate to forget or drift.
 */
afterAll(async () => {
  await closeApp();
});

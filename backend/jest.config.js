/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file jest.config.js
 * @description Jest test configuration
 * @module jest.config
 */

module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.js'],
  setupFiles: ['./__tests__/setup.js'],
  // Runs inside the test framework (afterAll is available here, unlike setupFiles).
  // Closes the persistent HTTP server helpers/app.js binds per suite.
  setupFilesAfterEnv: ['./__tests__/helpers/setupAfterEnv.js'],
  globalSetup: './__tests__/helpers/globalSetup.js',
  globalTeardown: './__tests__/helpers/globalTeardown.js',
  testTimeout: 30000,
  // Run sequentially — the shared MongoMemoryReplSet (single-node) can't handle
  // concurrent transaction lock contention from parallel workers. With maxWorkers > 1,
  // suites that use transactions (adminSetupRoutes) randomly fail with
  // "Unable to acquire IX lock within 5ms" when another worker holds the lock.
  maxWorkers: 1,
  clearMocks: true,
  transform: {},
};

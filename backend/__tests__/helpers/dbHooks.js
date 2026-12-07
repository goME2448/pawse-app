const { connectDB, clearDB, disconnectDB } = require('./db');

/**
 * Register beforeAll/afterEach/afterAll hooks for in-memory MongoDB.
 * Call this at the top level of each test file.
 */
function useTestDB() {
  beforeAll(async () => {
    await connectDB();
  });

  afterEach(async () => {
    await clearDB();
  });

  afterAll(async () => {
    await disconnectDB();
  });
}

module.exports = { useTestDB };

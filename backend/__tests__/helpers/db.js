const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

let mongod;

/**
 * Connect to the shared in-memory MongoDB replica set started by globalSetup.
 * Falls back to creating its own instance if run outside the full suite
 * (e.g., running a single test file directly).
 */
async function connectDB() {
  const sharedUri = process.env.MONGO_MEMORY_URI;

  if (sharedUri) {
    // Use the shared instance — each suite gets its own logical DB via a unique name
    // to prevent collection collisions between parallel suites (if maxWorkers > 1 in future)
    const dbName = `test_${new mongoose.Types.ObjectId()}`;
    await mongoose.connect(sharedUri, { dbName });
  } else {
    // Fallback: standalone run — spin up our own instance
    mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongod.getUri());
  }
}

/**
 * Clear all collections (call in afterEach)
 */
async function clearDB() {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
}

/**
 * Drop the database and close connection.
 * Only stops mongod if we created our own (fallback mode).
 */
async function disconnectDB() {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
  if (mongod) {
    await mongod.stop();
  }
}

module.exports = { connectDB, clearDB, disconnectDB };

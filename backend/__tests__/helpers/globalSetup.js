/**
 * Jest globalSetup — starts a single MongoMemoryReplSet shared by ALL test suites.
 *
 * The URI is passed to workers via an environment variable so each suite
 * can connect without booting its own server.
 */
const { MongoMemoryReplSet } = require('mongodb-memory-server');

module.exports = async function globalSetup() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = replSet.getUri();

  // Store on globalThis so globalTeardown can stop it
  globalThis.__MONGO_REPLSET__ = replSet;

  // Pass URI to all Jest workers
  process.env.MONGO_MEMORY_URI = uri;
};

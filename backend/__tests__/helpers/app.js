const supertest = require('supertest');

// The address supertest dials. Must match the bind address exactly — see getApp().
const LOOPBACK = '127.0.0.1';

// ONE listening server per test file. Jest gives every test file a fresh module
// registry, so this module-level state is naturally scoped to a single suite and
// is torn down by the global afterAll in setupAfterEnv.js.
let server;
let agent;

/**
 * Get a Supertest agent bound to a single persistent listening server.
 * Must be called AFTER mocks are set up in setup.js.
 *
 * Two things here are load-bearing; both fix the intermittent 500/501 flake
 * where an assertion sees a status no route could possibly have produced.
 *
 * 1. Bind to '127.0.0.1' explicitly, NOT the wildcard address.
 *    `app.listen(0)` binds the wildcard. Any unrelated local process holding
 *    127.0.0.1:<same port> — a leftover `workerd`/wrangler dev server, a docker
 *    proxy, anything — coexists with that wildcard bind rather than colliding
 *    with it. Supertest then dials `http://127.0.0.1:<port>` (see
 *    node_modules/supertest/lib/test.js), and the kernel routes to the MORE
 *    SPECIFIC binding, so the other process answers our request. That is where
 *    "501 Unsupported Operation" and "500 Not yet implemented" came from — they
 *    are workerd's replies, not ours. Binding 127.0.0.1 explicitly makes the
 *    kernel refuse any port already taken on that address (EADDRINUSE), so the
 *    port we get is always genuinely ours.
 *
 * 2. Bind ONCE per suite. In supertest 7.x the `http.createServer(app)` call
 *    lives inside the Test constructor, so handing it the bare Express app
 *    means a new server + listen + close for EVERY request — thousands of
 *    ephemeral ports per run, each one another chance to draw a squatted port.
 *
 * See commit af3e404, which first applied the persistent-server half of this.
 */
function getApp() {
  if (!agent) {
    const app = require('../../app');
    server = app.listen(0, LOOPBACK);
    agent = supertest(server);
  }
  return agent;
}

/**
 * Close the persistent server, if this test file opened one.
 * Registered as a global afterAll by setupAfterEnv.js — individual test files
 * never need to call this themselves.
 */
async function closeApp() {
  if (!server) return;
  const closing = server;
  server = undefined;
  agent = undefined;
  // Drop idle keep-alive sockets first; server.close() alone waits on them.
  if (typeof closing.closeAllConnections === 'function') {
    closing.closeAllConnections();
  }
  await new Promise((resolve) => closing.close(resolve));
}

module.exports = { getApp, closeApp };

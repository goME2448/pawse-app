const { getApp } = require('../helpers/app');
const { adminToken, expiredToken, mfaToken, TEST_SECRET } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const jwt = require('jsonwebtoken');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('authMiddleware', () => {
  // Use the health check endpoint — it exists but any protected route works too.
  // We'll hit a protected route to test the middleware.
  const protectedUrl = '/api/admin/policies/schools/test-school/policies';

  it('should return 401 when Authorization header is missing', async () => {
    const res = await request.get(protectedUrl);
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Authorization header missing/i);
  });

  it('should return 401 when Authorization header has no Bearer prefix', async () => {
    const res = await request
      .get(protectedUrl)
      .set('Authorization', 'Token some-token');
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Authorization header missing/i);
  });

  it('should return 401 when token is expired', async () => {
    const token = expiredToken();
    const res = await request
      .get(protectedUrl)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/expired/i);
  });

  it('should return 401 when token has invalid signature', async () => {
    const token = jwt.sign({ userId: 'u1', userType: 'admin' }, 'wrong-secret', { expiresIn: '1h' });
    const res = await request
      .get(protectedUrl)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Invalid token/i);
  });

  it('should return 401 when token is an MFA-purpose token', async () => {
    const token = mfaToken();
    const res = await request
      .get(protectedUrl)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Invalid token/i);
  });

  describe('JWT_SECRET missing', () => {
    // Structural, not a statement inside the test body: afterEach runs even if
    // an expect() below throws, so a failed assertion here can never leave
    // JWT_SECRET deleted for the rest of this file's tests.
    let original;

    beforeEach(() => {
      original = process.env.JWT_SECRET;
      delete process.env.JWT_SECRET;
    });

    afterEach(() => {
      process.env.JWT_SECRET = original;
    });

    it('should return 500 when JWT_SECRET is not configured', async () => {
      const token = jwt.sign({ userId: 'u1', userType: 'admin' }, TEST_SECRET, { expiresIn: '1h' });
      const res = await request
        .get(protectedUrl)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(500);
      expect(res.body.message).toMatch(/Server configuration error/i);
    });
  });

  it('should authenticate and call next() with a valid token', async () => {
    // A valid token should pass auth middleware — we'll get a downstream error (403 from role check)
    // which proves auth middleware called next()
    const token = adminToken({ schoolId: 'test-school' });
    const res = await request
      .get(protectedUrl)
      .set('Authorization', `Bearer ${token}`);
    // Auth passes → role middleware runs → should not be 401
    expect(res.status).not.toBe(401);
  });
});

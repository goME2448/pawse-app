const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const User = require('../../models/User');
const AuditLog = require('../../models/AuditLog');
const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require('@simplewebauthn/server');
const { completeLogin } = require('../../utils/loginHelper');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Passkey Routes - /api/auth/passkey', () => {
  let school, admin;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithAdmin();
    school = bundle.school;
    admin = bundle.admin;
  });

  function token(overrides = {}) {
    return adminToken({
      userId: admin.user_id,
      mongoId: admin._id.toString(),
      schoolMongoId: school._id.toString(),
      schoolId: school.school_id,
      email: admin.email_address,
      ...overrides,
    });
  }

  describe('GET / (list passkeys)', () => {
    it('should return 401 without token', async () => {
      const res = await request.get('/api/auth/passkey');
      expect(res.status).toBe(401);
    });

    it('should return 200 with empty passkeys list', async () => {
      const res = await request
        .get('/api/auth/passkey')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.passkeys).toBeDefined();
      expect(res.body.passkeys).toEqual([]);
    });

    it('should return passkeys when user has registered credentials', async () => {
      await User.findByIdAndUpdate(admin._id, {
        passkey_credentials: [{
          credential_id: 'test-cred-id',
          public_key: 'test-key',
          counter: 0,
          transports: ['internal'],
          device_name: 'MacBook Pro',
          created_at: new Date(),
        }],
      });

      const res = await request
        .get('/api/auth/passkey')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.passkeys.length).toBe(1);
      expect(res.body.passkeys[0].device_name).toBe('MacBook Pro');
    });
  });

  describe('POST /register/options', () => {
    it('should return 401 without token', async () => {
      const res = await request.post('/api/auth/passkey/register/options');
      expect(res.status).toBe(401);
    });

    it('should return 403 for student accounts', async () => {
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const t = studentToken({
        userId: student.user_id,
        mongoId: student._id.toString(),
        schoolMongoId: school._id.toString(),
      });
      const res = await request
        .post('/api/auth/passkey/register/options')
        .set('Authorization', `Bearer ${t}`);

      expect(res.status).toBe(403);
    });

    it('should return 200 with registration options', async () => {
      const res = await request
        .post('/api/auth/passkey/register/options')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.challenge).toBeDefined();
      expect(generateRegistrationOptions).toHaveBeenCalled();
    });
  });

  describe('POST /register/verify', () => {
    it('should return 400 when challenge expired', async () => {
      // User has no challenge stored
      const res = await request
        .post('/api/auth/passkey/register/verify')
        .set('Authorization', `Bearer ${token()}`)
        .send({ body: {}, deviceName: 'Test' });

      expect(res.status).toBe(400);
    });

    it('should return 200 and store credential on valid verification', async () => {
      // First set up a valid challenge on the user
      await User.findByIdAndUpdate(admin._id, {
        webauthn_challenge: 'mock-challenge',
        webauthn_challenge_expires: new Date(Date.now() + 5 * 60 * 1000),
        passkey_credentials: [],
      });

      const res = await request
        .post('/api/auth/passkey/register/verify')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          body: { id: 'mock-credential-id', response: { transports: ['internal'] } },
          deviceName: 'My Laptop',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.passkey.device_name).toBe('My Laptop');

      // Verify credential was stored
      const user = await User.findById(admin._id).select('+passkey_credentials');
      expect(user.passkey_credentials.length).toBe(1);
    });

    it('should return 400 when verification fails', async () => {
      await User.findByIdAndUpdate(admin._id, {
        webauthn_challenge: 'mock-challenge',
        webauthn_challenge_expires: new Date(Date.now() + 5 * 60 * 1000),
      });

      verifyRegistrationResponse.mockResolvedValueOnce({ verified: false });

      const res = await request
        .post('/api/auth/passkey/register/verify')
        .set('Authorization', `Bearer ${token()}`)
        .send({ body: {}, deviceName: 'Test' });

      expect(res.status).toBe(400);
    });

    it('should create audit log on successful registration', async () => {
      await User.findByIdAndUpdate(admin._id, {
        webauthn_challenge: 'mock-challenge',
        webauthn_challenge_expires: new Date(Date.now() + 5 * 60 * 1000),
        passkey_credentials: [],
      });

      await request
        .post('/api/auth/passkey/register/verify')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          body: { id: 'cred-id', response: {} },
          deviceName: 'Work Laptop',
        });

      const logs = await AuditLog.find({ action_type: 'PASSKEY_REGISTERED' });
      expect(logs.length).toBe(1);
      expect(logs[0].details.device_name).toBe('Work Laptop');
    });
  });

  describe('POST /authenticate/options', () => {
    it('should return 400 when email is missing', async () => {
      const res = await request
        .post('/api/auth/passkey/authenticate/options')
        .send({});
      expect(res.status).toBe(400);
    });

    it('should return 404 when no passkeys found', async () => {
      const res = await request
        .post('/api/auth/passkey/authenticate/options')
        .send({ email: admin.email_address });
      expect(res.status).toBe(404);
    });

    it('should return 200 with auth options when user has passkeys', async () => {
      await User.findByIdAndUpdate(admin._id, {
        passkey_credentials: [{
          credential_id: 'test-cred',
          public_key: 'test-key',
          counter: 0,
          transports: ['internal'],
          device_name: 'Test',
        }],
      });

      const res = await request
        .post('/api/auth/passkey/authenticate/options')
        .send({ email: admin.email_address });

      expect(res.status).toBe(200);
      expect(res.body.challenge).toBeDefined();
      expect(generateAuthenticationOptions).toHaveBeenCalled();
    });

    it('should return 403 when account is locked', async () => {
      await User.findByIdAndUpdate(admin._id, {
        lock_until: new Date(Date.now() + 30 * 60 * 1000),
        passkey_credentials: [{
          credential_id: 'test-cred',
          public_key: 'test-key',
          counter: 0,
          transports: ['internal'],
          device_name: 'Test',
        }],
      });

      const res = await request
        .post('/api/auth/passkey/authenticate/options')
        .send({ email: admin.email_address });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/locked/i);
    });
  });

  describe('POST /authenticate/verify', () => {
    it('should return 400 when email or response is missing', async () => {
      const res = await request
        .post('/api/auth/passkey/authenticate/verify')
        .send({ email: admin.email_address });
      expect(res.status).toBe(400);
    });

    it('should return 401 when user not found', async () => {
      const res = await request
        .post('/api/auth/passkey/authenticate/verify')
        .send({ email: 'nonexistent@example.com', authenticationResponse: {} });
      expect(res.status).toBe(401);
    });

    it('should return 200 and complete login on valid auth', async () => {
      await User.findByIdAndUpdate(admin._id, {
        webauthn_challenge: 'mock-challenge',
        webauthn_challenge_expires: new Date(Date.now() + 5 * 60 * 1000),
        passkey_credentials: [{
          credential_id: 'test-cred-id',
          public_key: Buffer.from([1, 2, 3]).toString('base64url'),
          counter: 0,
          transports: ['internal'],
          device_name: 'Test',
        }],
      });

      const res = await request
        .post('/api/auth/passkey/authenticate/verify')
        .send({
          email: admin.email_address,
          authenticationResponse: { id: 'test-cred-id', response: {} },
        });

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
    });
  });

  describe('DELETE /:credentialId', () => {
    it('should return 401 without token', async () => {
      const res = await request.delete('/api/auth/passkey/some-id');
      expect(res.status).toBe(401);
    });

    it('should return 404 when passkey not found', async () => {
      const res = await request
        .delete('/api/auth/passkey/000000000000000000000000')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(404);
    });

    it('should return 200 and remove passkey', async () => {
      await User.findByIdAndUpdate(admin._id, {
        passkey_credentials: [{
          credential_id: 'to-delete',
          public_key: 'key',
          counter: 0,
          transports: [],
          device_name: 'Old Device',
        }],
      });

      const user = await User.findById(admin._id).select('+passkey_credentials');
      const credId = user.passkey_credentials[0]._id.toString();

      const res = await request
        .delete(`/api/auth/passkey/${credId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const updated = await User.findById(admin._id).select('+passkey_credentials');
      expect(updated.passkey_credentials.length).toBe(0);
    });
  });
});

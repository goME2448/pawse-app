const crypto = require('crypto');
const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const EdLinkIntegration = require('../../models/EdLinkIntegration');
const School = require('../../models/School');
const AuditLog = require('../../models/AuditLog');
const edLinkService = require('../../services/edLinkService');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('EdLink Routes - /api/edlink', () => {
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
      userType: 'admin',
      user_type: 'admin',
      ...overrides,
    });
  }

  async function createIntegration(overrides = {}) {
    return EdLinkIntegration.create({
      school_id: school._id,
      access_token: 'test-token',
      edlink_integration_id: 'edlink-123',
      sync_status: 'active',
      provider_info: {
        source_name: 'PowerSchool',
        supports_periods: true,
      },
      sync_config: {
        sync_interval_minutes: 1440,
        auto_sync_enabled: true,
      },
      connected_by_user_id: admin._id,
      error_log: [],
      ...overrides,
    });
  }

  describe('POST /widget-success', () => {
    beforeEach(() => {
      edLinkService.getSourceInfo = jest.fn().mockResolvedValue({
        source_name: 'PowerSchool',
        source_id: 'src-123',
        supports_periods: true,
        provider: 'PowerSchool',
      });
    });

    it('should return 401 without token', async () => {
      const res = await request.post('/api/edlink/widget-success').send({ integration_token: 'abc' });
      expect(res.status).toBe(401);
    });

    it('should return 403 for non-admin', async () => {
      const t = teacherToken({ schoolMongoId: school._id.toString(), user_type: 'teacher' });
      const res = await request
        .post('/api/edlink/widget-success')
        .set('Authorization', `Bearer ${t}`)
        .send({ integration_token: 'abc' });
      expect(res.status).toBe(403);
    });

    it('should return 400 when integration_token is missing', async () => {
      const res = await request
        .post('/api/edlink/widget-success')
        .set('Authorization', `Bearer ${token()}`)
        .send({});
      expect(res.status).toBe(400);
    });

    it('should return 200 and create integration', async () => {
      const res = await request
        .post('/api/edlink/widget-success')
        .set('Authorization', `Bearer ${token()}`)
        .send({ integration_token: 'test-edlink-token', integration_id: 'edlink-456' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.integration_id).toBeDefined();
      expect(res.body.sync_id).toBeDefined();

      const integration = await EdLinkIntegration.findById(res.body.integration_id);
      expect(integration).not.toBeNull();
      expect(integration.sync_status).toBe('active');
    });
  });

  describe('POST /sync', () => {
    it('should return 404 when no integration exists', async () => {
      const res = await request
        .post('/api/edlink/sync')
        .set('Authorization', `Bearer ${token()}`)
        .send({});
      expect(res.status).toBe(404);
    });

    it('should return 400 when integration is paused', async () => {
      await createIntegration({ sync_status: 'paused' });

      const res = await request
        .post('/api/edlink/sync')
        .set('Authorization', `Bearer ${token()}`)
        .send({});
      expect(res.status).toBe(400);
    });

    it('should return 200 and trigger sync', async () => {
      await createIntegration();

      const res = await request
        .post('/api/edlink/sync')
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.status).toBe('started');
      expect(res.body.sync_id).toBeDefined();
    });

    it('should create audit log entry', async () => {
      await createIntegration();

      await request
        .post('/api/edlink/sync')
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      const logs = await AuditLog.find({ action_type: 'EDLINK_SYNC_TRIGGERED' });
      expect(logs.length).toBe(1);
    });
  });

  describe('GET /status', () => {
    it('should return 200 with connected:false when no integration', async () => {
      const res = await request
        .get('/api/edlink/status')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.connected).toBe(false);
    });

    it('should return 200 with full status when integration exists', async () => {
      await createIntegration();

      const res = await request
        .get('/api/edlink/status')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.connected).toBe(true);
      expect(res.body.status).toBe('active');
      expect(res.body.provider_info).toBeDefined();
      expect(res.body.provider_info.source_name).toBe('PowerSchool');
    });

    it('should return 403 for non-admin', async () => {
      const t = teacherToken({ schoolMongoId: school._id.toString(), user_type: 'teacher' });
      const res = await request
        .get('/api/edlink/status')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  describe('GET /integration-status', () => {
    it('should return hasIntegration:true for non-admin users', async () => {
      const t = teacherToken({
        schoolMongoId: school._id.toString(),
        user_type: 'teacher',
        userType: 'teacher',
      });
      const res = await request
        .get('/api/edlink/integration-status')
        .set('Authorization', `Bearer ${t}`);

      expect(res.status).toBe(200);
      expect(res.body.hasIntegration).toBe(true);
    });

    it('should return hasIntegration:false for admin without integration', async () => {
      const res = await request
        .get('/api/edlink/integration-status')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.hasIntegration).toBe(false);
    });

    it('should return hasIntegration:true when integration exists', async () => {
      await createIntegration();

      const res = await request
        .get('/api/edlink/integration-status')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.hasIntegration).toBe(true);
    });
  });

  describe('DELETE /disconnect', () => {
    it('should return 404 when no integration exists', async () => {
      const res = await request
        .delete('/api/edlink/disconnect')
        .set('Authorization', `Bearer ${token()}`)
        .send({});
      expect(res.status).toBe(404);
    });

    it('should return 200 for soft disconnect', async () => {
      await createIntegration();

      const res = await request
        .delete('/api/edlink/disconnect')
        .set('Authorization', `Bearer ${token()}`)
        .send({ delete_data: false });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/data retained/i);

      const integration = await EdLinkIntegration.findOne({ school_id: school._id });
      expect(integration.sync_status).toBe('disconnected');
    });

    it('should return 200 for hard disconnect and delete integration', async () => {
      await createIntegration();

      const res = await request
        .delete('/api/edlink/disconnect')
        .set('Authorization', `Bearer ${token()}`)
        .send({ delete_data: true });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/deleted/i);

      const integration = await EdLinkIntegration.findOne({ school_id: school._id });
      expect(integration).toBeNull();
    });
  });

  describe('POST /webhooks', () => {
    // This endpoint used to accept any unsigned POST. It is now HMAC-authenticated
    // and fails closed. Full coverage lives in __tests__/security/edLinkWebhookAuth.test.js.
    const WEBHOOK_SECRET = 'test-edlink-webhook-secret';

    afterEach(() => {
      delete process.env.EDLINK_WEBHOOK_SECRET;
    });

    it('should return 200 received:true for a correctly signed payload', async () => {
      process.env.EDLINK_WEBHOOK_SECRET = WEBHOOK_SECRET;
      const payload = { event: 'person.created', data: {} };
      const signature = crypto
        .createHmac('sha256', WEBHOOK_SECRET)
        .update(Buffer.from(JSON.stringify(payload), 'utf8'))
        .digest('hex');

      const res = await request
        .post('/api/edlink/webhooks')
        .set('x-edlink-signature', signature)
        .send(payload);

      expect(res.status).toBe(200);
      expect(res.body.received).toBe(true);
    });

    it('should return 401 for an unsigned payload', async () => {
      process.env.EDLINK_WEBHOOK_SECRET = WEBHOOK_SECRET;

      const res = await request
        .post('/api/edlink/webhooks')
        .send({ event: 'person.created', data: {} });

      expect(res.status).toBe(401);
    });

    it('should fail closed with 503 when no secret is configured', async () => {
      const res = await request
        .post('/api/edlink/webhooks')
        .send({ event: 'person.created', data: {} });

      expect(res.status).toBe(503);
    });
  });
});

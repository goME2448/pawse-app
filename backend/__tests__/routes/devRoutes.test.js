const { getApp } = require('../helpers/app');
const { createTestSchoolWithAdmin, createSchool, createDistrict } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const { adminToken, superAdminToken } = require('../helpers/auth');
const edLinkService = require('../../services/edLinkService');
const School = require('../../models/School');
const User = require('../../models/User');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

// The dev tools that act on a school need that school's admin; the
// cross-school tools need a super admin (__tests__/security/developmentRoutes.test.js).
function adminOf(schoolId) {
  return `Bearer ${adminToken({ schoolMongoId: String(schoolId) })}`;
}
const MISSING_SCHOOL = '000000000000000000000000';

describe('Dev Routes - /api/dev', () => {
  describe('POST /seed-edlink', () => {
    // Structural, not a statement inside each test body: afterEach runs even if
    // an expect() below throws, so a failed assertion here can never leave
    // EDLINK_SANDBOX_TOKEN in a state left over from one test for the next.
    // The dev admin has no default password any more (it used to be
    // "changeme"); a configured machine supplies DEV_ADMIN_PASSWORD.
    const KEYS = ['EDLINK_SANDBOX_TOKEN', 'DEV_ADMIN_PASSWORD'];
    let original;

    beforeEach(() => {
      original = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));
      process.env.DEV_ADMIN_PASSWORD = 'local.Dev-admin-42';
    });

    afterEach(() => {
      for (const key of KEYS) {
        if (original[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = original[key];
        }
      }
    });

    it('should return 400 when EDLINK_SANDBOX_TOKEN is not set', async () => {
      delete process.env.EDLINK_SANDBOX_TOKEN;

      const res = await request.post('/api/dev/seed-edlink');
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/EDLINK_SANDBOX_TOKEN/i);
    });

    it('should return 200 with empty results when no schools synced', async () => {
      process.env.EDLINK_SANDBOX_TOKEN = 'test-token';
      edLinkService.getSourceInfo = jest.fn().mockResolvedValue({
        source_id: 'test',
        source_name: 'Test Sandbox'
      });
      edLinkService.fullSync.mockResolvedValueOnce({
        schools: { allSchoolMongoIds: [] },
        people: { studentsCreated: 0, teachersCreated: 0 },
        courses: { coursesCreated: 0 },
        classes: { classInstancesCreated: 0 },
        enrollments: { enrollmentsCreated: 0 },
        sessions: { sessionsCreated: 0 },
        duration_ms: 0
      });

      const res = await request.post('/api/dev/seed-edlink');
      expect(res.status).toBe(200);
      expect(res.body.results.schools_synced).toBe(0);
    });
  });

  describe('POST /toggle-setup', () => {
    it('should return 400 when schoolId is missing', async () => {
      const res = await request.post('/api/dev/toggle-setup').set('Authorization', adminOf(MISSING_SCHOOL)).send({});
      expect(res.status).toBe(400);
    });

    it('should return 404 when school not found', async () => {
      const res = await request
        .post('/api/dev/toggle-setup')
        .set('Authorization', adminOf(MISSING_SCHOOL))
        .send({ schoolId: MISSING_SCHOOL });
      expect(res.status).toBe(404);
    });

    it('should return 200 and toggle setup flag', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const school = bundle.school;

      const res = await request
        .post('/api/dev/toggle-setup')
        .set('Authorization', adminOf(school._id))
        .send({ schoolId: school._id.toString() });

      expect(res.status).toBe(200);
      expect(res.body.school.schedule_setup_completed).toBeDefined();
    });

    it('should set explicit completed value when provided', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const school = bundle.school;

      const res = await request
        .post('/api/dev/toggle-setup')
        .set('Authorization', adminOf(school._id))
        .send({ schoolId: school._id.toString(), completed: true });

      expect(res.status).toBe(200);
      expect(res.body.school.schedule_setup_completed).toBe(true);
    });
  });

  describe('GET /school-status/:schoolId', () => {
    it('should return 404 when school not found', async () => {
      const res = await request.get(`/api/dev/school-status/${MISSING_SCHOOL}`).set('Authorization', adminOf(MISSING_SCHOOL));
      expect(res.status).toBe(404);
    });

    it('should return 200 with school setup status', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const school = bundle.school;

      const res = await request.get(`/api/dev/school-status/${school._id}`).set('Authorization', adminOf(school._id));
      expect(res.status).toBe(200);
      expect(res.body.school_name).toBe('Test High School');
      expect(res.body.schedule_setup_completed).toBeDefined();
    });
  });

  describe('GET /teacher-debug/:email', () => {
    it('should return 404 when teacher not found', async () => {
      const res = await request.get('/api/dev/teacher-debug/nobody@example.com').set('Authorization', `Bearer ${superAdminToken()}`);
      expect(res.status).toBe(404);
    });

    it('should return 200 with teacher enrollment data', async () => {
      const bundle = await createTestSchoolWithAdmin();
      // admin has an email we can look up
      const res = await request.get(`/api/dev/teacher-debug/${bundle.admin.email_address}`).set('Authorization', `Bearer ${superAdminToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.teacher).toBeDefined();
      expect(res.body.teacher.email).toBe(bundle.admin.email_address);
    });
  });
});

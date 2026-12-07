const { getApp } = require('../helpers/app');
const { adminToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Debug Routes - /api/debug', () => {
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
      ...overrides,
    });
  }

  describe('GET /export-edlink-data/:schoolId', () => {
    it('should return 401 without token', async () => {
      const res = await request.get(`/api/debug/export-edlink-data/${school._id}`);
      expect(res.status).toBe(401);
    });

    it('should return 404 when school not found', async () => {
      const res = await request
        .get('/api/debug/export-edlink-data/000000000000000000000000')
        .set('Authorization', `Bearer ${token({ schoolMongoId: '000000000000000000000000' })}`);
      expect(res.status).toBe(404);
    });

    it('should return 200 with CSV data for valid school', async () => {
      const res = await request
        .get(`/api/debug/export-edlink-data/${school._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
    });

    it('should handle empty data gracefully', async () => {
      const res = await request
        .get(`/api/debug/export-edlink-data/${school._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.text).toContain('EDLINK DATA EXPORT');
      expect(res.text).toContain('Periods: 0');
    });
  });
});

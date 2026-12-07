const { getApp } = require('../helpers/app');
const { createSchool, createDistrict } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('School Routes - /api/schools', () => {
  describe('POST /test-setup', () => {
    it('should return 201 and create test district and school', async () => {
      const res = await request.post('/api/schools/test-setup');

      expect(res.status).toBe(201);
      expect(res.body.message).toMatch(/setup complete/i);
      expect(res.body.districtId).toBeDefined();
      expect(res.body.schoolId).toBeDefined();
    });

    it('should return existing test data on subsequent calls', async () => {
      const res1 = await request.post('/api/schools/test-setup');
      const res2 = await request.post('/api/schools/test-setup');

      expect(res1.status).toBe(201);
      expect(res2.status).toBe(201);
      expect(res1.body.districtId).toBe(res2.body.districtId);
      expect(res1.body.schoolId).toBe(res2.body.schoolId);
    });
  });

  describe('GET /', () => {
    it('should return 200 with empty array when no schools', async () => {
      const res = await request.get('/api/schools');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should return active schools with district info', async () => {
      const district = await createDistrict();
      await createSchool({ district_id: district._id, active: true });

      const res = await request.get('/api/schools');
      expect(res.status).toBe(200);
      expect(res.body.length).toBe(1);
      expect(res.body[0].school_name).toBe('Test High School');
      expect(res.body[0].district_id).toBeDefined();
      expect(res.body[0].district_id.district_name).toBe('Test District');
    });

    it('should not return inactive schools', async () => {
      const district = await createDistrict();
      await createSchool({ district_id: district._id, active: false });

      const res = await request.get('/api/schools');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });
  });
});

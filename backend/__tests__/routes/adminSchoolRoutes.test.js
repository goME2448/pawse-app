const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createSchool } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Admin School Routes - /api/admin/schools', () => {
  let school, admin, district;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithAdmin();
    school = bundle.school;
    admin = bundle.admin;
    district = bundle.district;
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

  describe('Auth & RBAC', () => {
    it('should return 401 without token', async () => {
      const res = await request.get(`/api/admin/schools/${school._id}`);
      expect(res.status).toBe(401);
    });

    it('should return 403 for teacher', async () => {
      const t = teacherToken({ schoolMongoId: school._id.toString() });
      const res = await request
        .get(`/api/admin/schools/${school._id}`)
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });

    it('should return 403 for student', async () => {
      const t = studentToken({ schoolMongoId: school._id.toString() });
      const res = await request
        .get(`/api/admin/schools/${school._id}`)
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  describe('GET /:id', () => {
    it('should return 200 with school and populated district', async () => {
      const res = await request
        .get(`/api/admin/schools/${school._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.school_name).toBe('Test High School');
      expect(res.body.district_id).toBeDefined();
      expect(res.body.district_id.district_name).toBe('Test District');
    });

    it('should return 403 when admin tries to access a different school', async () => {
      const otherSchool = await createSchool({ district_id: district._id });
      const res = await request
        .get(`/api/admin/schools/${otherSchool._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });

    it('should return 404 for non-existent school', async () => {
      // A school-less token used to be the only way to reach this branch, because
      // it skipped the ownership check; it is now refused outright
      // (__tests__/security/schoolLessStaffToken.test.js).
      const res = await request
        .get('/api/admin/schools/000000000000000000000000')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });
  });

  describe('PATCH /:id', () => {
    it('should return 200 and update school fields', async () => {
      const res = await request
        .patch(`/api/admin/schools/${school._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ school_name: 'Updated School Name' });

      expect(res.status).toBe(200);
      expect(res.body.school_name).toBe('Updated School Name');
    });

    it('should ignore protected fields (_id, district_id, school_id)', async () => {
      const res = await request
        .patch(`/api/admin/schools/${school._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({
          school_name: 'New Name',
          _id: '000000000000000000000000',
          district_id: '000000000000000000000000',
          school_id: 'fake-uuid',
        });

      expect(res.status).toBe(200);
      expect(res.body.school_name).toBe('New Name');
      expect(res.body._id.toString()).toBe(school._id.toString());
      expect(res.body.school_id).toBe(school.school_id);
    });

    it('should return 403 when admin tries to update a different school', async () => {
      const otherSchool = await createSchool({ district_id: district._id });
      const res = await request
        .patch(`/api/admin/schools/${otherSchool._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ school_name: 'Hacked' });

      expect(res.status).toBe(403);
    });
  });
});

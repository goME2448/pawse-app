const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser, createDeviceEnrollment } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Admin Compliance Routes - /api/admin/compliance', () => {
  let school, admin;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithAdmin();
    school = bundle.school;
    admin = bundle.admin;
  });

  function aToken(overrides = {}) {
    return adminToken({
      userId: admin.user_id,
      mongoId: admin._id.toString(),
      schoolMongoId: school._id.toString(),
      schoolId: school.school_id,
      ...overrides,
    });
  }

  describe('GET /schools/:schoolId/status', () => {
    it('should return 401 without token', async () => {
      const res = await request.get(`/api/admin/compliance/schools/${school.school_id}/status`);
      expect(res.status).toBe(401);
    });

    it('should return 403 for student', async () => {
      const t = studentToken({ schoolMongoId: school._id.toString() });
      const res = await request
        .get(`/api/admin/compliance/schools/${school.school_id}/status`)
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });

    it('should return 404 when school not found', async () => {
      const res = await request
        .get('/api/admin/compliance/schools/nonexistent-uuid/status')
        .set('Authorization', `Bearer ${aToken()}`);
      expect(res.status).toBe(404);
    });

    it('should return 200 with empty data when no students', async () => {
      const res = await request
        .get(`/api/admin/compliance/schools/${school.school_id}/status`)
        .set('Authorization', `Bearer ${aToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it('should return 200 with student compliance data', async () => {
      const student = await createUser({
        user_type: 'student',
        school_id: school._id,
        account_status: 'active',
      });
      await createDeviceEnrollment({
        user_id: student._id,
        school_id: school._id,
        enrollment_status: 'active',
        current_compliance_status: { status: 'Compliant', reason: 'Device responding normally.' },
      });

      const res = await request
        .get(`/api/admin/compliance/schools/${school.school_id}/status`)
        .set('Authorization', `Bearer ${aToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].firstName).toBe('Test');
      expect(res.body.data[0].status).toBe('Active'); // Compliant maps to Active
    });

    it('should return all students without pagination', async () => {
      // Create 3 students
      for (let i = 0; i < 3; i++) {
        await createUser({
          user_type: 'student',
          school_id: school._id,
          account_status: 'active',
          first_name: `Student${i}`,
        });
      }

      const res = await request
        .get(`/api/admin/compliance/schools/${school.school_id}/status`)
        .set('Authorization', `Bearer ${aToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(3);
      expect(res.body.pagination).toBeUndefined();
    });

    it('should allow teacher access', async () => {
      const t = teacherToken({
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });
      const res = await request
        .get(`/api/admin/compliance/schools/${school.school_id}/status`)
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);
    });
  });
});

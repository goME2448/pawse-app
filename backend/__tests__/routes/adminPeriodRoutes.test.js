const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createPeriod, createPolicy, createClassInstance } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Admin Period Routes - /api/admin/periods', () => {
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

  // ---------- Auth & RBAC ----------

  describe('Authentication & Authorization', () => {
    it('should return 401 without a token', async () => {
      const res = await request.get('/api/admin/periods');
      expect(res.status).toBe(401);
    });

    it('should return 403 for a teacher token', async () => {
      const t = teacherToken({ schoolId: school.school_id });
      const res = await request
        .get('/api/admin/periods')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  // ---------- GET /api/admin/periods ----------

  describe('GET /api/admin/periods', () => {
    it('should return an empty array when no periods exist', async () => {
      const res = await request
        .get('/api/admin/periods')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should return periods for the school', async () => {
      await createPeriod({ school_id: school._id, school_ids: [school._id], name: 'Period 1', start_time: '08:00', end_time: '08:50' });
      await createPeriod({ school_id: school._id, school_ids: [school._id], name: 'Period 2', start_time: '09:00', end_time: '09:50' });

      const res = await request
        .get('/api/admin/periods')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
    });
  });

  // ---------- POST /api/admin/periods ----------

  describe('POST /api/admin/periods', () => {
    it('should return 400 when missing name, start_time, or end_time', async () => {
      const res = await request
        .post('/api/admin/periods')
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Period 1' }); // missing start_time and end_time
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/name.*start_time.*end_time/i);
    });

    it('should return 400 when time format is invalid', async () => {
      const res = await request
        .post('/api/admin/periods')
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Period 1', start_time: '25:00', end_time: 'abc' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/invalid time format/i);
    });

    it('should create a period with valid data and return 201', async () => {
      const res = await request
        .post('/api/admin/periods')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          name: 'Period 1',
          start_time: '08:00',
          end_time: '08:50',
          type: 'class',
        });
      expect(res.status).toBe(201);
      expect(res.body.name).toBe('Period 1');
      expect(res.body.start_time).toBe('08:00');
      expect(res.body.end_time).toBe('08:50');
      expect(res.body.is_edlink_managed).toBe(false);
      expect(res.body.is_manual_override).toBe(true);
    });
  });

  // ---------- GET /api/admin/periods/:id ----------

  describe('GET /api/admin/periods/:id', () => {
    it('should return 404 when period not found', async () => {
      const fakeId = '507f1f77bcf86cd799439011';
      const res = await request
        .get(`/api/admin/periods/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(404);
    });

    it('should return 200 with the period', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id], name: 'Period 1', start_time: '08:00', end_time: '08:50' });

      const res = await request
        .get(`/api/admin/periods/${period._id}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Period 1');
      expect(res.body._id).toBe(period._id.toString());
    });
  });

  // ---------- PATCH /api/admin/periods/:id ----------

  describe('PATCH /api/admin/periods/:id', () => {
    it('should return 404 when period not found', async () => {
      const fakeId = '507f1f77bcf86cd799439011';
      const res = await request
        .patch(`/api/admin/periods/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated' });
      expect(res.status).toBe(404);
    });

    it('should return 403 when period is EdLink-managed without manual override', async () => {
      const period = await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        is_edlink_managed: true,
        is_manual_override: false,
      });

      const res = await request
        .patch(`/api/admin/periods/${period._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated' });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/edlink/i);
    });

    it('should update a period and return 200', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id], name: 'Period 1', start_time: '08:00', end_time: '08:50' });

      const res = await request
        .patch(`/api/admin/periods/${period._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated Period', start_time: '09:00' });
      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Updated Period');
      expect(res.body.start_time).toBe('09:00');
    });
  });

  // ---------- DELETE /api/admin/periods/:id ----------

  describe('DELETE /api/admin/periods/:id', () => {
    it('should return 404 when period not found', async () => {
      const fakeId = '507f1f77bcf86cd799439011';
      const res = await request
        .delete(`/api/admin/periods/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(404);
    });

    it('should return 403 when period is EdLink-managed without manual override', async () => {
      const period = await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        is_edlink_managed: true,
        is_manual_override: false,
      });

      const res = await request
        .delete(`/api/admin/periods/${period._id}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/edlink/i);
    });

    it('should return 409 when period is used by a ClassInstance', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      await createClassInstance({ school_id: school._id, period_ids: [period._id] });

      const res = await request
        .delete(`/api/admin/periods/${period._id}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/class instance/i);
    });

    it('should delete the period and return 204', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });

      const res = await request
        .delete(`/api/admin/periods/${period._id}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(204);

      // Verify it's gone
      const getRes = await request
        .get(`/api/admin/periods/${period._id}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(getRes.status).toBe(404);
    });
  });

  // ---------- PUT /api/admin/periods/:id/policy ----------

  describe('PUT /api/admin/periods/:id/policy', () => {
    it('should return 400 when policy_id is missing', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });

      const res = await request
        .put(`/api/admin/periods/${period._id}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({});
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/policy.*id.*required/i);
    });

    it('should return 404 when period or policy not found', async () => {
      const fakeId = '507f1f77bcf86cd799439011';
      const anotherFakeId = '507f1f77bcf86cd799439022';

      // Non-existent period
      const res1 = await request
        .put(`/api/admin/periods/${fakeId}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: anotherFakeId });
      expect(res1.status).toBe(404);

      // Existing period but non-existent policy
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      const res2 = await request
        .put(`/api/admin/periods/${period._id}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: fakeId });
      expect(res2.status).toBe(404);
    });

    it('should assign a policy to a period and return 200', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      const policy = await createPolicy({ school_id: school._id });

      const res = await request
        .put(`/api/admin/periods/${period._id}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: policy._id.toString() });
      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/assigned/i);
      expect(res.body.period.policy_id).toBeDefined();
      expect(res.body.period.policy_id._id).toBe(policy._id.toString());
    });
  });

  // ---------- DELETE /api/admin/periods/:id/policy ----------

  describe('DELETE /api/admin/periods/:id/policy', () => {
    it('should remove the policy assignment and return 200', async () => {
      const policy = await createPolicy({ school_id: school._id });
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id], policy_id: policy._id });

      const res = await request
        .delete(`/api/admin/periods/${period._id}/policy`)
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/removed/i);
      expect(res.body.period.policy_id).toBeNull();
    });
  });
});

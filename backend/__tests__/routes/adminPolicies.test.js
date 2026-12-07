const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createPolicy } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Admin Policy Routes - /api/admin/policies', () => {
  let school, admin;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithAdmin();
    school = bundle.school;
    admin = bundle.admin;
  });

  function url(schoolId) {
    return `/api/admin/policies/schools/${schoolId || school.school_id}/policies`;
  }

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
      const res = await request.get(url());
      expect(res.status).toBe(401);
    });

    it('should return 403 for a teacher token', async () => {
      const t = teacherToken({ schoolId: school.school_id });
      const res = await request.get(url()).set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });

    it('should return 403 for admin of a different school', async () => {
      const otherBundle = await createTestSchoolWithAdmin();
      const otherToken = adminToken({
        userId: otherBundle.admin.user_id,
        schoolId: otherBundle.school.school_id,
      });
      const res = await request.get(url()).set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(403);
    });
  });

  // ---------- GET ----------

  describe('GET /schools/:schoolId/policies', () => {
    it('should return an empty array when no policies exist', async () => {
      const res = await request.get(url()).set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should return policies for the school', async () => {
      await createPolicy({ school_id: school._id, name: 'Policy A' });
      await createPolicy({ school_id: school._id, name: 'Policy B' });

      const res = await request.get(url()).set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0].name).toBe('Policy A');
      expect(res.body[1].name).toBe('Policy B');
    });

    it('should not leak policies from another school', async () => {
      const otherBundle = await createTestSchoolWithAdmin();
      await createPolicy({ school_id: otherBundle.school._id, name: 'Other School Policy' });
      await createPolicy({ school_id: school._id, name: 'My Policy' });

      const res = await request.get(url()).set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('My Policy');
    });
  });

  // ---------- POST ----------

  describe('POST /schools/:schoolId/policies', () => {
    const validBody = {
      name: 'No Social Media',
      mode: 'block_specific',
      rules: {
        block: { categoryKeys: ['Social'], appKeys: [] },
        allow: { categoryKeys: [], appKeys: [] },
      },
    };

    it('should create a policy with valid data', async () => {
      const res = await request
        .post(url())
        .set('Authorization', `Bearer ${token()}`)
        .send(validBody);

      expect(res.status).toBe(201);
      expect(res.body.name).toBe('No Social Media');
      expect(res.body.mode).toBe('block_specific');
      expect(res.body.policy_id).toBeDefined();
      expect(res.body.school_id).toBe(school._id.toString());
    });

    it('should return 400 when name is missing', async () => {
      const res = await request
        .post(url())
        .set('Authorization', `Bearer ${token()}`)
        .send({ mode: 'block_specific', rules: validBody.rules });

      expect(res.status).toBe(400);
    });

    it('should return 400 when mode is invalid', async () => {
      const res = await request
        .post(url())
        .set('Authorization', `Bearer ${token()}`)
        .send({ ...validBody, mode: 'invalid_mode' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Mode must be/i);
    });
  });

  // ---------- PUT ----------

  describe('PUT /schools/:schoolId/policies/:policyId', () => {
    it('should update a policy', async () => {
      const policy = await createPolicy({ school_id: school._id, name: 'Original' });

      const res = await request
        .put(`${url()}/${policy.policy_id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated Name' });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Updated Name');
    });

    it('should return 404 for a nonexistent policy', async () => {
      const res = await request
        .put(`${url()}/nonexistent-uuid`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated' });

      expect(res.status).toBe(404);
    });
  });

  // ---------- GET single ----------

  describe('GET /schools/:schoolId/policies/:policyId', () => {
    it('should return a single policy by uuid', async () => {
      const policy = await createPolicy({ school_id: school._id, name: 'Single Policy' });

      const res = await request
        .get(`${url()}/${policy.policy_id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Single Policy');
      expect(res.body.policy_id).toBe(policy.policy_id);
    });

    it('should return 404 for a nonexistent policy', async () => {
      const res = await request
        .get(`${url()}/nonexistent-uuid`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });
  });

  // ---------- POST (additional) ----------

  describe('POST /schools/:schoolId/policies (additional)', () => {
    it('should return 400 when mode is missing', async () => {
      const res = await request
        .post(url())
        .set('Authorization', `Bearer ${token()}`)
        .send({
          name: 'No Mode Policy',
          rules: { block: { categoryKeys: [], appKeys: [] }, allow: { categoryKeys: [], appKeys: [] } },
        });

      expect(res.status).toBe(400);
    });
  });

  // ---------- PUT (additional) ----------

  describe('PUT /schools/:schoolId/policies/:policyId (additional)', () => {
    it('should update rules and active status', async () => {
      const policy = await createPolicy({ school_id: school._id });

      const res = await request
        .put(`${url()}/${policy.policy_id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({
          rules: {
            block: { categoryKeys: ['Games'], appKeys: ['TikTok'] },
            allow: { categoryKeys: [], appKeys: [] },
          },
          active: false,
        });

      expect(res.status).toBe(200);
      expect(res.body.rules.block.categoryKeys).toContain('Games');
      expect(res.body.rules.block.appKeys).toContain('TikTok');
      expect(res.body.active).toBe(false);
    });

    it('should return 400 for invalid mode value', async () => {
      const policy = await createPolicy({ school_id: school._id });

      const res = await request
        .put(`${url()}/${policy.policy_id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ mode: 'invalid_mode' });

      expect(res.status).toBe(400);
    });
  });

  // ---------- DELETE ----------

  describe('DELETE /schools/:schoolId/policies/:policyId', () => {
    it('should delete a policy', async () => {
      const policy = await createPolicy({ school_id: school._id });

      const res = await request
        .delete(`${url()}/${policy.policy_id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(204);

      // Verify it's gone
      const getRes = await request
        .get(`${url()}/${policy.policy_id}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(getRes.status).toBe(404);
    });

    it('should return 404 for a nonexistent policy', async () => {
      const res = await request
        .delete(`${url()}/nonexistent-uuid`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });
  });
});

const { getApp } = require('../helpers/app');
const { superAdminToken, adminToken } = require('../helpers/auth');
const { createDistrict, createSchool, createUser } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const mongoose = require('mongoose');
const emailService = require('../../services/emailService');
const { seedRecommendedPolicies } = require('../../services/policyTemplates');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Super Admin Routes - /api/super-admin', () => {
  let superAdmin;

  beforeEach(async () => {
    superAdmin = await createUser({ user_type: 'super_admin' });
  });

  function token(overrides = {}) {
    return superAdminToken({
      userId: superAdmin.user_id,
      mongoId: superAdmin._id.toString(),
      email: superAdmin.email_address,
      ...overrides,
    });
  }

  // ========== Auth & RBAC ==========

  describe('Authentication & Authorization', () => {
    it('should return 401 without a token', async () => {
      const res = await request.get('/api/super-admin/stats');
      expect(res.status).toBe(401);
    });

    it('should return 403 for an admin token (not super_admin)', async () => {
      const admin = await createUser({ user_type: 'admin' });
      const t = adminToken({
        userId: admin.user_id,
        mongoId: admin._id.toString(),
        email: admin.email_address,
      });
      const res = await request
        .get('/api/super-admin/stats')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  // ========== GET /stats ==========

  describe('GET /api/super-admin/stats', () => {
    it('should return 200 with platform counts', async () => {
      const district = await createDistrict();
      await createSchool({ district_id: district._id });
      await createUser({ user_type: 'admin', account_status: 'active' });
      await createUser({ user_type: 'student', account_status: 'active' });

      const res = await request
        .get('/api/super-admin/stats')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('districts');
      expect(res.body).toHaveProperty('schools');
      expect(res.body).toHaveProperty('activeAdmins');
      expect(res.body).toHaveProperty('activeStudents');
      expect(res.body.districts).toBe(1);
      expect(res.body.schools).toBe(1);
      expect(res.body.activeAdmins).toBe(1);
      expect(res.body.activeStudents).toBe(1);
    });
  });

  // ========== Districts CRUD ==========

  describe('Districts CRUD', () => {
    describe('POST /api/super-admin/districts', () => {
      it('should return 400 when district_name is missing', async () => {
        const res = await request
          .post('/api/super-admin/districts')
          .set('Authorization', `Bearer ${token()}`)
          .send({});

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/district name/i);
      });

      it('should return 201 and create a district', async () => {
        const res = await request
          .post('/api/super-admin/districts')
          .set('Authorization', `Bearer ${token()}`)
          .send({ district_name: 'New District' });

        expect(res.status).toBe(201);
        expect(res.body.district_name).toBe('New District');
        expect(res.body._id).toBeDefined();
      });
    });

    describe('GET /api/super-admin/districts', () => {
      it('should return 200 with all districts', async () => {
        await createDistrict({ district_name: 'Alpha District' });
        await createDistrict({ district_name: 'Beta District' });

        const res = await request
          .get('/api/super-admin/districts')
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);
        expect(res.body.length).toBe(2);
      });
    });

    describe('PUT /api/super-admin/districts/:id', () => {
      it('should return 400 when district_name is missing', async () => {
        const district = await createDistrict();
        const res = await request
          .put(`/api/super-admin/districts/${district._id}`)
          .set('Authorization', `Bearer ${token()}`)
          .send({});

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/district name/i);
      });

      it('should return 404 when district not found', async () => {
        const fakeId = new mongoose.Types.ObjectId();
        const res = await request
          .put(`/api/super-admin/districts/${fakeId}`)
          .set('Authorization', `Bearer ${token()}`)
          .send({ district_name: 'Updated' });

        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/not found/i);
      });

      it('should return 200 and update the district', async () => {
        const district = await createDistrict({ district_name: 'Old Name' });
        const res = await request
          .put(`/api/super-admin/districts/${district._id}`)
          .set('Authorization', `Bearer ${token()}`)
          .send({ district_name: 'New Name' });

        expect(res.status).toBe(200);
        expect(res.body.district_name).toBe('New Name');
      });
    });

    describe('DELETE /api/super-admin/districts/:id', () => {
      it('should return 409 when district has schools linked', async () => {
        const district = await createDistrict();
        await createSchool({ district_id: district._id });

        const res = await request
          .delete(`/api/super-admin/districts/${district._id}`)
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(409);
        expect(res.body.message).toMatch(/cannot delete district/i);
      });

      it('should return 404 when district not found', async () => {
        const fakeId = new mongoose.Types.ObjectId();
        const res = await request
          .delete(`/api/super-admin/districts/${fakeId}`)
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/not found/i);
      });

      it('should return 204 and delete the district', async () => {
        const district = await createDistrict();

        const res = await request
          .delete(`/api/super-admin/districts/${district._id}`)
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(204);
      });
    });
  });

  // ========== Schools CRUD ==========

  describe('Schools CRUD', () => {
    describe('POST /api/super-admin/schools', () => {
      it('should return 400 when required fields are missing', async () => {
        const res = await request
          .post('/api/super-admin/schools')
          .set('Authorization', `Bearer ${token()}`)
          .send({ school_name: 'Incomplete School' });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/missing required fields/i);
      });

      it('should return 201, create a school, and call seedRecommendedPolicies', async () => {
        const district = await createDistrict();

        const res = await request
          .post('/api/super-admin/schools')
          .set('Authorization', `Bearer ${token()}`)
          .send({
            district_id: district._id.toString(),
            school_name: 'New School',
            timezone: 'America/New_York',
            school_hours_start: '08:00',
            school_hours_end: '15:00',
          });

        expect(res.status).toBe(201);
        expect(res.body.school_name).toBe('New School');
        expect(res.body._id).toBeDefined();
        expect(seedRecommendedPolicies).toHaveBeenCalled();
      });
    });

    describe('GET /api/super-admin/schools', () => {
      it('should return 200 with all schools', async () => {
        const district = await createDistrict();
        await createSchool({ district_id: district._id, school_name: 'School A' });
        await createSchool({ district_id: district._id, school_name: 'School B' });

        const res = await request
          .get('/api/super-admin/schools')
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);
        expect(res.body.length).toBe(2);
      });
    });

    describe('PUT /api/super-admin/schools/:id', () => {
      it('should return 404 when school not found', async () => {
        const fakeId = new mongoose.Types.ObjectId();
        const res = await request
          .put(`/api/super-admin/schools/${fakeId}`)
          .set('Authorization', `Bearer ${token()}`)
          .send({ school_name: 'Updated School' });

        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/not found/i);
      });

      it('should return 200 and update the school', async () => {
        const district = await createDistrict();
        const school = await createSchool({ district_id: district._id, school_name: 'Old School' });

        const res = await request
          .put(`/api/super-admin/schools/${school._id}`)
          .set('Authorization', `Bearer ${token()}`)
          .send({ school_name: 'Updated School' });

        expect(res.status).toBe(200);
        expect(res.body.school_name).toBe('Updated School');
      });
    });

    describe('DELETE /api/super-admin/schools/:id', () => {
      it('should return 409 when school has users linked', async () => {
        const district = await createDistrict();
        const school = await createSchool({ district_id: district._id });
        await createUser({ user_type: 'admin', school_id: school._id });

        const res = await request
          .delete(`/api/super-admin/schools/${school._id}`)
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(409);
        expect(res.body.message).toMatch(/cannot delete school/i);
      });

      it('should return 204 and delete the school', async () => {
        const district = await createDistrict();
        const school = await createSchool({ district_id: district._id });

        const res = await request
          .delete(`/api/super-admin/schools/${school._id}`)
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(204);
      });
    });
  });

  // ========== Admins CRUD ==========

  describe('Admins CRUD', () => {
    describe('POST /api/super-admin/admins', () => {
      it('should return 400 when required fields are missing', async () => {
        const res = await request
          .post('/api/super-admin/admins')
          .set('Authorization', `Bearer ${token()}`)
          .send({ firstName: 'John' });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/missing required fields/i);
      });

      it('should return 409 when email already exists', async () => {
        const existingAdmin = await createUser({ user_type: 'admin' });

        const res = await request
          .post('/api/super-admin/admins')
          .set('Authorization', `Bearer ${token()}`)
          .send({
            firstName: 'Duplicate',
            lastName: 'Admin',
            email: existingAdmin.email_address,
          });

        expect(res.status).toBe(409);
        expect(res.body.message).toMatch(/already exists/i);
      });

      it('should return 201, create admin, and send invite email', async () => {
        const res = await request
          .post('/api/super-admin/admins')
          .set('Authorization', `Bearer ${token()}`)
          .send({
            firstName: 'New',
            lastName: 'Admin',
            email: 'newadmin@pawseapp.com',
          });

        expect(res.status).toBe(201);
        expect(res.body.first_name).toBe('New');
        expect(res.body.last_name).toBe('Admin');
        expect(res.body.email_address).toBe('newadmin@pawseapp.com');
        expect(res.body.user_type).toBe('admin');
        expect(res.body.account_status).toBe('pending_verification');
        expect(emailService.sendPasswordSetupEmail).toHaveBeenCalledWith(
          'newadmin@pawseapp.com',
          expect.any(String)
        );
      });
    });

    describe('GET /api/super-admin/admins', () => {
      it('should return 200 with all admin users', async () => {
        await createUser({ user_type: 'admin', last_name: 'Adams' });
        await createUser({ user_type: 'admin', last_name: 'Baker' });
        // Should not include students or teachers
        await createUser({ user_type: 'student' });
        await createUser({ user_type: 'teacher' });

        const res = await request
          .get('/api/super-admin/admins')
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);
        expect(res.body.length).toBe(2);
      });
    });

    describe('DELETE /api/super-admin/admins/:id', () => {
      it('should return 404 when admin not found', async () => {
        const fakeId = new mongoose.Types.ObjectId();
        const res = await request
          .delete(`/api/super-admin/admins/${fakeId}`)
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/not found/i);
      });

      it('should return 204 and delete the admin', async () => {
        const admin = await createUser({ user_type: 'admin' });

        const res = await request
          .delete(`/api/super-admin/admins/${admin._id}`)
          .set('Authorization', `Bearer ${token()}`);

        expect(res.status).toBe(204);
      });
    });
  });
});

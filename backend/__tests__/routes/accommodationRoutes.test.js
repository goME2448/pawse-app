const { getApp } = require('../helpers/app');
const { teacherToken, adminToken, studentToken } = require('../helpers/auth');
const { createFullClassSetup, createStudentAccommodation, createUser, createSchool, createDistrict } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const StudentAccommodation = require('../../models/StudentAccommodation');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Accommodation Routes - /api/accommodations', () => {
  let setup;

  beforeEach(async () => {
    setup = await createFullClassSetup();
  });

  function tToken(overrides = {}) {
    return teacherToken({
      userId: setup.teacher.user_id,
      mongoId: setup.teacher._id.toString(),
      schoolMongoId: setup.school._id.toString(),
      schoolId: setup.school.school_id,
      ...overrides,
    });
  }

  function aToken(overrides = {}) {
    return adminToken({
      userId: setup.admin.user_id,
      mongoId: setup.admin._id.toString(),
      schoolMongoId: setup.school._id.toString(),
      schoolId: setup.school.school_id,
      ...overrides,
    });
  }

  function sToken(overrides = {}) {
    return studentToken({
      userId: setup.student.user_id,
      mongoId: setup.student._id.toString(),
      schoolMongoId: setup.school._id.toString(),
      schoolId: setup.school.school_id,
      ...overrides,
    });
  }

  // ==================== POST /api/accommodations/request (Teacher) ====================

  describe('POST /api/accommodations/request', () => {
    it('should return 401 without a token', async () => {
      const res = await request
        .post('/api/accommodations/request')
        .send({
          student_id: setup.student._id.toString(),
          accommodation_type: 'iep_504',
          allowed_rules: { category_keys: ['Education'], app_keys: [] },
          request_reason: 'IEP requirement for assistive technology',
        });

      expect(res.status).toBe(401);
    });

    it('should return 400 when missing required fields', async () => {
      const res = await request
        .post('/api/accommodations/request')
        .set('Authorization', `Bearer ${tToken()}`)
        .send({
          student_id: setup.student._id.toString(),
          // missing accommodation_type, allowed_rules, request_reason
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Missing required fields/i);
    });

    it('should return 400 when allowed_rules has no items', async () => {
      const res = await request
        .post('/api/accommodations/request')
        .set('Authorization', `Bearer ${tToken()}`)
        .send({
          student_id: setup.student._id.toString(),
          accommodation_type: 'iep_504',
          allowed_rules: { category_keys: [], app_keys: [] },
          request_reason: 'IEP requirement for assistive technology',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/at least one category or app/i);
    });

    it('should return 403 when student is not in teacher\'s class', async () => {
      // Create a student in a different school
      const otherDistrict = await createDistrict();
      const otherSchool = await createSchool({ district_id: otherDistrict._id });
      const otherStudent = await createUser({
        user_type: 'student',
        school_id: otherSchool._id,
        account_status: 'active',
      });

      const res = await request
        .post('/api/accommodations/request')
        .set('Authorization', `Bearer ${tToken()}`)
        .send({
          student_id: otherStudent._id.toString(),
          accommodation_type: 'iep_504',
          allowed_rules: { category_keys: ['Education'], app_keys: [] },
          request_reason: 'IEP requirement for assistive technology',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/not found in your classes/i);
    });

    it('should return 201 and create an accommodation request (happy path)', async () => {
      const res = await request
        .post('/api/accommodations/request')
        .set('Authorization', `Bearer ${tToken()}`)
        .send({
          student_id: setup.student._id.toString(),
          accommodation_type: 'iep_504',
          allowed_rules: { category_keys: ['Education'], app_keys: [] },
          request_reason: 'IEP requirement for assistive technology',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeDefined();
      expect(res.body.data.status).toBe('pending');
      expect(res.body.data.accommodation_type).toBe('iep_504');
      expect(res.body.data.student_id).toBe(setup.student._id.toString());
      expect(res.body.data.requested_by).toBe(setup.teacher._id.toString());
      expect(res.body.message).toMatch(/submitted/i);

      // Verify persisted in DB
      const doc = await StudentAccommodation.findById(res.body.data._id);
      expect(doc).toBeTruthy();
      expect(doc.status).toBe('pending');
      expect(doc.allowed_rules.categoryKeys).toContain('Education');
    });
  });

  // ==================== GET /api/accommodations/pending (Admin) ====================

  describe('GET /api/accommodations/pending', () => {
    it('should return pending accommodations for the school', async () => {
      // Create a pending accommodation
      await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'pending',
      });

      const res = await request
        .get('/api/accommodations/pending')
        .set('Authorization', `Bearer ${aToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].status).toBe('pending');
    });
  });

  // ==================== PUT /api/accommodations/:id/approve (Admin) ====================

  describe('PUT /api/accommodations/:id/approve', () => {
    it('should return 200 and approve a pending accommodation', async () => {
      const accommodation = await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'pending',
      });

      const futureDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

      const res = await request
        .put(`/api/accommodations/${accommodation._id}/approve`)
        .set('Authorization', `Bearer ${aToken()}`)
        .send({
          expiry_date: futureDate,
          review_notes: 'Documentation verified on file',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('approved');
      expect(res.body.message).toMatch(/approved/i);

      // Verify DB state
      const updated = await StudentAccommodation.findById(accommodation._id);
      expect(updated.status).toBe('approved');
      expect(updated.reviewed_by.toString()).toBe(setup.admin._id.toString());
      expect(updated.effective_date).toBeDefined();
      expect(updated.expiry_date).toBeDefined();
    });

    it('should return 400 when expiry_date is missing', async () => {
      const accommodation = await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'pending',
      });

      const res = await request
        .put(`/api/accommodations/${accommodation._id}/approve`)
        .set('Authorization', `Bearer ${aToken()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/expiry_date/i);
    });
  });

  // ==================== PUT /api/accommodations/:id/deny (Admin) ====================

  describe('PUT /api/accommodations/:id/deny', () => {
    it('should return 400 when denial_reason is missing', async () => {
      const accommodation = await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'pending',
      });

      const res = await request
        .put(`/api/accommodations/${accommodation._id}/deny`)
        .set('Authorization', `Bearer ${aToken()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Denial reason is required/i);
    });

    it('should return 200 and deny a pending accommodation with reason', async () => {
      const accommodation = await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'pending',
      });

      const res = await request
        .put(`/api/accommodations/${accommodation._id}/deny`)
        .set('Authorization', `Bearer ${aToken()}`)
        .send({
          denial_reason: 'Insufficient documentation provided',
          review_notes: 'Please resubmit with updated IEP',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('denied');
      expect(res.body.message).toMatch(/denied/i);

      // Verify DB state
      const updated = await StudentAccommodation.findById(accommodation._id);
      expect(updated.status).toBe('denied');
      expect(updated.denial_reason).toBe('Insufficient documentation provided');
      expect(updated.reviewed_by.toString()).toBe(setup.admin._id.toString());
    });
  });

  // ==================== PUT /api/accommodations/:id/revoke (Admin) ====================

  describe('PUT /api/accommodations/:id/revoke', () => {
    it('should return 200 and revoke an approved accommodation', async () => {
      // Create and manually approve an accommodation
      const accommodation = await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'approved',
        effective_date: new Date(),
        expiry_date: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      });

      const res = await request
        .put(`/api/accommodations/${accommodation._id}/revoke`)
        .set('Authorization', `Bearer ${aToken()}`)
        .send({ reason: 'Student no longer requires accommodation' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('revoked');
      expect(res.body.message).toMatch(/revoked/i);

      // Verify DB state
      const updated = await StudentAccommodation.findById(accommodation._id);
      expect(updated.status).toBe('revoked');
    });
  });

  // ==================== GET /api/accommodations/student/:studentId ====================

  describe('GET /api/accommodations/student/:studentId', () => {
    it('should allow admin to see student accommodations', async () => {
      await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'pending',
      });

      const res = await request
        .get(`/api/accommodations/student/${setup.student._id}`)
        .set('Authorization', `Bearer ${aToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].student_id).toBe(setup.student._id.toString());
    });

    it('should allow teacher to see their enrolled student\'s accommodations', async () => {
      await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'approved',
        effective_date: new Date(),
        expiry_date: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      });

      const res = await request
        .get(`/api/accommodations/student/${setup.student._id}`)
        .set('Authorization', `Bearer ${tToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('should return 403 when student token tries to access accommodations', async () => {
      const res = await request
        .get(`/api/accommodations/student/${setup.student._id}`)
        .set('Authorization', `Bearer ${sToken()}`);

      expect(res.status).toBe(403);
    });
  });

  // ==================== Duplicate Check ====================

  describe('Duplicate accommodation check', () => {
    it('should return 409 when a duplicate pending accommodation exists for the same student', async () => {
      // Create the first pending accommodation via the API
      await request
        .post('/api/accommodations/request')
        .set('Authorization', `Bearer ${tToken()}`)
        .send({
          student_id: setup.student._id.toString(),
          accommodation_type: 'iep_504',
          allowed_rules: { category_keys: ['Education'], app_keys: [] },
          request_reason: 'IEP requirement for assistive technology',
        });

      // Attempt to create a second pending accommodation for the same student
      const res = await request
        .post('/api/accommodations/request')
        .set('Authorization', `Bearer ${tToken()}`)
        .send({
          student_id: setup.student._id.toString(),
          accommodation_type: 'medical',
          allowed_rules: { category_keys: ['Health'], app_keys: [] },
          request_reason: 'Medical necessity for health monitoring app',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/pending accommodation request already exists/i);
    });
  });

  // ==================== RBAC ====================

  describe('RBAC enforcement', () => {
    it('should return 403 when teacher tries to approve an accommodation', async () => {
      const accommodation = await createStudentAccommodation({
        school_id: setup.school._id,
        student_id: setup.student._id,
        requested_by: setup.teacher._id,
        status: 'pending',
      });

      const futureDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

      const res = await request
        .put(`/api/accommodations/${accommodation._id}/approve`)
        .set('Authorization', `Bearer ${tToken()}`)
        .send({
          expiry_date: futureDate,
          review_notes: 'Teacher trying to approve',
        });

      expect(res.status).toBe(403);
    });
  });

  // ==================== Invalid ObjectId format ====================

  describe('Invalid ObjectId format', () => {
    it('should return 400 for GET /student/:studentId with invalid ObjectId', async () => {
      const res = await request
        .get('/api/accommodations/student/not-a-valid-id')
        .set('Authorization', `Bearer ${aToken()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for PUT /:id/approve with invalid ObjectId', async () => {
      const futureDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      const res = await request
        .put('/api/accommodations/not-a-valid-id/approve')
        .set('Authorization', `Bearer ${aToken()}`)
        .send({ expiry_date: futureDate });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for PUT /:id/deny with invalid ObjectId', async () => {
      const res = await request
        .put('/api/accommodations/not-a-valid-id/deny')
        .set('Authorization', `Bearer ${aToken()}`)
        .send({ denial_reason: 'test' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for PUT /:id/revoke with invalid ObjectId', async () => {
      const res = await request
        .put('/api/accommodations/not-a-valid-id/revoke')
        .set('Authorization', `Bearer ${aToken()}`)
        .send({ reason: 'test' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });
  });
});

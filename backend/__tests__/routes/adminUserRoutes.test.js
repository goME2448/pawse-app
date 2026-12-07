const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser, createEnrollment, createClassInstance } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const { expectNoPII } = require('../helpers/assertions');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Admin User Routes - /api/admin/users', () => {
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
      const res = await request.get('/api/admin/users');
      expect(res.status).toBe(401);
    });

    it('should return 403 for a teacher token', async () => {
      const t = teacherToken({
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });
      const res = await request
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  // ---------- GET /api/admin/users ----------

  describe('GET /api/admin/users', () => {
    it('should return empty data when no users besides admin', async () => {
      // The admin created by createTestSchoolWithAdmin has school_id set
      // but GET query uses $or with school_id, primary_school_id, school_ids.
      // The admin itself will be returned since it has school_id matching.
      const res = await request
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toBeDefined();
      expect(res.body.pagination).toBeDefined();
      // Only the admin user should be present
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].user_type).toBe('admin');
    });

    it('should return users with pagination metadata', async () => {
      await createUser({ user_type: 'teacher', school_id: school._id, first_name: 'Alice', last_name: 'Adams' });
      await createUser({ user_type: 'teacher', school_id: school._id, first_name: 'Bob', last_name: 'Baker' });

      const res = await request
        .get('/api/admin/users?page=1&limit=10')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.pagination).toMatchObject({
        page: 1,
        limit: 10,
        total: 3, // admin + 2 teachers
        totalPages: 1,
      });
      expect(res.body.data).toHaveLength(3);
    });

    it('should filter by userType query param', async () => {
      await createUser({ user_type: 'teacher', school_id: school._id });
      await createUser({
        user_type: 'student',
        school_id: school._id,
        student_details: { grade_level: '09', onboarding_code: 'AAAAAA' },
      });

      const res = await request
        .get('/api/admin/users?userType=teacher')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].user_type).toBe('teacher');
    });

    it('should never expose sensitive fields in user list', async () => {
      await createUser({ user_type: 'teacher', school_id: school._id });
      const res = await request
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expectNoPII(res.body.data);
    });

    it('should not leak users from another school (multi-tenancy)', async () => {
      const otherBundle = await createTestSchoolWithAdmin();
      await createUser({ user_type: 'teacher', school_id: otherBundle.school._id, first_name: 'Other' });
      await createUser({ user_type: 'teacher', school_id: school._id, first_name: 'Mine' });

      const res = await request
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      // Only admin + our teacher
      expect(res.body.data).toHaveLength(2);
      const names = res.body.data.map((u) => u.first_name);
      expect(names).toContain('Mine');
      expect(names).not.toContain('Other');
    });
  });

  // ---------- POST /api/admin/users (create teacher/admin) ----------

  describe('POST /api/admin/users', () => {
    const validBody = {
      firstName: 'New',
      lastName: 'Teacher',
      email: 'newteacher@pawseapp.com',
      userType: 'teacher',
      account_status: 'pending_verification',
    };

    it('should return 400 when missing required fields', async () => {
      const res = await request
        .post('/api/admin/users')
        .set('Authorization', `Bearer ${token()}`)
        .send({ firstName: 'Only' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/missing required fields/i);
    });

    it('should return 400 when userType is not admin or teacher', async () => {
      const res = await request
        .post('/api/admin/users')
        .set('Authorization', `Bearer ${token()}`)
        .send({ ...validBody, userType: 'student' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/must be "admin" or "teacher"/i);
    });

    it('should return 409 when email already exists', async () => {
      const existing = await createUser({ user_type: 'teacher', school_id: school._id });

      const res = await request
        .post('/api/admin/users')
        .set('Authorization', `Bearer ${token()}`)
        .send({ ...validBody, email: existing.email_address });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already exists/i);
    });

    it('should return 201 and create a teacher', async () => {
      const res = await request
        .post('/api/admin/users')
        .set('Authorization', `Bearer ${token()}`)
        .send(validBody);

      expect(res.status).toBe(201);
      expect(res.body.first_name).toBe('New');
      expect(res.body.last_name).toBe('Teacher');
      expect(res.body.email_address).toBe('newteacher@pawseapp.com');
      expect(res.body.user_type).toBe('teacher');
      expect(res.body.account_status).toBe('pending_verification');
      expectNoPII(res.body);
      // Verify emailService.sendPasswordSetupEmail was called
      const emailService = require('../../services/emailService');
      expect(emailService.sendPasswordSetupEmail).toHaveBeenCalled();
    });
  });

  // ---------- POST /api/admin/users/student ----------

  describe('POST /api/admin/users/student', () => {
    const validStudentBody = {
      firstName: 'Jane',
      lastName: 'Doe',
      studentIdSchool: 'STU-001',
      gradeLevel: '10',
    };

    it('should return 400 when missing required fields', async () => {
      const res = await request
        .post('/api/admin/users/student')
        .set('Authorization', `Bearer ${token()}`)
        .send({ firstName: 'Only' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/missing required student fields/i);
    });

    it('should return 409 when studentIdSchool already exists in same school', async () => {
      await createUser({
        user_type: 'student',
        school_id: school._id,
        student_details: {
          student_id_school: 'STU-001',
          grade_level: '09',
          onboarding_code: 'XYZXYZ',
        },
      });

      const res = await request
        .post('/api/admin/users/student')
        .set('Authorization', `Bearer ${token()}`)
        .send(validStudentBody);

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already exists/i);
    });

    it('should return 201 and create a student with onboarding code', async () => {
      const res = await request
        .post('/api/admin/users/student')
        .set('Authorization', `Bearer ${token()}`)
        .send(validStudentBody);

      expect(res.status).toBe(201);
      expect(res.body.first_name).toBe('Jane');
      expect(res.body.last_name).toBe('Doe');
      expect(res.body.user_type).toBe('student');
      expect(res.body.student_details).toBeDefined();
      expect(res.body.student_details.student_id_school).toBe('STU-001');
      expect(res.body.student_details.onboarding_code).toBeDefined();
      expectNoPII(res.body);
    });
  });

  // ---------- PUT /api/admin/users/:id ----------

  describe('PUT /api/admin/users/:id', () => {
    const updateBody = {
      firstName: 'Updated',
      lastName: 'Name',
      email: 'updated@pawseapp.com',
      userType: 'teacher',
      account_status: 'active',
    };

    it('should return 400 when missing required fields', async () => {
      const teacher = await createUser({ user_type: 'teacher', school_id: school._id });

      const res = await request
        .put(`/api/admin/users/${teacher._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ firstName: 'Only' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/missing required fields/i);
    });

    it('should return 404 when user not found (wrong school)', async () => {
      const otherBundle = await createTestSchoolWithAdmin();
      const otherTeacher = await createUser({
        user_type: 'teacher',
        school_id: otherBundle.school._id,
      });

      const res = await request
        .put(`/api/admin/users/${otherTeacher._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send(updateBody);

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/not found/i);
    });

    it('should return 200 and update user', async () => {
      const teacher = await createUser({ user_type: 'teacher', school_id: school._id });

      const res = await request
        .put(`/api/admin/users/${teacher._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send(updateBody);

      expect(res.status).toBe(200);
      expect(res.body.first_name).toBe('Updated');
      expect(res.body.last_name).toBe('Name');
      expect(res.body.email_address).toBe('updated@pawseapp.com');
      expect(res.body.user_type).toBe('teacher');
      expect(res.body.account_status).toBe('active');
      expectNoPII(res.body);
    });
  });

  // ---------- DELETE /api/admin/users/:id ----------

  describe('DELETE /api/admin/users/:id', () => {
    it('should return 404 when user not found', async () => {
      const mongoose = require('mongoose');
      const fakeId = new mongoose.Types.ObjectId();

      const res = await request
        .delete(`/api/admin/users/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 204 and delete user and enrollments', async () => {
      const teacher = await createUser({ user_type: 'teacher', school_id: school._id });
      const classInstance = await createClassInstance({ school_id: school._id });
      await createEnrollment({
        person_id: teacher._id,
        class_instance_id: classInstance._id,
        role: 'teacher',
      });

      const res = await request
        .delete(`/api/admin/users/${teacher._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(204);

      // Verify user is gone
      const User = require('../../models/User');
      const deleted = await User.findById(teacher._id);
      expect(deleted).toBeNull();

      // Verify enrollments are gone
      const Enrollment = require('../../models/Enrollment');
      const enrollments = await Enrollment.find({ person_id: teacher._id });
      expect(enrollments).toHaveLength(0);
    });
  });

  // ---------- POST /api/admin/users/student/:id/regenerate-code ----------

  describe('POST /api/admin/users/student/:id/regenerate-code', () => {
    it('should return 404 when student not found', async () => {
      const mongoose = require('mongoose');
      const fakeId = new mongoose.Types.ObjectId();

      const res = await request
        .post(`/api/admin/users/student/${fakeId}/regenerate-code`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/not found/i);
    });

    it('should return 200 and regenerate onboarding code', async () => {
      const student = await createUser({
        user_type: 'student',
        school_id: school._id,
        student_details: {
          student_id_school: 'STU-REGEN',
          grade_level: '11',
          onboarding_code: 'OLD111',
        },
      });

      const res = await request
        .post(`/api/admin/users/student/${student._id}/regenerate-code`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/new onboarding code generated/i);
      expect(res.body.newOnboardingCode).toBeDefined();
      expect(res.body.student).toBeDefined();
    });
  });

  // ---------- GET /api/admin/users/search-students ----------

  describe('GET /api/admin/users/search-students', () => {
    it('should return 400 when search query is too short', async () => {
      const res = await request
        .get('/api/admin/users/search-students?search=a')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/at least 2 characters/i);
    });

    it('should return 200 with matching students', async () => {
      await createUser({
        user_type: 'student',
        school_id: school._id,
        first_name: 'Alexander',
        last_name: 'Hamilton',
        student_details: {
          student_id_school: 'STU-SEARCH-1',
          grade_level: '12',
          onboarding_code: 'SRCH01',
        },
      });
      await createUser({
        user_type: 'student',
        school_id: school._id,
        first_name: 'Alex',
        last_name: 'Jones',
        student_details: {
          student_id_school: 'STU-SEARCH-2',
          grade_level: '11',
          onboarding_code: 'SRCH02',
        },
      });
      await createUser({
        user_type: 'student',
        school_id: school._id,
        first_name: 'Bobby',
        last_name: 'Tables',
        student_details: {
          student_id_school: 'STU-SEARCH-3',
          grade_level: '10',
          onboarding_code: 'SRCH03',
        },
      });

      const res = await request
        .get('/api/admin/users/search-students?search=Alex')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body).toHaveLength(2);
      // Should have flattened fields
      expect(res.body[0]).toHaveProperty('firstName');
      expect(res.body[0]).toHaveProperty('lastName');
      expect(res.body[0]).toHaveProperty('studentIdSchool');
    });
  });

  // ---------- Invalid ObjectId format ----------

  describe('Invalid ObjectId format', () => {
    it('should return 400 for PUT with invalid ObjectId', async () => {
      const res = await request
        .put('/api/admin/users/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`)
        .send({ firstName: 'A', lastName: 'B', email: 'a@b.com', userType: 'teacher', account_status: 'active' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for DELETE with invalid ObjectId', async () => {
      const res = await request
        .delete('/api/admin/users/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for regenerate-code with invalid ObjectId', async () => {
      const res = await request
        .post('/api/admin/users/student/not-a-valid-id/regenerate-code')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });
  });
});

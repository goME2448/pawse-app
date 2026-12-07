const { getApp } = require('../helpers/app');
const { teacherToken, adminToken } = require('../helpers/auth');
const { createFullClassSetup, createUser, createEnrollment } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const TeacherException = require('../../models/TeacherException');
const ClassInstance = require('../../models/ClassInstance');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Teacher Exception Routes - /api/teacher/exceptions', () => {
  let setup;

  beforeEach(async () => {
    setup = await createFullClassSetup({
      day: { date: new Date() },
    });
  });

  function token(overrides = {}) {
    return teacherToken({
      userId: setup.teacher.user_id,
      mongoId: setup.teacher._id.toString(),
      schoolMongoId: setup.school._id.toString(),
      schoolId: setup.school.school_id,
      email: setup.teacher.email_address,
      ...overrides,
    });
  }

  // ========== Auth / RBAC ==========

  describe('Auth & RBAC', () => {
    it('should return 401 without a token on POST /', async () => {
      const res = await request
        .post('/api/teacher/exceptions')
        .send({
          student_id: setup.student._id.toString(),
          duration_minutes: 30,
          exception_type: 'allow_all',
        });

      expect(res.status).toBe(401);
    });

    it('should return 403 for an admin token (isTeacher middleware)', async () => {
      const aToken = adminToken({
        userId: setup.admin.user_id,
        mongoId: setup.admin._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
        email: setup.admin.email_address,
      });

      const res = await request
        .post('/api/teacher/exceptions')
        .set('Authorization', `Bearer ${aToken}`)
        .send({
          student_id: setup.student._id.toString(),
          duration_minutes: 30,
          exception_type: 'allow_all',
        });

      expect(res.status).toBe(403);
    });
  });

  // ========== POST /api/teacher/exceptions (individual) ==========

  describe('POST /api/teacher/exceptions (individual)', () => {
    it('should return 400 when missing required fields', async () => {
      const res = await request
        .post('/api/teacher/exceptions')
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/missing required fields/i);
    });

    it('should return 400 when exception_type is invalid', async () => {
      const res = await request
        .post('/api/teacher/exceptions')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          student_id: setup.student._id.toString(),
          duration_minutes: 30,
          exception_type: 'block_all',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/invalid exception_type/i);
    });

    it('should return 400 when allow_specific but no rules provided', async () => {
      const res = await request
        .post('/api/teacher/exceptions')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          student_id: setup.student._id.toString(),
          duration_minutes: 30,
          exception_type: 'allow_specific',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/rules/i);
    });

    it('should return 404 when no valid students found (student from different school)', async () => {
      // Create a student in a completely different school
      const otherStudent = await createUser({
        user_type: 'student',
        account_status: 'active',
      });

      const res = await request
        .post('/api/teacher/exceptions')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          student_id: otherStudent._id.toString(),
          duration_minutes: 30,
          exception_type: 'allow_all',
          reason: 'Test',
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/no valid students/i);
    });

    it('should return 201 and create an allow_all exception for a student', async () => {
      const res = await request
        .post('/api/teacher/exceptions')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          student_id: setup.student._id.toString(),
          duration_minutes: 30,
          exception_type: 'allow_all',
          reason: 'Bathroom break',
        });

      expect(res.status).toBe(201);
      expect(res.body.count).toBe(1);
      expect(res.body.exceptions).toHaveLength(1);

      // Verify TeacherException was persisted in DB
      const exceptions = await TeacherException.find({ student_id: setup.student._id });
      expect(exceptions).toHaveLength(1);
      expect(exceptions[0].exception_type).toBe('allow_all');
      expect(exceptions[0].teacher_id.toString()).toBe(setup.teacher._id.toString());
      expect(exceptions[0].school_id.toString()).toBe(setup.school._id.toString());
      expect(exceptions[0].reason).toBe('Bathroom break');
    });

    it('should return 201 and create an allow_specific exception with rules', async () => {
      const res = await request
        .post('/api/teacher/exceptions')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          student_id: setup.student._id.toString(),
          duration_minutes: 30,
          exception_type: 'allow_specific',
          rules: { categoryKeys: ['Social'], appKeys: [] },
          reason: 'Research project',
        });

      expect(res.status).toBe(201);
      expect(res.body.count).toBe(1);
      expect(res.body.exceptions).toHaveLength(1);

      // Verify rules are stored correctly
      const exceptions = await TeacherException.find({ student_id: setup.student._id });
      expect(exceptions).toHaveLength(1);
      expect(exceptions[0].exception_type).toBe('allow_specific');
      expect(exceptions[0].rules.categoryKeys).toEqual(['Social']);
      expect(exceptions[0].rules.appKeys).toEqual([]);
    });
  });

  // ========== POST /api/teacher/exceptions/class-wide ==========

  describe('POST /api/teacher/exceptions/class-wide', () => {
    it('should return 400 when missing required fields', async () => {
      const res = await request
        .post('/api/teacher/exceptions/class-wide')
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/missing required fields/i);
    });

    it('should return 404 when class not found', async () => {
      const mongoose = require('mongoose');
      const fakeClassId = new mongoose.Types.ObjectId().toString();

      const res = await request
        .post('/api/teacher/exceptions/class-wide')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          class_instance_id: fakeClassId,
          duration_minutes: 30,
          exception_type: 'allow_all',
          reason: 'Test',
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/class not found/i);
    });

    it('should return 403 when teacher does not teach the class', async () => {
      // Create a different teacher who is NOT enrolled in the class
      const otherTeacher = await createUser({
        user_type: 'teacher',
        school_id: setup.school._id,
      });

      const otherToken = teacherToken({
        userId: otherTeacher.user_id,
        mongoId: otherTeacher._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
        email: otherTeacher.email_address,
      });

      const res = await request
        .post('/api/teacher/exceptions/class-wide')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({
          class_instance_id: setup.classInstance._id.toString(),
          duration_minutes: 30,
          exception_type: 'allow_all',
          reason: 'Research project',
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/do not have permission/i);
    });

    it('should return 201 and create a class-wide exception', async () => {
      const res = await request
        .post('/api/teacher/exceptions/class-wide')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          class_instance_id: setup.classInstance._id.toString(),
          duration_minutes: 30,
          exception_type: 'allow_all',
          reason: 'Research project',
        });

      expect(res.status).toBe(201);
      expect(res.body.message).toMatch(/successfully applied/i);

      // Verify ClassInstance.class_wide_exception is set
      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.class_wide_exception).toBeDefined();
      expect(updated.class_wide_exception.exception_type).toBe('allow_all');
      expect(updated.class_wide_exception.reason).toBe('Research project');
      expect(updated.class_wide_exception.expiry_time).toBeDefined();
    });
  });
});

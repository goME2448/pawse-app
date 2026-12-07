const { getApp } = require('../helpers/app');
const { teacherToken, adminToken } = require('../helpers/auth');
const {
  createFullClassSetup,
  createUser,
  createEnrollment,
  createClassInstance,
} = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const mongoose = require('mongoose');
const DeviceEnrollment = require('../../models/DeviceEnrollment');
const RefreshToken = require('../../models/RefreshToken');
const User = require('../../models/User');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Teacher Student Routes - /api/teacher/students', () => {
  let setup;

  beforeEach(async () => {
    setup = await createFullClassSetup({
      day: { date: new Date(new Date().toISOString().split('T')[0]) },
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

  // ========== Auth & RBAC ==========

  describe('Auth & RBAC', () => {
    it('should return 401 without a token', async () => {
      const res = await request
        .post(`/api/teacher/students/classes/${setup.classInstance._id}/regenerate-codes`)
        .send({ studentIds: [setup.student._id.toString()] });

      expect(res.status).toBe(401);
    });

    it('should return 403 for an admin token', async () => {
      const aToken = adminToken({
        userId: setup.admin.user_id,
        mongoId: setup.admin._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
        email: setup.admin.email_address,
      });

      const res = await request
        .post(`/api/teacher/students/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${aToken}`)
        .send({ studentIds: [setup.student._id.toString()] });

      expect(res.status).toBe(403);
    });
  });

  // ========== POST /classes/:classId/regenerate-codes ==========

  describe('POST /classes/:classId/regenerate-codes', () => {
    it('should return 400 with empty studentIds', async () => {
      const res = await request
        .post(`/api/teacher/students/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [] });

      expect(res.status).toBe(400);
    });

    it('should return 400 with missing studentIds', async () => {
      const res = await request
        .post(`/api/teacher/students/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      expect(res.status).toBe(400);
    });

    it('should return 403 when teacher not enrolled', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .post(`/api/teacher/students/classes/${otherClass._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [setup.student._id.toString()] });

      expect(res.status).toBe(403);
    });

    it('should return 400 when students not enrolled in class', async () => {
      const otherStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
      });

      const res = await request
        .post(`/api/teacher/students/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [otherStudent._id.toString()] });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/not enrolled/i);
    });

    it('should return 200 and regenerate codes (revokes enrollments, deletes refresh tokens)', async () => {
      const { batchRegenerateStudentCodes } = require('../../utils/onboardingCodeService');
      batchRegenerateStudentCodes.mockClear();
      batchRegenerateStudentCodes.mockResolvedValue([
        {
          studentId: setup.student._id.toString(),
          code: 'NEW123',
          firstName: setup.student.first_name,
          lastName: setup.student.last_name,
        },
      ]);

      const res = await request
        .post(`/api/teacher/students/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [setup.student._id.toString()] });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/regenerated/i);
      expect(batchRegenerateStudentCodes).toHaveBeenCalled();

      // Device enrollment should be revoked
      const enrollment = await DeviceEnrollment.findOne({ user_id: setup.student._id });
      expect(enrollment.enrollment_status).toBe('revoked');

      // Refresh tokens should be deleted
      const tokens = await RefreshToken.find({ user_id: setup.student._id });
      expect(tokens.length).toBe(0);
    });
  });

  // ========== GET /classes/:classId/roster/print ==========

  describe('GET /classes/:classId/roster/print', () => {
    it('should return 403 when teacher not enrolled', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .get(`/api/teacher/students/classes/${otherClass._id}/roster/print`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });

    it('should return 200 with student data and onboarding codes', async () => {
      const res = await request
        .get(`/api/teacher/students/classes/${setup.classInstance._id}/roster/print`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.className).toBeDefined();
      expect(res.body.teacherName).toBeDefined();
      expect(res.body.students).toBeDefined();
      expect(res.body.totalStudents).toBeDefined();
      expect(res.body.generatedDate).toBeDefined();
      expect(res.body.students.length).toBe(1);
      expect(res.body.students[0].firstName).toBe(setup.student.first_name);
    });

    it('should identify pending students correctly', async () => {
      await User.findByIdAndUpdate(setup.student._id, {
        account_status: 'pending_setup',
      });

      const res = await request
        .get(`/api/teacher/students/classes/${setup.classInstance._id}/roster/print`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.students[0].isPending).toBe(true);
      expect(res.body.students[0].accountStatus).toBe('pending_setup');
    });

    it('should filter to only pending with ?onlyPending=true', async () => {
      // Add active student
      const activeStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
        account_status: 'active',
        student_details: {
          grade_level: '10',
          onboarding_code: 'ACT456',
          onboarding_code_used: true,
        },
      });
      await createEnrollment({
        person_id: activeStudent._id,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      // Make original student pending
      await User.findByIdAndUpdate(setup.student._id, {
        account_status: 'pending_setup',
      });

      const res = await request
        .get(`/api/teacher/students/classes/${setup.classInstance._id}/roster/print?onlyPending=true`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.students.every(s => s.isPending)).toBe(true);
    });

    it('should sort by last name then first name', async () => {
      const studentZ = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
        account_status: 'active',
        first_name: 'Zoe',
        last_name: 'Adams',
      });
      await createEnrollment({
        person_id: studentZ._id,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      const studentA = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
        account_status: 'active',
        first_name: 'Amy',
        last_name: 'Adams',
      });
      await createEnrollment({
        person_id: studentA._id,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      const res = await request
        .get(`/api/teacher/students/classes/${setup.classInstance._id}/roster/print`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      // Adams should come first (sorted by last name)
      // Among Adams, Amy should come before Zoe (sorted by first name)
      const adamses = res.body.students.filter(s => s.lastName === 'Adams');
      expect(adamses.length).toBe(2);
      expect(adamses[0].firstName).toBe('Amy');
      expect(adamses[1].firstName).toBe('Zoe');
    });
  });
});

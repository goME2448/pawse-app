const { getApp } = require('../helpers/app');
const { teacherToken, adminToken, studentToken } = require('../helpers/auth');
const {
  createFullClassSetup,
  createUser,
  createEnrollment,
  createClassInstance,
  createPeriod,
  createPolicy,
  createTeacherPolicy,
  createTeacherNotification,
  createTeacherException,
  createComplianceLog,
  createDeviceEnrollment,
  createDevice,
  createDay,
  createCalendar,
  createSchool,
  createDistrict,
} = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const mongoose = require('mongoose');
const TeacherPolicy = require('../../models/TeacherPolicy');
const TeacherNotification = require('../../models/TeacherNotification');
const ClassInstance = require('../../models/ClassInstance');
const User = require('../../models/User');
const AuditLog = require('../../models/AuditLog');
const Day = require('../../models/Day');

// Use a fixed date string for dashboard tests to avoid timezone issues
// (the dashboard route uses toZonedTime + formatInTimeZone which shifts dates on non-UTC machines)
const TEST_DATE = '2026-06-15';
const TEST_DATE_OBJ = new Date(TEST_DATE);

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Teacher Routes - /api/teacher', () => {
  let setup;

  beforeEach(async () => {
    setup = await createFullClassSetup({
      day: { date: TEST_DATE_OBJ },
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
      const res = await request.get('/api/teacher/dashboard-data');
      expect(res.status).toBe(401);
    });

    it('should return 403 for an admin token (isTeacher blocks)', async () => {
      const aToken = adminToken({
        userId: setup.admin.user_id,
        mongoId: setup.admin._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
        email: setup.admin.email_address,
      });
      const res = await request
        .get('/api/teacher/dashboard-data')
        .set('Authorization', `Bearer ${aToken}`);
      expect(res.status).toBe(403);
    });

    it('should return 403 for a student token', async () => {
      const sToken = studentToken({
        userId: setup.student.user_id,
        mongoId: setup.student._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
        email: setup.student.email_address,
      });
      const res = await request
        .get('/api/teacher/dashboard-data')
        .set('Authorization', `Bearer ${sToken}`);
      expect(res.status).toBe(403);
    });
  });

  // ========== GET /school-permissions ==========

  describe('GET /school-permissions', () => {
    it('should return 200 with permission flags', async () => {
      const res = await request
        .get('/api/teacher/school-permissions')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('teacher_allow_custom_policies');
      expect(res.body).toHaveProperty('teacher_allow_full_access_exceptions');
      expect(res.body).toHaveProperty('class_wide_exceptions_today');
    });

    it('should return 404 when school not found', async () => {
      const fakeSchoolId = new mongoose.Types.ObjectId().toString();
      const res = await request
        .get('/api/teacher/school-permissions')
        .set('Authorization', `Bearer ${token({ schoolMongoId: fakeSchoolId })}`);

      expect(res.status).toBe(404);
    });

    it('should count class-wide exceptions created today', async () => {
      // Update school to have a max_exceptions_per_day setting
      await setup.school.updateOne({ teacher_max_exceptions_per_day: 5 });

      // Create an audit log entry for today
      await AuditLog.create({
        performing_user_id: setup.teacher._id,
        school_id: setup.school._id,
        action_type: 'GRANT_CLASS_WIDE_EXCEPTION',
        timestamp_utc: new Date(),
        details: {},
      });

      const res = await request
        .get('/api/teacher/school-permissions')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.class_wide_exceptions_today).toBe(1);
    });
  });

  // ========== GET /dashboard-data ==========

  describe('GET /dashboard-data', () => {
    it('should return 200 with No School when no day entry exists', async () => {
      const res = await request
        .get(`/api/teacher/dashboard-data?date=2025-07-04`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.dayType).toBe('No School');
      expect(res.body.schedule).toEqual([]);
    });

    it('should return 200 with periods, students, and class data', async () => {
      const res = await request
        .get(`/api/teacher/dashboard-data?date=${TEST_DATE}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.dayType).toBeDefined();
      expect(res.body.schedule).toBeDefined();
      expect(Array.isArray(res.body.schedule)).toBe(true);
      expect(res.body.schedule.length).toBeGreaterThan(0);
    });

    it('should include periodDefinitionId with name and times', async () => {
      const res = await request
        .get(`/api/teacher/dashboard-data?date=${TEST_DATE}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const entry = res.body.schedule[0];
      expect(entry.periodDefinitionId).toBeDefined();
      expect(entry.periodDefinitionId.name).toBeDefined();
      expect(entry.periodDefinitionId.startTime).toBeDefined();
      expect(entry.periodDefinitionId.endTime).toBeDefined();
    });

    it('should show emergencyOverrideActive flag', async () => {
      await setup.school.updateOne({ is_policy_override_active: true });

      const res = await request
        .get(`/api/teacher/dashboard-data?date=${TEST_DATE}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.emergencyOverrideActive).toBe(true);
    });

    it('should show class-wide exception on schedule entry', async () => {
      await ClassInstance.findByIdAndUpdate(setup.classInstance._id, {
        class_wide_exception: {
          exception_type: 'allow_all',
          reason: 'Lab day',
          expiry_time: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      const res = await request
        .get(`/api/teacher/dashboard-data?date=${TEST_DATE}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const entryWithException = res.body.schedule.find(s => s.classWideException);
      expect(entryWithException).toBeDefined();
      expect(entryWithException.classWideException.reason).toBe('Lab day');
    });

    it('should show individual student exception', async () => {
      await createTeacherException({
        school_id: setup.school._id,
        teacher_id: setup.teacher._id,
        student_id: setup.student._id,
        exception_type: 'allow_all',
        reason: 'Bathroom break',
        expiry_time: new Date(Date.now() + 30 * 60 * 1000),
      });

      const res = await request
        .get(`/api/teacher/dashboard-data?date=${TEST_DATE}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const entry = res.body.schedule.find(s => s.studentIds && s.studentIds.length > 0);
      expect(entry).toBeDefined();
      const studentWithException = entry.studentIds.find(s => s.activeException);
      expect(studentWithException).toBeDefined();
      expect(studentWithException.activeException.reason).toBe('Bathroom break');
    });

    it('should support ?date= query param', async () => {
      const res = await request
        .get('/api/teacher/dashboard-data?date=2025-01-01')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.scheduleDate).toBe('2025-01-01');
    });

    it('should deduplicate periods by name+start_time+end_time', async () => {
      // Create a duplicate period with same name/times
      const dupPeriod = await createPeriod({
        school_id: setup.school._id,
        school_ids: [setup.school._id],
        name: 'Period 1',
        start_time: '00:00',
        end_time: '23:59',
        type: 'class',
      });
      // Add duplicate period to the day
      await setup.day.updateOne({ $addToSet: { period_ids: dupPeriod._id } });

      const res = await request
        .get(`/api/teacher/dashboard-data?date=${TEST_DATE}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      // Should NOT have duplicates
      const periodNames = res.body.schedule.map(s => s.periodDefinitionId.periodName);
      const uniqueNames = [...new Set(periodNames)];
      expect(periodNames.length).toBe(uniqueNames.length);
    });

    it('should return empty schedule when teacher has no enrollments', async () => {
      // Create a new teacher with no enrollments
      const newTeacher = await createUser({
        user_type: 'teacher',
        school_id: setup.school._id,
      });

      const newToken = teacherToken({
        userId: newTeacher.user_id,
        mongoId: newTeacher._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
        email: newTeacher.email_address,
      });

      const res = await request
        .get(`/api/teacher/dashboard-data?date=${TEST_DATE}`)
        .set('Authorization', `Bearer ${newToken}`);

      expect(res.status).toBe(200);
      // Teacher with no enrollments still gets schedule entries (just empty studentIds)
      expect(res.body.schedule).toBeDefined();
    });
  });

  // ========== GET /classes ==========

  describe('GET /classes', () => {
    it('should return 200 with empty classes when teacher has no enrollments', async () => {
      const newTeacher = await createUser({
        user_type: 'teacher',
        school_id: setup.school._id,
      });
      const newToken = teacherToken({
        userId: newTeacher.user_id,
        mongoId: newTeacher._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
        email: newTeacher.email_address,
      });

      const res = await request
        .get('/api/teacher/classes')
        .set('Authorization', `Bearer ${newToken}`);

      expect(res.status).toBe(200);
      expect(res.body.classes).toEqual([]);
    });

    it('should return 200 with classes including student counts', async () => {
      const res = await request
        .get('/api/teacher/classes')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.classes.length).toBeGreaterThan(0);
      expect(res.body.classes[0]).toHaveProperty('student_count');
      expect(res.body.classes[0].student_count).toBe(1);
    });

    it('should include pending and exempt student counts', async () => {
      // Create a pending student
      const pendingStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
        account_status: 'pending_setup',
      });
      await createEnrollment({
        person_id: pendingStudent._id,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      // Create an exempt student
      const exemptStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
        account_status: 'active',
        device_exempt: true,
      });
      await createEnrollment({
        person_id: exemptStudent._id,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      const res = await request
        .get('/api/teacher/classes')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const cls = res.body.classes[0];
      expect(cls.student_count).toBe(3);
      expect(cls.pending_student_count).toBe(1);
      expect(cls.exempt_student_count).toBe(1);
    });

    it('should only return classes with period_names assigned', async () => {
      // Create a class without period_names
      const noPeriodsClass = await createClassInstance({
        school_id: setup.school._id,
        name: 'No Period Class',
        period_names: [],
      });
      await createEnrollment({
        person_id: setup.teacher._id,
        class_instance_id: noPeriodsClass._id,
        role: 'teacher',
      });

      const res = await request
        .get('/api/teacher/classes')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const classNames = res.body.classes.map(c => c.name);
      expect(classNames).not.toContain('No Period Class');
    });
  });

  // ========== PUT /classes/:classId/policy ==========

  describe('PUT /classes/:classId/policy', () => {
    it('should return 403 when teacher not enrolled in class', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .put(`/api/teacher/classes/${otherClass._id}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: new mongoose.Types.ObjectId().toString(), policy_type: 'teacher' });

      expect(res.status).toBe(403);
    });

    it('should return 200 and assign teacher policy', async () => {
      const policy = await createTeacherPolicy({
        teacher_id: setup.teacher._id,
        name: 'My Policy',
      });

      const res = await request
        .put(`/api/teacher/classes/${setup.classInstance._id}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: policy._id.toString(), policy_type: 'teacher' });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/policy updated/i);

      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.assigned_teacher_policy_id.toString()).toBe(policy._id.toString());
    });

    it('should return 200 and assign recommended policy', async () => {
      const recPolicy = await createPolicy({
        school_id: setup.school._id,
        is_recommended: true,
        name: 'Recommended Policy',
      });

      const res = await request
        .put(`/api/teacher/classes/${setup.classInstance._id}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: recPolicy._id.toString(), policy_type: 'recommended' });

      expect(res.status).toBe(200);
      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.policy_id.toString()).toBe(recPolicy._id.toString());
    });

    it('should return 200 and clear policy when no policy_id', async () => {
      const res = await request
        .put(`/api/teacher/classes/${setup.classInstance._id}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: null });

      expect(res.status).toBe(200);
      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.assigned_teacher_policy_id).toBeNull();
      expect(updated.policy_id).toBeNull();
    });

    it('should return 403 when teacher_allow_custom_policies disabled', async () => {
      await setup.school.updateOne({ teacher_allow_custom_policies: false });
      const policy = await createTeacherPolicy({ teacher_id: setup.teacher._id });

      const res = await request
        .put(`/api/teacher/classes/${setup.classInstance._id}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: policy._id.toString(), policy_type: 'teacher' });

      expect(res.status).toBe(403);
    });

    it('should return 404 when class not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      // Create enrollment so the teacher "has access" even though class doesn't exist
      await createEnrollment({
        person_id: setup.teacher._id,
        class_instance_id: fakeId,
        role: 'teacher',
      });
      const policy = await createTeacherPolicy({ teacher_id: setup.teacher._id });

      const res = await request
        .put(`/api/teacher/classes/${fakeId}/policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: policy._id.toString(), policy_type: 'teacher' });

      expect(res.status).toBe(404);
    });
  });

  // ========== GET /classes/:classId/roster ==========

  describe('GET /classes/:classId/roster', () => {
    it('should return 403 when teacher not enrolled in class', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .get(`/api/teacher/classes/${otherClass._id}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });

    it('should return 200 with student list sorted by last name', async () => {
      // Add another student with a name that sorts first
      const studentA = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
        account_status: 'active',
        first_name: 'Alice',
        last_name: 'Anderson',
      });
      await createEnrollment({
        person_id: studentA._id,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      const res = await request
        .get(`/api/teacher/classes/${setup.classInstance._id}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.students.length).toBe(2);
      expect(res.body.students[0].lastName).toBe('Anderson');
      expect(res.body.className).toBeDefined();
    });

    it('should show active exceptions per student', async () => {
      await createTeacherException({
        school_id: setup.school._id,
        teacher_id: setup.teacher._id,
        student_id: setup.student._id,
        exception_type: 'allow_all',
        reason: 'Test exception',
        expiry_time: new Date(Date.now() + 30 * 60 * 1000),
      });

      const res = await request
        .get(`/api/teacher/classes/${setup.classInstance._id}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const studentWithException = res.body.students.find(s => s.activeException);
      expect(studentWithException).toBeDefined();
      expect(studentWithException.activeException.reason).toBe('Test exception');
    });

    it('should show recent violations', async () => {
      await createComplianceLog({
        user_id: setup.student._id,
        school_id: setup.school._id,
        event_type: 'tampering_detected',
        timestamp_utc: new Date(),
      });

      const res = await request
        .get(`/api/teacher/classes/${setup.classInstance._id}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const studentWithViolation = res.body.students.find(
        s => s.recentViolations && s.recentViolations.length > 0
      );
      expect(studentWithViolation).toBeDefined();
      expect(studentWithViolation.recentViolations[0].eventType).toBe('tampering_detected');
    });

    it('should show class-wide exception', async () => {
      await ClassInstance.findByIdAndUpdate(setup.classInstance._id, {
        class_wide_exception: {
          exception_type: 'allow_all',
          reason: 'Field trip',
          expiry_time: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      const res = await request
        .get(`/api/teacher/classes/${setup.classInstance._id}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.classWideException).toBeDefined();
      expect(res.body.classWideException.reason).toBe('Field trip');
    });
  });

  // ========== GET /classes/:classId/roster/print ==========

  describe('GET /classes/:classId/roster/print', () => {
    it('should return 403 when teacher not enrolled', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .get(`/api/teacher/classes/${otherClass._id}/roster/print`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });

    it('should return 200 with print-optimized roster', async () => {
      const res = await request
        .get(`/api/teacher/classes/${setup.classInstance._id}/roster/print`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.className).toBeDefined();
      expect(res.body.teacherName).toBeDefined();
      expect(res.body.students).toBeDefined();
      expect(res.body.totalStudents).toBeDefined();
      expect(res.body.generatedDate).toBeDefined();
    });

    it('should generate QR code URLs for pending students', async () => {
      // Make student pending
      await User.findByIdAndUpdate(setup.student._id, {
        account_status: 'pending_setup',
      });

      const res = await request
        .get(`/api/teacher/classes/${setup.classInstance._id}/roster/print`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const student = res.body.students[0];
      expect(student.isPending).toBe(true);
      expect(student.onboardingCode).toBeDefined();
    });

    it('should filter to only pending students with ?onlyPending=true', async () => {
      // Add a second student who is active (not pending)
      const activeStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
        account_status: 'active',
        student_details: {
          grade_level: '10',
          onboarding_code: 'ACT123',
          onboarding_code_used: true,
        },
      });
      await createEnrollment({
        person_id: activeStudent._id,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      // Make the original student pending
      await User.findByIdAndUpdate(setup.student._id, {
        account_status: 'pending_setup',
      });

      const res = await request
        .get(`/api/teacher/classes/${setup.classInstance._id}/roster/print?onlyPending=true`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      // Only the pending student should be in results
      expect(res.body.students.every(s => s.isPending)).toBe(true);
    });
  });

  // ========== POST /classes/:classId/regenerate-codes ==========

  describe('POST /classes/:classId/regenerate-codes', () => {
    it('should return 400 with empty studentIds array', async () => {
      const res = await request
        .post(`/api/teacher/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [] });

      expect(res.status).toBe(400);
    });

    it('should return 403 when teacher not enrolled in class', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .post(`/api/teacher/classes/${otherClass._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [setup.student._id.toString()] });

      expect(res.status).toBe(403);
    });

    it('should return 400 when students not in this class', async () => {
      const otherStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
      });

      const res = await request
        .post(`/api/teacher/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [otherStudent._id.toString()] });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/not enrolled/i);
    });

    it('should return 200 and regenerate codes', async () => {
      const res = await request
        .post(`/api/teacher/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [setup.student._id.toString()] });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/regenerated/i);
    });

    it('should call batchRegenerateStudentCodes mock', async () => {
      const { batchRegenerateStudentCodes } = require('../../utils/onboardingCodeService');
      batchRegenerateStudentCodes.mockClear();

      await request
        .post(`/api/teacher/classes/${setup.classInstance._id}/regenerate-codes`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ studentIds: [setup.student._id.toString()] });

      expect(batchRegenerateStudentCodes).toHaveBeenCalled();
    });
  });

  // ========== GET /policies ==========

  describe('GET /policies', () => {
    it('should return 200 with teacher and recommended policies', async () => {
      await createTeacherPolicy({
        teacher_id: setup.teacher._id,
        name: 'Teacher Custom',
      });
      await createPolicy({
        school_id: setup.school._id,
        is_recommended: true,
        name: 'Recommended',
      });

      const res = await request
        .get('/api/teacher/policies')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.teacherPolicies.length).toBe(1);
      expect(res.body.recommendedPolicies.length).toBe(1);
    });

    it('should return empty arrays when none exist', async () => {
      const res = await request
        .get('/api/teacher/policies')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.teacherPolicies).toEqual([]);
      expect(res.body.recommendedPolicies).toEqual([]);
    });

    it('should only return recommended policies for teacher school', async () => {
      // Create recommended policy for a different school
      const otherSchool = await createSchool();
      await createPolicy({
        school_id: otherSchool._id,
        is_recommended: true,
        name: 'Other School Policy',
      });

      const res = await request
        .get('/api/teacher/policies')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.recommendedPolicies).toEqual([]);
    });
  });

  // ========== POST /policies ==========

  describe('POST /policies', () => {
    it('should return 400 when missing name or mode', async () => {
      const res = await request
        .post('/api/teacher/policies')
        .set('Authorization', `Bearer ${token()}`)
        .send({ description: 'No name or mode' });

      expect(res.status).toBe(400);
    });

    it('should return 403 when teacher_allow_custom_policies disabled', async () => {
      await setup.school.updateOne({ teacher_allow_custom_policies: false });

      const res = await request
        .post('/api/teacher/policies')
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Test', mode: 'block_specific' });

      expect(res.status).toBe(403);
    });

    it('should return 201 and create policy with rules', async () => {
      const res = await request
        .post('/api/teacher/policies')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          name: 'Block Social',
          mode: 'block_specific',
          rules: {
            allow: { appKeys: [], categoryKeys: [] },
            block: { appKeys: [], categoryKeys: ['Social'] },
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe('Block Social');
      expect(res.body.mode).toBe('block_specific');
    });

    it('should assign to classes if assignedClasses provided', async () => {
      const res = await request
        .post('/api/teacher/policies')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          name: 'Assigned Policy',
          mode: 'block_specific',
          assignedClasses: [setup.classInstance._id.toString()],
        });

      expect(res.status).toBe(201);
      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.assigned_teacher_policy_id.toString()).toBe(res.body._id.toString());
    });
  });

  // ========== PUT /policies/:policyId ==========

  describe('PUT /policies/:policyId', () => {
    let policy;

    beforeEach(async () => {
      policy = await createTeacherPolicy({
        teacher_id: setup.teacher._id,
        name: 'Original Name',
      });
    });

    it('should return 404 when policy not found or not owned', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .put(`/api/teacher/policies/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated' });

      expect(res.status).toBe(404);
    });

    it('should return 403 when custom policies disabled', async () => {
      await setup.school.updateOne({ teacher_allow_custom_policies: false });

      const res = await request
        .put(`/api/teacher/policies/${policy._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated' });

      expect(res.status).toBe(403);
    });

    it('should return 200 and update name/rules/mode', async () => {
      const res = await request
        .put(`/api/teacher/policies/${policy._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({
          name: 'Updated Name',
          mode: 'allow_specific',
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Updated Name');
      expect(res.body.mode).toBe('allow_specific');
    });

    it('should update assignedClasses', async () => {
      const res = await request
        .put(`/api/teacher/policies/${policy._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({
          assignedClasses: [setup.classInstance._id.toString()],
        });

      expect(res.status).toBe(200);
      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.assigned_teacher_policy_id.toString()).toBe(policy._id.toString());
    });
  });

  // ========== DELETE /policies/:policyId ==========

  describe('DELETE /policies/:policyId', () => {
    let policy;

    beforeEach(async () => {
      policy = await createTeacherPolicy({
        teacher_id: setup.teacher._id,
        name: 'To Delete',
      });
    });

    it('should return 404 when policy not found or not owned', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .delete(`/api/teacher/policies/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 200 and delete policy', async () => {
      const res = await request
        .delete(`/api/teacher/policies/${policy._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const deleted = await TeacherPolicy.findById(policy._id);
      expect(deleted).toBeNull();
    });

    it('should remove assignment from ClassInstances', async () => {
      await ClassInstance.findByIdAndUpdate(setup.classInstance._id, {
        assigned_teacher_policy_id: policy._id,
      });

      await request
        .delete(`/api/teacher/policies/${policy._id}`)
        .set('Authorization', `Bearer ${token()}`);

      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.assigned_teacher_policy_id).toBeFalsy();
    });
  });

  // ========== POST /classes/:classId/assign-policy ==========

  describe('POST /classes/:classId/assign-policy', () => {
    let policy;

    beforeEach(async () => {
      policy = await createTeacherPolicy({
        teacher_id: setup.teacher._id,
        name: 'Assignable Policy',
      });
    });

    it('should return 400 when missing policy_id', async () => {
      const res = await request
        .post(`/api/teacher/classes/${setup.classInstance._id}/assign-policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      expect(res.status).toBe(400);
    });

    it('should return 403 when teacher not enrolled in class', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .post(`/api/teacher/classes/${otherClass._id}/assign-policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: policy._id.toString() });

      expect(res.status).toBe(403);
    });

    it('should return 404 when policy not found or not owned', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .post(`/api/teacher/classes/${setup.classInstance._id}/assign-policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: fakeId.toString() });

      expect(res.status).toBe(404);
    });

    it('should return 200 and assign policy to class', async () => {
      const res = await request
        .post(`/api/teacher/classes/${setup.classInstance._id}/assign-policy`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ policy_id: policy._id.toString() });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/assigned/i);

      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.assigned_teacher_policy_id.toString()).toBe(policy._id.toString());
    });
  });

  // ========== DELETE /classes/:classId/assign-policy ==========

  describe('DELETE /classes/:classId/assign-policy', () => {
    it('should return 403 when teacher not enrolled', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .delete(`/api/teacher/classes/${otherClass._id}/assign-policy`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });

    it('should return 200 and remove assignment', async () => {
      const policy = await createTeacherPolicy({
        teacher_id: setup.teacher._id,
        assigned_classes: [setup.classInstance._id],
      });
      await ClassInstance.findByIdAndUpdate(setup.classInstance._id, {
        assigned_teacher_policy_id: policy._id,
      });

      const res = await request
        .delete(`/api/teacher/classes/${setup.classInstance._id}/assign-policy`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/school default/i);

      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.assigned_teacher_policy_id).toBeFalsy();
    });
  });

  // ========== POST /policies/:policyId/bulk-assign ==========

  describe('POST /policies/:policyId/bulk-assign', () => {
    let policy;

    beforeEach(async () => {
      policy = await createTeacherPolicy({
        teacher_id: setup.teacher._id,
        name: 'Bulk Assignable',
      });
    });

    it('should return 400 when class_ids not an array', async () => {
      const res = await request
        .post(`/api/teacher/policies/${policy._id}/bulk-assign`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ class_ids: 'not-an-array' });

      expect(res.status).toBe(400);
    });

    it('should return 403 when class not taught by teacher', async () => {
      const otherClass = await createClassInstance({ school_id: setup.school._id });
      const res = await request
        .post(`/api/teacher/policies/${policy._id}/bulk-assign`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ class_ids: [otherClass._id.toString()] });

      expect(res.status).toBe(403);
    });

    it('should return 200 and bulk assign policy', async () => {
      const res = await request
        .post(`/api/teacher/policies/${policy._id}/bulk-assign`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ class_ids: [setup.classInstance._id.toString()] });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/updated/i);

      const updated = await ClassInstance.findById(setup.classInstance._id);
      expect(updated.assigned_teacher_policy_id.toString()).toBe(policy._id.toString());
    });
  });

  // ========== GET /notifications ==========

  describe('GET /notifications', () => {
    it('should return 200 with notifications sorted by createdAt desc', async () => {
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        title: 'First',
      });
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        title: 'Second',
      });

      const res = await request
        .get('/api/teacher/notifications')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.notifications.length).toBe(2);
      // Most recent first
      expect(new Date(res.body.notifications[0].createdAt).getTime())
        .toBeGreaterThanOrEqual(new Date(res.body.notifications[1].createdAt).getTime());
    });

    it('should filter to unread only with ?unread_only=true', async () => {
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        is_read: false,
        title: 'Unread',
      });
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        is_read: true,
        title: 'Read',
      });

      const res = await request
        .get('/api/teacher/notifications?unread_only=true')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.notifications.length).toBe(1);
      expect(res.body.notifications[0].title).toBe('Unread');
    });

    it('should exclude dismissed notifications', async () => {
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        dismissed_at: new Date(),
        title: 'Dismissed',
      });
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        title: 'Active',
      });

      const res = await request
        .get('/api/teacher/notifications')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.notifications.length).toBe(1);
      expect(res.body.notifications[0].title).toBe('Active');
    });
  });

  // ========== GET /notifications/unread-count ==========

  describe('GET /notifications/unread-count', () => {
    it('should return 200 with unread count', async () => {
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        is_read: false,
      });
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        is_read: false,
      });

      const res = await request
        .get('/api/teacher/notifications/unread-count')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.unread_count).toBe(2);
    });

    it('should return 0 when all read', async () => {
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        is_read: true,
      });

      const res = await request
        .get('/api/teacher/notifications/unread-count')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.unread_count).toBe(0);
    });
  });

  // ========== PUT /notifications/:notificationId/read ==========

  describe('PUT /notifications/:notificationId/read', () => {
    it('should return 404 when notification not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .put(`/api/teacher/notifications/${fakeId}/read`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 200 and mark as read', async () => {
      const notif = await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        is_read: false,
      });

      const res = await request
        .put(`/api/teacher/notifications/${notif._id}/read`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const updated = await TeacherNotification.findById(notif._id);
      expect(updated.is_read).toBe(true);
      expect(updated.read_at).toBeDefined();
    });
  });

  // ========== PUT /notifications/mark-all-read ==========

  describe('PUT /notifications/mark-all-read', () => {
    it('should return 200 and mark all unread as read', async () => {
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        is_read: false,
      });
      await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
        is_read: false,
      });

      const res = await request
        .put('/api/teacher/notifications/mark-all-read')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.updated_count).toBe(2);
    });

    it('should return updated_count 0 when none unread', async () => {
      const res = await request
        .put('/api/teacher/notifications/mark-all-read')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.updated_count).toBe(0);
    });
  });

  // ========== DELETE /notifications/:notificationId ==========

  describe('DELETE /notifications/:notificationId', () => {
    it('should return 404 when notification not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .delete(`/api/teacher/notifications/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 200 and set dismissed_at (soft delete)', async () => {
      const notif = await createTeacherNotification({
        teacher_id: setup.teacher._id,
        school_id: setup.school._id,
        student_id: setup.student._id,
      });

      const res = await request
        .delete(`/api/teacher/notifications/${notif._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const updated = await TeacherNotification.findById(notif._id);
      expect(updated.dismissed_at).toBeDefined();
    });
  });

  // ========== GET /students/:studentId/onboarding-code ==========

  describe('GET /students/:studentId/onboarding-code', () => {
    it('should return 403 when student not in teacher classes', async () => {
      const otherStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
      });

      const res = await request
        .get(`/api/teacher/students/${otherStudent._id}/onboarding-code`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });

    it('should return 404 when student user not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      // Create enrollment but no actual User
      await createEnrollment({
        person_id: fakeId,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      const res = await request
        .get(`/api/teacher/students/${fakeId}/onboarding-code`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 200 with code and enrollment status', async () => {
      const res = await request
        .get(`/api/teacher/students/${setup.student._id}/onboarding-code`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.student_id).toBe(setup.student._id.toString());
      expect(res.body).toHaveProperty('onboarding_code');
      expect(res.body).toHaveProperty('device_enrolled');
      expect(res.body).toHaveProperty('enrollment_status');
    });
  });

  // ========== POST /students/:studentId/reset-onboarding ==========

  describe('POST /students/:studentId/reset-onboarding', () => {
    it('should return 403 when student not in teacher classes', async () => {
      const otherStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
      });

      const res = await request
        .post(`/api/teacher/students/${otherStudent._id}/reset-onboarding`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });

    it('should return 404 when student user not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      await createEnrollment({
        person_id: fakeId,
        class_instance_id: setup.classInstance._id,
        role: 'student',
      });

      const res = await request
        .post(`/api/teacher/students/${fakeId}/reset-onboarding`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 200 and reset enrollment', async () => {
      const res = await request
        .post(`/api/teacher/students/${setup.student._id}/reset-onboarding`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/reset successfully/i);
      expect(res.body.new_onboarding_code).toBeDefined();
    });
  });

  // ========== POST /students/:studentId/device-exemption ==========

  describe('POST /students/:studentId/device-exemption', () => {
    it('should return 400 when exempt field is not boolean', async () => {
      const res = await request
        .post(`/api/teacher/students/${setup.student._id}/device-exemption`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ exempt: 'yes' });

      expect(res.status).toBe(400);
    });

    it('should return 403 when student not in teacher classes', async () => {
      const otherStudent = await createUser({
        user_type: 'student',
        school_id: setup.school._id,
      });

      const res = await request
        .post(`/api/teacher/students/${otherStudent._id}/device-exemption`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ exempt: true, reason: 'No phone' });

      expect(res.status).toBe(403);
    });

    it('should return 200 and set device_exempt=true with reason', async () => {
      const res = await request
        .post(`/api/teacher/students/${setup.student._id}/device-exemption`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ exempt: true, reason: 'No smartphone' });

      expect(res.status).toBe(200);
      expect(res.body.device_exempt).toBe(true);
      expect(res.body.device_exempt_reason).toBe('No smartphone');

      const updated = await User.findById(setup.student._id);
      expect(updated.device_exempt).toBe(true);
    });

    it('should return 200 and clear exemption when exempt=false', async () => {
      // First set exemption
      await User.findByIdAndUpdate(setup.student._id, {
        device_exempt: true,
        device_exempt_reason: 'No smartphone',
      });

      const res = await request
        .post(`/api/teacher/students/${setup.student._id}/device-exemption`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ exempt: false });

      expect(res.status).toBe(200);
      expect(res.body.device_exempt).toBe(false);

      const updated = await User.findById(setup.student._id);
      expect(updated.device_exempt).toBe(false);
      expect(updated.device_exempt_reason).toBeNull();
    });
  });
});

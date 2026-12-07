const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken } = require('../helpers/auth');
const {
  createTestSchoolWithAdmin,
  createClassInstance,
  createEnrollment,
  createUser,
  createPeriod,
  createCourse,
  createSession,
} = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const Enrollment = require('../../models/Enrollment');
const User = require('../../models/User');
const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const { expectNoPII } = require('../helpers/assertions');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Enrollment Routes - /api/enrollments', () => {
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

  // ============================================================
  // Auth & RBAC
  // ============================================================

  describe('Authentication & Authorization', () => {
    it('should return 401 without a token', async () => {
      const res = await request.get('/api/enrollments');
      expect(res.status).toBe(401);
    });

    it('should return 403 for a teacher token', async () => {
      const t = teacherToken({ schoolId: school.school_id });
      const res = await request
        .get('/api/enrollments')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });

    it('should return 403 for a student token', async () => {
      const t = studentToken({ schoolId: school.school_id });
      const res = await request
        .get('/api/enrollments')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  // ============================================================
  // GET / — list all enrollments
  // ============================================================

  describe('GET /api/enrollments', () => {
    it('should return 200 with enrollments populated', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Math 101' });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .get('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].person_id).toHaveProperty('first_name');
      expect(res.body[0].class_instance_id).toHaveProperty('name', 'Math 101');
      expectNoPII(res.body.map(e => e.person_id));
    });

    it('should return empty array when no enrollments exist', async () => {
      const res = await request
        .get('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should only return enrollments for admin school classes (multi-tenancy)', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Our Class' });
      const otherCi = await createClassInstance({ school_id: new mongoose.Types.ObjectId(), name: 'Other Class' });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const otherStudent = await createUser({ user_type: 'student', school_id: new mongoose.Types.ObjectId() });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });
      await createEnrollment({ person_id: otherStudent._id, class_instance_id: otherCi._id, role: 'student' });

      const res = await request
        .get('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });

    it('should respect the 100-enrollment limit', async () => {
      const ci = await createClassInstance({ school_id: school._id });

      // Create 101 students and enrollments via insertMany for speed
      const students = [];
      for (let i = 0; i < 101; i++) {
        students.push({
          user_id: uuidv4(),
          email_address: `student${i}@test.com`,
          first_name: 'S',
          last_name: `${i}`,
          user_type: 'student',
          auth_method: 'student_identifier',
          account_status: 'active',
          school_id: school._id,
          student_details: { grade_level: '09', onboarding_code: `A${String(i).padStart(5, '0')}` },
        });
      }
      const created = await User.insertMany(students);
      const enrollments = created.map(s => ({
        enrollment_id: uuidv4(),
        person_id: s._id,
        class_instance_id: ci._id,
        role: 'student',
        state: 'active',
      }));
      await Enrollment.insertMany(enrollments);

      const res = await request
        .get('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(100);
    });
  });

  // ============================================================
  // GET /by-class/:classInstanceId
  // ============================================================

  describe('GET /api/enrollments/by-class/:classInstanceId', () => {
    it('should return 200 with enrollments for a class with populated person data', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'English 201' });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .get(`/api/enrollments/by-class/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].person_id).toHaveProperty('first_name');
      expect(res.body[0].person_id).toHaveProperty('last_name');
    });

    it('should return empty array when class has no enrollments', async () => {
      const ci = await createClassInstance({ school_id: school._id });

      const res = await request
        .get(`/api/enrollments/by-class/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should return 404 when class not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .get(`/api/enrollments/by-class/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 404 when class belongs to different school', async () => {
      const ci = await createClassInstance({ school_id: new mongoose.Types.ObjectId() });

      const res = await request
        .get(`/api/enrollments/by-class/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });
  });

  // ============================================================
  // GET /by-person/:personId
  // ============================================================

  describe('GET /api/enrollments/by-person/:personId', () => {
    it('should return 200 with deeply populated class, course, period, session data', async () => {
      const course = await createCourse({ school_id: school._id });
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      const session = await createSession({ school_id: school._id });
      const ci = await createClassInstance({
        school_id: school._id,
        course_id: course._id,
        period_ids: [period._id],
        session_ids: [session._id],
      });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .get(`/api/enrollments/by-person/${student._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].class_instance_id).toHaveProperty('course_id');
      expect(res.body[0].class_instance_id.course_id).toHaveProperty('name', 'Test Course');
      expect(res.body[0].class_instance_id.period_ids).toHaveLength(1);
      expect(res.body[0].class_instance_id.session_ids).toHaveLength(1);
    });

    it('should return empty array when person has no enrollments', async () => {
      const student = await createUser({ user_type: 'student', school_id: school._id });

      const res = await request
        .get(`/api/enrollments/by-person/${student._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should return 404 when person not found in school', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .get(`/api/enrollments/by-person/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });
  });

  // ============================================================
  // GET /:id — single enrollment
  // ============================================================

  describe('GET /api/enrollments/:id', () => {
    it('should return 200 with populated person and class data', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Science 101' });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const enrollment = await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .get(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.person_id).toHaveProperty('first_name');
      expect(res.body.class_instance_id).toHaveProperty('name', 'Science 101');
    });

    it('should return 404 when enrollment not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .get(`/api/enrollments/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 403 when enrollment class belongs to different school', async () => {
      const otherSchoolId = new mongoose.Types.ObjectId();
      const ci = await createClassInstance({ school_id: otherSchoolId });
      const student = await createUser({ user_type: 'student', school_id: otherSchoolId });
      const enrollment = await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .get(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });
  });

  // ============================================================
  // POST / — create enrollment
  // ============================================================

  describe('POST /api/enrollments', () => {
    it('should return 400 when missing required fields', async () => {
      const res = await request
        .post('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/person_id/i);
    });

    it('should return 201 creating enrollment with required fields only', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });

      const res = await request
        .post('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          person_id: student._id.toString(),
          class_instance_id: ci._id.toString(),
          role: 'student',
        });

      expect(res.status).toBe(201);
      expect(res.body.role).toBe('student');
      expect(res.body.state).toBe('active');
      expect(res.body.person_id).toHaveProperty('first_name');
      expect(res.body.class_instance_id).toHaveProperty('name');
    });

    it('should return 201 creating enrollment with optional fields', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const teacher = await createUser({ user_type: 'teacher', school_id: school._id });

      const res = await request
        .post('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          person_id: teacher._id.toString(),
          class_instance_id: ci._id.toString(),
          role: 'teacher',
          state: 'active',
          primary: true,
          start_date: '2026-01-15',
          end_date: '2026-06-15',
        });

      expect(res.status).toBe(201);
      expect(res.body.role).toBe('teacher');
      expect(res.body.primary).toBe(true);
      expect(res.body.start_date).toBeDefined();
      expect(res.body.end_date).toBeDefined();
    });

    it('should return 404 when class_instance_id not found in school', async () => {
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const fakeId = new mongoose.Types.ObjectId();

      const res = await request
        .post('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          person_id: student._id.toString(),
          class_instance_id: fakeId.toString(),
          role: 'student',
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/class instance not found/i);
    });

    it('should return 404 when person_id not found in school', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const fakeId = new mongoose.Types.ObjectId();

      const res = await request
        .post('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          person_id: fakeId.toString(),
          class_instance_id: ci._id.toString(),
          role: 'student',
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/person not found/i);
    });

    it('should return 409 when enrollment already exists (duplicate)', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .post('/api/enrollments')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          person_id: student._id.toString(),
          class_instance_id: ci._id.toString(),
          role: 'student',
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already exists/i);
    });
  });

  // ============================================================
  // PATCH /:id — update enrollment
  // ============================================================

  describe('PATCH /api/enrollments/:id', () => {
    it('should return 404 when enrollment not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .patch(`/api/enrollments/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ role: 'teacher' });

      expect(res.status).toBe(404);
    });

    it('should return 403 when enrollment class belongs to different school', async () => {
      const otherSchoolId = new mongoose.Types.ObjectId();
      const ci = await createClassInstance({ school_id: otherSchoolId });
      const student = await createUser({ user_type: 'student', school_id: otherSchoolId });
      const enrollment = await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .patch(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ state: 'dropped' });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/access denied/i);
    });

    it('should return 403 when enrollment is EdLink-managed (not overridden)', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const enrollment = await createEnrollment({
        person_id: student._id,
        class_instance_id: ci._id,
        role: 'student',
        is_edlink_managed: true,
      });

      const res = await request
        .patch(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ state: 'dropped' });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/edlink/i);
    });

    it('should return 200 updating role, state, primary', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const enrollment = await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .patch(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ role: 'teaching_assistant', state: 'inactive', primary: false });

      expect(res.status).toBe(200);
      expect(res.body.role).toBe('teaching_assistant');
      expect(res.body.state).toBe('inactive');
      expect(res.body.primary).toBe(false);
    });

    it('should return 200 updating start_date and end_date', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const enrollment = await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .patch(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ start_date: '2026-02-01', end_date: '2026-06-30' });

      expect(res.status).toBe(200);
      expect(res.body.start_date).toBeDefined();
      expect(res.body.end_date).toBeDefined();
    });
  });

  // ============================================================
  // DELETE /:id — delete enrollment
  // ============================================================

  describe('DELETE /api/enrollments/:id', () => {
    it('should return 404 when enrollment not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .delete(`/api/enrollments/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 403 when enrollment class belongs to different school', async () => {
      const otherSchoolId = new mongoose.Types.ObjectId();
      const ci = await createClassInstance({ school_id: otherSchoolId });
      const student = await createUser({ user_type: 'student', school_id: otherSchoolId });
      const enrollment = await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .delete(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
    });

    it('should return 403 when enrollment is EdLink-managed (not overridden)', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const enrollment = await createEnrollment({
        person_id: student._id,
        class_instance_id: ci._id,
        role: 'student',
        is_edlink_managed: true,
      });

      const res = await request
        .delete(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/edlink/i);
    });

    it('should return 204 and delete enrollment successfully', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const enrollment = await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .delete(`/api/enrollments/${enrollment._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(204);

      // Verify removal
      const found = await Enrollment.findById(enrollment._id);
      expect(found).toBeNull();
    });
  });

  // ============================================================
  // POST /bulk — bulk enrollment
  // ============================================================

  describe('POST /api/enrollments/bulk', () => {
    it('should return 400 when class_instance_id or person_ids missing', async () => {
      const res = await request
        .post('/api/enrollments/bulk')
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/class_instance_id/i);
    });

    it('should return 400 when person_ids is empty array', async () => {
      const ci = await createClassInstance({ school_id: school._id });

      const res = await request
        .post('/api/enrollments/bulk')
        .set('Authorization', `Bearer ${token()}`)
        .send({ class_instance_id: ci._id.toString(), person_ids: [] });

      expect(res.status).toBe(400);
    });

    it('should return 404 when class not found in school', async () => {
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const fakeId = new mongoose.Types.ObjectId();

      const res = await request
        .post('/api/enrollments/bulk')
        .set('Authorization', `Bearer ${token()}`)
        .send({ class_instance_id: fakeId.toString(), person_ids: [student._id.toString()] });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/class instance not found/i);
    });

    it('should return 404 when one or more people not found in school', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const fakeId = new mongoose.Types.ObjectId();

      const res = await request
        .post('/api/enrollments/bulk')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          class_instance_id: ci._id.toString(),
          person_ids: [student._id.toString(), fakeId.toString()],
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/one or more people not found/i);
    });

    it('should return 201 bulk creating enrollments with created and skipped counts', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const s1 = await createUser({ user_type: 'student', school_id: school._id });
      const s2 = await createUser({ user_type: 'student', school_id: school._id });

      const res = await request
        .post('/api/enrollments/bulk')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          class_instance_id: ci._id.toString(),
          person_ids: [s1._id.toString(), s2._id.toString()],
        });

      expect(res.status).toBe(201);
      expect(res.body.created).toBe(2);
      expect(res.body.skipped).toBe(0);
      expect(res.body.enrollments).toHaveLength(2);
    });

    it('should skip already-enrolled people (partial success)', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const s1 = await createUser({ user_type: 'student', school_id: school._id });
      const s2 = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: s1._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .post('/api/enrollments/bulk')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          class_instance_id: ci._id.toString(),
          person_ids: [s1._id.toString(), s2._id.toString()],
        });

      expect(res.status).toBe(201);
      expect(res.body.created).toBe(1);
      expect(res.body.skipped).toBe(1);
    });

    it('should return 409 when all people are already enrolled', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const s1 = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: s1._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .post('/api/enrollments/bulk')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          class_instance_id: ci._id.toString(),
          person_ids: [s1._id.toString()],
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already enrolled/i);
    });
  });

  // ============================================================
  // GET /available-students/:classInstanceId
  // ============================================================

  describe('GET /api/enrollments/available-students/:classInstanceId', () => {
    it('should return 200 with active students not enrolled in the class', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const enrolled = await createUser({ user_type: 'student', school_id: school._id, first_name: 'Enrolled' });
      const available = await createUser({ user_type: 'student', school_id: school._id, first_name: 'Available' });
      await createEnrollment({ person_id: enrolled._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .get(`/api/enrollments/available-students/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].first_name).toBe('Available');
    });

    it('should exclude already-enrolled students from results', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const s1 = await createUser({ user_type: 'student', school_id: school._id });
      const s2 = await createUser({ user_type: 'student', school_id: school._id });
      const s3 = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: s1._id, class_instance_id: ci._id, role: 'student' });
      await createEnrollment({ person_id: s2._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .get(`/api/enrollments/available-students/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0]._id).toBe(s3._id.toString());
    });

    it('should return empty array when all students are enrolled', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .get(`/api/enrollments/available-students/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should return 404 when class not found in school', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .get(`/api/enrollments/available-students/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });
  });

  // ============================================================
  // Invalid ObjectId format
  // ============================================================

  describe('Invalid ObjectId format', () => {
    it('should return 400 for GET /:id with invalid ObjectId', async () => {
      const res = await request
        .get('/api/enrollments/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for PATCH /:id with invalid ObjectId', async () => {
      const res = await request
        .patch('/api/enrollments/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`)
        .send({ role: 'teacher' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for DELETE /:id with invalid ObjectId', async () => {
      const res = await request
        .delete('/api/enrollments/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for GET /by-class with invalid ObjectId', async () => {
      const res = await request
        .get('/api/enrollments/by-class/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for GET /by-person with invalid ObjectId', async () => {
      const res = await request
        .get('/api/enrollments/by-person/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });
  });
});

const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken } = require('../helpers/auth');
const {
  createTestSchoolWithAdmin,
  createFullClassSetup,
  createClassInstance,
  createEnrollment,
  createPeriod,
  createCourse,
  createSession,
  createUser,
} = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const Enrollment = require('../../models/Enrollment');
const ClassInstance = require('../../models/ClassInstance');
const mongoose = require('mongoose');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Class Instance Routes - /api/class-instances', () => {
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
      const res = await request.get('/api/class-instances');
      expect(res.status).toBe(401);
    });

    it('should return 403 for a teacher token', async () => {
      const t = teacherToken({ schoolId: school.school_id });
      const res = await request
        .get('/api/class-instances')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });

    it('should return 403 for a student token', async () => {
      const t = studentToken({ schoolId: school.school_id });
      const res = await request
        .get('/api/class-instances')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  // ============================================================
  // GET / — list all class instances
  // ============================================================

  describe('GET /api/class-instances', () => {
    it('should return 200 with enriched classes (student_count, teachers)', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Math 101' });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const teacher = await createUser({ user_type: 'teacher', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });
      await createEnrollment({ person_id: teacher._id, class_instance_id: ci._id, role: 'teacher' });

      const res = await request
        .get('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].student_count).toBe(1);
      expect(res.body[0].teachers).toHaveLength(1);
      expect(res.body[0].teachers[0].name).toContain('Test');
    });

    it('should return empty array when no classes exist', async () => {
      const res = await request
        .get('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should only return classes for the admin school (multi-tenancy)', async () => {
      await createClassInstance({ school_id: school._id, name: 'Our Class' });
      await createClassInstance({ school_id: new mongoose.Types.ObjectId(), name: 'Other School Class' });

      const res = await request
        .get('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('Our Class');
    });

    it('should populate course_id, session_ids, period_ids', async () => {
      const course = await createCourse({ school_id: school._id });
      const session = await createSession({ school_id: school._id });
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      await createClassInstance({
        school_id: school._id,
        name: 'Populated Class',
        course_id: course._id,
        session_ids: [session._id],
        period_ids: [period._id],
      });

      const res = await request
        .get('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body[0].course_id).toBeDefined();
      expect(res.body[0].course_id.name).toBe('Test Course');
      expect(res.body[0].session_ids).toHaveLength(1);
      expect(res.body[0].session_ids[0].name).toBe('Test Session');
      expect(res.body[0].period_ids).toHaveLength(1);
      expect(res.body[0].period_ids[0].name).toBe('Period 1');
    });
  });

  // ============================================================
  // GET /sessions
  // ============================================================

  describe('GET /api/class-instances/sessions', () => {
    it('should return 200 with sessions for the school', async () => {
      await createSession({ school_id: school._id, name: 'Fall 2026' });
      await createSession({ school_id: school._id, name: 'Spring 2027', start_date: new Date('2027-01-01'), end_date: new Date('2027-06-30') });

      const res = await request
        .get('/api/class-instances/sessions')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
    });

    it('should return empty array when no sessions exist', async () => {
      const res = await request
        .get('/api/class-instances/sessions')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should include is_active flag on sessions', async () => {
      await createSession({ school_id: school._id, name: 'Some Session' });

      const res = await request
        .get('/api/class-instances/sessions')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body[0]).toHaveProperty('is_active');
    });
  });

  // ============================================================
  // GET /:id — single class instance
  // ============================================================

  describe('GET /api/class-instances/:id', () => {
    it('should return 200 with populated class instance', async () => {
      const course = await createCourse({ school_id: school._id });
      const session = await createSession({ school_id: school._id });
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      const ci = await createClassInstance({
        school_id: school._id,
        name: 'Detail Class',
        course_id: course._id,
        session_ids: [session._id],
        period_ids: [period._id],
      });

      const res = await request
        .get(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Detail Class');
      expect(res.body.course_id.name).toBe('Test Course');
      expect(res.body.session_ids).toHaveLength(1);
      expect(res.body.period_ids).toHaveLength(1);
    });

    it('should return 404 when class not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .get(`/api/class-instances/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 404 when class belongs to different school', async () => {
      const ci = await createClassInstance({ school_id: new mongoose.Types.ObjectId(), name: 'Other' });

      const res = await request
        .get(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });
  });

  // ============================================================
  // GET /:id/roster
  // ============================================================

  describe('GET /api/class-instances/:id/roster', () => {
    it('should return 200 with students and teachers separated by role', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Roster Class' });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const teacher = await createUser({ user_type: 'teacher', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });
      await createEnrollment({ person_id: teacher._id, class_instance_id: ci._id, role: 'teacher' });

      const res = await request
        .get(`/api/class-instances/${ci._id}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.students).toHaveLength(1);
      expect(res.body.teachers).toHaveLength(1);
    });

    it('should include total_students and total_teachers counts', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Count Class' });
      const s1 = await createUser({ user_type: 'student', school_id: school._id });
      const s2 = await createUser({ user_type: 'student', school_id: school._id });
      const t1 = await createUser({ user_type: 'teacher', school_id: school._id });
      await createEnrollment({ person_id: s1._id, class_instance_id: ci._id, role: 'student' });
      await createEnrollment({ person_id: s2._id, class_instance_id: ci._id, role: 'student' });
      await createEnrollment({ person_id: t1._id, class_instance_id: ci._id, role: 'teacher' });

      const res = await request
        .get(`/api/class-instances/${ci._id}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.total_students).toBe(2);
      expect(res.body.total_teachers).toBe(1);
    });

    it('should return 404 when class not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .get(`/api/class-instances/${fakeId}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 404 when class belongs to different school', async () => {
      const ci = await createClassInstance({ school_id: new mongoose.Types.ObjectId(), name: 'Other' });

      const res = await request
        .get(`/api/class-instances/${ci._id}/roster`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });
  });

  // ============================================================
  // POST / — create class instance
  // ============================================================

  describe('POST /api/class-instances', () => {
    it('should return 400 when name is missing', async () => {
      const res = await request
        .post('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/name/i);
    });

    it('should return 201 creating class with just name', async () => {
      const res = await request
        .post('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Simple Class' });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe('Simple Class');
      expect(res.body.school_id).toBe(school._id.toString());
    });

    it('should return 201 creating class with course, sessions, periods', async () => {
      const course = await createCourse({ school_id: school._id });
      const session = await createSession({ school_id: school._id });
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });

      const res = await request
        .post('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          name: 'Full Class',
          course_id: course._id.toString(),
          session_ids: [session._id.toString()],
          period_ids: [period._id.toString()],
        });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe('Full Class');
      expect(res.body.course_id).toBeDefined();
      expect(res.body.session_ids).toHaveLength(1);
      expect(res.body.period_ids).toHaveLength(1);
    });

    it('should return 404 when course_id references non-existent course', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .post('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Bad Course', course_id: fakeId.toString() });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/course not found/i);
    });

    it('should return 404 when session_ids references non-existent session', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .post('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Bad Session', session_ids: [fakeId.toString()] });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/session/i);
    });

    it('should return 404 when period_ids references non-existent period', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .post('/api/class-instances')
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Bad Period', period_ids: [fakeId.toString()] });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/period/i);
    });
  });

  // ============================================================
  // PATCH /:id — update class instance
  // ============================================================

  describe('PATCH /api/class-instances/:id', () => {
    it('should return 404 when class not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .patch(`/api/class-instances/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated' });

      expect(res.status).toBe(404);
    });

    it('should return 404 when class belongs to different school', async () => {
      const ci = await createClassInstance({ school_id: new mongoose.Types.ObjectId(), name: 'Other' });

      const res = await request
        .patch(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated' });

      expect(res.status).toBe(404);
    });

    it('should return 403 when class is EdLink-managed', async () => {
      const ci = await createClassInstance({
        school_id: school._id,
        name: 'EdLink Class',
        is_edlink_managed: true,
        is_manual_override: false,
      });

      const res = await request
        .patch(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Try Update' });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/edlink/i);
    });

    it('should return 200 updating name, description, state', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Original' });

      const res = await request
        .patch(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated', description: 'New desc', state: 'archived' });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Updated');
      expect(res.body.description).toBe('New desc');
      expect(res.body.state).toBe('archived');
    });

    it('should return 200 updating period_ids and session_ids', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Link Class' });
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      const session = await createSession({ school_id: school._id });

      const res = await request
        .patch(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({
          period_ids: [period._id.toString()],
          session_ids: [session._id.toString()],
        });

      expect(res.status).toBe(200);
      expect(res.body.period_ids).toHaveLength(1);
      expect(res.body.session_ids).toHaveLength(1);
    });
  });

  // ============================================================
  // DELETE /:id — delete class instance
  // ============================================================

  describe('DELETE /api/class-instances/:id', () => {
    it('should return 404 when class not found', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .delete(`/api/class-instances/${fakeId}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 404 when class belongs to different school', async () => {
      const ci = await createClassInstance({ school_id: new mongoose.Types.ObjectId(), name: 'Other' });

      const res = await request
        .delete(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(404);
    });

    it('should return 403 when class is EdLink-managed', async () => {
      const ci = await createClassInstance({
        school_id: school._id,
        name: 'EdLink Class',
        is_edlink_managed: true,
        is_manual_override: false,
      });

      const res = await request
        .delete(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/edlink/i);
    });

    it('should return 204 deleting class successfully', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'Delete Me' });

      const res = await request
        .delete(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(204);

      // Verify it's gone
      const found = await ClassInstance.findById(ci._id);
      expect(found).toBeNull();
    });

    it('should also delete associated enrollments', async () => {
      const ci = await createClassInstance({ school_id: school._id, name: 'With Enrollments' });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });

      const res = await request
        .delete(`/api/class-instances/${ci._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(204);

      const enrollments = await Enrollment.find({ class_instance_id: ci._id });
      expect(enrollments).toHaveLength(0);
    });
  });

  // ============================================================
  // POST /bulk-assign
  // ============================================================

  describe('POST /api/class-instances/bulk-assign', () => {
    it('should return 400 when class_ids missing or empty', async () => {
      const res = await request
        .post('/api/class-instances/bulk-assign')
        .set('Authorization', `Bearer ${token()}`)
        .send({ period_ids: [] });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/class_ids/i);
    });

    it('should return 400 when period_ids missing', async () => {
      const ci = await createClassInstance({ school_id: school._id });

      const res = await request
        .post('/api/class-instances/bulk-assign')
        .set('Authorization', `Bearer ${token()}`)
        .send({ class_ids: [ci._id.toString()] });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/period_ids/i);
    });

    it('should return 404 when class not found in school', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request
        .post('/api/class-instances/bulk-assign')
        .set('Authorization', `Bearer ${token()}`)
        .send({ class_ids: [fakeId.toString()], period_ids: [] });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/class/i);
    });

    it('should return 404 when period not found', async () => {
      const ci = await createClassInstance({ school_id: school._id });
      const fakeId = new mongoose.Types.ObjectId();

      const res = await request
        .post('/api/class-instances/bulk-assign')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          class_ids: [ci._id.toString()],
          period_ids: [fakeId.toString()],
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/period/i);
    });

    it('should return 200 bulk assigning periods to classes', async () => {
      const ci1 = await createClassInstance({ school_id: school._id, name: 'Class A' });
      const ci2 = await createClassInstance({ school_id: school._id, name: 'Class B' });
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });

      const res = await request
        .post('/api/class-instances/bulk-assign')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          class_ids: [ci1._id.toString(), ci2._id.toString()],
          period_ids: [period._id.toString()],
        });

      expect(res.status).toBe(200);
      expect(res.body.modified_count).toBe(2);
      expect(res.body.matched_count).toBe(2);

      // Verify the assignment persisted
      const updated = await ClassInstance.findById(ci1._id);
      expect(updated.period_ids.map(p => p.toString())).toContain(period._id.toString());
    });
  });

  // ============================================================
  // GET /by-session/:sessionId
  // ============================================================

  describe('GET /api/class-instances/by-session/:sessionId', () => {
    it('should return 200 with classes in that session', async () => {
      const session = await createSession({ school_id: school._id });
      await createClassInstance({
        school_id: school._id,
        name: 'In Session',
        session_ids: [session._id],
        state: 'active',
      });

      const res = await request
        .get(`/api/class-instances/by-session/${session._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('In Session');
    });

    it('should return empty array when no classes match', async () => {
      const session = await createSession({ school_id: school._id });

      const res = await request
        .get(`/api/class-instances/by-session/${session._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should only return active state classes', async () => {
      const session = await createSession({ school_id: school._id });
      await createClassInstance({
        school_id: school._id,
        name: 'Active',
        session_ids: [session._id],
        state: 'active',
      });
      await createClassInstance({
        school_id: school._id,
        name: 'Archived',
        session_ids: [session._id],
        state: 'archived',
      });

      const res = await request
        .get(`/api/class-instances/by-session/${session._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('Active');
    });
  });

  // ============================================================
  // GET /by-period/:periodId
  // ============================================================

  describe('GET /api/class-instances/by-period/:periodId', () => {
    it('should return 200 with classes for that period', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      await createClassInstance({
        school_id: school._id,
        name: 'In Period',
        period_ids: [period._id],
        state: 'active',
      });

      const res = await request
        .get(`/api/class-instances/by-period/${period._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('In Period');
    });

    it('should return empty array when no match', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });

      const res = await request
        .get(`/api/class-instances/by-period/${period._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should respect sessionId query param filter', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      const session1 = await createSession({ school_id: school._id, name: 'Fall' });
      const session2 = await createSession({ school_id: school._id, name: 'Spring', start_date: new Date('2027-01-01'), end_date: new Date('2027-06-30') });
      await createClassInstance({
        school_id: school._id,
        name: 'Fall Class',
        period_ids: [period._id],
        session_ids: [session1._id],
        state: 'active',
      });
      await createClassInstance({
        school_id: school._id,
        name: 'Spring Class',
        period_ids: [period._id],
        session_ids: [session2._id],
        state: 'active',
      });

      const res = await request
        .get(`/api/class-instances/by-period/${period._id}?sessionId=${session1._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('Fall Class');
    });

    it('should only return active state classes', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      await createClassInstance({
        school_id: school._id,
        name: 'Active',
        period_ids: [period._id],
        state: 'active',
      });
      await createClassInstance({
        school_id: school._id,
        name: 'Inactive',
        period_ids: [period._id],
        state: 'inactive',
      });

      const res = await request
        .get(`/api/class-instances/by-period/${period._id}`)
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('Active');
    });
  });

  // ============================================================
  // GET /roster-by-period
  // ============================================================

  describe('GET /api/class-instances/roster-by-period', () => {
    it('should return 200 with periods and nested classes with enrollment data', async () => {
      const period = await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        type: 'class',
        is_active: true,
      });
      const ci = await createClassInstance({
        school_id: school._id,
        name: 'Roster Period Class',
        period_ids: [period._id],
        state: 'active',
      });
      const student = await createUser({ user_type: 'student', school_id: school._id });
      const teacher = await createUser({ user_type: 'teacher', school_id: school._id });
      await createEnrollment({ person_id: student._id, class_instance_id: ci._id, role: 'student' });
      await createEnrollment({ person_id: teacher._id, class_instance_id: ci._id, role: 'teacher' });

      const res = await request
        .get('/api/class-instances/roster-by-period')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.length).toBeGreaterThanOrEqual(1);

      const periodData = res.body.find(p => p._id.toString() === period._id.toString());
      expect(periodData).toBeDefined();
      expect(periodData.classes).toHaveLength(1);
      expect(periodData.classes[0].student_count).toBe(1);
      expect(periodData.classes[0].teacher_count).toBe(1);
    });

    it('should only return instructional periods (type=class)', async () => {
      await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        type: 'class',
        is_active: true,
        name: 'Instructional',
      });
      await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        type: 'lunch',
        is_active: true,
        name: 'Lunch Break',
      });

      const res = await request
        .get('/api/class-instances/roster-by-period')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      const names = res.body.map(p => p.name);
      expect(names).toContain('Instructional');
      expect(names).not.toContain('Lunch Break');
    });

    it('should return empty classes array for periods with no matching classes', async () => {
      await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        type: 'class',
        is_active: true,
        name: 'Empty Period',
      });

      const res = await request
        .get('/api/class-instances/roster-by-period')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.length).toBeGreaterThanOrEqual(1);
      expect(res.body[0].classes).toEqual([]);
      expect(res.body[0].class_count).toBe(0);
    });
  });

  // ============================================================
  // Invalid ObjectId format
  // ============================================================

  describe('Invalid ObjectId format', () => {
    it('should return 400 for GET /:id with invalid ObjectId', async () => {
      const res = await request
        .get('/api/class-instances/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for GET /:id/roster with invalid ObjectId', async () => {
      const res = await request
        .get('/api/class-instances/not-a-valid-id/roster')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for PATCH /:id with invalid ObjectId', async () => {
      const res = await request
        .patch('/api/class-instances/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`)
        .send({ name: 'Updated' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });

    it('should return 400 for DELETE /:id with invalid ObjectId', async () => {
      const res = await request
        .delete('/api/class-instances/not-a-valid-id')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid.*format/i);
    });
  });
});

const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const AuditLog = require('../../models/AuditLog');
const School = require('../../models/School');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Admin School Settings Routes - /api/admin/school-settings', () => {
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
      ...overrides,
    });
  }

  describe('Auth', () => {
    it('should return 401 without token', async () => {
      const res = await request.get('/api/admin/school-settings');
      expect(res.status).toBe(401);
    });

    it('should return 403 for non-admin', async () => {
      const t = teacherToken({ schoolMongoId: school._id.toString() });
      const res = await request
        .get('/api/admin/school-settings')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  describe('GET /', () => {
    it('should return 200 with hasSchool false when no schoolMongoId', async () => {
      const t = token({ schoolMongoId: null });
      const res = await request
        .get('/api/admin/school-settings')
        .set('Authorization', `Bearer ${t}`);

      expect(res.status).toBe(200);
      expect(res.body.hasSchool).toBe(false);
    });

    it('should return 200 with school settings and hasSchool true', async () => {
      const res = await request
        .get('/api/admin/school-settings')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.hasSchool).toBe(true);
      expect(res.body.school_name).toBe('Test High School');
      expect(res.body.timezone).toBe('America/New_York');
      expect(res.body.school_hours_start).toBe('08:00');
      expect(res.body.school_hours_end).toBe('15:00');
    });

    it('should populate district name', async () => {
      const res = await request
        .get('/api/admin/school-settings')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.district_id).toBeDefined();
      expect(res.body.district_id.district_name).toBe('Test District');
    });
  });

  describe('PUT /', () => {
    it('should return 400 when no schoolMongoId', async () => {
      const t = token({ schoolMongoId: null });
      const res = await request
        .put('/api/admin/school-settings')
        .set('Authorization', `Bearer ${t}`)
        .send({ timezone: 'America/Chicago' });

      expect(res.status).toBe(400);
    });

    it('should return 200 and update school hours and timezone', async () => {
      const res = await request
        .put('/api/admin/school-settings')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          timezone: 'America/Chicago',
          school_hours_start: '07:30',
          school_hours_end: '14:30',
        });

      expect(res.status).toBe(200);
      expect(res.body.timezone).toBe('America/Chicago');
      expect(res.body.school_hours_start).toBe('07:30');
      expect(res.body.school_hours_end).toBe('14:30');
    });

    it('should update teacher settings', async () => {
      const res = await request
        .put('/api/admin/school-settings')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          teacher_allow_custom_policies: true,
          teacher_allow_full_access_exceptions: false,
          teacher_max_exception_duration_minutes: 30,
          teacher_max_exceptions_per_day: 5,
        });

      expect(res.status).toBe(200);
      const updated = await School.findById(school._id);
      expect(updated.teacher_allow_custom_policies).toBe(true);
      expect(updated.teacher_allow_full_access_exceptions).toBe(false);
      expect(updated.teacher_max_exception_duration_minutes).toBe(30);
      expect(updated.teacher_max_exceptions_per_day).toBe(5);
    });

    it('should create an audit log entry', async () => {
      await request
        .put('/api/admin/school-settings')
        .set('Authorization', `Bearer ${token()}`)
        .send({ timezone: 'America/Denver' });

      const logs = await AuditLog.find({ school_id: school._id });
      expect(logs.length).toBe(1);
      expect(logs[0].action_type).toBe('ADMIN_UPDATE_SCHOOL_SETTINGS');
      expect(logs[0].details.changes.timezone).toBe('America/Denver');
    });
  });
});

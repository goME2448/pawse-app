const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const AuditLog = require('../../models/AuditLog');
const School = require('../../models/School');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Admin Reporting Routes - /api/reporting', () => {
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
      const res = await request.get('/api/reporting/dashboard-data');
      expect(res.status).toBe(401);
    });

    it('should return 403 for teacher', async () => {
      const t = teacherToken({ schoolMongoId: school._id.toString() });
      const res = await request
        .get('/api/reporting/dashboard-data')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  describe('GET /dashboard-data', () => {
    it('should return 200 with dashboard metrics', async () => {
      const res = await request
        .get('/api/reporting/dashboard-data')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.totalStudents).toBeDefined();
      expect(res.body.totalTeachers).toBeDefined();
      expect(res.body.totalClasses).toBeDefined();
      expect(res.body.complianceRate).toBeDefined();
      expect(res.body.todaysTeacherExceptions).toBeDefined();
      expect(res.body.schoolActivityLog).toBeDefined();
    });

    it('should return zero counts for empty school', async () => {
      const res = await request
        .get('/api/reporting/dashboard-data')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.totalStudents).toBe(0);
      expect(res.body.totalTeachers).toBe(0);
      expect(res.body.totalClasses).toBe(0);
      expect(res.body.complianceRate).toBe(100);
    });

    it('should count active students and teachers', async () => {
      await createUser({ user_type: 'student', school_id: school._id, account_status: 'active' });
      await createUser({ user_type: 'student', school_id: school._id, account_status: 'active' });
      await createUser({ user_type: 'teacher', school_id: school._id, account_status: 'active' });

      const res = await request
        .get('/api/reporting/dashboard-data')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.totalStudents).toBe(2);
      expect(res.body.totalTeachers).toBe(1);
    });
  });

  describe('GET /exception-stats', () => {
    it('should return 200 with exception counts', async () => {
      const res = await request
        .get('/api/reporting/exception-stats')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.exceptionsToday).toBe(0);
      expect(res.body.exceptionsThisWeek).toBe(0);
      expect(res.body.allowAllCount).toBe(0);
      expect(res.body.allowSpecificCount).toBe(0);
    });

    it('should count audit log exception entries', async () => {
      await new AuditLog({
        performing_user_id: admin._id,
        school_id: school._id,
        action_type: 'GRANT_INDIVIDUAL_EXCEPTION',
        details: { exception_type: 'allow_all' },
        timestamp_utc: new Date(),
      }).save();

      const res = await request
        .get('/api/reporting/exception-stats')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.exceptionsToday).toBe(1);
      expect(res.body.exceptionsThisWeek).toBe(1);
      expect(res.body.allowAllCount).toBe(1);
    });
  });

  describe('GET /audit-logs', () => {
    it('should return 200 with logs and action types', async () => {
      const res = await request
        .get('/api/reporting/audit-logs')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.logs).toBeDefined();
      expect(Array.isArray(res.body.logs)).toBe(true);
      expect(res.body.actionTypes).toBeDefined();
      expect(Array.isArray(res.body.actionTypes)).toBe(true);
    });

    it('should return logs for default 7d range', async () => {
      await new AuditLog({
        performing_user_id: admin._id,
        school_id: school._id,
        action_type: 'ADMIN_LOGIN_SUCCESS',
        timestamp_utc: new Date(),
      }).save();

      const res = await request
        .get('/api/reporting/audit-logs')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.logs.length).toBe(1);
    });

    it('should filter by action type', async () => {
      await new AuditLog({
        performing_user_id: admin._id,
        school_id: school._id,
        action_type: 'ADMIN_LOGIN_SUCCESS',
        timestamp_utc: new Date(),
      }).save();
      await new AuditLog({
        performing_user_id: admin._id,
        school_id: school._id,
        action_type: 'LOGIN_FAILED',
        timestamp_utc: new Date(),
      }).save();

      const res = await request
        .get('/api/reporting/audit-logs?actionType=LOGIN_FAILED')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.logs.length).toBe(1);
      expect(res.body.logs[0].action_type).toBe('LOGIN_FAILED');
    });

    it('should support custom date range', async () => {
      await new AuditLog({
        performing_user_id: admin._id,
        school_id: school._id,
        action_type: 'ADMIN_LOGIN_SUCCESS',
        timestamp_utc: new Date('2026-01-15'),
      }).save();

      const res = await request
        .get('/api/reporting/audit-logs?range=custom&startDate=2026-01-01&endDate=2026-01-31')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.logs.length).toBe(1);
    });
  });
});

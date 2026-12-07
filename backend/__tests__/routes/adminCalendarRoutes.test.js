const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createPeriod, createDay, createCalendar } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const Day = require('../../models/Day');
const Period = require('../../models/Period');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Admin Calendar Routes - /api/admin/calendar', () => {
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
      const res = await request.get('/api/admin/calendar?start_date=2026-01-01&end_date=2026-01-31');
      expect(res.status).toBe(401);
    });

    it('should return 403 for teacher', async () => {
      const t = teacherToken({ schoolMongoId: school._id.toString() });
      const res = await request
        .get('/api/admin/calendar?start_date=2026-01-01&end_date=2026-01-31')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  describe('GET / (calendar view)', () => {
    it('should return 400 when missing date params', async () => {
      const res = await request
        .get('/api/admin/calendar')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
    });

    it('should return 400 for invalid date format', async () => {
      const res = await request
        .get('/api/admin/calendar?start_date=not-a-date&end_date=2026-01-31')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
    });

    it('should return 200 with empty array when no days exist', async () => {
      const res = await request
        .get('/api/admin/calendar?start_date=2026-01-01&end_date=2026-01-31')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('should return days in date range with populated periods', async () => {
      const period = await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        name: 'Period 1',
        start_time: '08:00',
        end_time: '08:50',
      });
      const calendar = await createCalendar({ school_id: school._id });
      await createDay({
        school_id: school._id,
        calendar_id: calendar._id,
        date: new Date('2026-03-15'),
        period_ids: [period._id],
        flags: [],
      });

      const res = await request
        .get('/api/admin/calendar?start_date=2026-03-01&end_date=2026-03-31')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.length).toBe(1);
      expect(res.body[0].period_ids.length).toBe(1);
      expect(res.body[0].period_ids[0].name).toBe('Period 1');
      expect(res.body[0].period_count).toBe(1);
    });
  });

  describe('POST /populate', () => {
    it('should return 400 when missing required fields', async () => {
      const res = await request
        .post('/api/admin/calendar/populate')
        .set('Authorization', `Bearer ${token()}`)
        .send({ scheduleType: 'same_daily' });
      expect(res.status).toBe(400);
    });

    it('should return 400 when no periods exist for school', async () => {
      const res = await request
        .post('/api/admin/calendar/populate')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          scheduleType: 'same_daily',
          startDate: '2026-03-02',
          endDate: '2026-03-06',
        });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/no periods/i);
    });

    it('should return 400 for invalid date range', async () => {
      const res = await request
        .post('/api/admin/calendar/populate')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          scheduleType: 'same_daily',
          startDate: '2026-03-06',
          endDate: '2026-03-02',
        });
      expect(res.status).toBe(400);
    });

    it('should return 201 and populate calendar with same_daily schedule', async () => {
      await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        name: 'Period 1',
        day_type: 'all',
      });

      const res = await request
        .post('/api/admin/calendar/populate')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          scheduleType: 'same_daily',
          startDate: '2026-03-02',
          endDate: '2026-03-06',
        });

      expect(res.status).toBe(201);
      expect(res.body.days_created).toBeGreaterThan(0);
      expect(res.body.schedule_type).toBe('same_daily');
    });
  });

  describe('POST /bulk-edit', () => {
    it('should return 400 when updates object is missing', async () => {
      const res = await request
        .post('/api/admin/calendar/bulk-edit')
        .set('Authorization', `Bearer ${token()}`)
        .send({});
      expect(res.status).toBe(400);
    });

    it('should return 200 and update days in date range', async () => {
      const calendar = await createCalendar({ school_id: school._id });
      await createDay({
        school_id: school._id,
        calendar_id: calendar._id,
        date: new Date('2026-04-01'),
        flags: [],
      });

      const res = await request
        .post('/api/admin/calendar/bulk-edit')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          dateRange: { start: '2026-04-01', end: '2026-04-30' },
          updates: { day_type: 'a' },
        });

      expect(res.status).toBe(200);
      expect(res.body.modified_count).toBeGreaterThanOrEqual(1);
    });
  });

  describe('GET /day/:date', () => {
    it('should return 404 when day not found', async () => {
      const res = await request
        .get('/api/admin/calendar/day/2026-07-04')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(404);
    });

    it('should return 400 for invalid date', async () => {
      const res = await request
        .get('/api/admin/calendar/day/not-a-date')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(400);
    });
  });

  describe('PATCH /day/:dayId', () => {
    it('should return 200 and update day', async () => {
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      const calendar = await createCalendar({ school_id: school._id });
      const day = await createDay({
        school_id: school._id,
        calendar_id: calendar._id,
        date: new Date('2026-05-01'),
        period_ids: [period._id],
        flags: [],
      });

      const res = await request
        .patch(`/api/admin/calendar/day/${day._id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ day_type: 'b', flags: ['modified'] });

      expect(res.status).toBe(200);
      expect(res.body.day_type).toBe('b');
      expect(res.body.is_manual_override).toBe(true);
    });

    it('should return 404 for non-existent day', async () => {
      const res = await request
        .patch('/api/admin/calendar/day/000000000000000000000000')
        .set('Authorization', `Bearer ${token()}`)
        .send({ day_type: 'a' });
      expect(res.status).toBe(404);
    });
  });

  describe('DELETE /clear', () => {
    it('should return 200 and delete manually created days', async () => {
      const calendar = await createCalendar({ school_id: school._id });
      await createDay({
        school_id: school._id,
        calendar_id: calendar._id,
        date: new Date('2026-06-01'),
        is_manual_override: true,
        flags: [],
      });
      await createDay({
        school_id: school._id,
        calendar_id: calendar._id,
        date: new Date('2026-06-02'),
        is_manual_override: true,
        flags: [],
      });

      const res = await request
        .delete('/api/admin/calendar/clear')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.deleted_count).toBe(2);

      const remaining = await Day.countDocuments({ school_id: school._id });
      expect(remaining).toBe(0);
    });

    it('should not delete EdLink-managed days', async () => {
      const calendar = await createCalendar({ school_id: school._id });
      await createDay({
        school_id: school._id,
        calendar_id: calendar._id,
        date: new Date('2026-06-03'),
        is_manual_override: false,
        is_edlink_managed: true,
        flags: [],
      });

      const res = await request
        .delete('/api/admin/calendar/clear')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.deleted_count).toBe(0);

      const remaining = await Day.countDocuments({ school_id: school._id });
      expect(remaining).toBe(1);
    });
  });
});

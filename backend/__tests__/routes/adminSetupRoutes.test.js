const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createPeriod, createClassInstance } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const Period = require('../../models/Period');
const Day = require('../../models/Day');
const School = require('../../models/School');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Admin Setup Routes - /api/admin/setup', () => {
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
      const res = await request.get('/api/admin/setup/data');
      expect(res.status).toBe(401);
    });

    it('should return 403 for teacher', async () => {
      const t = teacherToken({ schoolMongoId: school._id.toString() });
      const res = await request
        .get('/api/admin/setup/data')
        .set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
    });
  });

  describe('GET /data', () => {
    it('should return 200 with empty schedule data when no periods exist', async () => {
      const res = await request
        .get('/api/admin/setup/data')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.periodLibrary).toBeDefined();
      expect(res.body.data.bellSchedules).toBeDefined();
      // Default passing and lunch should always be present
      expect(res.body.data.periodLibrary.length).toBeGreaterThanOrEqual(2);
    });

    it('should return existing manual periods in response', async () => {
      await createPeriod({
        school_id: school._id,
        school_ids: [school._id],
        name: '1st Period',
        type: 'class',
        start_time: '08:00',
        end_time: '08:50',
        is_manual_override: true,
        description: '1st Period from Regular Schedule',
      });

      const res = await request
        .get('/api/admin/setup/data')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.data.bellSchedules.length).toBeGreaterThanOrEqual(1);
      const schedule = res.body.data.bellSchedules[0];
      expect(schedule.periods.length).toBe(1);
      expect(schedule.periods[0].period_name).toBe('1st Period');
    });
  });

  describe('PUT /update', () => {
    it('should return 200 and create periods from bell schedules', async () => {
      const res = await request
        .put('/api/admin/setup/update')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          bellSchedules: [{
            id: 'schedule-1',
            name: 'Regular Schedule',
            periods: [
              { period_name: 'Period 1', start_time: '08:00', end_time: '08:50', period_type: 'class', sort_order: 0 },
              { period_name: 'Lunch', start_time: '12:00', end_time: '12:30', period_type: 'lunch', sort_order: 1 },
            ],
          }],
          calendarAssignments: {},
          classAssignments: {},
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.periods_created).toBe(2);

      const periods = await Period.find({ school_id: school._id });
      expect(periods.length).toBe(2);
    });

    it('should map flex period type to study_hall', async () => {
      const res = await request
        .put('/api/admin/setup/update')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          bellSchedules: [{
            id: 'schedule-1',
            name: 'Regular',
            periods: [
              { period_name: 'Flex', start_time: '14:00', end_time: '14:50', period_type: 'flex', sort_order: 0 },
            ],
          }],
          calendarAssignments: {},
          classAssignments: {},
        });

      expect(res.status).toBe(200);
      const period = await Period.findOne({ school_id: school._id, name: 'Flex' });
      expect(period.type).toBe('study_hall');
    });

    it('should create days from calendar assignments', async () => {
      const res = await request
        .put('/api/admin/setup/update')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          bellSchedules: [{
            id: 'schedule-1',
            name: 'Regular',
            periods: [
              { period_name: 'P1', start_time: '08:00', end_time: '08:50', period_type: 'class' },
            ],
          }],
          calendarAssignments: {
            '2026-04-01': 'schedule-1',
            '2026-04-02': 'NO_SCHOOL',
          },
          classAssignments: {},
        });

      expect(res.status).toBe(200);
      expect(res.body.data.days_created).toBe(2);

      const days = await Day.find({ school_id: school._id });
      expect(days.length).toBe(2);
      const noSchoolDay = days.find(d => d.flags.includes('holiday'));
      expect(noSchoolDay).toBeDefined();
    });
  });

  describe('POST /complete', () => {
    it('should return 400 when bellSchedules is empty', async () => {
      const res = await request
        .post('/api/admin/setup/complete')
        .set('Authorization', `Bearer ${token()}`)
        .send({ bellSchedules: [] });
      expect(res.status).toBe(400);
    });

    it('should return 200 and mark school setup as complete', async () => {
      const res = await request
        .post('/api/admin/setup/complete')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          bellSchedules: [{
            id: 'schedule-1',
            name: 'Regular',
            periods: [
              { period_name: 'P1', start_time: '08:00', end_time: '08:50', period_type: 'class' },
            ],
          }],
          calendarAssignments: {
            '2026-05-01': 'schedule-1',
          },
          classAssignments: {},
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.periods_created).toBe(1);
      expect(res.body.data.days_created).toBe(1);

      const updatedSchool = await School.findById(school._id);
      expect(updatedSchool.schedule_setup_completed).toBe(true);
    });

    it('should update class assignments', async () => {
      const cls = await createClassInstance({ school_id: school._id, name: 'Math 101' });

      const res = await request
        .post('/api/admin/setup/complete')
        .set('Authorization', `Bearer ${token()}`)
        .send({
          bellSchedules: [{
            id: 'schedule-1',
            name: 'Regular',
            periods: [
              { period_name: 'Period 1', start_time: '08:00', end_time: '08:50', period_type: 'class' },
            ],
          }],
          calendarAssignments: {},
          classAssignments: { [cls._id.toString()]: 'Period 1' },
        });

      expect(res.status).toBe(200);
      expect(res.body.data.classes_updated).toBe(1);
    });
  });
});

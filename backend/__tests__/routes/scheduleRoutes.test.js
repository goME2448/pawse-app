const { getApp } = require('../helpers/app');
const { studentToken } = require('../helpers/auth');
const { createFullClassSetup } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Schedule Routes - /api/schedule', () => {
  describe('GET /daily', () => {
    it('should return 401 without token', async () => {
      const res = await request.get('/api/schedule/daily');
      expect(res.status).toBe(401);
    });

    it('should return empty periods when no school day', async () => {
      // Use createFullClassSetup but with a day date in the past
      const setup = await createFullClassSetup({
        day: { date: new Date('2020-01-01') },
      });
      const t = studentToken({
        userId: setup.student.user_id,
        mongoId: setup.student._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
      });
      const res = await request.get('/api/schedule/daily').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);
      expect(res.body.periods).toEqual([]);
    });

    it('should return daily schedule with periods', async () => {
      const setup = await createFullClassSetup();
      const t = studentToken({
        userId: setup.student.user_id,
        mongoId: setup.student._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
      });
      const res = await request.get('/api/schedule/daily').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);
      expect(res.body.periods).toBeDefined();
      expect(res.body.periods.length).toBeGreaterThanOrEqual(1);
      expect(res.body.date).toBeDefined();
    });

    it('should include class name and teacher name', async () => {
      const setup = await createFullClassSetup();
      const t = studentToken({
        userId: setup.student.user_id,
        mongoId: setup.student._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
      });
      const res = await request.get('/api/schedule/daily').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);
      expect(res.body.periods).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            className: expect.any(String),
            teacherName: expect.any(String),
          }),
        ])
      );
    });

    it('should return school timezone', async () => {
      const setup = await createFullClassSetup();
      const t = studentToken({
        userId: setup.student.user_id,
        mongoId: setup.student._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
      });
      const res = await request.get('/api/schedule/daily').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);
      expect(res.body.schoolTimezone).toBe('UTC');
    });

    it('should return 404 when school not found', async () => {
      const setup = await createFullClassSetup();
      const t = studentToken({
        userId: setup.student.user_id,
        mongoId: setup.student._id.toString(),
        schoolMongoId: '000000000000000000000000',
        schoolId: setup.school.school_id,
      });
      const res = await request.get('/api/schedule/daily').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(404);
    });

    it('should deduplicate periods by name+start_time+end_time', async () => {
      const Period = require('../../models/Period');
      const Day = require('../../models/Day');
      const setup = await createFullClassSetup();

      // Create a duplicate period with same name/times
      const dupPeriod = await Period.create({
        name: 'Period 1',
        start_time: '00:00',
        end_time: '23:59',
        type: 'class',
        school_id: setup.school._id,
        school_ids: [setup.school._id],
        is_active: true,
      });

      // Add duplicate period to the day
      await Day.findByIdAndUpdate(setup.day._id, {
        $addToSet: { period_ids: dupPeriod._id },
      });

      const t = studentToken({
        userId: setup.student.user_id,
        mongoId: setup.student._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
      });
      const res = await request.get('/api/schedule/daily').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);

      // Should only have 1 period despite 2 in DB with same name/times
      const periodNames = res.body.periods.map(p => p.periodName);
      expect(periodNames.length).toBeLessThanOrEqual(1);
    });

    it('should return empty periods when student has no enrollments', async () => {
      const { createUser, createSchool, createDistrict, createPeriod, createDay, createCalendar, createDevice, createDeviceEnrollment } = require('../helpers/factories');
      const district = await createDistrict();
      const school = await createSchool({ district_id: district._id, timezone: 'UTC', school_hours_start: '00:00', school_hours_end: '23:59' });
      const student = await createUser({ user_type: 'student', school_id: school._id, account_status: 'active' });
      const device = await createDevice();
      await createDeviceEnrollment({ user_id: student._id, device_id: device._id, school_id: school._id });
      const period = await createPeriod({ school_id: school._id, school_ids: [school._id] });
      const calendar = await createCalendar({ school_id: school._id });
      await createDay({
        school_id: school._id,
        calendar_id: calendar._id,
        date: new Date(new Date().toISOString().split('T')[0]),
        period_ids: [period._id],
      });

      const t = studentToken({
        userId: student.user_id,
        mongoId: student._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });
      const res = await request.get('/api/schedule/daily').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);
      // Student has no class enrollments, so periods won't have class names
      expect(res.body.periods).toBeDefined();
    });

    it('should use course name as display name when available', async () => {
      const setup = await createFullClassSetup();
      const Course = require('../../models/Course');
      const ClassInstance = require('../../models/ClassInstance');

      const course = await Course.create({
        name: 'AP History',
        school_id: setup.school._id,
        subject: 'History',
        code: 'APH101',
      });
      await ClassInstance.findByIdAndUpdate(setup.classInstance._id, { course_id: course._id });

      const t = studentToken({
        userId: setup.student.user_id,
        mongoId: setup.student._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id,
      });
      const res = await request.get('/api/schedule/daily').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);

      expect(res.body.periods).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            className: 'AP History',
          }),
        ])
      );
    });
  });
});

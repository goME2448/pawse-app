const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken } = require('../helpers/auth');
const { createTestSchoolWithStudentEnrolled, createFullClassSetup } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const Announcement = require('../../models/Announcement');
const mongoose = require('mongoose');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Announcement Routes - /api/announcements', () => {
  // ========== POST /api/announcements (teacher) ==========

  describe('POST /api/announcements (teacher)', () => {
    let school, teacher, student, classInstance;

    beforeEach(async () => {
      const bundle = await createFullClassSetup();
      school = bundle.school;
      teacher = bundle.teacher;
      student = bundle.student;
      classInstance = bundle.classInstance;
    });

    function makeTeacherToken() {
      return teacherToken({
        userId: teacher.user_id,
        mongoId: teacher._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });
    }

    it('should return 401 without a token', async () => {
      const res = await request.post('/api/announcements').send({ body: 'Test' });
      expect(res.status).toBe(401);
    });

    it('should return 400 when body is missing', async () => {
      const res = await request
        .post('/api/announcements')
        .set('Authorization', `Bearer ${makeTeacherToken()}`)
        .send({ target_type: 'class', target_class_ids: [classInstance._id] });

      expect(res.status).toBe(400);
    });

    it('should return 400 when target_type is missing', async () => {
      const res = await request
        .post('/api/announcements')
        .set('Authorization', `Bearer ${makeTeacherToken()}`)
        .send({ body: 'Hello class' });

      expect(res.status).toBe(400);
    });

    it('should return 403 when teacher targets a class they are not enrolled in', async () => {
      const otherBundle = await createFullClassSetup();

      const res = await request
        .post('/api/announcements')
        .set('Authorization', `Bearer ${makeTeacherToken()}`)
        .send({
          body: 'Hello class',
          target_type: 'class',
          target_class_ids: [otherBundle.classInstance._id.toString()],
        });

      expect(res.status).toBe(403);
    });

    it('should return 201 and create announcement for a class', async () => {
      const res = await request
        .post('/api/announcements')
        .set('Authorization', `Bearer ${makeTeacherToken()}`)
        .send({
          body: 'Remember to bring lab goggles',
          target_type: 'class',
          target_class_ids: [classInstance._id.toString()],
        });

      expect(res.status).toBe(201);
      expect(res.body.announcement.body).toBe('Remember to bring lab goggles');
      expect(res.body.announcement.sender_type).toBe('teacher');

      const saved = await Announcement.findById(res.body.announcement._id);
      expect(saved).not.toBeNull();
      expect(saved.target_type).toBe('class');
    });

    it('should return 403 when teacher tries target_type=school', async () => {
      const res = await request
        .post('/api/announcements')
        .set('Authorization', `Bearer ${makeTeacherToken()}`)
        .send({
          body: 'School-wide message',
          target_type: 'school',
        });

      expect(res.status).toBe(403);
    });
  });

  // ========== POST /api/announcements (admin) ==========

  describe('POST /api/announcements (admin)', () => {
    let school, admin, student;

    beforeEach(async () => {
      const bundle = await createTestSchoolWithStudentEnrolled();
      school = bundle.school;
      admin = bundle.admin;
      student = bundle.student;
    });

    function makeAdminToken() {
      return adminToken({
        userId: admin.user_id,
        mongoId: admin._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });
    }

    it('should return 201 for school-wide announcement', async () => {
      const res = await request
        .post('/api/announcements')
        .set('Authorization', `Bearer ${makeAdminToken()}`)
        .send({
          body: 'School closed tomorrow due to weather',
          target_type: 'school',
        });

      expect(res.status).toBe(201);
      expect(res.body.announcement.target_type).toBe('school');
      expect(res.body.announcement.sender_type).toBe('admin');
    });

    it('should return 201 for grade-targeted announcement', async () => {
      const res = await request
        .post('/api/announcements')
        .set('Authorization', `Bearer ${makeAdminToken()}`)
        .send({
          body: 'Grade 9 assembly in the gym',
          target_type: 'grade',
          target_grades: ['09'],
        });

      expect(res.status).toBe(201);
      expect(res.body.announcement.target_grades).toContain('09');
    });

    it('should set custom expires_at when provided', async () => {
      const customExpiry = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();

      const res = await request
        .post('/api/announcements')
        .set('Authorization', `Bearer ${makeAdminToken()}`)
        .send({
          body: 'Expires in 2 days',
          target_type: 'school',
          expires_at: customExpiry,
        });

      expect(res.status).toBe(201);
      const saved = await Announcement.findById(res.body.announcement._id);
      expect(new Date(saved.expires_at).getTime()).toBeCloseTo(new Date(customExpiry).getTime(), -3);
    });
  });

  // ========== GET /api/announcements (student) ==========

  describe('GET /api/announcements (student)', () => {
    let school, student, classInstance;

    beforeEach(async () => {
      const bundle = await createFullClassSetup();
      school = bundle.school;
      student = bundle.student;
      classInstance = bundle.classInstance;
    });

    function makeStudentToken() {
      return studentToken({
        userId: student.user_id,
        mongoId: student._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });
    }

    it('should return 401 without a token', async () => {
      const res = await request.get('/api/announcements');
      expect(res.status).toBe(401);
    });

    it('should return school-wide announcements for any student at the school', async () => {
      await Announcement.create({
        school_id: school._id,
        sender_id: new mongoose.Types.ObjectId(),
        sender_type: 'admin',
        sender_name: 'Principal Jones',
        body: 'School-wide test',
        target_type: 'school',
        expires_at: new Date(Date.now() + 86400000),
      });

      const res = await request
        .get('/api/announcements')
        .set('Authorization', `Bearer ${makeStudentToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.announcements).toHaveLength(1);
      expect(res.body.announcements[0].body).toBe('School-wide test');
    });

    it('should return class-targeted announcements for enrolled students', async () => {
      await Announcement.create({
        school_id: school._id,
        sender_id: new mongoose.Types.ObjectId(),
        sender_type: 'teacher',
        sender_name: 'Mr. Smith',
        body: 'Class announcement',
        target_type: 'class',
        target_class_ids: [classInstance._id],
        expires_at: new Date(Date.now() + 86400000),
      });

      const res = await request
        .get('/api/announcements')
        .set('Authorization', `Bearer ${makeStudentToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.announcements).toHaveLength(1);
    });

    it('should return grade-targeted announcements matching student grade', async () => {
      await Announcement.create({
        school_id: school._id,
        sender_id: new mongoose.Types.ObjectId(),
        sender_type: 'admin',
        sender_name: 'Admin',
        body: 'Grade 9 assembly',
        target_type: 'grade',
        target_grades: [student.student_details.grade_level],
        expires_at: new Date(Date.now() + 86400000),
      });

      const res = await request
        .get('/api/announcements')
        .set('Authorization', `Bearer ${makeStudentToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.announcements).toHaveLength(1);
    });

    it('should NOT return expired announcements', async () => {
      await Announcement.create({
        school_id: school._id,
        sender_id: new mongoose.Types.ObjectId(),
        sender_type: 'admin',
        sender_name: 'Admin',
        body: 'Expired',
        target_type: 'school',
        expires_at: new Date(Date.now() - 86400000),
      });

      const res = await request
        .get('/api/announcements')
        .set('Authorization', `Bearer ${makeStudentToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.announcements).toHaveLength(0);
    });

    it('should NOT return announcements from another school', async () => {
      const otherBundle = await createTestSchoolWithStudentEnrolled();

      await Announcement.create({
        school_id: otherBundle.school._id,
        sender_id: new mongoose.Types.ObjectId(),
        sender_type: 'admin',
        sender_name: 'Other Admin',
        body: 'Other school',
        target_type: 'school',
        expires_at: new Date(Date.now() + 86400000),
      });

      const res = await request
        .get('/api/announcements')
        .set('Authorization', `Bearer ${makeStudentToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.announcements).toHaveLength(0);
    });
  });

  // ========== DELETE /api/announcements/:id ==========

  describe('DELETE /api/announcements/:id', () => {
    let school, teacher, admin, classInstance;

    beforeEach(async () => {
      const bundle = await createFullClassSetup();
      school = bundle.school;
      teacher = bundle.teacher;
      admin = bundle.admin;
      classInstance = bundle.classInstance;
    });

    it('should allow teacher to delete their own announcement', async () => {
      const announcement = await Announcement.create({
        school_id: school._id,
        sender_id: teacher._id,
        sender_type: 'teacher',
        sender_name: 'Mr. Smith',
        body: 'To delete',
        target_type: 'class',
        target_class_ids: [classInstance._id],
        expires_at: new Date(Date.now() + 86400000),
      });

      const token = teacherToken({
        userId: teacher.user_id,
        mongoId: teacher._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      const res = await request
        .delete(`/api/announcements/${announcement._id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(await Announcement.findById(announcement._id)).toBeNull();
    });

    it('should NOT allow teacher to delete another teacher\'s announcement', async () => {
      const otherBundle = await createFullClassSetup();

      const announcement = await Announcement.create({
        school_id: school._id,
        sender_id: otherBundle.teacher._id,
        sender_type: 'teacher',
        sender_name: 'Other Teacher',
        body: 'Not mine',
        target_type: 'class',
        target_class_ids: [classInstance._id],
        expires_at: new Date(Date.now() + 86400000),
      });

      const token = teacherToken({
        userId: teacher.user_id,
        mongoId: teacher._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      const res = await request
        .delete(`/api/announcements/${announcement._id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
    });

    it('should allow admin to delete any announcement at their school', async () => {
      const announcement = await Announcement.create({
        school_id: school._id,
        sender_id: teacher._id,
        sender_type: 'teacher',
        sender_name: 'Mr. Smith',
        body: 'Admin can delete this',
        target_type: 'class',
        target_class_ids: [classInstance._id],
        expires_at: new Date(Date.now() + 86400000),
      });

      const token = adminToken({
        userId: admin.user_id,
        mongoId: admin._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      const res = await request
        .delete(`/api/announcements/${announcement._id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
    });
  });

  // ========== GET /api/announcements/sent ==========

  describe('GET /api/announcements/sent', () => {
    let school, teacher, admin;

    beforeEach(async () => {
      const bundle = await createFullClassSetup();
      school = bundle.school;
      teacher = bundle.teacher;
      admin = bundle.admin;
    });

    it('should return only the teacher\'s own announcements', async () => {
      await Announcement.create({
        school_id: school._id,
        sender_id: teacher._id,
        sender_type: 'teacher',
        sender_name: 'My Announcement',
        body: 'Mine',
        target_type: 'school',
        expires_at: new Date(Date.now() + 86400000),
      });
      await Announcement.create({
        school_id: school._id,
        sender_id: new mongoose.Types.ObjectId(),
        sender_type: 'teacher',
        sender_name: 'Other',
        body: 'Not mine',
        target_type: 'school',
        expires_at: new Date(Date.now() + 86400000),
      });

      const token = teacherToken({
        userId: teacher.user_id,
        mongoId: teacher._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      const res = await request
        .get('/api/announcements/sent')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.announcements).toHaveLength(1);
      expect(res.body.announcements[0].body).toBe('Mine');
    });

    it('should return all school announcements for admin', async () => {
      await Announcement.create({
        school_id: school._id,
        sender_id: teacher._id,
        sender_type: 'teacher',
        sender_name: 'Teacher',
        body: 'Teacher announcement',
        target_type: 'school',
        expires_at: new Date(Date.now() + 86400000),
      });
      await Announcement.create({
        school_id: school._id,
        sender_id: admin._id,
        sender_type: 'admin',
        sender_name: 'Admin',
        body: 'Admin announcement',
        target_type: 'school',
        expires_at: new Date(Date.now() + 86400000),
      });

      const token = adminToken({
        userId: admin.user_id,
        mongoId: admin._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      const res = await request
        .get('/api/announcements/sent')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.announcements).toHaveLength(2);
    });
  });
});

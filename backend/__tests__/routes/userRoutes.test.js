const { getApp } = require('../helpers/app');
const { adminToken, studentToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser, createTestSchoolWithStudentEnrolled } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const { expectNoPII } = require('../helpers/assertions');
const bcrypt = require('bcrypt');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('User Routes - /api/users', () => {
  describe('GET /me', () => {
    it('should return 401 without token', async () => {
      const res = await request.get('/api/users/me');
      expect(res.status).toBe(401);
    });

    it('should return admin profile', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const t = adminToken({
        userId: bundle.admin.user_id,
        mongoId: bundle.admin._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request.get('/api/users/me').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);
      expect(res.body.userId).toBe(bundle.admin.user_id);
      expect(res.body.firstName).toBe('Test');
      expectNoPII(res.body);
    });

    it('should return 401 for student without active enrollment', async () => {
      const bundle = await createTestSchoolWithStudentEnrolled();
      // Revoke enrollment
      const DeviceEnrollment = require('../../models/DeviceEnrollment');
      await DeviceEnrollment.findByIdAndUpdate(bundle.deviceEnrollment._id, { enrollment_status: 'revoked' });
      const t = studentToken({
        userId: bundle.student.user_id,
        mongoId: bundle.student._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request.get('/api/users/me').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(401);
    });

    it('should return student profile with active enrollment', async () => {
      const bundle = await createTestSchoolWithStudentEnrolled();
      const t = studentToken({
        userId: bundle.student.user_id,
        mongoId: bundle.student._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request.get('/api/users/me').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(200);
      expect(res.body.userId).toBe(bundle.student.user_id);
      expectNoPII(res.body);
    });
  });

  describe('POST /verify-password', () => {
    it('should return 400 when password missing', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const t = adminToken({
        userId: bundle.admin.user_id,
        mongoId: bundle.admin._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request
        .post('/api/users/verify-password')
        .set('Authorization', `Bearer ${t}`)
        .send({});
      expect(res.status).toBe(400);
    });

    it('should return 401 for incorrect password', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const t = adminToken({
        userId: bundle.admin.user_id,
        mongoId: bundle.admin._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request
        .post('/api/users/verify-password')
        .set('Authorization', `Bearer ${t}`)
        .send({ password: 'WrongPassword1!' });
      expect(res.status).toBe(401);
    });

    it('should return 200 for correct password', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const t = adminToken({
        userId: bundle.admin.user_id,
        mongoId: bundle.admin._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request
        .post('/api/users/verify-password')
        .set('Authorization', `Bearer ${t}`)
        .send({ password: 'TestPassword1!' });
      expect(res.status).toBe(200);
    });
  });

  describe('PUT /profile', () => {
    it('should return 400 when fields missing', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const t = adminToken({
        userId: bundle.admin.user_id,
        mongoId: bundle.admin._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request
        .put('/api/users/profile')
        .set('Authorization', `Bearer ${t}`)
        .send({ firstName: 'New' });
      expect(res.status).toBe(400);
    });

    it('should return 401 for wrong password', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const t = adminToken({
        userId: bundle.admin.user_id,
        mongoId: bundle.admin._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request
        .put('/api/users/profile')
        .set('Authorization', `Bearer ${t}`)
        .send({ firstName: 'New', lastName: 'Name', email: 'new@test.com', password: 'WrongPass1!' });
      expect(res.status).toBe(401);
    });

    it('should update profile with correct password', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const t = adminToken({
        userId: bundle.admin.user_id,
        mongoId: bundle.admin._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request
        .put('/api/users/profile')
        .set('Authorization', `Bearer ${t}`)
        .send({ firstName: 'Updated', lastName: 'Admin', email: bundle.admin.email_address, password: 'TestPassword1!' });
      expect(res.status).toBe(200);
      expect(res.body.user.firstName).toBe('Updated');
      expectNoPII(res.body.user);
    });

    it('should return 409 when email already in use', async () => {
      const bundle = await createTestSchoolWithAdmin();
      const other = await createUser({ user_type: 'teacher', school_id: bundle.school._id, email_address: 'taken@test.com' });
      const t = adminToken({
        userId: bundle.admin.user_id,
        mongoId: bundle.admin._id.toString(),
        schoolMongoId: bundle.school._id.toString(),
        schoolId: bundle.school.school_id,
      });
      const res = await request
        .put('/api/users/profile')
        .set('Authorization', `Bearer ${t}`)
        .send({ firstName: 'Test', lastName: 'User', email: 'taken@test.com', password: 'TestPassword1!' });
      expect(res.status).toBe(409);
    });
  });
});

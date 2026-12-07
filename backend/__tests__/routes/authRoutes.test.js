const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken, mfaToken, generateToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser, createSchool, createDevice, createDeviceEnrollment, createRefreshToken, createTrustedDevice } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const User = require('../../models/User');
const { expectNoPII } = require('../helpers/assertions');
const RefreshToken = require('../../models/RefreshToken');
const TrustedDevice = require('../../models/TrustedDevice');
const DeviceEnrollment = require('../../models/DeviceEnrollment');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Auth Routes - /api/auth', () => {
  let school, admin;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithAdmin();
    school = bundle.school;
    admin = bundle.admin;
  });

  // ========== POST /api/auth/verify-onboarding ==========

  describe('POST /api/auth/verify-onboarding', () => {
    it('should return 400 when missing school_id or onboarding_code', async () => {
      const res = await request
        .post('/api/auth/verify-onboarding')
        .send({ school_id: school.school_id });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Missing required fields/i);
    });

    it('should return 400 when missing school_id', async () => {
      const res = await request
        .post('/api/auth/verify-onboarding')
        .send({ onboarding_code: 'TEST01' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Missing required fields/i);
    });

    it('should return 404 when school not found', async () => {
      const res = await request
        .post('/api/auth/verify-onboarding')
        .send({ school_id: 'nonexistent-school-id', onboarding_code: 'TEST01' });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/School not found/i);
    });

    it('should return 400 when student not found or code mismatch', async () => {
      const res = await request
        .post('/api/auth/verify-onboarding')
        .send({ school_id: school.school_id, onboarding_code: 'BADCODE' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid student ID or onboarding code/i);
    });

    it('should return 409 when student already registered (onboarding_code_used=true)', async () => {
      await createUser({
        user_type: 'student',
        school_id: school._id,
        account_status: 'pending_verification',
        student_details: { onboarding_code: 'USED01', onboarding_code_used: true, grade_level: '09' },
      });

      const res = await request
        .post('/api/auth/verify-onboarding')
        .send({ school_id: school.school_id, onboarding_code: 'USED01' });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already been registered/i);
    });

    it('should return 409 when student already active', async () => {
      await createUser({
        user_type: 'student',
        school_id: school._id,
        account_status: 'active',
        student_details: { onboarding_code: 'ACT001', onboarding_code_used: false, grade_level: '10' },
      });

      const res = await request
        .post('/api/auth/verify-onboarding')
        .send({ school_id: school.school_id, onboarding_code: 'ACT001' });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already been registered/i);
    });

    it('should return 200 with student info and onboarding_session_token on success', async () => {
      const student = await createUser({
        user_type: 'student',
        school_id: school._id,
        account_status: 'pending_verification',
        student_details: { onboarding_code: 'TEST01', onboarding_code_used: false, grade_level: '09' },
      });

      const res = await request
        .post('/api/auth/verify-onboarding')
        .send({ school_id: school.school_id, onboarding_code: 'TEST01' });

      expect(res.status).toBe(200);
      expect(res.body.userId).toBe(student.user_id);
      expect(res.body.firstName).toBe(student.first_name);
      expect(res.body.lastName).toBe(student.last_name);
      expect(res.body.gradeLevel).toBe('09');
      expect(res.body.onboarding_session_token).toBeDefined();
      expectNoPII(res.body);
    });
  });

  // ========== POST /api/auth/register ==========

  describe('POST /api/auth/register', () => {
    let student, onboardingToken;

    beforeEach(async () => {
      student = await createUser({
        user_type: 'student',
        school_id: school._id,
        account_status: 'pending_verification',
        student_details: { onboarding_code: 'REG001', onboarding_code_used: false, grade_level: '09' },
      });

      onboardingToken = jwt.sign(
        { mongoId: student._id, purpose: 'onboarding' },
        'test-jwt-secret-for-jest',
        { expiresIn: '10m' }
      );
    });

    const validBody = () => ({
      userId: student.user_id,
      platform_device_id: 'test-device-udid-123',
      platform: 'ios',
      device_model: 'iPhone 15',
      os_version: '17.0',
      onboarding_session_token: onboardingToken,
    });

    it('should return 400 when missing required fields', async () => {
      const res = await request
        .post('/api/auth/register')
        .send({ userId: student.user_id, onboarding_session_token: onboardingToken });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Missing required fields/i);
    });

    it('should return 403 when no onboarding_session_token', async () => {
      const body = validBody();
      delete body.onboarding_session_token;

      const res = await request
        .post('/api/auth/register')
        .send(body);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/requires onboarding verification/i);
    });

    it('should return 403 when session token has wrong purpose', async () => {
      const wrongToken = jwt.sign(
        { mongoId: student._id, purpose: 'mfa' },
        'test-jwt-secret-for-jest',
        { expiresIn: '10m' }
      );

      const res = await request
        .post('/api/auth/register')
        .send({ ...validBody(), onboarding_session_token: wrongToken });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Invalid session token/i);
    });

    it('should return 404 when user not found', async () => {
      const res = await request
        .post('/api/auth/register')
        .send({ ...validBody(), userId: 'nonexistent-user-id' });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/User to enroll not found/i);
    });

    it('should return 409 when student already active', async () => {
      student.account_status = 'active';
      await student.save();

      const res = await request
        .post('/api/auth/register')
        .send(validBody());

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already set up on another device/i);
    });

    it('should return 201 with tokens on successful registration', async () => {
      const res = await request
        .post('/api/auth/register')
        .send(validBody());

      expect(res.status).toBe(201);
      expect(res.body.accessToken).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
      expect(res.body.user.userId).toBe(student.user_id);
      expect(res.body.device.deviceRecordId).toBeDefined();
      expectNoPII(res.body.user);

      // Verify student is now active
      const updatedStudent = await User.findById(student._id);
      expect(updatedStudent.account_status).toBe('active');
      expect(updatedStudent.student_details.onboarding_code_used).toBe(true);
    });
  });

  // ========== POST /api/auth/login ==========

  describe('POST /api/auth/login', () => {
    it('should return 400 when email or password missing', async () => {
      const res = await request
        .post('/api/auth/login')
        .send({ email: 'test@pawseapp.com' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Email and password are required/i);
    });

    it('should return 400 when only password provided', async () => {
      const res = await request
        .post('/api/auth/login')
        .send({ password: 'TestPassword1!' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Email and password are required/i);
    });

    it('should return 401 when user not found', async () => {
      const res = await request
        .post('/api/auth/login')
        .send({ email: 'nonexistent@pawseapp.com', password: 'TestPassword1!' });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/Invalid credentials/i);
    });

    it('should return 401 when wrong password and increment failed_login_attempts', async () => {
      const passwordHash = await bcrypt.hash('CorrectPassword1!', 10);
      const teacher = await createUser({
        user_type: 'teacher',
        school_id: school._id,
        account_status: 'active',
        password_hash: passwordHash,
      });

      const res = await request
        .post('/api/auth/login')
        .send({ email: teacher.email_address, password: 'WrongPassword1!' });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/Invalid credentials/i);

      // Verify failed_login_attempts incremented
      const updatedUser = await User.findById(teacher._id).select('+failed_login_attempts');
      expect(updatedUser.failed_login_attempts).toBe(1);
    });

    it('should return 403 when account is locked (lock_until in future)', async () => {
      const passwordHash = await bcrypt.hash('TestPassword1!', 10);
      const teacher = await createUser({
        user_type: 'teacher',
        school_id: school._id,
        account_status: 'active',
        password_hash: passwordHash,
        failed_login_attempts: 5,
        lock_until: new Date(Date.now() + 15 * 60 * 1000),
      });

      const res = await request
        .post('/api/auth/login')
        .send({ email: teacher.email_address, password: 'TestPassword1!' });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Account is locked/i);
    });

    it('should return 200 with mfa_required for admin user', async () => {
      const passwordHash = await bcrypt.hash('TestPassword1!', 10);
      const adminUser = await createUser({
        user_type: 'admin',
        school_id: school._id,
        account_status: 'active',
        password_hash: passwordHash,
      });

      const res = await request
        .post('/api/auth/login')
        .send({ email: adminUser.email_address, password: 'TestPassword1!' });

      expect(res.status).toBe(200);
      expect(res.body.mfa_required).toBe(true);
      expect(res.body.mfa_token).toBeDefined();
    });

    it('should return 200 with mfa_required for teacher user', async () => {
      const passwordHash = await bcrypt.hash('TestPassword1!', 10);
      const teacher = await createUser({
        user_type: 'teacher',
        school_id: school._id,
        account_status: 'active',
        password_hash: passwordHash,
      });

      const res = await request
        .post('/api/auth/login')
        .send({ email: teacher.email_address, password: 'TestPassword1!' });

      expect(res.status).toBe(200);
      expect(res.body.mfa_required).toBe(true);
      expect(res.body.mfa_token).toBeDefined();
    });

    it('should return 403 for student user type', async () => {
      const passwordHash = await bcrypt.hash('TestPassword1!', 10);
      const student = await createUser({
        user_type: 'student',
        school_id: school._id,
        account_status: 'active',
        password_hash: passwordHash,
      });

      const res = await request
        .post('/api/auth/login')
        .send({ email: student.email_address, password: 'TestPassword1!' });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Access denied/i);
    });
  });

  // ========== POST /api/auth/login/verify-mfa ==========

  describe('POST /api/auth/login/verify-mfa', () => {
    let teacher, mfaJwt, mfaCode;

    beforeEach(async () => {
      const passwordHash = await bcrypt.hash('TestPassword1!', 10);
      mfaCode = '123456';
      const mfaCodeHash = await bcrypt.hash(mfaCode, 10);

      teacher = await createUser({
        user_type: 'teacher',
        school_id: school._id,
        account_status: 'active',
        password_hash: passwordHash,
        mfa_code: mfaCodeHash,
        mfa_code_expires: new Date(Date.now() + 10 * 60 * 1000),
        mfa_attempts: 0,
      });

      mfaJwt = jwt.sign(
        { mongoId: teacher._id, purpose: 'mfa' },
        'test-jwt-secret-for-jest',
        { expiresIn: '10m' }
      );
    });

    it('should return 400 when mfa_token or mfa_code missing', async () => {
      const res = await request
        .post('/api/auth/login/verify-mfa')
        .send({ mfa_token: mfaJwt });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/MFA token and code are required/i);
    });

    it('should return 400 when mfa_token missing', async () => {
      const res = await request
        .post('/api/auth/login/verify-mfa')
        .send({ mfa_code: '123456' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/MFA token and code are required/i);
    });

    it('should return 401 when MFA code expired', async () => {
      // Set mfa_code_expires to the past
      await User.findByIdAndUpdate(teacher._id, {
        mfa_code_expires: new Date(Date.now() - 60 * 1000),
      });

      const res = await request
        .post('/api/auth/login/verify-mfa')
        .send({ mfa_token: mfaJwt, mfa_code: mfaCode });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/expired/i);
    });

    it('should return 401 when MFA code is wrong and track attempts', async () => {
      const res = await request
        .post('/api/auth/login/verify-mfa')
        .send({ mfa_token: mfaJwt, mfa_code: '000000' });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/Invalid MFA code/i);

      // Verify attempts incremented
      const updatedUser = await User.findById(teacher._id).select('+mfa_attempts');
      expect(updatedUser.mfa_attempts).toBe(1);
    });

    it('should return 200 with tokens on valid MFA code', async () => {
      const res = await request
        .post('/api/auth/login/verify-mfa')
        .send({ mfa_token: mfaJwt, mfa_code: mfaCode });

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
      expect(res.body.user).toBeDefined();
      expect(res.body.user.userId).toBe(teacher.user_id);
      expectNoPII(res.body.user);

      // Verify MFA fields cleared
      const updatedUser = await User.findById(teacher._id).select('+mfa_code +mfa_code_expires +mfa_attempts');
      expect(updatedUser.mfa_code).toBeUndefined();
      expect(updatedUser.mfa_code_expires).toBeUndefined();
      expect(updatedUser.mfa_attempts).toBeUndefined();
    });
  });

  // ========== POST /api/auth/refresh-token ==========

  describe('POST /api/auth/refresh-token', () => {
    it('should return 401 when refresh_token missing', async () => {
      const res = await request
        .post('/api/auth/refresh-token')
        .send({});

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/Refresh token is required/i);
    });

    it('should return 403 when token is invalid or expired', async () => {
      const res = await request
        .post('/api/auth/refresh-token')
        .send({ refresh_token: 'nonexistent-token' });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/invalid or expired/i);
    });

    it('should return 403 when token is expired', async () => {
      const expiredRefreshToken = await createRefreshToken({
        user_id: admin._id,
        expires_at: new Date(Date.now() - 1000),
      });

      const res = await request
        .post('/api/auth/refresh-token')
        .send({ refresh_token: expiredRefreshToken.token });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/invalid or expired/i);
    });

    it('should return 200 with new access_token on valid refresh', async () => {
      const refreshToken = await createRefreshToken({ user_id: admin._id });

      const res = await request
        .post('/api/auth/refresh-token')
        .send({ refresh_token: refreshToken.token });

      expect(res.status).toBe(200);
      expect(res.body.access_token).toBeDefined();
    });
  });

  // ========== POST /api/auth/refresh-student-token ==========

  describe('POST /api/auth/refresh-student-token', () => {
    let student;

    beforeEach(async () => {
      student = await createUser({
        user_type: 'student',
        school_id: school._id,
        account_status: 'active',
        student_details: { onboarding_code: 'STU001', onboarding_code_used: true, grade_level: '09' },
      });
    });

    it('should return 401 when refreshToken missing', async () => {
      const res = await request
        .post('/api/auth/refresh-student-token')
        .send({});

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/Refresh token is required/i);
    });

    it('should return 403 when token expired and clean up token without revoking enrollments', async () => {
      const expiredToken = await createRefreshToken({
        user_id: student._id,
        expires_at: new Date(Date.now() - 1000),
      });

      const enrollment = await createDeviceEnrollment({
        user_id: student._id,
        school_id: school._id,
        enrollment_status: 'active',
      });

      const res = await request
        .post('/api/auth/refresh-student-token')
        .send({ refreshToken: expiredToken.token });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/invalid or expired/i);

      // Enrollments should NOT be revoked — expired refresh tokens are cleaned up
      // without nuking the enrollment, so the student doesn't lose device setup
      const updatedEnrollment = await DeviceEnrollment.findById(enrollment._id);
      expect(updatedEnrollment.enrollment_status).toBe('active');
    });

    it('should return 200 with new accessToken on valid refresh', async () => {
      const refreshToken = await createRefreshToken({ user_id: student._id });

      const res = await request
        .post('/api/auth/refresh-student-token')
        .send({ refreshToken: refreshToken.token });

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
    });
  });

  // ========== POST /api/auth/forgot-password ==========

  describe('POST /api/auth/forgot-password', () => {
    it('should return 200 even when user not found (anti-enumeration)', async () => {
      const res = await request
        .post('/api/auth/forgot-password')
        .send({ email: 'nonexistent@pawseapp.com' });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/password reset link has been sent/i);
    });

    it('should return 200 when user exists and send reset email', async () => {
      const passwordHash = await bcrypt.hash('TestPassword1!', 10);
      const teacher = await createUser({
        user_type: 'teacher',
        school_id: school._id,
        account_status: 'active',
        password_hash: passwordHash,
      });

      const res = await request
        .post('/api/auth/forgot-password')
        .send({ email: teacher.email_address });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/password reset link has been sent/i);

      // Verify reset token was saved on user
      const updatedUser = await User.findById(teacher._id).select('+password_reset_token +password_reset_expires');
      expect(updatedUser.password_reset_token).toBeDefined();
      expect(updatedUser.password_reset_expires).toBeDefined();
    });
  });

  // ========== POST /api/auth/logout ==========

  describe('POST /api/auth/logout', () => {
    it('should return 401 without auth token', async () => {
      const res = await request
        .post('/api/auth/logout')
        .send({});

      expect(res.status).toBe(401);
    });

    it('should return 200 and delete refresh tokens and trusted devices', async () => {
      const token = adminToken({
        userId: admin.user_id,
        mongoId: admin._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      // Create refresh token and trusted device for the admin
      await createRefreshToken({ user_id: admin._id });
      await createTrustedDevice({ user_id: admin._id });

      const res = await request
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/Logged out successfully/i);

      // Verify refresh tokens deleted
      const remainingTokens = await RefreshToken.find({ user_id: admin._id });
      expect(remainingTokens).toHaveLength(0);

      // Verify trusted devices deleted
      const remainingDevices = await TrustedDevice.find({ user_id: admin._id });
      expect(remainingDevices).toHaveLength(0);
    });
  });

  // ========== POST /api/auth/check-account-status ==========

  describe('POST /api/auth/check-account-status', () => {
    it('should return 400 when email missing', async () => {
      const res = await request
        .post('/api/auth/check-account-status')
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Email is required/i);
    });

    it('should return 200 with status not_found when no user exists', async () => {
      const res = await request
        .post('/api/auth/check-account-status')
        .send({ email: 'nobody@pawseapp.com' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('not_found');
    });

    it('should return 200 with status active when user is active', async () => {
      const passwordHash = await bcrypt.hash('TestPassword1!', 10);
      const adminUser = await createUser({
        user_type: 'admin',
        school_id: school._id,
        account_status: 'active',
        password_hash: passwordHash,
      });

      const res = await request
        .post('/api/auth/check-account-status')
        .send({ email: adminUser.email_address });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('active');
    });
  });

  // ========== POST /api/auth/set-initial-password ==========

  describe('POST /api/auth/set-initial-password', () => {
    let rawToken, hashedToken, invitedUser;

    beforeEach(async () => {
      rawToken = 'test-raw-token-123';
      hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');
      invitedUser = await createUser({
        user_type: 'admin',
        school_id: school._id,
        account_status: 'pending_verification',
        auth_method: 'invite',
        invite_token: hashedToken,
        invite_token_expires: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
    });

    it('should return 400 when token or password missing', async () => {
      const res = await request
        .post('/api/auth/set-initial-password')
        .send({ token: rawToken });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Token and password are required/i);
    });

    it('should return 400 when password missing', async () => {
      const res = await request
        .post('/api/auth/set-initial-password')
        .send({ password: 'GoodPassword1!' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Token and password are required/i);
    });

    it('should return 400 when password does not meet requirements', async () => {
      const res = await request
        .post('/api/auth/set-initial-password')
        .send({ token: rawToken, password: 'short' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Password must be at least 8 characters/i);
    });

    it('should return 400 when password has no special character', async () => {
      const res = await request
        .post('/api/auth/set-initial-password')
        .send({ token: rawToken, password: 'NoSpecial123' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Password must be at least 8 characters/i);
    });

    it('should return 400 when token is invalid', async () => {
      const res = await request
        .post('/api/auth/set-initial-password')
        .send({ token: 'invalid-token-value', password: 'GoodPassword1!' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Token is invalid or has expired/i);
    });

    it('should return 400 when invite token is expired', async () => {
      await User.findByIdAndUpdate(invitedUser._id, {
        invite_token_expires: new Date(Date.now() - 1000),
      });

      const res = await request
        .post('/api/auth/set-initial-password')
        .send({ token: rawToken, password: 'GoodPassword1!' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Token is invalid or has expired/i);
    });

    it('should return 200 with tokens on successful password set', async () => {
      const res = await request
        .post('/api/auth/set-initial-password')
        .send({ token: rawToken, password: 'GoodPassword1!' });

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
      expect(res.body.user.userId).toBe(invitedUser.user_id);
      expect(res.body.user.account_status).toBe('active');
      expect(res.body.message).toMatch(/Password set and login successful/i);
      expectNoPII(res.body.user);

      // Verify user is now active with password set
      const updatedUser = await User.findById(invitedUser._id).select('+password_hash +invite_token');
      expect(updatedUser.account_status).toBe('active');
      expect(updatedUser.password_hash).toBeDefined();
      expect(updatedUser.invite_token).toBeUndefined();
    });
  });
});

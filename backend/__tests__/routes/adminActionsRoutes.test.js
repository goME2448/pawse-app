const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const School = require('../../models/School');
const AuditLog = require('../../models/AuditLog');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Admin Actions Routes - /api/admin/actions', () => {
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

  // ========== Auth / RBAC ==========

  describe('Auth & RBAC', () => {
    it('should return 401 without a token on PUT', async () => {
      const res = await request
        .put('/api/admin/actions/emergency-override')
        .send({ isActive: true });

      expect(res.status).toBe(401);
    });

    it('should return 403 for a student token', async () => {
      const student = await createUser({
        user_type: 'student',
        school_id: school._id,
      });

      const sToken = studentToken({
        userId: student.user_id,
        mongoId: student._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      const res = await request
        .put('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${sToken}`)
        .send({ isActive: true });

      expect(res.status).toBe(403);
    });

    it('should allow teacher access (isTeacherOrAdmin)', async () => {
      const teacher = await createUser({
        user_type: 'teacher',
        school_id: school._id,
      });

      const tToken = teacherToken({
        userId: teacher.user_id,
        mongoId: teacher._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      const res = await request
        .put('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${tToken}`)
        .send({ isActive: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  // ========== GET /api/admin/actions/emergency-override ==========

  describe('GET /api/admin/actions/emergency-override', () => {
    it('should return 200 with current override status (false by default)', async () => {
      const res = await request
        .get('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${token()}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.emergencyOverrideActive).toBe(false);
    });
  });

  // ========== PUT /api/admin/actions/emergency-override ==========

  describe('PUT /api/admin/actions/emergency-override', () => {
    it('should return 400 when isActive is not a boolean', async () => {
      const res = await request
        .put('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${token()}`)
        .send({ isActive: 'yes' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/boolean/i);
    });

    it('should activate emergency override and create an audit log', async () => {
      const res = await request
        .put('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${token()}`)
        .send({ isActive: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.emergencyOverrideActive).toBe(true);

      // Verify school was updated in the database
      const updatedSchool = await School.findById(school._id).lean();
      expect(updatedSchool.is_policy_override_active).toBe(true);

      // Verify audit log was created
      const logs = await AuditLog.find({ school_id: school._id });
      expect(logs).toHaveLength(1);
      expect(logs[0].action_type).toBe('EMERGENCY_OVERRIDE_ACTIVATED');
      expect(logs[0].performing_user_id.toString()).toBe(admin._id.toString());
    });

    it('should deactivate emergency override', async () => {
      // First activate
      await School.findByIdAndUpdate(school._id, { is_policy_override_active: true });

      const res = await request
        .put('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${token()}`)
        .send({ isActive: false });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.emergencyOverrideActive).toBe(false);

      // Verify school was updated
      const updatedSchool = await School.findById(school._id).lean();
      expect(updatedSchool.is_policy_override_active).toBe(false);

      // Verify audit log action type
      const logs = await AuditLog.find({ school_id: school._id });
      expect(logs).toHaveLength(1);
      expect(logs[0].action_type).toBe('EMERGENCY_OVERRIDE_DEACTIVATED');
    });

    it('should return alreadyInState when override is already in the requested state', async () => {
      // School default is false, so requesting false should be a no-op
      const res = await request
        .put('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${token()}`)
        .send({ isActive: false });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.alreadyInState).toBe(true);
      expect(res.body.data.studentsNotified).toBe(0);

      // No audit log should be created for a no-op
      const logs = await AuditLog.find({ school_id: school._id });
      expect(logs).toHaveLength(0);
    });

    it('should report studentsNotified > 0 when active students exist', async () => {
      // Create active students at this school
      await createUser({ user_type: 'student', school_id: school._id, account_status: 'active' });
      await createUser({ user_type: 'student', school_id: school._id, account_status: 'active' });

      const res = await request
        .put('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${token()}`)
        .send({ isActive: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.studentsNotified).toBeGreaterThan(0);
      expect(res.body.data.studentsNotified).toBe(2);
    });
  });

  // ========== Teacher access ==========

  describe('Teacher emergency override access', () => {
    it('should allow a teacher to toggle emergency override', async () => {
      const teacher = await createUser({
        user_type: 'teacher',
        school_id: school._id,
      });

      const tToken = teacherToken({
        userId: teacher.user_id,
        mongoId: teacher._id.toString(),
        schoolMongoId: school._id.toString(),
        schoolId: school.school_id,
      });

      const res = await request
        .put('/api/admin/actions/emergency-override')
        .set('Authorization', `Bearer ${tToken}`)
        .send({ isActive: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.emergencyOverrideActive).toBe(true);

      // Verify school was actually updated
      const updatedSchool = await School.findById(school._id).lean();
      expect(updatedSchool.is_policy_override_active).toBe(true);
    });
  });
});

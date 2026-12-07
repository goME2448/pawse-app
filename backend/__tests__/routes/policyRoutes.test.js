const { getApp } = require('../helpers/app');
const { studentToken } = require('../helpers/auth');
const { createFullClassSetup, createPolicy, createTeacherException, createStudentAccommodation } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const ClassInstance = require('../../models/ClassInstance');
const School = require('../../models/School');
const StudentAccommodation = require('../../models/StudentAccommodation');
const Period = require('../../models/Period');
const DeviceEnrollment = require('../../models/DeviceEnrollment');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

/**
 * Generate a student JWT for the given setup objects.
 */
function makeToken(student, school) {
  return studentToken({
    userId: student.user_id,
    mongoId: student._id.toString(),
    schoolMongoId: school._id.toString(),
    schoolId: school.school_id,
  });
}

// ============================================================
// GET /api/policy/current
// ============================================================

describe('GET /api/policy/current', () => {

  it('should return 401 without a token', async () => {
    const res = await request.get('/api/policy/current');
    expect(res.status).toBe(401);
  });

  it('should return 404 when school not found (bad schoolMongoId)', async () => {
    const setup = await createFullClassSetup();
    const badToken = studentToken({
      userId: setup.student.user_id,
      mongoId: setup.student._id.toString(),
      schoolMongoId: '000000000000000000000000',
      schoolId: setup.school.school_id,
    });

    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${badToken}`);

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/school not found/i);
  });

  it('should return allowed with reason emergency_override_active when override is on', async () => {
    const setup = await createFullClassSetup();
    await School.findByIdAndUpdate(setup.school._id, { is_policy_override_active: true });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('allowed');
    expect(res.body.reason).toBe('emergency_override_active');
  });

  it('should return allowed with reason outside_school_hours when outside hours', async () => {
    const setup = await createFullClassSetup({
      school: { school_hours_start: '23:58', school_hours_end: '23:59' },
    });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('allowed');
    expect(res.body.reason).toBe('outside_school_hours');
  });

  it('should return allowed with reason non_instructional_period for lunch period', async () => {
    const setup = await createFullClassSetup({
      period: { type: 'lunch' },
    });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('allowed');
    expect(res.body.reason).toBe('non_instructional_period');
  });

  it('should return allowed with reason no_policy_assigned when no policy on period or class', async () => {
    const setup = await createFullClassSetup();

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('allowed');
    expect(res.body.reason).toBe('no_policy_assigned');
  });

  it('should return restricted with reason policy_in_effect when policy assigned to period', async () => {
    const setup = await createFullClassSetup();
    const policy = await createPolicy({
      school_id: setup.school._id,
      name: 'Block Social',
      mode: 'block_specific',
      rules: {
        block: { categoryKeys: ['Social'], appKeys: [] },
        allow: { categoryKeys: [], appKeys: [] },
      },
    });
    await Period.findByIdAndUpdate(setup.period._id, { policy_id: policy._id });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('restricted');
    expect(res.body.reason).toBe('policy_in_effect');
    expect(res.body.finalRules).toBeDefined();
    expect(res.body.finalRules.block.categoryKeys).toContain('Social');
  });

  it('should return allowed with reason teacher_exception_allow_all when allow_all exception active', async () => {
    const setup = await createFullClassSetup();
    const policy = await createPolicy({
      school_id: setup.school._id,
      name: 'Block Social',
      mode: 'block_specific',
      rules: {
        block: { categoryKeys: ['Social'], appKeys: [] },
        allow: { categoryKeys: [], appKeys: [] },
      },
    });
    await Period.findByIdAndUpdate(setup.period._id, { policy_id: policy._id });

    await createTeacherException({
      school_id: setup.school._id,
      teacher_id: setup.teacher._id,
      student_id: setup.student._id,
      exception_type: 'allow_all',
      expiry_time: new Date(Date.now() + 60 * 60 * 1000),
    });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('allowed');
    expect(res.body.reason).toBe('teacher_exception_allow_all');
  });

  it('should merge allow_specific exception rules with base policy', async () => {
    const setup = await createFullClassSetup();
    const policy = await createPolicy({
      school_id: setup.school._id,
      name: 'Block Social',
      mode: 'block_specific',
      rules: {
        block: { categoryKeys: ['Social'], appKeys: [] },
        allow: { categoryKeys: [], appKeys: [] },
      },
    });
    await Period.findByIdAndUpdate(setup.period._id, { policy_id: policy._id });

    await createTeacherException({
      school_id: setup.school._id,
      teacher_id: setup.teacher._id,
      student_id: setup.student._id,
      exception_type: 'allow_specific',
      rules: { categoryKeys: ['Education'], appKeys: ['Khan Academy'] },
      expiry_time: new Date(Date.now() + 60 * 60 * 1000),
    });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.reason).toBe('policy_in_effect');
    expect(res.body.finalRules).toBeDefined();
    expect(res.body.finalRules.allow.categoryKeys).toContain('Education');
    expect(res.body.finalRules.allow.appKeys).toContain('Khan Academy');
  });

  it('should return allowed with reason full_exemption for approved full_exemption accommodation', async () => {
    const setup = await createFullClassSetup();

    await createStudentAccommodation({
      school_id: setup.school._id,
      student_id: setup.student._id,
      requested_by: setup.admin._id,
      accommodation_type: 'full_exemption',
      status: 'approved',
      effective_date: new Date(Date.now() - 24 * 60 * 60 * 1000),
      expiry_date: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/current')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('allowed');
    expect(res.body.reason).toBe('full_exemption');
  });
});

// ============================================================
// GET /api/policy/scheduled
// ============================================================

describe('GET /api/policy/scheduled', () => {

  it('should return 401 without a token', async () => {
    const res = await request.get('/api/policy/scheduled');
    expect(res.status).toBe(401);
  });

  it('should return 403 with ENROLLMENT_RESET when no active enrollment', async () => {
    const setup = await createFullClassSetup();
    // Deactivate the device enrollment so the student has no active enrollment
    await DeviceEnrollment.findByIdAndUpdate(setup.deviceEnrollment._id, {
      enrollment_status: 'inactive',
    });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/scheduled')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ENROLLMENT_RESET');
  });

  it('should return empty scheduled_policies with emergency_override true when override is on', async () => {
    const setup = await createFullClassSetup();
    await School.findByIdAndUpdate(setup.school._id, { is_policy_override_active: true });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/scheduled')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.scheduled_policies).toEqual([]);
    expect(res.body.emergency_override).toBe(true);
  });

  it('should return empty scheduled_policies with no_school true when no day entry exists', async () => {
    const setup = await createFullClassSetup({
      day: { date: new Date('2020-01-01') },
    });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/scheduled')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.scheduled_policies).toEqual([]);
    expect(res.body.no_school).toBe(true);
  });

  it('should return scheduled_policies with period info (happy path)', async () => {
    const setup = await createFullClassSetup();

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/scheduled')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.scheduled_policies).toBeDefined();
    expect(res.body.scheduled_policies.length).toBeGreaterThanOrEqual(1);

    const firstPolicy = res.body.scheduled_policies[0];
    expect(firstPolicy.period_name).toBe('Period 1');
    expect(firstPolicy.period_type).toBe('class');
    expect(firstPolicy.start_time).toBeDefined();
    expect(firstPolicy.end_time).toBeDefined();
  });

  it('should include policy info in scheduled_policies when policy assigned', async () => {
    const setup = await createFullClassSetup();
    const policy = await createPolicy({
      school_id: setup.school._id,
      name: 'Block Social',
      mode: 'block_specific',
      rules: {
        block: { categoryKeys: ['Social'], appKeys: [] },
        allow: { categoryKeys: [], appKeys: [] },
      },
    });
    await Period.findByIdAndUpdate(setup.period._id, { policy_id: policy._id });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/scheduled')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.scheduled_policies.length).toBeGreaterThanOrEqual(1);

    const scheduledPolicy = res.body.scheduled_policies[0];
    expect(scheduledPolicy.policy_name).toBe('Block Social');
    expect(scheduledPolicy.is_restricted).toBe(true);
    expect(scheduledPolicy.final_rules).toBeDefined();
    expect(scheduledPolicy.final_rules.block.categoryKeys).toContain('Social');
  });

  it('should return active_exception when teacher exception exists', async () => {
    const setup = await createFullClassSetup();
    const policy = await createPolicy({
      school_id: setup.school._id,
      name: 'Block Social',
      mode: 'block_specific',
      rules: {
        block: { categoryKeys: ['Social'], appKeys: [] },
        allow: { categoryKeys: [], appKeys: [] },
      },
    });
    await Period.findByIdAndUpdate(setup.period._id, { policy_id: policy._id });

    await createTeacherException({
      school_id: setup.school._id,
      teacher_id: setup.teacher._id,
      student_id: setup.student._id,
      exception_type: 'allow_all',
      expiry_time: new Date(Date.now() + 60 * 60 * 1000),
    });

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/scheduled')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.active_exception).toBeDefined();
    expect(res.body.active_exception).not.toBeNull();
    expect(res.body.active_exception.type).toBe('allow_all');
    expect(res.body.active_exception.expires_at).toBeDefined();
  });

  it('should include school_hours and date in response', async () => {
    const setup = await createFullClassSetup();

    const token = makeToken(setup.student, setup.school);
    const res = await request
      .get('/api/policy/scheduled')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.school_hours).toBeDefined();
    expect(res.body.school_hours.start).toBe('00:00');
    expect(res.body.school_hours.end).toBe('23:59');
    expect(res.body.school_hours.timezone).toBe('UTC');
    expect(res.body.date).toBeDefined();
  });
});

const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken } = require('../helpers/auth');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const emailService = require('../../services/emailService');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Feedback Routes - POST /api/feedback', () => {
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

  it('should return 401 without token', async () => {
    const res = await request.post('/api/feedback').send({ type: 'bug', message: 'Test' });
    expect(res.status).toBe(401);
  });

  it('should return 400 when message is missing', async () => {
    const res = await request
      .post('/api/feedback')
      .set('Authorization', `Bearer ${token()}`)
      .send({ type: 'bug' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/message.*required/i);
  });

  it('should return 400 when message exceeds 5000 characters', async () => {
    const res = await request
      .post('/api/feedback')
      .set('Authorization', `Bearer ${token()}`)
      .send({ type: 'bug', message: 'a'.repeat(5001) });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/too long/i);
  });

  it('should return 200 and send feedback email', async () => {
    emailService.sendFeedbackEmail.mockClear();

    const res = await request
      .post('/api/feedback')
      .set('Authorization', `Bearer ${token()}`)
      .send({ type: 'suggestion', message: 'Please add dark mode' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(emailService.sendFeedbackEmail).toHaveBeenCalledTimes(1);
    expect(emailService.sendFeedbackEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'suggestion',
        message: 'Please add dark mode',
        userEmail: admin.email_address,
      })
    );
  });

  it('should default unknown type to other', async () => {
    emailService.sendFeedbackEmail.mockClear();

    const res = await request
      .post('/api/feedback')
      .set('Authorization', `Bearer ${token()}`)
      .send({ type: 'invalid_type', message: 'Some feedback' });

    expect(res.status).toBe(200);
    expect(emailService.sendFeedbackEmail).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'other' })
    );
  });

  it('should work for teacher users', async () => {
    const teacher = await createUser({ user_type: 'teacher', school_id: school._id });
    const t = teacherToken({
      userId: teacher.user_id,
      mongoId: teacher._id.toString(),
      schoolMongoId: school._id.toString(),
      schoolId: school.school_id,
    });

    const res = await request
      .post('/api/feedback')
      .set('Authorization', `Bearer ${t}`)
      .send({ type: 'bug', message: 'Found a bug' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

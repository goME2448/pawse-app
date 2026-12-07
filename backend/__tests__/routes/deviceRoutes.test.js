const { getApp } = require('../helpers/app');
const { studentToken } = require('../helpers/auth');
const { createTestSchoolWithStudentEnrolled } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const Device = require('../../models/Device');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Device Routes - /api/devices', () => {
  let school, student, device, deviceEnrollment;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithStudentEnrolled();
    school = bundle.school;
    student = bundle.student;
    device = bundle.device;
    deviceEnrollment = bundle.deviceEnrollment;
  });

  function token(overrides = {}) {
    return studentToken({
      userId: student.user_id,
      mongoId: student._id.toString(),
      schoolMongoId: school._id.toString(),
      schoolId: school.school_id,
      ...overrides,
    });
  }

  describe('POST /push-tokens', () => {
    it('should return 401 without token', async () => {
      const res = await request.post('/api/devices/push-tokens').send({ push_token: 'abc' });
      expect(res.status).toBe(401);
    });

    it('should return 400 when no tokens provided', async () => {
      const res = await request
        .post('/api/devices/push-tokens')
        .set('Authorization', `Bearer ${token()}`)
        .send({});
      expect(res.status).toBe(400);
    });

    it('should update push token', async () => {
      const res = await request
        .post('/api/devices/push-tokens')
        .set('Authorization', `Bearer ${token()}`)
        .send({ push_token: 'new-apns-token-123' });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const updated = await Device.findById(device._id);
      expect(updated.push_token).toBe('new-apns-token-123');
    });

    it('should update live activity push token', async () => {
      const res = await request
        .post('/api/devices/push-tokens')
        .set('Authorization', `Bearer ${token()}`)
        .send({ live_activity_push_token: 'la-token-456' });
      expect(res.status).toBe(200);
      expect(res.body.data.live_activity_token_updated).toBe(true);
    });

    it('should return 404 when no active enrollment', async () => {
      const DeviceEnrollment = require('../../models/DeviceEnrollment');
      await DeviceEnrollment.findByIdAndUpdate(deviceEnrollment._id, { enrollment_status: 'revoked' });
      const res = await request
        .post('/api/devices/push-tokens')
        .set('Authorization', `Bearer ${token()}`)
        .send({ push_token: 'test' });
      expect(res.status).toBe(404);
    });
  });

  describe('DELETE /live-activity-token', () => {
    it('should return 401 without token', async () => {
      const res = await request.delete('/api/devices/live-activity-token');
      expect(res.status).toBe(401);
    });

    it('should clear live activity token', async () => {
      await Device.findByIdAndUpdate(device._id, { live_activity_push_token: 'old-token' });
      const res = await request
        .delete('/api/devices/live-activity-token')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(200);
      const updated = await Device.findById(device._id);
      expect(updated.live_activity_push_token).toBeUndefined();
    });

    it('should return 404 when no active enrollment', async () => {
      const DeviceEnrollment = require('../../models/DeviceEnrollment');
      await DeviceEnrollment.findByIdAndUpdate(deviceEnrollment._id, { enrollment_status: 'revoked' });
      const res = await request
        .delete('/api/devices/live-activity-token')
        .set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(404);
    });
  });

  describe('POST /push-tokens (additional)', () => {
    it('should update both tokens in a single request', async () => {
      const res = await request
        .post('/api/devices/push-tokens')
        .set('Authorization', `Bearer ${token()}`)
        .send({ push_token: 'apns-123', live_activity_push_token: 'la-456' });

      expect(res.status).toBe(200);
      expect(res.body.data.push_token_updated).toBe(true);
      expect(res.body.data.live_activity_token_updated).toBe(true);

      const updated = await Device.findById(device._id);
      expect(updated.push_token).toBe('apns-123');
      expect(updated.live_activity_push_token).toBe('la-456');
    });

    it('should preserve existing push_token when only updating live_activity_push_token', async () => {
      await Device.findByIdAndUpdate(device._id, { push_token: 'existing-apns' });

      const res = await request
        .post('/api/devices/push-tokens')
        .set('Authorization', `Bearer ${token()}`)
        .send({ live_activity_push_token: 'new-la-token' });

      expect(res.status).toBe(200);
      const updated = await Device.findById(device._id);
      expect(updated.push_token).toBe('existing-apns');
      expect(updated.live_activity_push_token).toBe('new-la-token');
    });

    it('should update last_check_in timestamp', async () => {
      const before = new Date();
      await request
        .post('/api/devices/push-tokens')
        .set('Authorization', `Bearer ${token()}`)
        .send({ push_token: 'test-token' });

      const updated = await Device.findById(device._id);
      expect(updated.last_check_in).toBeDefined();
      expect(new Date(updated.last_check_in).getTime()).toBeGreaterThanOrEqual(before.getTime());
    });
  });
});

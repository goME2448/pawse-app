const { getApp } = require('../helpers/app');
const { studentToken, generateToken } = require('../helpers/auth');
const { createTestSchoolWithStudentEnrolled } = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const ComplianceLog = require('../../models/ComplianceLog');
const DeviceEnrollment = require('../../models/DeviceEnrollment');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('Compliance Routes - /api/compliance', () => {
  let school, student, device, deviceEnrollment;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithStudentEnrolled();
    school = bundle.school;
    student = bundle.student;
    device = bundle.device;
    deviceEnrollment = bundle.deviceEnrollment;
  });

  function makeToken(s, sch) {
    return studentToken({
      userId: (s || student).user_id,
      mongoId: (s || student)._id.toString(),
      schoolMongoId: (sch || school)._id.toString(),
      schoolId: (sch || school).school_id,
    });
  }

  // ========== POST /api/compliance/log ==========

  describe('POST /api/compliance/log', () => {
    it('should return 401 without a token', async () => {
      const res = await request.post('/api/compliance/log').send({ event_type: 'test' });
      expect(res.status).toBe(401);
    });

    it('should return 400 when event_type is missing', async () => {
      const res = await request
        .post('/api/compliance/log')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/event_type/i);
    });

    it('should return 201 and create a ComplianceLog entry', async () => {
      const res = await request
        .post('/api/compliance/log')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ event_type: 'permissions_disabled_detected', device_info: { foo: 'bar' } });

      expect(res.status).toBe(201);
      expect(res.body.message).toMatch(/logged/i);
    });

    it('should persist a ComplianceLog with correct user_id, school_id, and event_type', async () => {
      await request
        .post('/api/compliance/log')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ event_type: 'screen_time_disabled' });

      const logs = await ComplianceLog.find({});
      expect(logs).toHaveLength(1);
      expect(logs[0].user_id.toString()).toBe(student._id.toString());
      expect(logs[0].school_id.toString()).toBe(school._id.toString());
      expect(logs[0].event_type).toBe('screen_time_disabled');
    });
  });

  // ========== POST /api/compliance/heartbeat ==========

  describe('POST /api/compliance/heartbeat', () => {
    it('should return 401 without a token', async () => {
      const res = await request.post('/api/compliance/heartbeat').send({ screenTimeStatus: 'approved' });
      expect(res.status).toBe(401);
    });

    it('should return 400 when screenTimeStatus is missing', async () => {
      const res = await request
        .post('/api/compliance/heartbeat')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Incomplete compliance payload/i);
    });

    it('should return 404 when no active enrollment exists', async () => {
      // Deactivate the enrollment so none is found
      await DeviceEnrollment.updateOne(
        { _id: deviceEnrollment._id },
        { enrollment_status: 'inactive' }
      );

      const res = await request
        .post('/api/compliance/heartbeat')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ screenTimeStatus: 'approved' });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/not found/i);
    });

    it('should return 200 and set Compliant when screenTimeStatus is approved', async () => {
      const res = await request
        .post('/api/compliance/heartbeat')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ screenTimeStatus: 'approved' });

      expect(res.status).toBe(200);

      const updated = await DeviceEnrollment.findById(deviceEnrollment._id);
      expect(updated.current_compliance_status.status).toBe('Compliant');
      expect(updated.current_compliance_status.reason).toMatch(/All compliance checks passed/i);
    });

    it('should return 200 and set Non-Compliant when screenTimeStatus is not approved', async () => {
      const res = await request
        .post('/api/compliance/heartbeat')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ screenTimeStatus: 'notDetermined' });

      expect(res.status).toBe(200);

      const updated = await DeviceEnrollment.findById(deviceEnrollment._id);
      expect(updated.current_compliance_status.status).toBe('Non-Compliant');
      expect(updated.current_compliance_status.reason).toMatch(/Screen Time disabled/i);
    });

    it('should increment violation counter on Screen Time disable', async () => {
      const res = await request
        .post('/api/compliance/heartbeat')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ screenTimeStatus: 'denied' });

      expect(res.status).toBe(200);

      const updated = await DeviceEnrollment.findById(deviceEnrollment._id);
      expect(updated.current_compliance_status.status).toBe('Non-Compliant');
      expect(updated.screen_time_violations_today).toBe(1);
    });

    it('should ignore grace period and escalation level — always Non-Compliant instantly', async () => {
      // Even with inGracePeriod=true and low escalationLevel, status is Non-Compliant
      const res = await request
        .post('/api/compliance/heartbeat')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({
          screenTimeStatus: 'notDetermined',
          inGracePeriod: true,
          escalationLevel: 1,
        });

      expect(res.status).toBe(200);

      const updated = await DeviceEnrollment.findById(deviceEnrollment._id);
      expect(updated.current_compliance_status.status).toBe('Non-Compliant');
      expect(updated.current_compliance_status.reason).toMatch(/Screen Time disabled/i);
    });

    it('should update last_heartbeat_utc on heartbeat', async () => {
      const before = deviceEnrollment.last_heartbeat_utc;

      await request
        .post('/api/compliance/heartbeat')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ screenTimeStatus: 'approved' });

      const updated = await DeviceEnrollment.findById(deviceEnrollment._id);
      expect(updated.last_heartbeat_utc).toBeDefined();
      // Heartbeat should be recent (within last 5 seconds)
      expect(new Date() - updated.last_heartbeat_utc).toBeLessThan(5000);
    });

    it('should reset missed_pings_count to 0 on heartbeat', async () => {
      // Set a nonzero missed_pings_count first
      deviceEnrollment.missed_pings_count = 5;
      await deviceEnrollment.save();

      await request
        .post('/api/compliance/heartbeat')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ screenTimeStatus: 'approved' });

      const updated = await DeviceEnrollment.findById(deviceEnrollment._id);
      expect(updated.missed_pings_count).toBe(0);
    });
  });

  // ========== POST /api/compliance/setup-complete ==========

  describe('POST /api/compliance/setup-complete', () => {
    it('should return 401 without a token', async () => {
      const res = await request.post('/api/compliance/setup-complete').send({});
      expect(res.status).toBe(401);
    });

    it('should return 404 when no active enrollment exists', async () => {
      await DeviceEnrollment.updateOne(
        { _id: deviceEnrollment._id },
        { enrollment_status: 'inactive' }
      );

      const res = await request
        .post('/api/compliance/setup-complete')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({});

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/No active enrollment/i);
    });

    it('should return 200, set Compliant status, and create a ComplianceLog', async () => {
      const res = await request
        .post('/api/compliance/setup-complete')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/compliant/i);

      // Verify enrollment was updated
      const updated = await DeviceEnrollment.findById(deviceEnrollment._id);
      expect(updated.current_compliance_status.status).toBe('Compliant');
      expect(updated.current_compliance_status.reason).toMatch(/setup completed/i);
      expect(updated.last_heartbeat_utc).toBeDefined();
      expect(updated.missed_pings_count).toBe(0);

      // Verify ComplianceLog was created
      const logs = await ComplianceLog.find({ user_id: student._id });
      expect(logs).toHaveLength(1);
      expect(logs[0].event_type).toBe('setup_complete');
      expect(logs[0].school_id.toString()).toBe(school._id.toString());
    });
  });

  // ========== POST /api/compliance/report-violation ==========

  describe('POST /api/compliance/report-violation', () => {
    it('should return 401 without a token', async () => {
      const res = await request.post('/api/compliance/report-violation').send({ violationType: 'vpn_detected' });
      expect(res.status).toBe(401);
    });

    it('should return 400 when violationType is missing', async () => {
      const res = await request
        .post('/api/compliance/report-violation')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/violationType/i);
    });

    it('should return 200, create ComplianceLog with violation_reported, and set Non-Compliant', async () => {
      const res = await request
        .post('/api/compliance/report-violation')
        .set('Authorization', `Bearer ${makeToken()}`)
        .send({ violationType: 'screen_time_disabled' });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/Violation reported/i);

      // Verify ComplianceLog was created
      const logs = await ComplianceLog.find({ user_id: student._id });
      expect(logs).toHaveLength(1);
      expect(logs[0].event_type).toBe('violation_reported');
      expect(logs[0].device_info.violationType).toBe('screen_time_disabled');
      expect(logs[0].school_id.toString()).toBe(school._id.toString());

      // Verify enrollment status is Non-Compliant
      const updated = await DeviceEnrollment.findById(deviceEnrollment._id);
      expect(updated.current_compliance_status.status).toBe('Non-Compliant');
      expect(updated.current_compliance_status.reason).toMatch(/Screen Time/i);
    });
  });
});

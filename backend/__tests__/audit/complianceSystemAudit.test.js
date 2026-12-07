/**
 * Compliance system audit instrument (July 2026).
 *
 * These tests are EVIDENCE, not aspiration. The audit wrote each defect as a
 * DEFECT test asserting the broken behavior, paired with a skipped CONTRACT test
 * asserting the intended behavior from the April 2026 compliance redesign. As
 * each defect was fixed, its DEFECT test was deleted and its CONTRACT twin
 * un-skipped, so the CONTRACT tests at the bottom of this file now all run and
 * pass. The WORKS tests pin behavior the audit found already correct.
 *
 * Every assertion cites the production line it exercises.
 */

const { getApp } = require('../helpers/app');
const { studentToken, teacherToken } = require('../helpers/auth');
const {
  createTestSchoolWithStudentEnrolled,
  createFullClassSetup,
  createUser,
  createDevice,
  createDeviceEnrollment,
  createTeacherNotification,
  createClassInstance,
  createEnrollment,
} = require('../helpers/factories');
const { useTestDB } = require('../helpers/dbHooks');
const ComplianceLog = require('../../models/ComplianceLog');
const DeviceEnrollment = require('../../models/DeviceEnrollment');
const Enrollment = require('../../models/Enrollment');
const TeacherNotification = require('../../models/TeacherNotification');
const pushNotificationService = require('../../services/pushNotificationService');
const complianceJobs = require('../../jobs/complianceJobs');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

afterEach(() => {
  // Belt and braces: never leak the job intervals out of a test.
  complianceJobs.stop();
});

const MIN = 60 * 1000;

function makeToken(student, school) {
  return studentToken({
    userId: student.user_id,
    mongoId: student._id.toString(),
    schoolMongoId: school._id.toString(),
    schoolId: school.school_id,
  });
}

/** Poll until `fn` resolves truthy or the deadline passes. */
async function waitFor(fn, { timeout = 8000, interval = 50 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('waitFor: condition not met in time');
    await new Promise((r) => setTimeout(r, interval));
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Run exactly one cycle of the compliance jobs. start() invokes
 * checkHeartbeatCompliance() immediately (jobs/complianceJobs.js:899); stop()
 * clears the intervals before the 5-minute repeat can fire. `marker` is a
 * positive DB effect to wait on; absence assertions then follow a settle delay.
 */
async function runJobCycle(marker) {
  complianceJobs.start();
  try {
    await waitFor(marker);
  } finally {
    complianceJobs.stop();
  }
}

/** School overrides that make the sweep job treat the school as in session now. */
const IN_SESSION_SCHOOL = {
  timezone: 'UTC',
  school_hours_start: '00:00',
  school_hours_end: '23:59',
};

/** School hours 2h..3h ahead of now (UTC) — provably out of session at runtime. */
function outOfSessionHours() {
  const fmt = (d) =>
    `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return {
    timezone: 'UTC',
    school_hours_start: fmt(new Date(Date.now() + 2 * 60 * MIN)),
    school_hours_end: fmt(new Date(Date.now() + 3 * 60 * MIN)),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/compliance/extension-heartbeat: the endpoint found dead in July 2026
// ─────────────────────────────────────────────────────────────────────────────

describe('extension-heartbeat (complianceRoutes.js:444)', () => {
  let school, student, deviceEnrollment;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithStudentEnrolled();
    school = bundle.school;
    student = bundle.student;
    deviceEnrollment = bundle.deviceEnrollment;
  });

  it('WORKS: rejects non-student callers with 403 (complianceRoutes.js:451)', async () => {
    const res = await request
      .post('/api/compliance/extension-heartbeat')
      .set('Authorization', `Bearer ${teacherToken({ schoolMongoId: school._id.toString() })}`)
      .send({ screenTimeStatus: 'approved' });
    expect(res.status).toBe(403);
  });

  it('WORKS: returns 404 when there is no active enrollment (complianceRoutes.js:468)', async () => {
    await DeviceEnrollment.updateOne({ _id: deviceEnrollment._id }, { enrollment_status: 'inactive' });
    const res = await request
      .post('/api/compliance/extension-heartbeat')
      .set('Authorization', `Bearer ${makeToken(student, school)}`)
      .send({ screenTimeStatus: 'approved' });
    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/compliance/heartbeat — foreground path and its unvalidated `source`
// ─────────────────────────────────────────────────────────────────────────────

describe('foreground heartbeat (complianceRoutes.js:187)', () => {
  let school, student, deviceEnrollment;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithStudentEnrolled();
    school = bundle.school;
    student = bundle.student;
    deviceEnrollment = bundle.deviceEnrollment;
  });

  function heartbeat(body) {
    return request
      .post('/api/compliance/heartbeat')
      .set('Authorization', `Bearer ${makeToken(student, school)}`)
      .send(body);
  }

  it('WORKS: enum-valid sources pass — omitted defaults to foreground; background and extension are accepted', async () => {
    expect((await heartbeat({ screenTimeStatus: 'approved' })).status).toBe(200);
    let enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.last_heartbeat_source).toBe('foreground');

    expect((await heartbeat({ screenTimeStatus: 'approved', source: 'background' })).status).toBe(200);
    enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.last_heartbeat_source).toBe('background');

    expect((await heartbeat({ screenTimeStatus: 'approved', source: 'extension' })).status).toBe(200);
    enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.last_heartbeat_source).toBe('extension');
  });

  it('WORKS: notifications disabled → Warning + compliance_warning log (complianceRoutes.js:268-274,336-344)', async () => {
    const res = await heartbeat({ screenTimeStatus: 'approved', notificationStatus: 'denied' });
    expect(res.status).toBe(200);

    const enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.current_compliance_status.status).toBe('Warning');
    const log = await ComplianceLog.findOne({ user_id: student._id, event_type: 'compliance_warning' });
    expect(log).not.toBeNull();
  });

  it('WORKS: location disabled → Warning (complianceRoutes.js:277-282)', async () => {
    await heartbeat({ screenTimeStatus: 'approved', notificationStatus: 'authorized', locationStatus: 'denied' });
    const enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.current_compliance_status.status).toBe('Warning');
    expect(enrollment.current_compliance_status.reason).toMatch(/Location/i);
  });

  it('WORKS: off-campus report → Off-Campus + left_campus log + location recorded (complianceRoutes.js:306-311,370-377,403-408)', async () => {
    await heartbeat({ screenTimeStatus: 'approved', is_on_campus: false });
    const enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.current_compliance_status.status).toBe('Off-Campus');
    expect(enrollment.last_known_location.was_on_campus).toBe(false);
    const log = await ComplianceLog.findOne({ user_id: student._id, event_type: 'left_campus' });
    expect(log).not.toBeNull();
  });

  it('WORKS: mock location → Non-Compliant + tampering_detected log, but raw off-campus report is what last_known_location stores (complianceRoutes.js:292-297,403-408)', async () => {
    await heartbeat({ screenTimeStatus: 'approved', is_on_campus: false, is_mock: true });
    const enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.current_compliance_status.status).toBe('Non-Compliant');
    const log = await ComplianceLog.findOne({ user_id: student._id, event_type: 'tampering_detected' });
    expect(log).not.toBeNull();
    // Note for the audit: the spoofed (false) report is persisted, so a
    // GPS-spoofing student who then goes silent is treated as off-campus
    // (absent, not escalated) by the sweep job's location branch.
    expect(enrollment.last_known_location.was_on_campus).toBe(false);
  });

  it('WORKS: clock manipulation → Warning (complianceRoutes.js:301-305)', async () => {
    await heartbeat({ screenTimeStatus: 'approved', is_clock_manipulated: true });
    const enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.current_compliance_status.status).toBe('Warning');
    expect(enrollment.current_compliance_status.reason).toMatch(/clock/i);
  });

  it('WORKS: recovery → Compliant + compliance_restored log + open teacher notifications resolved (complianceRoutes.js:379-393)', async () => {
    deviceEnrollment.current_compliance_status = { status: 'Non-Compliant', reason: 'Screen Time disabled' };
    await deviceEnrollment.save();
    await createTeacherNotification({
      student_id: student._id,
      school_id: school._id,
      notification_type: 'compliance_violation',
      severity: 'critical',
    });

    const res = await heartbeat({ screenTimeStatus: 'approved' });
    expect(res.status).toBe(200);

    const enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.current_compliance_status.status).toBe('Compliant');
    const log = await ComplianceLog.findOne({ user_id: student._id, event_type: 'compliance_restored' });
    expect(log).not.toBeNull();
    const notification = await TeacherNotification.findOne({ student_id: student._id });
    expect(notification.resolution_status).toBe('resolved');
    expect(notification.resolved_by).toBe('student');
  });

  it('WORKS: real-time teacher notification on Screen Time disable during a live period (complianceRoutes.js:363-367, notifyTeacherOfRealTimeViolation)', async () => {
    const ctx = await createFullClassSetup();
    const res = await request
      .post('/api/compliance/heartbeat')
      .set('Authorization', `Bearer ${makeToken(ctx.student, ctx.school)}`)
      .send({ screenTimeStatus: 'denied' });
    expect(res.status).toBe(200);

    // The notify helper is fire-and-forget (not awaited), so poll.
    const notification = await waitFor(() =>
      TeacherNotification.findOne({ student_id: ctx.student._id })
    );
    expect(notification.teacher_id.toString()).toBe(ctx.teacher._id.toString());
    expect(notification.notification_type).toBe('permissions_revoked');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// The sweep job — jobs/complianceJobs.js checkHeartbeatCompliance()
// ─────────────────────────────────────────────────────────────────────────────

describe('compliance sweep job (jobs/complianceJobs.js:371)', () => {
  it('CONTRACT: escalation keys on heartbeat age — a student in a restricted period whose device has been silent escalates on the next sweep, despite the ping pass re-stamping last_ping_sent_utc', async () => {
    const ctx = await createFullClassSetup();
    // Device silent for 30 minutes during a live period. Escalation must key
    // on last_heartbeat_utc (which only device reports write), so the ping
    // pass stamping last_ping_sent_utc every cycle cannot starve it.
    await DeviceEnrollment.updateOne(
      { _id: ctx.deviceEnrollment._id },
      {
        $set: {
          last_ping_sent_utc: new Date(Date.now() - 30 * MIN),
          last_heartbeat_utc: new Date(Date.now() - 30 * MIN),
          'current_compliance_status.status': 'Compliant',
          missed_pings_count: 0,
        },
      }
    );

    await runJobCycle(async () => {
      const e = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
      return e.missed_pings_count === 1;
    });

    const enrollment = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
    expect(enrollment.current_compliance_status.status).toBe('Unverified');
    expect(enrollment.current_compliance_status.reason).toMatch(/missed 1 heartbeat/);
    // The ping pass still stamps its telemetry — it just no longer gates escalation.
    expect(Date.now() - enrollment.last_ping_sent_utc.getTime()).toBeLessThan(MIN);
    const log = await ComplianceLog.findOne({ user_id: ctx.student._id, event_type: 'heartbeat_lost' });
    expect(log).not.toBeNull();
  });

  it('CONTRACT: a device heard from within two sweep intervals is trusted; escalation begins once its heartbeat crosses that threshold — the goes-quiet-during-class product story', async () => {
    const ctx = await createFullClassSetup();
    // Heartbeat 6 minutes old: older than one sweep interval, but inside the
    // 2× grace that tolerates a device sitting between periodic checkpoints.
    await DeviceEnrollment.updateOne(
      { _id: ctx.deviceEnrollment._id },
      {
        $set: {
          last_heartbeat_utc: new Date(Date.now() - 6 * MIN),
          'current_compliance_status.status': 'Compliant',
          missed_pings_count: 0,
        },
      }
    );

    await runJobCycle(async () => {
      const e = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
      return e.last_ping_sent_utc && Date.now() - e.last_ping_sent_utc.getTime() < MIN;
    });
    await sleep(500); // let the escalation pass of the same cycle finish

    let enrollment = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
    expect(enrollment.missed_pings_count).toBe(0);
    expect(enrollment.current_compliance_status.status).toBe('Compliant');

    // The student stays silent: the heartbeat ages past two sweep intervals.
    await DeviceEnrollment.updateOne(
      { _id: ctx.deviceEnrollment._id },
      { $set: { last_heartbeat_utc: new Date(Date.now() - 11 * MIN) } }
    );

    await runJobCycle(async () => {
      const e = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
      return e.missed_pings_count === 1;
    });

    enrollment = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
    expect(enrollment.current_compliance_status.status).toBe('Unverified');
  });

  it('CONTRACT: outside a restricted period nothing accrues — no miss counting, no teacher notification; escalation only judges students who are supposed to be restricted right now', async () => {
    // In-session school, but no class/period/day: nobody is restricted, so the
    // sweep must leave this silent device alone instead of escalating it into
    // a threshold crossing no teacher notification could ever attach to.
    const bundle = await createTestSchoolWithStudentEnrolled({ school: IN_SESSION_SCHOOL });
    await DeviceEnrollment.updateOne(
      { _id: bundle.deviceEnrollment._id },
      {
        $set: {
          last_ping_sent_utc: new Date(Date.now() - 20 * MIN),
          last_heartbeat_utc: new Date(Date.now() - 60 * MIN),
          'current_compliance_status.status': 'Unverified',
          missed_pings_count: 3,
        },
      }
    );

    complianceJobs.start();
    await sleep(700);
    complianceJobs.stop();

    const enrollment = await DeviceEnrollment.findById(bundle.deviceEnrollment._id).lean();
    expect(enrollment.missed_pings_count).toBe(3); // unchanged
    expect(enrollment.current_compliance_status.status).toBe('Unverified');
    expect(await TeacherNotification.countDocuments({})).toBe(0);
  });

  it('CONTRACT: the 4th consecutive in-period miss creates the teacher notification — labeled unverified-not-noncompliant, minutes math matching the 5-minute sweep cadence', async () => {
    const ctx = await createFullClassSetup();

    // Give the student a second class with no period assignment, enrolled
    // AHEAD of the real one: the notify path must find the class matching the
    // current period among all enrollments, not just the student's first.
    const decoyClass = await createClassInstance({
      school_id: ctx.school._id,
      name: 'Decoy Class',
      period_ids: [],
      period_names: [],
    });
    await Enrollment.deleteOne({ _id: ctx.studentEnrollment._id });
    await createEnrollment({
      person_id: ctx.student._id,
      class_instance_id: decoyClass._id,
      role: 'student',
    });
    await createEnrollment({
      person_id: ctx.student._id,
      class_instance_id: ctx.classInstance._id,
      role: 'student',
    });

    // Three misses already accrued; this cycle produces the 4th, which is
    // exactly the TEACHER_NOTIFY_THRESHOLD trigger condition.
    await DeviceEnrollment.updateOne(
      { _id: ctx.deviceEnrollment._id },
      {
        $set: {
          last_heartbeat_utc: new Date(Date.now() - 60 * MIN),
          'current_compliance_status.status': 'Unverified',
          missed_pings_count: 3,
        },
      }
    );

    await runJobCycle(async () => {
      const e = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
      return e.missed_pings_count === 4;
    });

    // The notify helper runs after the bulk write; poll for the notification.
    const notification = await waitFor(() =>
      TeacherNotification.findOne({ student_id: ctx.student._id })
    );
    expect(notification.teacher_id.toString()).toBe(ctx.teacher._id.toString());
    // 'Unverified' must not fall through the typeMap to compliance_violation
    // ("is non-compliant" — a claim the sweep cannot make).
    expect(notification.notification_type).toBe('device_offline');
    expect(notification.severity).toBe('warning');
    expect(notification.period_id.toString()).toBe(ctx.period._id.toString());
    // 4 misses × 5-minute sweeps ≈ 20 minutes, not the old ×10 math's 40.
    expect(notification.message).toMatch(/20\+ minutes/);
  });

  it('WORKS: a silent off-campus device in a restricted period is treated as absent, not escalated (jobs/complianceJobs.js location branch)', async () => {
    // In-period fixture: escalation (and its location branch) is scoped to
    // students in the current restricted period.
    const ctx = await createFullClassSetup();
    await DeviceEnrollment.updateOne(
      { _id: ctx.deviceEnrollment._id },
      {
        $set: {
          last_heartbeat_utc: new Date(Date.now() - 30 * MIN),
          'current_compliance_status.status': 'Compliant',
          missed_pings_count: 0,
          last_known_location: { timestamp: new Date(Date.now() - 30 * MIN), was_on_campus: false },
        },
      }
    );

    await runJobCycle(async () => {
      const e = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
      return e.current_compliance_status.status === 'Off-Campus';
    });

    const enrollment = await DeviceEnrollment.findById(ctx.deviceEnrollment._id).lean();
    expect(enrollment.missed_pings_count).toBe(0);
    const log = await ComplianceLog.findOne({ user_id: ctx.student._id, event_type: 'absent_off_campus' });
    expect(log).not.toBeNull();
  });

  it('WORKS: outside school hours, degraded statuses reset to Unknown but app-deletion detections persist (jobs/complianceJobs.js:455-486)', async () => {
    const bundle = await createTestSchoolWithStudentEnrolled({ school: outOfSessionHours() });
    await DeviceEnrollment.updateOne(
      { _id: bundle.deviceEnrollment._id },
      {
        $set: {
          'current_compliance_status.status': 'Unverified',
          'current_compliance_status.reason': 'Device unresponsive - missed 2 heartbeat(s).',
          missed_pings_count: 2,
          screen_time_violations_today: 3,
          screen_time_violations_date: '2026-07-29',
        },
      }
    );

    // Second enrolled student whose status must survive the reset.
    const student2 = await createUser({ user_type: 'student', school_id: bundle.school._id });
    const device2 = await createDevice();
    const deletedAppEnrollment = await createDeviceEnrollment({
      user_id: student2._id,
      device_id: device2._id,
      school_id: bundle.school._id,
      current_compliance_status: {
        status: 'Non-Compliant',
        reason: 'App appears to be deleted (push token unregistered).',
      },
    });

    await runJobCycle(async () => {
      const e = await DeviceEnrollment.findById(bundle.deviceEnrollment._id).lean();
      return e.current_compliance_status.status === 'Unknown';
    });

    const reset = await DeviceEnrollment.findById(bundle.deviceEnrollment._id).lean();
    expect(reset.missed_pings_count).toBe(0);
    expect(reset.screen_time_violations_today).toBe(0);

    const persisted = await DeviceEnrollment.findById(deletedAppEnrollment._id).lean();
    expect(persisted.current_compliance_status.status).toBe('Non-Compliant');
    expect(persisted.current_compliance_status.reason).toMatch(/App appears to be deleted/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// CONTRACT tests: the intended behavior per the April 2026 redesign. Each was
// written skipped while its defect stood and un-skipped alongside its fix.
// ─────────────────────────────────────────────────────────────────────────────

describe('intended contract', () => {
  let school, student, deviceEnrollment;

  beforeEach(async () => {
    const bundle = await createTestSchoolWithStudentEnrolled();
    school = bundle.school;
    student = bundle.student;
    deviceEnrollment = bundle.deviceEnrollment;
  });

  // Design doc 2026-04-01 line 218: 'Update last_heartbeat_utc and
  // last_heartbeat_source: "extension"'.
  it('extension-heartbeat returns 200 and persists source=extension, fresh heartbeat, missed_pings=0', async () => {
    const res = await request
      .post('/api/compliance/extension-heartbeat')
      .set('Authorization', `Bearer ${makeToken(student, school)}`)
      .send({
        lastCheckpointAt: new Date().toISOString(),
        screenTimeStatus: 'approved',
        source: 'notification_extension',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.last_heartbeat_source).toBe('extension');
    expect(enrollment.missed_pings_count).toBe(0);
    expect(Date.now() - enrollment.last_heartbeat_utc.getTime()).toBeLessThan(5000);
  });

  // complianceRoutes.js:330 must not pass unvalidated client input into an
  // enum field; unknown values should be coerced or rejected, never 500.
  it('foreground heartbeat with an unrecognized source does not 500', async () => {
    const res = await request
      .post('/api/compliance/heartbeat')
      .set('Authorization', `Bearer ${makeToken(student, school)}`)
      .send({ screenTimeStatus: 'approved', source: 'someday-a-new-client' });
    expect([200, 400]).toContain(res.status);
  });

  // Plan 2026-04-01 lines 223-227: no checkpoint evidence → Unverified.
  it('extension-heartbeat with no lastCheckpointAt is Unverified, not trusted', async () => {
    await request
      .post('/api/compliance/extension-heartbeat')
      .set('Authorization', `Bearer ${makeToken(student, school)}`)
      .send({ screenTimeStatus: 'approved' });

    const enrollment = await DeviceEnrollment.findById(deviceEnrollment._id);
    expect(enrollment.current_compliance_status.status).toBe('Unverified');
  });

  // complianceRoutes.js:499 must resolve devices through DeviceEnrollment
  // (as jobs/complianceJobs.js:410-425 does) for the stale-checkpoint nudge.
  it('stale checkpoint sends the student a Verify Your Status push', async () => {
    const bundle = await createTestSchoolWithStudentEnrolled({
      device: { push_token: 'b'.repeat(64) },
    });
    await request
      .post('/api/compliance/extension-heartbeat')
      .set('Authorization', `Bearer ${makeToken(bundle.student, bundle.school)}`)
      .send({
        screenTimeStatus: 'approved',
        lastCheckpointAt: new Date(Date.now() - 30 * MIN).toISOString(),
      });
    expect(pushNotificationService.sendVisibleNotification).toHaveBeenCalled();
  });
});

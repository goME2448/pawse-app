/**
 * Compliance ping platform behavior: findings D9/D10/L1 of the July 2026 compliance
 * audit, since fixed.
 *
 * THE DEFECT THESE TESTS USED TO PROVE (now inverted):
 * sendCompliancePing() took an array of bare token strings and fired every one of
 * them at APNs. A token string carries no platform, so Android FCM registration
 * tokens went to Apple, which answered 'BadDeviceToken'. That reason sat in
 * INVALID_TOKEN_REASONS, so handleFailedNotifications $unset the device's
 * push_token — silently and, in practice, permanently: Android only re-registers
 * from FCM onNewToken (PawseFcmService.kt:63), which fires on rotation, not on a
 * schedule. Every enrolled Android student lost all push delivery on roughly their
 * first day inside a scheduled period.
 *
 * THE FIX THESE TESTS NOW PROVE:
 *  - sendCompliancePing(studentId, periodInfo) resolves devices through
 *    DeviceEnrollment itself and routes by Device.platform, like every sibling
 *    sender in the module: an APNs alert push to iOS, an FCM data message
 *    carrying action=REQUEST_HEARTBEAT to Android (PawseFcmService.kt:151 →
 *    HeartbeatScheduler.sendHeartbeatNow("push_request")).
 *  - 'ExpiredProviderToken' is out of INVALID_TOKEN_REASONS. It describes OUR
 *    APNs JWT, not the device's token; every device in a batch sees it, so
 *    treating it as a bad device token destroyed good tokens wholesale (L1).
 *
 * These tests use the REAL pushNotificationService (jest.requireActual) with the
 * apn and firebase transports mocked at the module boundary, so the platform
 * routing and failure-cleanup logic under test is the shipped code.
 */

jest.mock('@parse/node-apn', () => {
  const send = jest.fn();
  return {
    Provider: jest.fn().mockImplementation(() => ({ send })),
    Notification: jest.fn().mockImplementation(() => ({})),
    __send: send,
  };
});
jest.mock('../../services/firebaseAdmin', () => ({
  getMessaging: jest.fn(),
}));

const apn = require('@parse/node-apn');
const { getMessaging } = require('../../services/firebaseAdmin');
const { useTestDB } = require('../helpers/dbHooks');
const {
  createTestSchoolWithStudentEnrolled,
} = require('../helpers/factories');
const Device = require('../../models/Device');
const DeviceEnrollment = require('../../models/DeviceEnrollment');

// The real module, not the global test mock from helpers/mocks.js.
const pushNotificationService = jest.requireActual('../../services/pushNotificationService');

useTestDB();

/** A fake token in the shape of an FCM registration token: not 64-hex, so unmistakably not APNs. */
const FCM_TOKEN = 'fakeFcmTokenForTests:APA91b' + 'X'.repeat(124);

/** A realistic APNs device token — 64 hex characters. */
const APNS_TOKEN = 'a'.repeat(32) + 'b'.repeat(32);

/** Stand-in for firebase-admin's messaging().sendEachForMulticast. */
const fcmSend = jest.fn();

/** The all-delivered FCM response shape for n tokens. */
const fcmOk = (n = 1) => ({
  successCount: n,
  failureCount: 0,
  responses: Array.from({ length: n }, () => ({ success: true })),
});

beforeEach(() => {
  process.env.APN_KEY_PATH = '/dev/null';
  process.env.APN_KEY_ID = 'TESTKEYID0';
  process.env.APN_TEAM_ID = 'TESTTEAMID';
  apn.__send.mockReset();
  fcmSend.mockReset();
  fcmSend.mockResolvedValue(fcmOk(1));
  getMessaging.mockReset();
  getMessaging.mockReturnValue({ sendEachForMulticast: fcmSend });
});

describe('sendCompliancePing platform routing (pushNotificationService.js)', () => {
  it("FIXED(D9/D10): an Android device's push token SURVIVES a compliance ping", async () => {
    const { student, device, deviceEnrollment } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'android', push_token: FCM_TOKEN },
    });

    // If anything still routed this to APNs, Apple would answer BadDeviceToken.
    // Arm that response so a regression deletes the token exactly as it used to.
    apn.__send.mockResolvedValue({
      sent: [],
      failed: [{ device: FCM_TOKEN, response: { reason: 'BadDeviceToken' } }],
    });

    const pinged = await pushNotificationService.sendCompliancePing(
      student._id.toString(),
      { periodName: 'Period 3', className: 'English' }
    );

    // The FCM token never reaches Apple...
    expect(apn.__send).not.toHaveBeenCalled();
    expect(pinged).toEqual({ ios: 0, android: 1 });

    // ...so the device keeps its push token, and with it FORCE_POLICY_SYNC,
    // exception grants and the morning deletion check.
    const reloadedDevice = await Device.findById(device._id).lean();
    expect(reloadedDevice.push_token).toBe(FCM_TOKEN);

    // And nothing about the student's compliance standing changed.
    const reloadedEnrollment = await DeviceEnrollment.findById(deviceEnrollment._id).lean();
    expect(reloadedEnrollment.current_compliance_status.status).not.toBe('Non-Compliant');
  });

  it('FIXED(D9): Android gets an FCM data message the client actually handles (action=REQUEST_HEARTBEAT)', async () => {
    const { student } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'android', push_token: FCM_TOKEN },
    });

    await pushNotificationService.sendCompliancePing(student._id.toString(), {
      periodName: 'Period 3',
      className: 'English',
    });

    expect(fcmSend).toHaveBeenCalledTimes(1);
    const message = fcmSend.mock.calls[0][0];
    // PawseFcmService.onMessageReceived dispatches on data["action"] only
    // (PawseFcmService.kt:99), and Constants.kt:73 defines this exact value.
    expect(message.data).toEqual({ action: 'REQUEST_HEARTBEAT' });
    expect(message.tokens).toEqual([FCM_TOKEN]);
    // High priority so the message wakes a dozing foreground service.
    expect(message.android.priority).toBe('high');
    // Data-only: no notification block, so nothing is shown to the student.
    expect(message.notification).toBeUndefined();
  });

  it('iOS is unchanged: an APNs alert push, one per device token, with the period in the body', async () => {
    const { student, device } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'ios', push_token: APNS_TOKEN },
    });

    apn.__send.mockResolvedValue({ sent: [{ device: APNS_TOKEN }], failed: [] });

    const pinged = await pushNotificationService.sendCompliancePing(
      student._id.toString(),
      { periodName: 'Period 3', className: 'English' }
    );

    expect(fcmSend).not.toHaveBeenCalled();
    expect(pinged).toEqual({ ios: 1, android: 0 });
    expect(apn.__send).toHaveBeenCalledTimes(1);

    const [notification, sentToken] = apn.__send.mock.calls[0];
    expect(sentToken).toBe(APNS_TOKEN);
    // Alert push (not throttled by iOS, fires the extension when force-quit).
    expect(notification.pushType).toBe('alert');
    expect(notification.priority).toBe(10);
    expect(notification.mutableContent).toBe(true);
    expect(notification.alert.body).toBe('Period 3 — English');
    expect(notification.collapseId).toBe(`pawse-compliance-${student._id.toString()}`);
    expect(notification.payload.compliancePing).toBe(true);

    // The token is intact after a successful send.
    const reloadedDevice = await Device.findById(device._id).lean();
    expect(reloadedDevice.push_token).toBe(APNS_TOKEN);
  });

  it('a student with no push token is a no-op, not a throw', async () => {
    const { student } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'android' }, // enrolled, never registered a token
    });

    const pinged = await pushNotificationService.sendCompliancePing(
      student._id.toString(),
      { periodName: 'Period 3' }
    );

    expect(pinged).toEqual({ ios: 0, android: 0 });
    expect(apn.__send).not.toHaveBeenCalled();
    expect(fcmSend).not.toHaveBeenCalled();
  });
});

describe('APNs failure classification (handleFailedNotifications)', () => {
  it("FIXED(L1): an ExpiredProviderToken rejection does NOT delete the device's token", async () => {
    const { student, device, deviceEnrollment } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'ios', push_token: APNS_TOKEN },
    });

    // ExpiredProviderToken is about the JWT we sign from APN_KEY_PATH — it is
    // returned for every device in the batch, and node-apn re-signs and retries.
    apn.__send.mockResolvedValue({
      sent: [],
      failed: [{ device: APNS_TOKEN, response: { reason: 'ExpiredProviderToken' } }],
    });

    await pushNotificationService.sendCompliancePing(student._id.toString(), {
      periodName: 'Period 3',
    });

    const reloadedDevice = await Device.findById(device._id).lean();
    expect(reloadedDevice.push_token).toBe(APNS_TOKEN);

    const reloadedEnrollment = await DeviceEnrollment.findById(deviceEnrollment._id).lean();
    expect(reloadedEnrollment.current_compliance_status.status).not.toBe('Non-Compliant');
  });

  it('control: a genuine BadDeviceToken on an iOS token still cleans it up', async () => {
    const { student, device } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'ios', push_token: APNS_TOKEN },
    });

    apn.__send.mockResolvedValue({
      sent: [],
      failed: [{ device: APNS_TOKEN, response: { reason: 'BadDeviceToken' } }],
    });

    await pushNotificationService.sendCompliancePing(student._id.toString(), {
      periodName: 'Period 3',
    });

    const reloadedDevice = await Device.findById(device._id).lean();
    expect(reloadedDevice.push_token).toBeUndefined();
  });

  it('control: an Unregistered iOS token still flags the enrollment as app-deleted', async () => {
    const { student, device, deviceEnrollment } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'ios', push_token: APNS_TOKEN },
    });

    apn.__send.mockResolvedValue({
      sent: [],
      failed: [{ device: APNS_TOKEN, response: { reason: 'Unregistered' } }],
    });

    await pushNotificationService.sendCompliancePing(student._id.toString(), {
      periodName: 'Period 3',
    });

    const reloadedDevice = await Device.findById(device._id).lean();
    expect(reloadedDevice.push_token).toBeUndefined();

    const reloadedEnrollment = await DeviceEnrollment.findById(deviceEnrollment._id).lean();
    expect(reloadedEnrollment.current_compliance_status.status).toBe('Non-Compliant');
  });
});

describe('FCM failure classification (handleFcmErrors)', () => {
  it("Android token loss now requires FCM's own verdict, not Apple's", async () => {
    const { student, device, deviceEnrollment } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'android', push_token: FCM_TOKEN },
    });

    fcmSend.mockResolvedValue({
      successCount: 0,
      failureCount: 1,
      responses: [
        {
          success: false,
          error: { code: 'messaging/registration-token-not-registered' },
        },
      ],
    });

    await pushNotificationService.sendCompliancePing(student._id.toString(), {
      periodName: 'Period 3',
    });

    // This one IS a real dead token — the app was uninstalled — so cleanup is right.
    const reloadedDevice = await Device.findById(device._id).lean();
    expect(reloadedDevice.push_token).toBeUndefined();

    // ...and unlike the old APNs misreading, it leaves a trace on the enrollment.
    const reloadedEnrollment = await DeviceEnrollment.findById(deviceEnrollment._id).lean();
    expect(reloadedEnrollment.current_compliance_status.status).toBe('Non-Compliant');
  });

  it('a transient FCM failure (unavailable) leaves the Android token alone', async () => {
    const { student, device } = await createTestSchoolWithStudentEnrolled({
      device: { platform: 'android', push_token: FCM_TOKEN },
    });

    fcmSend.mockResolvedValue({
      successCount: 0,
      failureCount: 1,
      responses: [{ success: false, error: { code: 'messaging/server-unavailable' } }],
    });

    await pushNotificationService.sendCompliancePing(student._id.toString(), {
      periodName: 'Period 3',
    });

    const reloadedDevice = await Device.findById(device._id).lean();
    expect(reloadedDevice.push_token).toBe(FCM_TOKEN);
  });
});

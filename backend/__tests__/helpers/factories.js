const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { v4: uuidv4 } = require('uuid');
const District = require('../../models/District');
const School = require('../../models/School');
const User = require('../../models/User');
const Policy = require('../../models/Policy');
const Period = require('../../models/Period');
const Device = require('../../models/Device');
const DeviceEnrollment = require('../../models/DeviceEnrollment');
const RefreshToken = require('../../models/RefreshToken');
const TrustedDevice = require('../../models/TrustedDevice');
const ClassInstance = require('../../models/ClassInstance');
const Enrollment = require('../../models/Enrollment');
const Course = require('../../models/Course');
const Session = require('../../models/Session');
const Calendar = require('../../models/Calendar');
const Day = require('../../models/Day');
const TeacherException = require('../../models/TeacherException');
const StudentAccommodation = require('../../models/StudentAccommodation');
const ComplianceLog = require('../../models/ComplianceLog');
const AuditLog = require('../../models/AuditLog');
const TeacherPolicy = require('../../models/TeacherPolicy');
const TeacherNotification = require('../../models/TeacherNotification');
const Announcement = require('../../models/Announcement');

/**
 * Create a test district
 */
async function createDistrict(overrides = {}) {
  return District.create({
    district_id: uuidv4(),
    district_name: 'Test District',
    active: true,
    ...overrides,
  });
}

/**
 * Create a test school (auto-creates district if not provided)
 */
async function createSchool(overrides = {}) {
  let districtId = overrides.district_id;
  if (!districtId) {
    const district = await createDistrict();
    districtId = district._id;
  }

  return School.create({
    school_id: uuidv4(),
    district_id: districtId,
    school_name: 'Test High School',
    school_hours_start: '08:00',
    school_hours_end: '15:00',
    timezone: 'America/New_York',
    active: true,
    ...overrides,
    district_id: districtId,
  });
}

/**
 * Create a test user
 */
async function createUser(overrides = {}) {
  const userType = overrides.user_type || 'admin';
  const isStudent = userType === 'student';

  const defaults = {
    user_id: uuidv4(),
    email_address: `test-${uuidv4().slice(0, 8)}@pawseapp.com`,
    first_name: 'Test',
    last_name: 'User',
    user_type: userType,
    auth_method: isStudent ? 'student_identifier' : 'password',
    account_status: 'active',
  };

  if (!isStudent && !overrides.password_hash) {
    defaults.password_hash = await bcrypt.hash('TestPassword1!', 10);
  }

  if (isStudent) {
    defaults.student_details = {
      grade_level: '09',
      onboarding_code: uuidv4().slice(0, 6).toUpperCase(),
      ...overrides.student_details,
    };
  }

  return User.create({ ...defaults, ...overrides });
}

/**
 * Create a full test school with admin — returns { district, school, admin }
 */
async function createTestSchoolWithAdmin(overrides = {}) {
  const district = await createDistrict(overrides.district);
  const school = await createSchool({
    district_id: district._id,
    ...overrides.school,
  });
  const admin = await createUser({
    user_type: 'admin',
    school_id: school._id,
    ...overrides.admin,
  });

  return { district, school, admin };
}

/**
 * Create a test policy
 */
async function createPolicy(overrides = {}) {
  return Policy.create({
    policy_id: uuidv4(),
    name: 'Test Policy',
    mode: 'block_specific',
    rules: {
      block: { categoryKeys: ['Social'], appKeys: [] },
      allow: { categoryKeys: [], appKeys: [] },
    },
    active: true,
    ...overrides,
  });
}

/**
 * Create a test period
 */
async function createPeriod(overrides = {}) {
  return Period.create({
    period_id: uuidv4(),
    name: 'Period 1',
    start_time: '08:00',
    end_time: '08:50',
    type: 'class',
    is_active: true,
    ...overrides,
  });
}

/**
 * Create a test device
 */
async function createDevice(overrides = {}) {
  return Device.create({
    platform_device_id: uuidv4(),
    platform: 'ios',
    device_model: 'iPhone 15',
    os_version: '17.0',
    management_status: 'enrolled',
    ...overrides,
  });
}

/**
 * Create a test device enrollment (auto-creates device if no device_id)
 */
async function createDeviceEnrollment(overrides = {}) {
  let deviceId = overrides.device_id;
  if (!deviceId) {
    const device = await createDevice();
    deviceId = device._id;
  }
  return DeviceEnrollment.create({
    user_id: overrides.user_id || new mongoose.Types.ObjectId(),
    device_id: deviceId,
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    enrollment_status: 'active',
    current_compliance_status: { status: 'Unknown', reason: 'Initial' },
    ...overrides,
    device_id: deviceId,
  });
}

/**
 * Create a test refresh token
 */
async function createRefreshToken(overrides = {}) {
  return RefreshToken.create({
    token: uuidv4(),
    user_id: overrides.user_id || new mongoose.Types.ObjectId(),
    expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    ...overrides,
  });
}

/**
 * Create a test trusted device
 */
async function createTrustedDevice(overrides = {}) {
  return TrustedDevice.create({
    user_id: overrides.user_id || new mongoose.Types.ObjectId(),
    token: uuidv4(),
    expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    ...overrides,
  });
}

/**
 * Create a test class instance
 */
async function createClassInstance(overrides = {}) {
  return ClassInstance.create({
    name: 'Test Class',
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    state: 'active',
    ...overrides,
  });
}

/**
 * Create a test enrollment
 */
async function createEnrollment(overrides = {}) {
  return Enrollment.create({
    person_id: overrides.person_id || new mongoose.Types.ObjectId(),
    class_instance_id: overrides.class_instance_id || new mongoose.Types.ObjectId(),
    role: overrides.role || 'student',
    state: 'active',
    ...overrides,
  });
}

/**
 * Create a test course
 */
async function createCourse(overrides = {}) {
  return Course.create({
    course_id: uuidv4(),
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    name: 'Test Course',
    code: 'TST101',
    subject: 'Test',
    ...overrides,
  });
}

/**
 * Create a test session
 */
async function createSession(overrides = {}) {
  return Session.create({
    session_id: uuidv4(),
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    edlink_session_id: overrides.edlink_session_id || uuidv4(),
    name: 'Test Session',
    start_date: new Date('2026-01-01'),
    end_date: new Date('2026-12-31'),
    ...overrides,
  });
}

/**
 * Create a test calendar
 */
async function createCalendar(overrides = {}) {
  return Calendar.create({
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    name: 'Test Calendar',
    start_date: new Date('2026-01-01'),
    end_date: new Date('2026-12-31'),
    state: 'active',
    ...overrides,
  });
}

/**
 * Create a test day (auto-creates calendar if needed)
 */
async function createDay(overrides = {}) {
  let calendarId = overrides.calendar_id;
  if (!calendarId) {
    const calendar = await createCalendar({ school_id: overrides.school_id });
    calendarId = calendar._id;
  }
  return Day.create({
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    calendar_id: calendarId,
    date: overrides.date || new Date(),
    period_ids: overrides.period_ids || [],
    day_type: 'regular',
    ...overrides,
    calendar_id: calendarId,
  });
}

/**
 * Create a test teacher exception
 * NOTE: Skips Mongoose validation on student_id to avoid needing enrollment data in every test
 */
async function createTeacherException(overrides = {}) {
  const doc = new TeacherException({
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    teacher_id: overrides.teacher_id || new mongoose.Types.ObjectId(),
    student_id: overrides.student_id || new mongoose.Types.ObjectId(),
    exception_type: 'allow_all',
    expiry_time: new Date(Date.now() + 30 * 60 * 1000),
    ...overrides,
  });
  return doc.save({ validateBeforeSave: false });
}

/**
 * Create a test student accommodation
 */
async function createStudentAccommodation(overrides = {}) {
  return StudentAccommodation.create({
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    student_id: overrides.student_id || new mongoose.Types.ObjectId(),
    accommodation_type: 'iep_504',
    allowed_rules: {
      categoryKeys: ['Education'],
      appKeys: [],
    },
    requested_by: overrides.requested_by || new mongoose.Types.ObjectId(),
    request_reason: 'Student requires assistive technology access per IEP',
    status: 'pending',
    ...overrides,
  });
}

/**
 * Create a test compliance log
 */
async function createComplianceLog(overrides = {}) {
  return ComplianceLog.create({
    user_id: overrides.user_id || new mongoose.Types.ObjectId(),
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    event_type: 'setup_complete',
    timestamp_utc: new Date(),
    ...overrides,
  });
}

/**
 * Create a full test school with teacher — returns { district, school, teacher }
 */
async function createTestSchoolWithTeacher(overrides = {}) {
  const district = await createDistrict(overrides.district);
  const school = await createSchool({
    district_id: district._id,
    ...overrides.school,
  });
  const teacher = await createUser({
    user_type: 'teacher',
    school_id: school._id,
    ...overrides.teacher,
  });
  return { district, school, teacher };
}

/**
 * Create a full test school with enrolled student — returns { district, school, admin, student, device, deviceEnrollment }
 */
async function createTestSchoolWithStudentEnrolled(overrides = {}) {
  const district = await createDistrict(overrides.district);
  const school = await createSchool({
    district_id: district._id,
    ...overrides.school,
  });
  const admin = await createUser({
    user_type: 'admin',
    school_id: school._id,
    ...overrides.admin,
  });
  const student = await createUser({
    user_type: 'student',
    school_id: school._id,
    account_status: 'active',
    ...overrides.student,
  });
  const device = await createDevice(overrides.device);
  const deviceEnrollment = await createDeviceEnrollment({
    user_id: student._id,
    device_id: device._id,
    school_id: school._id,
    ...overrides.deviceEnrollment,
  });
  return { district, school, admin, student, device, deviceEnrollment };
}

/**
 * Create a full class setup — returns everything needed for policy/schedule/exception tests
 */
async function createFullClassSetup(overrides = {}) {
  const district = await createDistrict(overrides.district);
  const school = await createSchool({
    district_id: district._id,
    timezone: 'UTC',
    school_hours_start: '00:00',
    school_hours_end: '23:59',
    ...overrides.school,
  });
  const admin = await createUser({ user_type: 'admin', school_id: school._id, ...overrides.admin });
  const teacher = await createUser({ user_type: 'teacher', school_id: school._id, ...overrides.teacher });
  const student = await createUser({ user_type: 'student', school_id: school._id, account_status: 'active', ...overrides.student });
  const device = await createDevice(overrides.device);
  const deviceEnrollment = await createDeviceEnrollment({
    user_id: student._id,
    device_id: device._id,
    school_id: school._id,
    ...overrides.deviceEnrollment,
  });
  const period = await createPeriod({
    school_id: school._id,
    school_ids: [school._id],
    name: 'Period 1',
    start_time: '00:00',
    end_time: '23:59',
    type: 'class',
    ...overrides.period,
  });
  const classInstance = await createClassInstance({
    school_id: school._id,
    name: 'Test Class',
    period_ids: [period._id],
    period_names: [period.name],
    ...overrides.classInstance,
  });
  const calendar = await createCalendar({ school_id: school._id, ...overrides.calendar });
  const day = await createDay({
    school_id: school._id,
    calendar_id: calendar._id,
    date: new Date(new Date().toISOString().split('T')[0]),
    period_ids: [period._id],
    ...overrides.day,
  });
  const teacherEnrollment = await createEnrollment({
    person_id: teacher._id,
    class_instance_id: classInstance._id,
    role: 'teacher',
    ...overrides.teacherEnrollment,
  });
  const studentEnrollment = await createEnrollment({
    person_id: student._id,
    class_instance_id: classInstance._id,
    role: 'student',
    ...overrides.studentEnrollment,
  });

  return {
    district, school, admin, teacher, student,
    device, deviceEnrollment,
    period, classInstance, calendar, day,
    teacherEnrollment, studentEnrollment,
  };
}

/**
 * Create a test teacher policy
 * NOTE: Skips Mongoose validation on teacher_id and assigned_classes to avoid needing
 * real enrollment data in every test
 */
async function createTeacherPolicy(overrides = {}) {
  const doc = new TeacherPolicy({
    teacher_id: overrides.teacher_id || new mongoose.Types.ObjectId(),
    name: 'Test Teacher Policy',
    mode: 'block_specific',
    rules: {
      allow: { appKeys: [], categoryKeys: [] },
      block: { appKeys: ['Instagram'], categoryKeys: ['Social'] },
    },
    active: true,
    assigned_classes: [],
    ...overrides,
  });
  return doc.save({ validateBeforeSave: false });
}

/**
 * Create a test teacher notification
 */
async function createTeacherNotification(overrides = {}) {
  return TeacherNotification.create({
    teacher_id: overrides.teacher_id || new mongoose.Types.ObjectId(),
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    student_id: overrides.student_id || new mongoose.Types.ObjectId(),
    notification_type: 'compliance_warning',
    severity: 'warning',
    title: 'Test Notification',
    message: 'Test notification message',
    is_read: false,
    ...overrides,
  });
}

/**
 * Create a test announcement
 */
async function createAnnouncement(overrides = {}) {
  return Announcement.create({
    school_id: overrides.school_id || new mongoose.Types.ObjectId(),
    sender_id: overrides.sender_id || new mongoose.Types.ObjectId(),
    sender_type: overrides.sender_type || 'admin',
    sender_name: overrides.sender_name || 'Test Sender',
    body: overrides.body || 'Test announcement body',
    target_type: overrides.target_type || 'school',
    target_class_ids: overrides.target_class_ids || [],
    target_grades: overrides.target_grades || [],
    expires_at: overrides.expires_at || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    ...overrides,
  });
}

module.exports = {
  createDistrict,
  createSchool,
  createUser,
  createTestSchoolWithAdmin,
  createPolicy,
  createPeriod,
  createDevice,
  createDeviceEnrollment,
  createRefreshToken,
  createTrustedDevice,
  createClassInstance,
  createEnrollment,
  createCourse,
  createSession,
  createCalendar,
  createDay,
  createTeacherException,
  createStudentAccommodation,
  createComplianceLog,
  createTestSchoolWithTeacher,
  createTestSchoolWithStudentEnrolled,
  createFullClassSetup,
  createTeacherPolicy,
  createTeacherNotification,
  createAnnouncement,
};

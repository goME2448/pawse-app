const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const TEST_SECRET = 'test-jwt-secret-for-jest';

/**
 * Generate a JWT token with custom payload
 */
function generateToken(overrides = {}) {
  const payload = {
    userId: overrides.userId || 'test-user-id',
    mongoId: overrides.mongoId || new mongoose.Types.ObjectId().toString(),
    schoolMongoId: overrides.schoolMongoId || new mongoose.Types.ObjectId().toString(),
    schoolId: overrides.schoolId || 'test-school-uuid',
    userType: overrides.userType || 'admin',
    email: overrides.email || 'test@pawseapp.com',
    ...overrides,
  };

  const options = {};
  if (overrides.expiresIn) {
    options.expiresIn = overrides.expiresIn;
  } else if (!overrides.exp) {
    options.expiresIn = '24h';
  }

  return jwt.sign(payload, TEST_SECRET, options);
}

function adminToken(overrides = {}) {
  return generateToken({ userType: 'admin', ...overrides });
}

function teacherToken(overrides = {}) {
  return generateToken({ userType: 'teacher', ...overrides });
}

function studentToken(overrides = {}) {
  return generateToken({ userType: 'student', ...overrides });
}

function superAdminToken(overrides = {}) {
  return generateToken({ userType: 'super_admin', ...overrides });
}

function expiredToken(overrides = {}) {
  return generateToken({ expiresIn: '-1s', ...overrides });
}

function mfaToken(overrides = {}) {
  return generateToken({ purpose: 'mfa', ...overrides });
}

module.exports = {
  TEST_SECRET,
  generateToken,
  adminToken,
  teacherToken,
  studentToken,
  superAdminToken,
  expiredToken,
  mfaToken,
};

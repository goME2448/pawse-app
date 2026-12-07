/**
 * Shared test assertion helpers.
 *
 * @module __tests__/helpers/assertions
 */

/**
 * Sensitive User model fields that must NEVER appear in API responses.
 * These correspond to fields with `select: false` on the User schema.
 */
const SENSITIVE_USER_FIELDS = [
  'password_hash',
  'password_reset_token',
  'password_reset_expires',
  'failed_login_attempts',
  'lock_until',
  'mfa_code',
  'mfa_code_expires',
  'mfa_attempts',
  'invite_token',
  'invite_token_expires',
  'passkey_credentials',
  'webauthn_challenge',
  'webauthn_challenge_expires',
];

/**
 * Assert that an object (typically an API response body or nested user object)
 * does not contain any sensitive PII / auth fields.
 *
 * Works on plain objects and arrays of objects.
 *
 * @param {Object|Array} obj - The response body or user object to check
 * @param {string} [label] - Optional label for clearer error messages
 */
function expectNoPII(obj, label = 'response') {
  if (!obj || typeof obj !== 'object') return;

  const subjects = Array.isArray(obj) ? obj : [obj];

  for (const item of subjects) {
    for (const field of SENSITIVE_USER_FIELDS) {
      expect(item).not.toHaveProperty(
        field,
        // Custom message so failures clearly indicate which field leaked
      );
    }
  }
}

module.exports = { expectNoPII, SENSITIVE_USER_FIELDS };

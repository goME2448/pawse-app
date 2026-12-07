/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file onboardingCodeService.js
 * @description Centralized onboarding code generation and management for student device enrollment
 * @module utils/onboardingCodeService
 */

const crypto = require('crypto');
const User = require('../models/User');
const logger = require('./logger')('OnboardingCode');
const { isLockedOut } = require('./accountStatus');

/**
 * Generate a unique 6-character hex onboarding code
 *
 * Generates a cryptographically random 6-character hexadecimal code and verifies
 * uniqueness against existing student onboarding codes in the database. If a collision
 * is detected, retries up to maxRetries times.
 *
 * Code format: 6 uppercase hex characters (e.g., "A3F2B1")
 * Collision probability: ~1 in 16.7 million per generation
 *
 * @async
 * @function generateUniqueCode
 * @param {number} [maxRetries=10] - Maximum collision retry attempts before failing
 * @returns {Promise<string>} Unique 6-character hex onboarding code (uppercase)
 * @throws {Error} If unique code cannot be generated after maxRetries attempts
 *
 * @example
 * const code = await generateUniqueCode();
 * console.log(code); // "A3F2B1"
 */
async function generateUniqueCode(maxRetries = 10) {
    let attempts = 0;

    while (attempts < maxRetries) {
        // Generate 6-character hex code (3 random bytes)
        const code = crypto.randomBytes(3).toString('hex').toUpperCase();

        // Check if code already exists in database
        const existingUser = await User.findOne({
            'student_details.onboarding_code': code
        }).lean();

        if (!existingUser) {
            return code;
        }

        attempts++;
        logger.warn(`Collision detected for code ${code}, retrying... (${attempts}/${maxRetries})`);
    }

    throw new Error(`Failed to generate unique onboarding code after ${maxRetries} attempts`);
}

/**
 * Validate onboarding code format
 *
 * Checks if a code string matches the expected 6-character hexadecimal format.
 * Used for input validation before database queries or code generation.
 *
 * Valid format: Exactly 6 characters, 0-9 and A-F (case-insensitive)
 *
 * @function isValidCodeFormat
 * @param {string} code - Code to validate
 * @returns {boolean} True if code matches expected format, false otherwise
 *
 * @example
 * isValidCodeFormat("A3F2B1"); // true
 * isValidCodeFormat("123456"); // true
 * isValidCodeFormat("GGGGGG"); // false (G is not hex)
 * isValidCodeFormat("A3F2");   // false (too short)
 */
function isValidCodeFormat(code) {
    if (!code || typeof code !== 'string') {
        return false;
    }

    // Must be exactly 6 characters, alphanumeric (hex)
    const hexPattern = /^[0-9A-Fa-f]{6}$/;
    return hexPattern.test(code);
}

/**
 * Normalize code to uppercase for consistent storage/comparison
 *
 * Trims whitespace and converts code to uppercase for consistent database storage
 * and case-insensitive comparisons. Returns empty string for invalid input.
 *
 * @function normalizeCode
 * @param {string} code - Code to normalize
 * @returns {string} Uppercase, trimmed code (or empty string if invalid)
 *
 * @example
 * normalizeCode("a3f2b1");   // "A3F2B1"
 * normalizeCode("  A3F2B1 "); // "A3F2B1"
 * normalizeCode(null);       // ""
 */
function normalizeCode(code) {
    if (!code || typeof code !== 'string') {
        return '';
    }
    return code.trim().toUpperCase();
}

/**
 * Log code regeneration for audit trail
 *
 * Records onboarding code regeneration events for security auditing and compliance.
 * Tracks who regenerated codes, when, and why (e.g., student lost code, device change).
 *
 * @function logCodeRegeneration
 * @param {Object} params - Audit log parameters
 * @param {string} params.studentId - Student's user ID (MongoDB ObjectId as string)
 * @param {string} params.regeneratedBy - User ID who triggered regeneration (admin/teacher)
 * @param {string} params.oldCode - Previous onboarding code (6-char hex)
 * @param {string} params.newCode - New onboarding code (6-char hex)
 * @param {string} [params.reason] - Optional reason for regeneration
 * @returns {void}
 *
 * @example
 * logCodeRegeneration({
 *   studentId: '507f1f77bcf86cd799439011',
 *   regeneratedBy: '507f1f77bcf86cd799439012',
 *   oldCode: 'A3F2B1',
 *   newCode: 'B4E3C2',
 *   reason: 'Student lost original code'
 * });
 *
 * @note TODO: In production, write to dedicated audit log collection (AuditLog model)
 * @note Currently logs to console only
 */
function logCodeRegeneration({ studentId, regeneratedBy, oldCode, newCode, reason }) {
    const logEntry = {
        timestamp: new Date().toISOString(),
        studentId,
        regeneratedBy,
        oldCode,
        newCode,
        reason: reason || 'Manual regeneration'
    };

    // TODO: In production, write to dedicated audit log collection (AuditLog model)
    // For now, log to console for development/testing
    logger.info('Code regeneration audit', logEntry);
}

/**
 * Regenerate onboarding code for a student
 *
 * Generates a new unique onboarding code and updates the student's record.
 * Resets enrollment-related fields and logs the change for audit purposes.
 *
 * This operation:
 * 1. Generates new unique code
 * 2. Updates student_details.onboarding_code
 * 3. Resets onboarding_code_used to false
 * 4. Resets account_status to 'pending_setup', unless the account is suspended
 *    or deactivated: a reset must not lift a lock only an admin can lift
 * 5. Clears enrollment_ids array
 * 6. Creates audit log entry
 *
 * Use cases:
 * - Student lost their original code
 * - Student needs to re-enroll device
 * - Admin reset for security reasons
 *
 * @async
 * @function regenerateStudentCode
 * @param {Object} student - User document with student_details (must be saved Mongoose document)
 * @param {string} regeneratedBy - User ID of person triggering regeneration (admin/teacher MongoDB _id)
 * @param {string} [reason=null] - Optional reason for regeneration (e.g., "Student lost code")
 * @param {Object} [session=null] - Optional MongoDB session for transactions
 * @returns {Promise<string>} New 6-character hex onboarding code (uppercase)
 * @throws {Error} If code generation fails after max retries
 *
 * @example
 * const student = await User.findById(studentId);
 * const newCode = await regenerateStudentCode(
 *   student,
 *   adminId,
 *   "Student lost original code"
 * );
 * console.log(`New code: ${newCode}`); // "B4E3C2"
 */
async function regenerateStudentCode(student, regeneratedBy, reason = null, session = null) {
    const oldCode = student.student_details?.onboarding_code;
    const newCode = await generateUniqueCode();

    // Update student document
    student.student_details.onboarding_code = newCode;
    student.student_details.onboarding_code_used = false;
    // A teacher's reset used to set every student to 'pending_setup', which
    // silently undid an admin's suspension. A locked-out student keeps their
    // status (and cannot use the new code) until an admin reactivates them.
    if (!isLockedOut(student.account_status)) {
        student.account_status = 'pending_setup';
    }
    student.enrollment_ids = [];

    await student.save({ session });

    // Log for audit trail
    logCodeRegeneration({
        studentId: student._id.toString(),
        regeneratedBy,
        oldCode,
        newCode,
        reason
    });

    return newCode;
}

/**
 * Batch regenerate codes for multiple students
 *
 * Regenerates onboarding codes for an array of students in a single operation.
 * Useful for bulk operations like class-wide resets or district-wide security updates.
 *
 * Each student is processed sequentially (not parallel) to avoid overwhelming the
 * collision detection system with concurrent uniqueness checks.
 *
 * Returns array of results with student IDs, names, and new codes for admin display.
 *
 * @async
 * @function batchRegenerateStudentCodes
 * @param {Array<Object>} students - Array of User documents with student_details
 * @param {string} regeneratedBy - User ID of person triggering regeneration (admin MongoDB _id)
 * @param {string} [reason=null] - Optional reason for regeneration (e.g., "Security audit reset")
 * @param {Object} [session=null] - Optional MongoDB session for transactions
 * @returns {Promise<Array<Object>>} Array of result objects with studentId, studentName, newCode
 * @returns {mongoose.Types.ObjectId} return[].studentId - Student's MongoDB _id
 * @returns {string} return[].studentName - Student's full name (first + last)
 * @returns {string} return[].newCode - New 6-character hex onboarding code
 * @throws {Error} If code generation fails for any student
 *
 * @example
 * const students = await User.find({ school_id: schoolId, userType: 'student' });
 * const results = await batchRegenerateStudentCodes(
 *   students,
 *   adminId,
 *   "Security audit - district policy"
 * );
 * console.log(`Regenerated ${results.length} codes`);
 * results.forEach(r => console.log(`${r.studentName}: ${r.newCode}`));
 */
async function batchRegenerateStudentCodes(students, regeneratedBy, reason = null, session = null) {
    const results = [];

    for (const student of students) {
        const newCode = await regenerateStudentCode(student, regeneratedBy, reason, session);
        results.push({
            studentId: student._id,
            studentName: `${student.first_name} ${student.last_name}`,
            newCode
        });
    }

    logger.info(`Batch regenerated ${results.length} codes by user ${regeneratedBy}`);

    return results;
}

module.exports = {
    generateUniqueCode,
    isValidCodeFormat,
    normalizeCode,
    logCodeRegeneration,
    regenerateStudentCode,
    batchRegenerateStudentCodes
};

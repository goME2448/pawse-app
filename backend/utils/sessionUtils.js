/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file sessionUtils.js
 * @description Session (semester/term) utilities for finding active academic periods
 * @module utils/sessionUtils
 */

const Session = require('../models/Session');
const logger = require('./logger')('SessionUtils');

/**
 * Get currently active sessions for a school based on reference date
 *
 * Finds all Session documents where the reference date falls between start_date
 * and end_date (inclusive). A school can have multiple concurrent sessions
 * (e.g., different grade levels on different semester systems).
 *
 * Sessions represent academic terms like:
 * - Fall Semester 2024 (Aug 15 - Dec 20)
 * - Spring Semester 2025 (Jan 8 - May 30)
 * - Summer Session 2025 (Jun 1 - Jul 31)
 *
 * @async
 * @function getActiveSessions
 * @param {mongoose.Types.ObjectId} schoolId - MongoDB ObjectId of the school
 * @param {Date} [referenceDate=new Date()] - Optional date to check (defaults to now)
 * @returns {Promise<Array<Object>>} Array of active Session documents (lean)
 * @returns {mongoose.Types.ObjectId} return[]._id - Session ID
 * @returns {mongoose.Types.ObjectId} return[].school_id - School ID
 * @returns {Date} return[].start_date - Session start date
 * @returns {Date} return[].end_date - Session end date
 * @returns {string} return[].name - Session name (e.g., "Fall 2024")
 *
 * @example
 * const activeSessions = await getActiveSessions(schoolId);
 * console.log(`School has ${activeSessions.length} active sessions`);
 *
 * @example
 * // Check what sessions were active on a specific past date
 * const pastDate = new Date('2024-10-15');
 * const octSessions = await getActiveSessions(schoolId, pastDate);
 */
async function getActiveSessions(schoolId, referenceDate = new Date()) {
    try {
        // Find sessions where:
        // 1. School matches
        // 2. Current date is between start_date and end_date
        // 3. State is 'active' (if using session state)
        const activeSessions = await Session.find({
            school_id: schoolId,
            start_date: { $lte: referenceDate },
            end_date: { $gte: referenceDate }
        }).lean();

        return activeSessions;
    } catch (error) {
        logger.error('Error finding active sessions', error);
        throw error;
    }
}

/**
 * Get active session IDs for a school (returns just the _id array)
 *
 * Convenience wrapper around getActiveSessions that returns only the session IDs.
 * Useful for queries that need to filter by session membership without loading
 * full session documents.
 *
 * @async
 * @function getActiveSessionIds
 * @param {mongoose.Types.ObjectId} schoolId - MongoDB ObjectId of the school
 * @param {Date} [referenceDate=new Date()] - Optional date to check (defaults to now)
 * @returns {Promise<Array<mongoose.Types.ObjectId>>} Array of session MongoDB _id values
 *
 * @example
 * const sessionIds = await getActiveSessionIds(schoolId);
 * const classes = await ClassInstance.find({ session_id: { $in: sessionIds } });
 *
 * @example
 * // Get session IDs for a specific date
 * const fallSessionIds = await getActiveSessionIds(schoolId, new Date('2024-11-01'));
 */
async function getActiveSessionIds(schoolId, referenceDate = new Date()) {
    const sessions = await getActiveSessions(schoolId, referenceDate);
    return sessions.map(s => s._id);
}

/**
 * Check if a specific session is currently active
 *
 * Verifies if a single session is active on the reference date by checking if
 * the date falls between the session's start_date and end_date (inclusive).
 *
 * Returns false if:
 * - Session does not exist
 * - Reference date is before start_date
 * - Reference date is after end_date
 * - Database error occurs (logs error to console)
 *
 * @async
 * @function isSessionActive
 * @param {mongoose.Types.ObjectId} sessionId - MongoDB ObjectId of the session
 * @param {Date} [referenceDate=new Date()] - Optional date to check (defaults to now)
 * @returns {Promise<boolean>} True if session is active on reference date, false otherwise
 *
 * @example
 * const isActive = await isSessionActive(sessionId);
 * if (isActive) {
 *   console.log('Session is currently active');
 * }
 *
 * @example
 * // Check if session was active on a specific date
 * const wasActive = await isSessionActive(sessionId, new Date('2024-09-01'));
 */
async function isSessionActive(sessionId, referenceDate = new Date()) {
    try {
        const session = await Session.findById(sessionId).lean();
        if (!session) {
            return false;
        }

        return session.start_date <= referenceDate && session.end_date >= referenceDate;
    } catch (error) {
        logger.error('Error checking session active status', error);
        return false;
    }
}

module.exports = {
    getActiveSessions,
    getActiveSessionIds,
    isSessionActive
};

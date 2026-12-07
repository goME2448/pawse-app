/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file roleMiddleware.js
 * @description Role-based access control (RBAC) middleware - enforces user type permissions
 * @module middleware/roleMiddleware
 */

/**
 * Whether a staff token is attached to a school.
 *
 * Every school-scoped route takes its tenant from `req.user.schoolMongoId`. A
 * newly invited admin holds a valid admin token with that claim set to null
 * until EdLink creates their school, and "no school" must never read as "no
 * restriction": handlers written as `if (userSchoolId && id !== userSchoolId)`
 * skip their check entirely, and a `{ school_id: null }` filter matches every
 * record that has no school, which includes the internal super admins.
 *
 * So the staff role checks below require a school. The one route that serves
 * the "not attached yet" state on purpose (school settings) uses
 * `isAdminAwaitingSchool` instead.
 *
 * @function hasSchool
 * @param {Object} user - req.user from authMiddleware
 * @returns {boolean} True if the token names a school
 */
const hasSchool = (user) => Boolean(user && user.schoolMongoId);

/** The 403 sent to a staff token that names no school. */
const noSchool = (res) => res.status(403).json({
    message: 'Forbidden: this account is not attached to a school yet.'
});

/**
 * Require Teacher Role
 *
 * Middleware that restricts route access to users with 'teacher' role only.
 * Returns 403 Forbidden if user is not authenticated or lacks teacher role.
 *
 * Must be used AFTER authMiddleware, which populates req.user.
 *
 * @function isTeacher
 * @param {Object} req - Express request object
 * @param {Object} req.user - User data from authMiddleware (required)
 * @param {string} req.user.userType - User role ('teacher', 'admin', 'student', 'super_admin')
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {void} Calls next() if user is teacher, sends 403 error otherwise
 *
 * @example
 * // Apply to teacher-only route
 * router.get('/teacher/dashboard', authMiddleware, isTeacher, (req, res) => {
 *   res.json({ message: 'Teacher dashboard' });
 * });
 */
const isTeacher = (req, res, next) => {
    if (!req.user || req.user.userType !== 'teacher') {
        return res.status(403).json({ message: 'Forbidden: Teacher access required.' });
    }
    if (!hasSchool(req.user)) return noSchool(res);
    next();
};

/**
 * Require Admin Role
 *
 * Middleware that restricts route access to users with 'admin' role only.
 * Returns 403 Forbidden if user is not authenticated or lacks admin role.
 *
 * Must be used AFTER authMiddleware, which populates req.user.
 *
 * Admins have school-level administrative privileges:
 * - Manage teachers and students within their school
 * - Configure policies and periods
 * - View reports and compliance data
 * - Cannot access other schools or super admin functions
 *
 * @function isAdmin
 * @param {Object} req - Express request object
 * @param {Object} req.user - User data from authMiddleware (required)
 * @param {string} req.user.userType - User role ('teacher', 'admin', 'student', 'super_admin')
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {void} Calls next() if user is admin, sends 403 error otherwise
 *
 * @example
 * // Apply to admin-only route
 * router.post('/admin/users', authMiddleware, isAdmin, (req, res) => {
 *   // Create new user
 * });
 */
const isAdmin = (req, res, next) => {
    if (!req.user || req.user.userType !== 'admin') {
        return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }
    if (!hasSchool(req.user)) return noSchool(res);
    next();
};

/**
 * Require Admin Role, with or without a school
 *
 * For the single route that answers a school-less admin on purpose: school
 * settings, which tells the portal to show its "not connected yet" state. That
 * handler takes the school from the token and copes with it being null. Do not
 * use this anywhere that reads or writes school data.
 *
 * @function isAdminAwaitingSchool
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {void}
 */
const isAdminAwaitingSchool = (req, res, next) => {
    if (!req.user || req.user.userType !== 'admin') {
        return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }
    next();
};

/**
 * Require Teacher OR Admin Role
 *
 * Middleware that allows access to users with either 'teacher' or 'admin' role.
 * Returns 403 Forbidden if user is not authenticated or lacks both roles.
 *
 * Must be used AFTER authMiddleware, which populates req.user.
 *
 * Common use cases:
 * - Viewing class rosters (both teachers and admins need access)
 * - Generating reports (both roles can view school data)
 * - Managing exceptions (both can grant temporary overrides)
 *
 * @function isTeacherOrAdmin
 * @param {Object} req - Express request object
 * @param {Object} req.user - User data from authMiddleware (required)
 * @param {string} req.user.userType - User role ('teacher', 'admin', 'student', 'super_admin')
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {void} Calls next() if user is teacher or admin, sends 403 error otherwise
 *
 * @example
 * // Apply to route accessible by teachers and admins
 * router.get('/compliance/status', authMiddleware, isTeacherOrAdmin, (req, res) => {
 *   // Show compliance dashboard
 * });
 */
const isTeacherOrAdmin = (req, res, next) => {
    if (!req.user || (req.user.userType !== 'teacher' && req.user.userType !== 'admin')) {
        return res.status(403).json({ message: 'Forbidden: Teacher or Admin access required.' });
    }
    if (!hasSchool(req.user)) return noSchool(res);
    next();
};

/**
 * Require Super Admin Role
 *
 * Middleware that restricts route access to users with 'super_admin' role only.
 * Returns 403 Forbidden if user is not authenticated or lacks super admin role.
 *
 * Must be used AFTER authMiddleware, which populates req.user.
 *
 * Super admins have platform-wide privileges:
 * - Create and manage multiple districts
 * - Create school admins
 * - Access all schools across all districts
 * - Platform configuration and monitoring
 * - NOT scoped to a single school
 *
 * @function isSuperAdmin
 * @param {Object} req - Express request object
 * @param {Object} req.user - User data from authMiddleware (required)
 * @param {string} req.user.userType - User role ('teacher', 'admin', 'student', 'super_admin')
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {void} Calls next() if user is super admin, sends 403 error otherwise
 *
 * @example
 * // Apply to super admin-only route
 * router.post('/super-admin/districts', authMiddleware, isSuperAdmin, (req, res) => {
 *   // Create new district
 * });
 *
 * @note Super admin accounts should be carefully controlled and monitored
 * @note Super admins bypass school-level isolation (multi-tenant security boundary)
 */
const isSuperAdmin = (req, res, next) => {
    if (!req.user || req.user.userType !== 'super_admin') {
        return res.status(403).json({ message: 'Forbidden: Super Admin access required.' });
    }
    next();
};

module.exports = {
    isTeacher,
    isAdmin,
    isAdminAwaitingSchool,
    isTeacherOrAdmin,
    isSuperAdmin
};

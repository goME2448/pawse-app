/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file authMiddleware.js
 * @description JWT authentication middleware - validates Bearer tokens and populates req.user
 * @module middleware/authMiddleware
 */

const jwt = require('jsonwebtoken');
const logger = require('../utils/logger')('AuthMiddleware');
const User = require('../models/User');
const { isLockedOut } = require('../utils/accountStatus');

/**
 * JWT Authentication Middleware
 *
 * Validates JWT Bearer tokens from Authorization header and populates req.user
 * with the decoded token payload. This middleware should be applied to all
 * protected routes that require user authentication.
 *
 * Authentication Flow:
 * 1. Extract Authorization header
 * 2. Validate Bearer token format
 * 3. Verify JWT signature using JWT_SECRET
 * 4. Decode token payload and attach to req.user
 * 5. Call next() to continue request chain
 *
 * Token Payload Structure (set by req.user):
 * - userId: User's application UUID (user_id field)
 * - mongoId: User's MongoDB _id
 * - schoolMongoId: User's school MongoDB _id (may be null for new admins)
 * - userType: User role ('student', 'teacher', 'admin', 'super_admin')
 * - email: User's email address
 * - iat: Token issued at timestamp
 * - exp: Token expiration timestamp
 *
 * Error Responses:
 * - 401: Missing/invalid Authorization header
 * - 401: Token expired (TokenExpiredError)
 * - 401: Invalid token signature (JsonWebTokenError)
 * - 500: JWT_SECRET not configured
 * - 500: Unknown token verification error
 *
 * @function authMiddleware
 * @param {Object} req - Express request object
 * @param {Object} req.headers - HTTP headers
 * @param {string} req.headers.authorization - Authorization header with Bearer token
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 * @returns {void} Calls next() on success, sends error response on failure
 *
 * @example
 * // Apply to protected route
 * router.get('/protected', authMiddleware, (req, res) => {
 *   console.log(req.user.userId); // Access authenticated user data
 *   res.json({ message: 'Authenticated!' });
 * });
 *
 * @example
 * // Client request with JWT
 * fetch('/api/protected', {
 *   headers: {
 *     'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
 *   }
 * });
 *
 * @note Requires JWT_SECRET environment variable to be set
 * @note Tokens are issued by authRoutes.js login/register endpoints
 * @note Token expiration is set during token generation (typically 24 hours)
 */
const authMiddleware = async (req, res, next) => {
    // Extract Authorization header
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Access denied. Authorization header missing or invalid.' });
    }

    // Extract token from "Bearer <token>" format
    const token = authHeader.substring(7);
    if (!token) {
        return res.status(401).json({ message: 'Access denied. Token is missing.' });
    }

    try {
        // Verify JWT_SECRET is configured
        const jwtSecret = process.env.JWT_SECRET;
        if (!jwtSecret) {
            logger.error('FATAL ERROR: JWT_SECRET is not defined in .env file during authentication.');
            return res.status(500).json({ message: 'Server configuration error.' });
        }

        // Verify token signature and decode payload. Every token this backend
        // signs is HS256; accept nothing else.
        const decodedPayload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });

        // Only access tokens are accepted here. MFA and onboarding tokens carry
        // a `purpose` and are valid only at their own endpoints; this used to
        // refuse only `purpose: 'mfa'`, so the onboarding token passed.
        if (decodedPayload.purpose !== undefined) {
            return res.status(401).json({ message: 'Access denied. Invalid token.' });
        }

        // Revocation and account-status check.
        //
        // Signature validity alone is not enough: a token issued before the
        // user's token_version was bumped must be refused, and so must any token
        // belonging to an account that has since been suspended or deactivated
        // (without this, a suspended teacher kept working for the rest of their
        // 8-hour token, and a suspended account's refresh token kept minting
        // new ones). One indexed lookup per authenticated request.
        //
        // Every token this backend issues carries `tv`. A token without it can
        // only predate the revocation feature, and is let through on signature
        // and expiry alone until it ages out.
        if (decodedPayload.tv !== undefined) {
            const user = await User.findById(decodedPayload.mongoId).select('token_version account_status').lean();

            if (!user) {
                logger.warn('Rejected token for unknown user', { mongoId: decodedPayload.mongoId });
                return res.status(401).json({ message: 'Access denied. Invalid token.' });
            }

            if (isLockedOut(user.account_status)) {
                logger.warn('Rejected token for a locked-out account', {
                    mongoId: decodedPayload.mongoId,
                    status: user.account_status
                });
                return res.status(401).json({ message: 'Access denied. Account is not active.' });
            }

            if ((user.token_version || 0) !== decodedPayload.tv) {
                logger.warn('Rejected revoked token', {
                    mongoId: decodedPayload.mongoId,
                    tokenVersion: decodedPayload.tv,
                    currentVersion: user.token_version || 0
                });
                return res.status(401).json({ message: 'Access denied. Token has been revoked.' });
            }
        }

        // Attach user data to request object for downstream middleware/routes
        req.user = decodedPayload;

        // Authentication successful - continue to next middleware/route
        next();

    } catch (error) {
        logger.error(`JWT Authentication Error: ${error.name} - ${error.message}`);

        // Handle specific JWT errors
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ message: 'Access denied. Token has expired.' });
        } else if (error.name === 'JsonWebTokenError') {
            return res.status(401).json({ message: 'Access denied. Invalid token.' });
        } else {
            return res.status(500).json({ message: 'Server error during token verification.' });
        }
    }
};

module.exports = authMiddleware;

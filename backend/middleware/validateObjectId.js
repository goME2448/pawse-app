/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file validateObjectId.js
 * @description Middleware to validate MongoDB ObjectId URL parameters
 * @module middleware/validateObjectId
 */

const mongoose = require('mongoose');

/**
 * Returns Express middleware that validates one or more route params
 * are valid MongoDB ObjectId strings. Returns 400 if any are invalid.
 *
 * @param {...string} params - Route parameter names to validate
 * @returns {Function} Express middleware
 *
 * @example
 * router.get('/:id', validateObjectId('id'), handler);
 * router.get('/:classInstanceId/roster', validateObjectId('classInstanceId'), handler);
 */
function validateObjectId(...params) {
  return (req, res, next) => {
    for (const param of params) {
      const value = req.params[param];
      if (value && !mongoose.Types.ObjectId.isValid(value)) {
        return res.status(400).json({ message: `Invalid ${param} format.` });
      }
    }
    next();
  };
}

module.exports = validateObjectId;

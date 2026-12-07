/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file logger.js
 * @description Lightweight module-tagged logger with level-based filtering
 * @module utils/logger
 */

const { isLocalEnvironment } = require('./runtimeEnvironment');

/**
 * Log levels in order of severity (lowest index = most severe)
 * @constant {string[]}
 */
const LEVELS = ['error', 'warn', 'info', 'debug'];

/**
 * Map log levels to console methods
 * @constant {Object<string, string>}
 */
const CONSOLE_METHOD = {
  error: 'error',
  warn: 'warn',
  info: 'log',
  debug: 'log'
};

/**
 * Determine the active log level threshold.
 *
 * Priority:
 * 1. LOG_LEVEL environment variable (explicit override)
 * 2. 'info' in production, 'debug' in development
 *
 * @returns {number} Index into LEVELS array (0 = error only, 3 = everything)
 */
function getThreshold() {
  const env = (process.env.LOG_LEVEL || '').toLowerCase();
  const idx = LEVELS.indexOf(env);
  if (idx !== -1) return idx;
  return isLocalEnvironment() ? 3 : 2; // debug only on a developer's machine, info everywhere else
}

/**
 * Create a module-tagged logger instance.
 *
 * @function createLogger
 * @param {string} moduleName - Module identifier shown in log output (e.g., 'Auth', 'EdLink', 'Push')
 * @returns {{ error: Function, warn: Function, info: Function, debug: Function }}
 *
 * @example
 * const logger = require('../utils/logger')('Auth');
 * logger.info('User logged in', { userId: '123', role: 'teacher' });
 * // → [2026-02-23T14:32:01.000Z] [INFO] [Auth] User logged in {"userId":"123","role":"teacher"}
 *
 * logger.debug('Token payload decoded');
 * // → only shown when LOG_LEVEL=debug (default in development)
 *
 * logger.error('Login failed', error);
 * // → [2026-02-23T14:32:01.000Z] [ERROR] [Auth] Login failed  + stack trace
 */
function createLogger(moduleName) {
  const tag = `[${moduleName}]`;

  const logger = {};

  LEVELS.forEach((level, levelIndex) => {
    logger[level] = (message, context) => {
      if (levelIndex > getThreshold()) return;

      const timestamp = new Date().toISOString();
      const prefix = `[${timestamp}] [${level.toUpperCase()}] ${tag}`;
      const method = CONSOLE_METHOD[level];

      if (context instanceof Error) {
        console[method](prefix, message, context.message);
        if (context.stack) console[method](context.stack);
      } else if (context !== undefined) {
        console[method](prefix, message, typeof context === 'object' ? JSON.stringify(context) : context);
      } else {
        console[method](prefix, message);
      }
    };
  });

  return logger;
}

/**
 * PII masking helpers, so logs do not carry student or staff personal data.
 *
 * On a developer's machine (NODE_ENV explicitly 'development' or 'test', see
 * isLocalEnvironment) values pass through unchanged for easy debugging.
 * Everywhere else, including a deploy that forgot to set NODE_ENV, they are
 * masked to prevent PII from leaking into log aggregators.
 *
 * @example
 * const { pii } = require('../utils/logger');
 * logger.info(`Email sent to ${pii.email(toAddress)}`);
 * logger.info(`Student ${pii.name(studentName)} arrived late`);
 */
const pii = {
  /**
   * Mask an email address.
   * @param {string} email
   * @returns {string} e.g. 'j***@e***.com' in production
   */
  email(email) {
    if (isLocalEnvironment() || !email) return email;
    const [local, domain] = email.split('@');
    if (!domain) return '***';
    const domainParts = domain.split('.');
    const tld = domainParts.pop();
    const domainName = domainParts.join('.');
    return `${local[0]}***@${domainName[0]}***.${tld}`;
  },

  /**
   * Mask a person's name.
   * @param {string} name
   * @returns {string} e.g. 'J*** S***' in production
   */
  name(name) {
    if (isLocalEnvironment() || !name) return name;
    return name
      .split(' ')
      .map(part => (part.length > 0 ? `${part[0]}***` : ''))
      .join(' ');
  }
};

module.exports = createLogger;
module.exports.pii = pii;

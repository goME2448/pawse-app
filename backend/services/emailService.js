/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file emailService.js
 * @description AWS SES email service for transactional emails (password setup, reset, MFA, notifications)
 * @module services/emailService
 */

const { SESClient, SendEmailCommand } = require("@aws-sdk/client-ses");
require('../config/secrets').loadEnvironment();
const logger = require('../utils/logger')('Email');
const { pii } = require('../utils/logger');

/**
 * AWS Simple Email Service (SES) Client Configuration
 *
 * Requires the following environment variables:
 * - AWS_REGION: AWS region where SES is configured (e.g., 'us-east-2')
 * - AWS_ACCESS_KEY_ID: AWS IAM access key with SES send permissions
 * - AWS_SECRET_ACCESS_KEY: AWS IAM secret key
 * - SENDER_EMAIL_ADDRESS: Verified sender email address in SES (e.g., 'no-reply@pawseapp.com')
 */
const sesClient = new SESClient({
    region: process.env.AWS_REGION,
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
});

/**
 * Frontend URL for email links
 *
 * Used to construct password setup/reset links in emails.
 * Defaults to localhost for development, should be set in production via FRONTEND_URL env var.
 *
 * @constant {string}
 * @default 'http://localhost:5173'
 * @example Production: https://portal.pawseapp.com
 */
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

/**
 * Escape a value for an HTML email body, text or attribute.
 *
 * Every value a person typed (contact form, feedback, names) goes through
 * this before it is placed in an HTML body. The public contact form used to
 * paste its fields in raw, so anyone could put a styled link into an email
 * sent from Pawse's own verified sender address.
 *
 * @function escapeHtml
 * @param {*} value - Value to escape (null/undefined become '')
 * @returns {string} HTML-safe text
 */
const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Send password setup email to new user
 *
 * Sends a welcome email with a secure token link for first-time password setup.
 * Used when:
 * - Admin creates new teacher/admin account
 * - School administrator creates new staff account
 *
 * The token link expires in 24 hours (enforced by backend token expiry).
 *
 * @async
 * @function sendPasswordSetupEmail
 * @param {string} toAddress - Recipient email address
 * @param {string} token - Secure password setup token (JWT)
 * @param {string} [userType='Admin'] - User type for email personalization ('Admin', 'Teacher', 'Student', etc.)
 * @returns {Promise<Object>} AWS SES SendEmail response with MessageId
 * @throws {Error} If SES send fails (network, invalid email, quota exceeded, etc.)
 *
 * @example
 * const token = generatePasswordSetupToken(user._id);
 * await sendPasswordSetupEmail(user.email, token, 'Teacher');
 */
const sendPasswordSetupEmail = async (toAddress, token, userType = 'Admin') => {
    const setupLink = `${FRONTEND_URL}/set-password?token=${token}`;

    const params = {
        Destination: { ToAddresses: [toAddress] },
        Message: {
            Body: {
                Html: {
                    Charset: "UTF-8",
                    Data: `
                        <h1>Welcome to Pawse!</h1>
                        <p>Your account has been created.</p>
                        <p>Please click the link below to set your password and log in. This link is valid for 7 days.</p>
                        <a href="${setupLink}">Set Your Password</a>
                        <p>If you did not request this, please ignore this email.</p>
                    `,
                },
                Text: {
                    Charset: "UTF-8",
                    Data: `Welcome to Pawse! An account has been created for you. Please visit the following link to set your password (valid for 7 days): ${setupLink}`,
                },
            },
            Subject: {
                Charset: "UTF-8",
                Data: `Set Up Your Pawse ${userType} Account`,
            },
        },
        Source: process.env.SENDER_EMAIL_ADDRESS,
    };

    try {
        const command = new SendEmailCommand(params);
        const data = await sesClient.send(command);
        logger.info(`Password setup email sent to ${pii.email(toAddress)}`, { messageId: data.MessageId });
        return data;
    } catch (error) {
        logger.error(`Failed to send password setup email to ${pii.email(toAddress)}`, error);
        throw error;
    }
};

/**
 * Send password reset email
 *
 * Sends a password reset email with a secure token link when user requests password recovery.
 * Used when:
 * - User clicks "Forgot Password" on login screen
 * - Admin resets user's password manually
 *
 * The token link expires in 24 hours (enforced by backend token expiry).
 *
 * @async
 * @function sendPasswordResetEmail
 * @param {string} toAddress - Recipient email address
 * @param {string} token - Secure password reset token (JWT)
 * @returns {Promise<Object>} AWS SES SendEmail response with MessageId
 * @throws {Error} If SES send fails (network, invalid email, quota exceeded, etc.)
 *
 * @example
 * const token = generatePasswordResetToken(user._id);
 * await sendPasswordResetEmail(user.email, token);
 */
const sendPasswordResetEmail = async (toAddress, token) => {
    const resetLink = `${FRONTEND_URL}/set-password?token=${token}`;

    const params = {
        Destination: { ToAddresses: [toAddress] },
        Message: {
            Body: {
                Html: {
                    Charset: "UTF-8",
                    Data: `
                        <h1>Password Reset </h1>
                        <p>A password reset was requested for your account.</p>
                        <p>Please click the link below to set a new password. This link is valid for 24 hours.</p>
                        <a href="${resetLink}">Reset Your Password</a>
                        <p>If you did not request this, please ignore this email.</p>
                    `,
                },
                Text: {
                    Charset: "UTF-8",
                    Data: `A password reset was requested for your account. Please visit the following link to set a new password (valid for 24 hours): ${resetLink}`,
                },
            },
            Subject: {
                Charset: "UTF-8",
                Data: "Reset Your Pawse Admin Password",
            },
        },
        Source: process.env.SENDER_EMAIL_ADDRESS,
    };

    try {
        const command = new SendEmailCommand(params);
        const data = await sesClient.send(command);
        logger.info(`Password reset email sent to ${pii.email(toAddress)}`, { messageId: data.MessageId });
        return data;
    } catch (error) {
        logger.error(`Failed to send password reset email to ${pii.email(toAddress)}`, error);
        throw error;
    }
};

/**
 * Send MFA verification code email
 *
 * Sends a 6-digit verification code for multi-factor authentication during login.
 * Used when:
 * - User logs in from new device/browser
 * - User logs in from unrecognized IP address
 * - MFA is enforced by admin policy
 *
 * The code expires in 10 minutes (enforced by backend MFA logic).
 *
 * @async
 * @function sendMfaCodeEmail
 * @param {string} toAddress - Recipient email address
 * @param {string} mfaCode - 6-digit verification code (e.g., '123456')
 * @returns {Promise<void>} Resolves when email is sent successfully
 * @throws {Error} If SES send fails (network, invalid email, quota exceeded, etc.)
 *
 * @example
 * const code = generateMfaCode(); // '738291'
 * await sendMfaCodeEmail(user.email, code);
 */
const sendMfaCodeEmail = async (toAddress, mfaCode) => {
    const params = {
        Destination: { ToAddresses: [toAddress] },
        Message: {
            Body: {
                Html: {
                    Charset: "UTF-8",
                    Data: `
                        <h1>Your Pawse Verification Code</h1>
                        <p>A sign-in attempt requires verification from a new device or browser.</p>
                        <p>Your verification code is:</p>
                        <h2 style="font-size: 24px; letter-spacing: 2px; text-align: center;">${mfaCode}</h2>
                        <p>This code will expire in 10 minutes. If you did not request this, you can safely ignore this email.</p>
                    `,
                },
                Text: {
                    Charset: "UTF-8",
                    Data: `Your Pawse verification code is: ${mfaCode}. This code will expire in 10 minutes.`,
                },
            },
            Subject: {
                Charset: "UTF-8",
                Data: "Your Pawse Verification Code",
            },
        },
        Source: process.env.SENDER_EMAIL_ADDRESS,
    };

    try {
        const command = new SendEmailCommand(params);
        await sesClient.send(command);
        logger.info(`MFA code email sent to ${pii.email(toAddress)}`);
    } catch (error) {
        logger.error(`Failed to send MFA code email to ${pii.email(toAddress)}`, error);
        throw error;
    }
};

/**
 * Send email address change notification
 *
 * Sends a security notification to the old email address when user changes their email.
 * This is a critical security feature to alert users of potential account compromise.
 *
 * The notification is sent to the OLD email address to ensure the account owner is aware
 * of the change, even if an attacker has gained access to the account.
 *
 * @async
 * @function sendEmailChangeNotification
 * @param {string} oldEmail - Previous email address (where notification is sent)
 * @param {string} newEmail - New email address (shown in notification body)
 * @param {string} firstName - User's first name for personalization
 * @returns {Promise<void>} Resolves when notification is sent successfully
 * @throws {Error} If SES send fails (network, invalid email, quota exceeded, etc.)
 *
 * @example
 * await sendEmailChangeNotification(
 *   'old@school.edu',
 *   'new@school.edu',
 *   'John'
 * );
 */
const sendEmailChangeNotification = async (oldEmail, newEmail, firstName) => {
    const params = {
        Destination: { ToAddresses: [oldEmail] },
        Message: {
            Body: {
                Html: {
                    Charset: "UTF-8",
                    Data: `
                        <h1>Email Address Changed</h1>
                        <p>Hi ${escapeHtml(firstName)},</p>
                        <p>This is a notification that the email address for your Pawse account has been changed.</p>
                        <p><strong>Old email:</strong> ${escapeHtml(oldEmail)}</p>
                        <p><strong>New email:</strong> ${escapeHtml(newEmail)}</p>
                        <p>If you made this change, you can safely ignore this email.</p>
                        <p><strong>If you did NOT make this change, your account may have been compromised.</strong> Please contact your administrator immediately.</p>
                    `,
                },
                Text: {
                    Charset: "UTF-8",
                    Data: `Hi ${firstName}, the email address for your Pawse account has been changed from ${oldEmail} to ${newEmail}. If you did not make this change, please contact your administrator immediately.`,
                },
            },
            Subject: {
                Charset: "UTF-8",
                Data: "Pawse Account Email Address Changed",
            },
        },
        Source: process.env.SENDER_EMAIL_ADDRESS,
    };

    try {
        const command = new SendEmailCommand(params);
        await sesClient.send(command);
        logger.info(`Email change notification sent to ${pii.email(oldEmail)}`, { newEmail: pii.email(newEmail) });
    } catch (error) {
        logger.error(`Failed to send email change notification to ${pii.email(oldEmail)}`, error);
        throw error;
    }
};

/**
 * Send user feedback/bug report email
 *
 * Sends feedback from portal users to the support team. Includes context
 * about the user, their school, and the page they were on.
 *
 * @async
 * @function sendFeedbackEmail
 * @param {Object} feedbackData - Feedback information
 * @param {string} feedbackData.type - Feedback type ('bug', 'suggestion', 'question', 'other')
 * @param {string} feedbackData.message - User's feedback message
 * @param {string} feedbackData.userEmail - Email of the user submitting feedback
 * @param {string} feedbackData.userName - Name of the user
 * @param {string} feedbackData.userRole - Role of the user ('admin', 'teacher', 'super_admin')
 * @param {string} [feedbackData.schoolName] - Name of the user's school
 * @param {string} [feedbackData.currentPage] - URL/path the user was on
 * @param {string} [feedbackData.browserInfo] - Browser and OS information
 * @returns {Promise<Object>} AWS SES SendEmail response
 * @throws {Error} If SES send fails
 */
const sendFeedbackEmail = async (feedbackData) => {
    const {
        type,
        message,
        userEmail,
        userName,
        userRole,
        schoolName,
        currentPage,
        browserInfo,
        isUrgent
    } = feedbackData;

    const feedbackEmail = process.env.FEEDBACK_EMAIL || process.env.SENDER_EMAIL_ADDRESS;
    const typeLabels = {
        bug: '🐛 Bug Report',
        suggestion: '💡 Suggestion',
        question: '❓ Question',
        data: '📊 Data Issue',
        other: '📝 Other'
    };
    const typeLabel = typeLabels[type] || typeLabels.other;
    const urgentPrefix = isUrgent ? '🚨 [URGENT] ' : '';

    const params = {
        Destination: { ToAddresses: [feedbackEmail] },
        Message: {
            Body: {
                Html: {
                    Charset: "UTF-8",
                    Data: `
                        <h2>${typeLabel}</h2>
                        <hr/>
                        <h3>Message</h3>
                        <p style="white-space: pre-wrap; background: #f5f5f5; padding: 16px; border-radius: 8px;">${escapeHtml(message)}</p>
                        <hr/>
                        <h3>User Information</h3>
                        <table style="border-collapse: collapse;">
                            <tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Name:</td><td>${escapeHtml(userName)}</td></tr>
                            <tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Email:</td><td><a href="mailto:${escapeHtml(userEmail)}">${escapeHtml(userEmail)}</a></td></tr>
                            <tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Role:</td><td>${escapeHtml(userRole)}</td></tr>
                            ${schoolName ? `<tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">School:</td><td>${escapeHtml(schoolName)}</td></tr>` : ''}
                        </table>
                        <hr/>
                        <h3>Context</h3>
                        <table style="border-collapse: collapse;">
                            ${currentPage ? `<tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Page:</td><td>${escapeHtml(currentPage)}</td></tr>` : ''}
                            ${browserInfo ? `<tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Browser:</td><td>${escapeHtml(browserInfo)}</td></tr>` : ''}
                            <tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Time:</td><td>${new Date().toISOString()}</td></tr>
                        </table>
                    `,
                },
                Text: {
                    Charset: "UTF-8",
                    Data: `${typeLabel}\n\nMessage:\n${message}\n\nFrom: ${userName} (${userEmail})\nRole: ${userRole}\nSchool: ${schoolName || 'N/A'}\nPage: ${currentPage || 'N/A'}\nBrowser: ${browserInfo || 'N/A'}\nTime: ${new Date().toISOString()}`,
                },
            },
            Subject: {
                Charset: "UTF-8",
                Data: `${urgentPrefix}[${typeLabel}] from ${userName}`,
            },
        },
        Source: process.env.SENDER_EMAIL_ADDRESS,
        ReplyToAddresses: [userEmail], // Allow replying directly to the user
    };

    try {
        const command = new SendEmailCommand(params);
        const result = await sesClient.send(command);
        logger.info(`Feedback email sent`, { from: pii.email(userEmail), type });
        return result;
    } catch (error) {
        logger.error(`Failed to send feedback email from ${pii.email(userEmail)}`, error);
        throw error;
    }
};

/**
 * Sends a contact form submission email from the marketing website
 *
 * Used for demo requests and general inquiries from potential customers.
 * Does not require authentication - public endpoint.
 *
 * @async
 * @function sendContactFormEmail
 * @param {Object} contactData - Contact form information
 * @param {string} contactData.schoolName - Name of the school or district
 * @param {string} contactData.name - Name of the person submitting
 * @param {string} contactData.email - Email address for reply
 * @param {string} contactData.role - Role ('administrator', 'teacher', 'it_director', 'other')
 * @param {string} [contactData.message] - Optional message
 * @returns {Promise<Object>} AWS SES SendEmail response
 * @throws {Error} If SES send fails
 */
const sendContactFormEmail = async (contactData) => {
    const {
        schoolName,
        name,
        email,
        role,
        message
    } = contactData;

    const contactEmail = process.env.CONTACT_EMAIL || process.env.FEEDBACK_EMAIL || process.env.SENDER_EMAIL_ADDRESS;

    const roleLabels = {
        administrator: 'Administrator',
        teacher: 'Teacher',
        it_director: 'IT Director',
        other: 'Other'
    };
    const roleLabel = roleLabels[role] || role;

    const params = {
        Destination: { ToAddresses: [contactEmail] },
        Message: {
            Body: {
                Html: {
                    Charset: "UTF-8",
                    Data: `
                        <h2>🎓 New Demo Request</h2>
                        <hr/>
                        <h3>Contact Information</h3>
                        <table style="border-collapse: collapse;">
                            <tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">School/District:</td><td>${escapeHtml(schoolName)}</td></tr>
                            <tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Name:</td><td>${escapeHtml(name)}</td></tr>
                            <tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Email:</td><td><a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></td></tr>
                            <tr><td style="padding: 4px 12px 4px 0; font-weight: bold;">Role:</td><td>${escapeHtml(roleLabel)}</td></tr>
                        </table>
                        ${message ? `
                        <hr/>
                        <h3>Message</h3>
                        <p style="white-space: pre-wrap; background: #f5f5f5; padding: 16px; border-radius: 8px;">${escapeHtml(message)}</p>
                        ` : ''}
                        <hr/>
                        <p style="color: #666; font-size: 12px;">
                            Submitted: ${new Date().toISOString()}<br/>
                            Source: Marketing Website Contact Form
                        </p>
                    `,
                },
            },
            Subject: {
                Charset: "UTF-8",
                Data: `Demo Request: ${schoolName} - ${name}`,
            },
        },
        Source: process.env.SENDER_EMAIL_ADDRESS,
        ReplyToAddresses: [email],
    };

    try {
        const command = new SendEmailCommand(params);
        const result = await sesClient.send(command);
        logger.info(`Contact form email sent`, { from: pii.email(email), school: schoolName });
        return result;
    } catch (error) {
        logger.error(`Failed to send contact form email from ${pii.email(email)}`, error);
        throw error;
    }
};

module.exports = {
    sendPasswordSetupEmail,
    sendPasswordResetEmail,
    sendMfaCodeEmail,
    sendEmailChangeNotification,
    sendFeedbackEmail,
    sendContactFormEmail
};

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file firebaseAdmin.js
 * @description Firebase Admin SDK initialization singleton for sending FCM push notifications to Android devices
 * @module services/firebaseAdmin
 */

const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');
const logger = require('../utils/logger')('Firebase');

let messaging = null;

/**
 * Initialize Firebase Admin SDK using service account credentials.
 *
 * Reads the service account key from the path specified by FIREBASE_SERVICE_ACCOUNT_PATH.
 * If the env var is missing or the file doesn't exist, logs a warning and returns null
 * (backend continues to function for iOS-only push notifications).
 *
 * @returns {admin.messaging.Messaging|null} Firebase Messaging instance, or null if unavailable
 */
function initFirebase() {
    if (messaging) return messaging;

    const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
    if (!keyPath) {
        logger.warn('FIREBASE_SERVICE_ACCOUNT_PATH not set — FCM push notifications disabled.');
        return null;
    }

    const resolvedPath = path.resolve(keyPath);
    if (!fs.existsSync(resolvedPath)) {
        logger.warn(`Service account file not found at ${resolvedPath} — FCM push notifications disabled.`);
        return null;
    }

    try {
        const serviceAccount = require(resolvedPath);
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
        });
        messaging = admin.messaging();
        logger.info('Admin SDK initialized — FCM push notifications enabled.');
        return messaging;
    } catch (error) {
        logger.error('Failed to initialize Admin SDK', error);
        return null;
    }
}

/**
 * Get the Firebase Messaging instance (lazy-initialized).
 *
 * @returns {admin.messaging.Messaging|null} Firebase Messaging instance, or null if unavailable
 */
function getMessaging() {
    if (messaging) return messaging;
    return initFirebase();
}

module.exports = { getMessaging };

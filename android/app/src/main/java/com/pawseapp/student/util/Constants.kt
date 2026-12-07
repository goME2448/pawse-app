/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Constants.kt
 * @description App-wide constant values for preferences keys, notifications, networking, and QR codes
 * @module student/util
 */
package com.pawseapp.student.util

/**
 * Centralized constants used throughout the Pawse student app.
 *
 * Includes SharedPreferences keys, notification channel configuration,
 * QR onboarding base URL, and network timeout durations.
 */
object Constants {
    // SharedPreferences keys
    /** Encrypted SharedPreferences file name. */
    const val PREFS_NAME = "pawse_prefs"
    /** Key for the JWT access token. */
    const val KEY_ACCESS_TOKEN = "access_token"
    /** Key for the JWT refresh token. */
    const val KEY_REFRESH_TOKEN = "refresh_token"
    /** Key for the device setup completion flag. */
    const val KEY_SETUP_COMPLETE = "setup_complete"
    /** Key for the authenticated user's ID. */
    const val KEY_USER_ID = "user_id"
    /** Key for the locally cached user profile JSON. */
    const val KEY_CACHED_PROFILE = "cached_profile"

    // Notification channels
    /** Foreground service notification channel ID. */
    const val NOTIFICATION_CHANNEL_ID = "pawse_foreground"
    /** Human-readable notification channel name. */
    const val NOTIFICATION_CHANNEL_NAME = "Pawse Status"
    /** Compliance escalation notification channel ID (high importance). */
    const val COMPLIANCE_CHANNEL_ID = "pawse_compliance"
    /** Location alert notification channel ID (default importance). */
    const val ALERTS_CHANNEL_ID = "pawse_alerts"

    // Notification IDs
    /** Persistent foreground service notification ID. */
    const val FOREGROUND_NOTIFICATION_ID = 1
    /** Geofence transition notification ID. */
    const val GEOFENCE_NOTIFICATION_ID = 2
    /** Base ID for escalation notifications (100=Level1, 101=Level2, 102=Level3). */
    const val ESCALATION_NOTIFICATION_ID_BASE = 100
    /** Notification ID for escalation resolution. */
    const val ESCALATION_RESOLUTION_ID = 103

    // QR Code
    /** Base URL embedded in QR codes for student device onboarding. */
    const val QR_BASE_URL = "pawseapp.com/onboard"

    // Policy Sync
    /** Broadcast action fired by AlarmManager at period transition times. */
    const val ACTION_PERIOD_TRANSITION = "com.pawseapp.student.ACTION_PERIOD_TRANSITION"
    /** Base request code for period transition alarms (offset by period index). */
    const val ALARM_REQUEST_CODE_BASE = 5000
    /** Minimum interval between non-forced syncs in milliseconds (2 minutes). */
    const val SYNC_DEDUP_INTERVAL_MS = 2 * 60 * 1000L

    // FCM Actions
    /** FCM data action: admin-triggered policy sync. */
    const val FCM_ACTION_FORCE_POLICY_SYNC = "FORCE_POLICY_SYNC"
    /** FCM data action: backend requests a heartbeat response. */
    const val FCM_ACTION_REQUEST_HEARTBEAT = "REQUEST_HEARTBEAT"
    /** FCM data action: immediate emergency override (shields cleared with zero network I/O). */
    const val FCM_ACTION_EMERGENCY_OVERRIDE = "EMERGENCY_OVERRIDE"
    // Geofence
    /** SharedPrefs key for cached on-campus boolean. */
    const val KEY_IS_ON_CAMPUS = "is_on_campus"
    /** SharedPrefs key for cached GeoJSON boundary JSON. */
    const val KEY_GEO_BOUNDARY = "geo_boundary_json"
    /** Ignore location fixes with accuracy worse than this (meters). */
    const val GEOFENCE_ACCURACY_THRESHOLD_M = 50.0
    /** Minimum displacement for location updates (meters). */
    const val GEOFENCE_DISTANCE_FILTER_M = 10.0f
    /** Hour of day to start GPS monitoring. */
    const val GEOFENCE_MONITORING_START_HOUR = 6
    /** Minutes to keep monitoring after school end time. */
    const val GEOFENCE_POST_SCHOOL_BUFFER_MIN = 30L
    /** Unique ID for the GeofencingClient bounding circle. */
    const val GEOFENCE_REQUEST_ID = "Pawse.Campus.Boundary"
    /** Broadcast action for GeofencingClient transitions. */
    const val ACTION_GEOFENCE_TRANSITION = "com.pawseapp.student.ACTION_GEOFENCE_TRANSITION"
    /** Minimum radius for the bounding circle (meters). */
    const val GEOFENCE_MIN_RADIUS_M = 100f

    // Widget
    /** SharedPreferences file name for widget data. */
    const val WIDGET_PREFS_NAME = "pawse_widget_prefs"
    /** Widget pref key: status text (e.g., "Pawsed"). */
    const val WIDGET_KEY_STATUS = "widget_status"
    /** Widget pref key: context text (e.g., "For Period 3"). */
    const val WIDGET_KEY_CONTEXT = "widget_context"
    /** Widget pref key: period end time display string. */
    const val WIDGET_KEY_END_TIME = "widget_end_time"
    /** Widget pref key: seconds remaining in current period. */
    const val WIDGET_KEY_REMAINING_SECONDS = "widget_remaining_seconds"
    /** Widget pref key: whether restrictions are currently active. */
    const val WIDGET_KEY_IS_RESTRICTED = "widget_is_restricted"
    /** Widget pref key: current period display name. */
    const val WIDGET_KEY_PERIOD_NAME = "widget_period_name"

    // Timeouts
    /** OkHttp connection timeout in seconds. */
    const val CONNECT_TIMEOUT_SECONDS = 30L
    /** OkHttp read timeout in seconds. */
    const val READ_TIMEOUT_SECONDS = 30L
    /** OkHttp write timeout in seconds. */
    const val WRITE_TIMEOUT_SECONDS = 30L
}

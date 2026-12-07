/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PermissionUtils.kt
 * @description Utility functions for checking runtime and special permissions
 * @module student/util
 */
package com.pawseapp.student.util

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.PackageManager
import android.Manifest
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.text.TextUtils
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/**
 * Walks the [ContextWrapper] chain to find the hosting [Activity].
 * Returns null if the context is not Activity-backed (e.g. Application context).
 */
fun Context.findActivity(): Activity? {
    var ctx = this
    while (ctx is ContextWrapper) {
        if (ctx is Activity) return ctx
        ctx = ctx.baseContext
    }
    return null
}

/**
 * Centralised permission-check helpers used by the onboarding permission screens
 * and the enforcement engine.
 */
object PermissionUtils {

    /** Whether the app can post notifications (Android 13+). */
    fun areNotificationsEnabled(context: Context): Boolean =
        NotificationManagerCompat.from(context).areNotificationsEnabled()

    /**
     * Whether [AppBlockerAccessibilityService] is enabled in Settings -> Accessibility.
     *
     * Parses the secure setting `enabled_accessibility_services` which is a colon-separated
     * list of ComponentName flat strings.
     */
    fun isAccessibilityServiceEnabled(context: Context): Boolean {
        val serviceId = "${context.packageName}/com.pawseapp.student.service.AppBlockerAccessibilityService"
        val enabledServices: String = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        val colonSplitter = TextUtils.SimpleStringSplitter(':')
        colonSplitter.setString(enabledServices)
        while (colonSplitter.hasNext()) {
            if (colonSplitter.next().equals(serviceId, ignoreCase = true)) return true
        }
        return false
    }

    /** Whether the app has the SYSTEM_ALERT_WINDOW (draw over other apps) permission. */
    fun canDrawOverlays(context: Context): Boolean =
        Settings.canDrawOverlays(context)

    /** Whether the app is exempt from battery optimizations (Doze). */
    fun isIgnoringBatteryOptimizations(context: Context): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    /** Whether fine location has been granted. */
    fun hasFineLocation(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED

    /** Whether background location has been granted (Android 10+). */
    fun hasBackgroundLocation(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION) ==
                    PackageManager.PERMISSION_GRANTED
        } else {
            hasFineLocation(context)
        }

    /** Whether both fine and background location are granted. */
    fun hasFullLocationPermission(context: Context): Boolean =
        hasFineLocation(context) && hasBackgroundLocation(context)

    /**
     * Whether the Pawse NotificationListenerService is enabled.
     *
     * Checks the `enabled_notification_listeners` secure setting for our service component.
     */
    fun isNotificationListenerEnabled(context: Context): Boolean {
        val serviceId = "${context.packageName}/com.pawseapp.student.service.NotificationSuppressionService"
        val enabledListeners: String = Settings.Secure.getString(
            context.contentResolver,
            "enabled_notification_listeners"
        ) ?: return false
        val colonSplitter = TextUtils.SimpleStringSplitter(':')
        colonSplitter.setString(enabledListeners)
        while (colonSplitter.hasNext()) {
            if (colonSplitter.next().equals(serviceId, ignoreCase = true)) return true
        }
        return false
    }

}

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceChecker.kt
 * @description Checks device permissions and returns any compliance issues that need fixing
 * @module student/util
 */
package com.pawseapp.student.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings

/**
 * Represents a single compliance issue detected on the device.
 * Each issue knows how to describe itself and how to launch the fix intent.
 */
enum class ComplianceIssue(
    val title: String,
    val description: String,
    val buttonText: String
) {
    ACCESSIBILITY_DISABLED(
        title = "Accessibility Service Disabled",
        description = "The Pawse accessibility service must be enabled to enforce app restrictions.",
        buttonText = "Open Accessibility"
    ),
    OVERLAY_REVOKED(
        title = "Overlay Permission Revoked",
        description = "Pawse needs permission to display over other apps to block restricted content.",
        buttonText = "Grant Overlay"
    ),
    LOCATION_DOWNGRADED(
        title = "Location Permission Downgraded",
        description = "Pawse requires 'Allow all the time' location access for campus detection.",
        buttonText = "Fix Location"
    ),
    BATTERY_OPTIMIZED(
        title = "Battery Optimization Enabled",
        description = "Disable battery optimization so Pawse can run reliably in the background.",
        buttonText = "Fix Battery"
    ),
    NOTIFICATIONS_DENIED(
        title = "Notifications Disabled",
        description = "Pawse needs notification permission to show period alerts and status updates.",
        buttonText = "Enable Notifications"
    );

    /** Returns the intent that opens the appropriate system settings screen to fix this issue. */
    fun fixIntent(context: Context): Intent = when (this) {
        ACCESSIBILITY_DISABLED -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)

        OVERLAY_REVOKED -> Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${context.packageName}")
        )

        LOCATION_DOWNGRADED -> Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}")
        )

        BATTERY_OPTIMIZED -> Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:${context.packageName}")
        )

        NOTIFICATIONS_DENIED -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        }
    }
}

/**
 * Checks all device permissions required for Pawse compliance
 * and returns the set of issues that need to be resolved.
 */
object ComplianceChecker {

    /** Returns the set of compliance issues currently detected on the device. */
    fun checkCompliance(context: Context): Set<ComplianceIssue> {
        val issues = mutableSetOf<ComplianceIssue>()

        if (!PermissionUtils.isAccessibilityServiceEnabled(context)) {
            issues.add(ComplianceIssue.ACCESSIBILITY_DISABLED)
        }
        if (!PermissionUtils.canDrawOverlays(context)) {
            issues.add(ComplianceIssue.OVERLAY_REVOKED)
        }
        if (!PermissionUtils.hasFullLocationPermission(context)) {
            issues.add(ComplianceIssue.LOCATION_DOWNGRADED)
        }
        if (!PermissionUtils.isIgnoringBatteryOptimizations(context)) {
            issues.add(ComplianceIssue.BATTERY_OPTIMIZED)
        }
        if (!PermissionUtils.areNotificationsEnabled(context)) {
            issues.add(ComplianceIssue.NOTIFICATIONS_DENIED)
        }

        return issues
    }
}

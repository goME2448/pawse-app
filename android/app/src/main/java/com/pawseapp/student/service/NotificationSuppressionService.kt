/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file NotificationSuppressionService.kt
 * @description NotificationListenerService that suppresses notifications from blocked
 *              apps during restricted periods. Prevents students from seeing distracting
 *              notification content/previews even when apps are blocked by AccessibilityService.
 * @module student/service
 */
package com.pawseapp.student.service

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log

/**
 * Cancels notifications from blocked packages during restricted periods.
 *
 * Mirrors [AppBlockerAccessibilityService]'s companion-object pattern:
 * [PolicySyncManager] pushes the blocked package set and suppression state
 * via [updateBlockedPackages] and [updateSuppressionState].
 *
 * Notifications from the following are always allowed through:
 * - Pawse itself (`com.pawseapp.student`)
 * - System UI packages
 * - Phone/dialer packages (emergency communication)
 * - Android system packages
 */
class NotificationSuppressionService : NotificationListenerService() {

    companion object {
        private const val TAG = "NotifSuppression"

        /** Packages whose notifications are NEVER suppressed. */
        private val EXEMPT_PACKAGES = setOf(
            // Pawse app itself
            "com.pawseapp.student",
            // System UI
            "android",
            "com.android.systemui",
            // Phone / Dialer (emergency communication)
            "com.android.phone",
            "com.android.server.telecom",
            "com.android.dialer",
            "com.google.android.dialer",
            "com.samsung.android.dialer",
            "com.samsung.android.incallui",
            // Messages (SMS/RCS) — preserve emergency communication
            "com.google.android.apps.messaging",
            "com.samsung.android.messaging",
            "com.android.mms",
            // Clock / Alarm
            "com.google.android.deskclock",
            "com.sec.android.app.clockpackage"
        )

        /** Packages currently blocked by policy. Updated atomically by PolicySyncManager. */
        @Volatile
        private var blockedPackages: Set<String> = emptySet()

        /** Whether notification suppression is active (during restricted periods). */
        @Volatile
        private var suppressionActive: Boolean = false

        /**
         * Updates the set of packages whose notifications should be suppressed.
         *
         * Called by [PolicySyncManager] after resolving the current period's block rules.
         *
         * @param packages The package names to suppress notifications from
         */
        @JvmStatic
        fun updateBlockedPackages(packages: Set<String>) {
            blockedPackages = packages
            Log.d(TAG, "Blocked packages updated: ${packages.size} packages")
        }

        /**
         * Enables or disables notification suppression.
         *
         * When disabled (outside restricted periods, off-campus, emergency override),
         * all notifications are allowed through regardless of the blocked packages list.
         *
         * @param active Whether suppression should be active
         */
        @JvmStatic
        fun updateSuppressionState(active: Boolean) {
            suppressionActive = active
            Log.d(TAG, "Suppression state: $active")
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return

        // Skip if suppression is not active
        if (!suppressionActive) return

        val packageName = sbn.packageName ?: return

        // Never suppress exempt packages
        if (packageName in EXEMPT_PACKAGES) return

        // Never suppress system notifications (UID < 10000 are system apps)
        if (sbn.uid < 10000) return

        // Cancel notifications from blocked packages
        if (packageName in blockedPackages) {
            try {
                cancelNotification(sbn.key)
                Log.d(TAG, "Suppressed notification from: $packageName")
            } catch (e: Exception) {
                Log.w(TAG, "Failed to cancel notification from $packageName", e)
            }
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        // No action needed on removal
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        Log.i(TAG, "NotificationSuppressionService connected")

        // Cancel any existing notifications from blocked packages
        if (suppressionActive && blockedPackages.isNotEmpty()) {
            try {
                val active = activeNotifications ?: return
                for (notification in active) {
                    val pkg = notification.packageName ?: continue
                    if (pkg in blockedPackages && pkg !in EXEMPT_PACKAGES && notification.uid >= 10000) {
                        cancelNotification(notification.key)
                        Log.d(TAG, "Cleared existing notification from: $pkg")
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Failed to clear existing notifications", e)
            }
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        Log.i(TAG, "NotificationSuppressionService disconnected")
    }
}

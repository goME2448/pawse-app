/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AppBlockerAccessibilityService.kt
 * @description Accessibility service that detects foreground app switches and blocks restricted apps
 * @module student/service
 */
package com.pawseapp.student.service

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import com.pawseapp.student.ui.blocker.BlockerActivity

/**
 * Accessibility service that monitors window-state changes to detect when
 * a blocked app is brought to the foreground.
 *
 * When a blocked package is detected, it immediately launches [BlockerActivity]
 * to overlay the blocked app, preventing the student from using it.
 *
 * The blocklist is dynamically updated by [com.pawseapp.student.data.repository.PolicySyncManager]
 * at each period transition, FCM push, or app launch. Starts with an empty blocklist
 * and only enforces after the first successful policy sync.
 */
class AppBlockerAccessibilityService : AccessibilityService() {

    companion object {
        private const val TAG = "AppBlockerA11y"

        /**
         * Currently blocked packages — updated atomically by [updateBlockedPackages].
         * Starts empty; populated by PolicySyncManager after first sync.
         */
        @Volatile
        private var blockedPackages: Set<String> = emptySet()

        /**
         * Packages that should never be blocked — phone/dialer, system UI, launchers,
         * settings, and our own app. This is the safety net: even if PackageResolver
         * resolves these (e.g., via a category scan), enforcement skips them.
         */
        private val ignoredPackages = setOf(
            // Our app
            "com.pawseapp.student",
            // Phone / Dialer — must always be reachable for emergency calls
            "com.google.android.dialer",        // Google Phone (Pixel)
            "com.samsung.android.dialer",       // Samsung Phone
            "com.android.dialer",               // AOSP dialer
            "com.android.phone",                // Telephony process
            "com.android.server.telecom",       // Telecom service
            "com.android.incallui",             // In-call UI
            // Contacts — needed to place calls
            "com.google.android.contacts",      // Google Contacts
            "com.samsung.android.contacts",     // Samsung Contacts
            "com.android.contacts",             // AOSP Contacts
            // Emergency
            "com.android.emergency",            // Emergency info
            // System UI & Launchers
            "com.android.systemui",
            "com.android.launcher",
            "com.android.launcher3",
            "com.google.android.apps.nexuslauncher",
            "com.sec.android.app.launcher",     // Samsung launcher
            "com.huawei.android.launcher",      // Huawei launcher
            "com.oneplus.launcher",             // OnePlus launcher
            // Permissions controller (system-level, not user-facing)
            "com.android.permissioncontroller"
        )

        /** Whether enforcement is currently active. */
        @Volatile
        var isEnforcementActive: Boolean = false
            private set

        /**
         * Thread-safe atomic replacement of the blocked package set.
         * Called by PolicySyncManager when the blocklist changes.
         *
         * @param packages The new set of package names to block.
         */
        fun updateBlockedPackages(packages: Set<String>) {
            blockedPackages = packages
            Log.i(TAG, "Blocklist updated: ${packages.size} packages")
        }

        /**
         * Enables or disables enforcement without clearing the blocklist.
         * When disabled, no apps will be blocked even if they're in the blocklist.
         *
         * @param active Whether enforcement should be active.
         */
        fun updateEnforcementState(active: Boolean) {
            isEnforcementActive = active
            Log.i(TAG, "Enforcement state: $active")
        }

    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        Log.i(TAG, "Accessibility service connected — enforcement=${isEnforcementActive}, blocked=${blockedPackages.size}")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return

        when (event.eventType) {
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED,
            AccessibilityEvent.TYPE_WINDOWS_CHANGED -> {
                val packageName = event.packageName?.toString() ?: return
                checkAndBlock(packageName)
            }
        }
    }

    /**
     * Checks if the given package should be blocked and launches the blocker overlay if so.
     *
     * @param packageName The package name of the app that just came to the foreground
     */
    private fun checkAndBlock(packageName: String) {
        // Skip ignored packages (system UI, launchers, our app)
        if (packageName in ignoredPackages) return

        // Regular enforcement — only active during restricted periods
        if (!isEnforcementActive) return

        if (packageName in blockedPackages) {
            Log.i(TAG, "Blocked app detected: $packageName — launching blocker")
            launchBlocker(packageName)
        }
    }

    /**
     * Launches [BlockerActivity] as a new task to overlay the blocked app.
     *
     * @param blockedPackage The package name of the blocked app (passed for display)
     */
    private fun launchBlocker(blockedPackage: String) {
        val intent = Intent(this, BlockerActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra(BlockerActivity.EXTRA_BLOCKED_PACKAGE, blockedPackage)
        }
        startActivity(intent)
    }

    override fun onInterrupt() {
        Log.w(TAG, "Accessibility service interrupted")
    }

    override fun onDestroy() {
        super.onDestroy()
        Log.w(TAG, "Accessibility service destroyed")
    }
}

/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseForegroundService.kt
 * @description Foreground service maintaining a persistent notification and triggering policy enforcement
 * @module student/service
 */
package com.pawseapp.student.service

import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.util.Log
import android.view.accessibility.AccessibilityManager
import com.pawseapp.student.data.repository.ComplianceEscalationManager
import com.pawseapp.student.data.repository.GeofenceManager
import com.pawseapp.student.data.repository.HeartbeatScheduler
import com.pawseapp.student.data.repository.PolicySyncManager
import com.pawseapp.student.util.Constants
import com.pawseapp.student.util.PermissionUtils
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import dagger.hilt.EntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Android foreground service that maintains a persistent notification while the Pawse
 * app is actively monitoring device restrictions. Uses [START_STICKY] to ensure the
 * service restarts if killed by the system.
 *
 * On start, triggers [PolicySyncManager.syncAndEnforce] to set up enforcement
 * from cached data immediately, ensuring protection resumes after boot or restart.
 */
class PawseForegroundService : Service() {

    /** Hilt entry point for accessing singletons from a non-injectable component. */
    @EntryPoint
    @dagger.hilt.InstallIn(SingletonComponent::class)
    interface ForegroundServiceEntryPoint {
        fun policySyncManager(): PolicySyncManager
        fun heartbeatScheduler(): HeartbeatScheduler
        fun geofenceManager(): GeofenceManager
        fun complianceEscalationManager(): ComplianceEscalationManager
    }

    companion object {
        private const val TAG = "PawseFgService"
        /** Intent extra key for the notification title. */
        const val EXTRA_TITLE = "extra_title"
        /** Intent extra key for the notification body text. */
        const val EXTRA_TEXT = "extra_text"
        /** Whether the foreground service is currently running. Used by ServiceWatchdogWorker. */
        @Volatile
        var isRunning: Boolean = false
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Accessibility state change listener for compliance escalation. */
    private var accessibilityListener: AccessibilityManager.AccessibilityServicesStateChangeListener? = null

    /** Creates the notification channel on service initialization. */
    override fun onCreate() {
        super.onCreate()
        isRunning = true
        NotificationHelper.createChannel(this)
    }

    /**
     * Handles start commands by building/updating the foreground notification with
     * the provided title and text, then starting the service in the foreground.
     * Also triggers a policy sync to set up enforcement.
     *
     * @param intent Optional intent containing [EXTRA_TITLE] and [EXTRA_TEXT] extras.
     * @param flags Additional data about the start request.
     * @param startId Unique integer representing this specific start request.
     * @return [START_STICKY] to ensure the service is restarted if killed.
     */
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Pawse"

        // Show last known state from widget cache for an instant meaningful notification,
        // rather than a generic "Monitoring active" until the first sync completes
        val text = intent?.getStringExtra(EXTRA_TEXT) ?: run {
            val widgetPrefs = applicationContext.getSharedPreferences(
                Constants.WIDGET_PREFS_NAME, Context.MODE_PRIVATE
            )
            val periodName = widgetPrefs.getString(Constants.WIDGET_KEY_PERIOD_NAME, null)
            val endTime = widgetPrefs.getString(Constants.WIDGET_KEY_END_TIME, null)?.takeIf { it.isNotEmpty() }
            val isRestricted = widgetPrefs.getBoolean(Constants.WIDGET_KEY_IS_RESTRICTED, false)
            when {
                periodName.isNullOrEmpty() -> "Monitoring active"
                !isRestricted && endTime != null -> "$periodName until $endTime — Shields down"
                !isRestricted -> "$periodName — Shields down"
                endTime != null -> "$periodName until $endTime"
                else -> periodName
            }
        }

        val notification = NotificationHelper.buildForegroundNotification(this, title, text)
        startForeground(Constants.FOREGROUND_NOTIFICATION_ID, notification)

        // Restore geofence cache, start heartbeat scheduler, and trigger policy sync
        val entryPoint = EntryPointAccessors.fromApplication(
            applicationContext,
            ForegroundServiceEntryPoint::class.java
        )
        entryPoint.geofenceManager().restoreFromCache()
        entryPoint.heartbeatScheduler().start()

        // Register accessibility state change listener for compliance escalation
        val escalationManager = entryPoint.complianceEscalationManager()
        val heartbeatScheduler = entryPoint.heartbeatScheduler()
        val accessibilityManager = getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
        val listener = AccessibilityManager.AccessibilityServicesStateChangeListener {
            if (PermissionUtils.isAccessibilityServiceEnabled(this)) {
                Log.w(TAG, "Accessibility service re-enabled — cancelling escalation")
                escalationManager.cancelEscalation()
                serviceScope.launch { heartbeatScheduler.sendHeartbeatNow("screen_time_restored") }
            } else {
                Log.w(TAG, "Accessibility service disabled — starting escalation")
                escalationManager.startEscalation()
                serviceScope.launch { heartbeatScheduler.sendHeartbeatNow("screen_time_disabled") }
            }
        }
        accessibilityListener = listener
        accessibilityManager.addAccessibilityServicesStateChangeListener(listener)

        serviceScope.launch {
            try {
                entryPoint.policySyncManager().syncAndEnforce()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to sync on service start", e)
            }
        }

        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        super.onDestroy()
        isRunning = false

        // Remove accessibility state change listener
        accessibilityListener?.let { listener ->
            val accessibilityManager = getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
            accessibilityManager.removeAccessibilityServicesStateChangeListener(listener)
            accessibilityListener = null
        }

        try {
            val entryPoint = EntryPointAccessors.fromApplication(
                applicationContext,
                ForegroundServiceEntryPoint::class.java
            )
            entryPoint.geofenceManager().stopMonitoring()
            entryPoint.heartbeatScheduler().stop()
        } catch (e: Exception) {
            Log.w(TAG, "Failed to stop heartbeat/geofence", e)
        }
        serviceScope.cancel()
    }
}

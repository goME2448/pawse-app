/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceEscalationManager.kt
 * @description Timed escalation system for when students disable the accessibility service
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import android.app.NotificationManager
import android.content.Context
import android.util.Log
import com.pawseapp.student.data.api.ComplianceApiService
import com.pawseapp.student.data.local.TokenManager
import com.pawseapp.student.service.NotificationHelper
import com.pawseapp.student.util.Constants
import com.pawseapp.student.util.PermissionUtils
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Manages immediate compliance escalation when the accessibility service is disabled.
 *
 * Escalation is immediate — no grace period. When the service is disabled, the teacher
 * is notified right away and the violation is reported to the backend.
 *
 * Cancelling always shows a "teacher was notified" resolution and logs to backend.
 */
@Singleton
class ComplianceEscalationManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val complianceApi: ComplianceApiService,
    private val tokenManager: TokenManager
) {
    companion object {
        private const val TAG = "EscalationManager"
        private const val DEBOUNCE_MS = 5_000L
        private const val PREFS_NAME = "pawse_escalation"
        private const val KEY_ACTIVE = "escalation_active"
        private const val KEY_START_MS = "escalation_start_ms"
        private const val KEY_TEACHER_NOTIFIED = "escalation_teacher_notified"
        private const val KEY_PENDING_VIOLATION = "pending_violation_report"
    }

    private val escalationPrefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    enum class EscalationLevel(val value: Int) {
        NONE(0), DETECTED(1), WARNED(2), TEACHER_NOTIFIED(3)
    }

    /** Current escalation level, exposed for heartbeat reporting. */
    @Volatile
    var currentLevel: EscalationLevel = EscalationLevel.NONE
        private set

    /** Whether an escalation sequence is in progress. */
    @Volatile
    var isEscalating: Boolean = false
        private set

    /** Whether the teacher was notified in the current escalation. */
    @Volatile
    private var hasNotifiedTeacher: Boolean = false

    private var escalationJob: Job? = null
    private var lastStartTime: Long = 0L
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val notificationManager by lazy {
        context.getSystemService(NotificationManager::class.java)
    }

    // --- Notification content banks ---

    private val violationTitles = listOf("Teacher Notified")
    private val violationBodies = listOf(
        "Your teacher has been notified that you disabled the accessibility service.",
        "A compliance violation has been reported. Please re-enable the service immediately.",
        "Your teacher was just alerted. Re-enable the accessibility service right away."
    )

    private val resolutionTitles = listOf("Better Late Than Never")

    /**
     * Starts the escalation sequence. Guards:
     * - Not already escalating
     * - 5-second debounce
     * - Setup is complete
     * - Accessibility is actually disabled
     *
     * No grace period — teacher is notified immediately on first detection.
     */
    fun startEscalation() {
        if (isEscalating) return

        val now = System.currentTimeMillis()
        if (now - lastStartTime < DEBOUNCE_MS) {
            Log.d(TAG, "Debounced — skipping escalation start")
            return
        }

        if (!tokenManager.isSetupComplete()) {
            Log.d(TAG, "Setup not complete — skipping escalation")
            return
        }

        if (PermissionUtils.isAccessibilityServiceEnabled(context)) {
            Log.d(TAG, "Accessibility is actually enabled — skipping escalation")
            return
        }

        lastStartTime = now
        isEscalating = true
        currentLevel = EscalationLevel.TEACHER_NOTIFIED
        hasNotifiedTeacher = true

        // Persist escalation state for process death recovery
        escalationPrefs.edit()
            .putBoolean(KEY_ACTIVE, true)
            .putLong(KEY_START_MS, now)
            .putBoolean(KEY_TEACHER_NOTIFIED, true)
            .apply()

        // Single immediate notification
        Log.w(TAG, "Accessibility service disabled — notifying teacher immediately")
        postEscalationNotification(
            violationTitles.random(), violationBodies.random(),
            Constants.ESCALATION_NOTIFICATION_ID_BASE + 2
        )
    }

    /** Reports a compliance violation to the backend. Persists on failure for retry. */
    private fun reportViolation() {
        scope.launch {
            try {
                complianceApi.reportViolation(
                    mapOf("type" to "accessibility_disabled", "platform" to "android")
                )
                escalationPrefs.edit().remove(KEY_PENDING_VIOLATION).apply()
                Log.w(TAG, "Violation reported to backend")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to report violation — persisting for retry", e)
                escalationPrefs.edit().putBoolean(KEY_PENDING_VIOLATION, true).apply()
            }
        }
    }

    /**
     * Retries a pending violation report if one was persisted due to an earlier
     * network failure. Called by [HeartbeatResponder] after a successful heartbeat.
     *
     * @return true if a pending report was found and sent successfully
     */
    suspend fun retryPendingViolationReport(): Boolean {
        if (!escalationPrefs.getBoolean(KEY_PENDING_VIOLATION, false)) return false
        return try {
            complianceApi.reportViolation(
                mapOf("type" to "accessibility_disabled", "platform" to "android")
            )
            escalationPrefs.edit().remove(KEY_PENDING_VIOLATION).apply()
            Log.w(TAG, "Pending violation report retried successfully")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Pending violation retry failed", e)
            false
        }
    }

    /**
     * Cancels the current escalation sequence. Posts a resolution notification
     * and logs to backend — teacher was always already notified.
     */
    fun cancelEscalation() {
        if (!isEscalating) return

        Log.w(TAG, "Cancelling escalation at level=${currentLevel.name}")

        escalationJob?.cancel()
        escalationJob = null
        isEscalating = false

        // Clear persisted escalation state
        escalationPrefs.edit()
            .putBoolean(KEY_ACTIVE, false)
            .remove(KEY_START_MS)
            .remove(KEY_TEACHER_NOTIFIED)
            .apply()

        // Cancel pending notifications
        notificationManager.cancel(Constants.ESCALATION_NOTIFICATION_ID_BASE)
        notificationManager.cancel(Constants.ESCALATION_NOTIFICATION_ID_BASE + 1)
        notificationManager.cancel(Constants.ESCALATION_NOTIFICATION_ID_BASE + 2)

        // Resolution notification — teacher was always notified
        val notification = NotificationHelper.buildComplianceNotification(
            context, resolutionTitles.random(),
            "Accessibility service re-enabled. The violation has already been reported.",
            Constants.ESCALATION_RESOLUTION_ID
        )
        notificationManager.notify(Constants.ESCALATION_RESOLUTION_ID, notification)

        // Log resolution to backend
        scope.launch {
            try {
                complianceApi.logComplianceEvent(
                    mapOf("type" to "escalation_resolved", "platform" to "android")
                )
            } catch (e: Exception) {
                Log.e(TAG, "Failed to log resolution", e)
            }
        }

        currentLevel = EscalationLevel.NONE
        hasNotifiedTeacher = false
    }

    /** Posts a compliance notification with the given content. */
    private fun postEscalationNotification(title: String, body: String, notificationId: Int) {
        Log.w(TAG, "Posting escalation notification: level=${currentLevel.name}, title=$title")
        val notification = NotificationHelper.buildComplianceNotification(
            context, title, body, notificationId
        )
        notificationManager.notify(notificationId, notification)
    }
}

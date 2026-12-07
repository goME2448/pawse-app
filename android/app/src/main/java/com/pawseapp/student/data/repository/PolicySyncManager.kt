/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PolicySyncManager.kt
 * @description Orchestrates the full sync-to-enforcement cycle: fetch policies, resolve packages, update blocklist, schedule alarms
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import android.app.NotificationManager
import android.content.Context
import android.util.Log
import com.pawseapp.student.data.local.TokenManager
import com.pawseapp.student.data.model.PeriodContext
import com.pawseapp.student.data.model.RestrictionStatus
import com.pawseapp.student.data.model.ScheduledPolicyResponse
import com.pawseapp.student.data.resolver.PackageResolver
import com.pawseapp.student.service.AppBlockerAccessibilityService
import com.pawseapp.student.service.NotificationHelper
import com.pawseapp.student.service.PeriodAlarmScheduler
import com.pawseapp.student.util.Constants
import com.pawseapp.student.widget.PawseWidget
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import android.content.ComponentName
import android.os.Build
import android.service.quicksettings.TileService
import com.pawseapp.student.service.PawseQuickSettingsTile
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Single entry point for all policy sync triggers (app foreground, FCM push,
 * period alarm, boot). Orchestrates the full cycle:
 *
 * 1. Fetch policies from API (or use cached)
 * 2. Resolve the current period's finalRules into package names
 * 3. Push the blocklist to [AppBlockerAccessibilityService]
 * 4. Schedule period transition alarms
 * 5. Update the foreground notification text
 *
 * Includes deduplication: non-forced syncs within [Constants.SYNC_DEDUP_INTERVAL_MS]
 * of the last sync are skipped to prevent redundant work.
 */
@Singleton
class PolicySyncManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val policyRepository: PolicyRepository,
    private val packageResolver: PackageResolver,
    private val periodAlarmScheduler: PeriodAlarmScheduler,
    private val timeRepository: TimeRepository,
    private val heartbeatScheduler: HeartbeatScheduler,
    private val geofenceManager: GeofenceManager,
    private val tokenManager: TokenManager
) {
    private val managerScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    init {
        geofenceManager.onCampusTransitionListener = { _ ->
            managerScope.launch {
                Log.w(TAG, "Campus transition detected — forcing sync")
                syncAndEnforce(force = true)
            }
        }
    }

    companion object {
        private const val TAG = "PolicySyncManager"

        /** Packages always shielded during enforcement regardless of policy categories. */
        private val ALWAYS_SHIELDED = setOf(
            // Settings — prevents disabling accessibility service
            "com.android.settings",
            "com.samsung.android.settings",
            // App stores — prevents installing apps to bypass shields
            "com.android.vending",              // Google Play Store
            "com.sec.android.app.samsungapps",  // Samsung Galaxy Store
            "com.amazon.venezia",               // Amazon Appstore
            // Package installers — prevents sideloading APKs
            "com.google.android.packageinstaller",
            "com.android.packageinstaller",
            "com.samsung.android.packageinstaller",
            // File managers — can trigger APK installs
            "com.google.android.apps.nbu.files", // Google Files
            "com.sec.android.app.myfiles"         // Samsung My Files
        )
    }

    private val displayTimeFormatter = DateTimeFormatter.ofPattern("h:mm a")

    private val _syncCompleted = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    /** Emitted after each successful sync-and-enforce cycle. Observed by DashboardViewModel. */
    val syncCompleted: SharedFlow<Unit> = _syncCompleted.asSharedFlow()

    /** Timestamp of the last successful sync (epoch millis). */
    @Volatile
    private var lastSyncTime: Long = 0L

    /**
     * Main entry point. Fetches policies, resolves the current enforcement set,
     * pushes it to the accessibility service, and schedules alarms.
     *
     * @param force If true, bypasses the deduplication window and always syncs.
     */
    suspend fun syncAndEnforce(force: Boolean = false) {
        // Don't enforce policies until onboarding is complete — the student
        // is likely setting up during a restricted period and must not be blocked
        if (!tokenManager.isSetupComplete()) {
            Log.d(TAG, "Skipping sync — setup not complete")
            return
        }

        val now = System.currentTimeMillis()
        if (!force && (now - lastSyncTime) < Constants.SYNC_DEDUP_INTERVAL_MS) {
            Log.d(TAG, "Skipping sync — last sync was ${(now - lastSyncTime) / 1000}s ago")
            return
        }

        Log.w(TAG, "Starting sync-and-enforce (force=$force)")

        // Sync trusted time before policy evaluation (non-fatal)
        try {
            timeRepository.syncTime()
        } catch (e: Exception) {
            Log.w(TAG, "Time sync failed — using device clock", e)
        }

        try {
            // 1. Get policy data — try fresh fetch first, fall back to cache
            val policyData = fetchOrUseCached()
            if (policyData == null) {
                Log.w(TAG, "No policy data available — clearing blocklist")
                AppBlockerAccessibilityService.updateBlockedPackages(emptySet())
                AppBlockerAccessibilityService.updateEnforcementState(false)
                return
            }

            Log.w(TAG, "Policy data: ${policyData.scheduledPolicies.size} periods, " +
                "emergency=${policyData.emergencyOverride}, noSchool=${policyData.noSchool}")

            // 1b. Update geofence configuration with boundary and school hours
            geofenceManager.updateConfiguration(policyData.geoBoundary, policyData.schoolHours)

            // 2. Resolve current period and get the blocked package set
            val currentPolicy = policyRepository.getCurrentPeriodPolicy(policyData)
            val appState = policyRepository.getCurrentAppState(policyData)

            Log.w(TAG, "Current period: ${currentPolicy?.periodName ?: "none"}, " +
                "restricted=${currentPolicy?.isRestricted}, " +
                "finalRules=${currentPolicy?.finalRules != null}, " +
                "appState=${appState.periodContext}/${appState.restrictionStatus}")

            val blockedPackages: Set<String>
            val enforcementActive: Boolean

            if (policyData.emergencyOverride == true) {
                // Emergency: lift all shields
                blockedPackages = emptySet()
                enforcementActive = false
            } else if (geofenceManager.isGeofenceConfigured && geofenceManager.isOnCampus == false) {
                // Off-campus: lift all shields
                Log.w(TAG, "Off-campus detected — clearing shields")
                blockedPackages = emptySet()
                enforcementActive = false
            } else if (currentPolicy != null && currentPolicy.isRestricted && currentPolicy.exceptionApplied != true) {
                // Active restricted period with no exception — enforce
                Log.w(TAG, "Resolving block rules: categories=${currentPolicy.finalRules?.block?.categoryKeys}, " +
                    "apps=${currentPolicy.finalRules?.block?.appKeys}")
                blockedPackages = packageResolver.resolve(currentPolicy.finalRules)
                enforcementActive = true
            } else if (currentPolicy != null && currentPolicy.exceptionApplied == true) {
                // Exception applied — use exception-modified rules if available
                val exceptionRules = policyData.activeException?.rules
                if (exceptionRules != null) {
                    // Exception provides its own allow rules; merge with period block rules
                    val periodBlocked = packageResolver.resolve(currentPolicy.finalRules)
                    val exceptionAllowed = packageResolver.resolve(exceptionRules)
                    blockedPackages = periodBlocked - exceptionAllowed
                    enforcementActive = blockedPackages.isNotEmpty()
                } else {
                    // Full exception — no blocking
                    blockedPackages = emptySet()
                    enforcementActive = false
                }
            } else {
                // Not restricted (lunch, passing, outside hours, no school)
                blockedPackages = emptySet()
                enforcementActive = false
            }

            // During school hours, always shield Settings/Play Store/installers to prevent
            // app removal — even during lunch/passing periods when enforcement is off.
            // Emergency override and no-school days bypass this.
            val isWithinSchoolHours = policyData.schoolHours?.let {
                isWithinSchoolHours(it)
            } ?: false
            val skipSchoolHoursShielding = policyData.emergencyOverride == true || policyData.noSchool == true

            val finalBlockedPackages = if (enforcementActive || (isWithinSchoolHours && !skipSchoolHoursShielding)) {
                blockedPackages + ALWAYS_SHIELDED
            } else {
                blockedPackages
            }

            // 3. Push to accessibility service and notification suppression service
            AppBlockerAccessibilityService.updateBlockedPackages(finalBlockedPackages)
            AppBlockerAccessibilityService.updateEnforcementState(enforcementActive)
            com.pawseapp.student.service.NotificationSuppressionService.updateBlockedPackages(finalBlockedPackages)
            com.pawseapp.student.service.NotificationSuppressionService.updateSuppressionState(enforcementActive)
            Log.w(TAG, "Enforcement: active=$enforcementActive, schoolHoursShielding=${isWithinSchoolHours && !skipSchoolHoursShielding}, " +
                "shielding ${finalBlockedPackages.size} packages" +
                if (finalBlockedPackages.isNotEmpty()) " — ${finalBlockedPackages.take(5)}" else "")

            // 4. Schedule period transition alarms + exception expiry
            periodAlarmScheduler.scheduleAlarms(policyData)
            periodAlarmScheduler.scheduleExceptionExpiry(policyData.activeException)

            // 4b. Update heartbeat scheduler with school hours and restart timer
            heartbeatScheduler.updateSchoolHoursCache(policyData.schoolHours)
            heartbeatScheduler.restartTimer()

            // 5. Update foreground notification — prefer class name over period name, include end time
            val isOffCampus = geofenceManager.isGeofenceConfigured && geofenceManager.isOnCampus == false
            val displayName = if (isOffCampus) "Off Campus"
                else currentPolicy?.className ?: currentPolicy?.periodName ?: appState.currentPeriodName
            val endTimeDisplay = if (isOffCampus) null else currentPolicy?.endTime?.let { formatEndTime(it) }
            updateNotification(displayName, endTimeDisplay, enforcementActive, finalBlockedPackages.size)

            // 6. Update home screen widget
            updateWidget(appState, endTimeDisplay, enforcementActive)

            lastSyncTime = System.currentTimeMillis()
            Log.w(TAG, "Sync-and-enforce complete")

            // Signal observers (DashboardViewModel) to re-resolve UI state
            _syncCompleted.tryEmit(Unit)
        } catch (e: Exception) {
            Log.e(TAG, "sync-and-enforce FAILED", e)
        }
    }

    /**
     * Handles an emergency override push with zero network I/O.
     *
     * When [active] is true, immediately clears all shields and updates the
     * notification, then syncs in the background to pick up the full override state.
     * When false, performs a force sync to restore normal restrictions.
     *
     * @param active Whether the emergency override is being activated or deactivated.
     */
    suspend fun handleEmergencyOverride(active: Boolean) {
        if (active) {
            Log.w(TAG, "EMERGENCY OVERRIDE — clearing shields immediately (zero network I/O)")
            AppBlockerAccessibilityService.updateBlockedPackages(emptySet())
            AppBlockerAccessibilityService.updateEnforcementState(false)
            updateNotification("Emergency Override", null, false, 0)

            // Background sync to pick up full override state from server
            try {
                syncAndEnforce(force = true)
            } catch (e: Exception) {
                Log.e(TAG, "Background sync after emergency override failed", e)
            }
        } else {
            Log.w(TAG, "Emergency override deactivated — restoring normal enforcement")
            syncAndEnforce(force = true)
        }
    }

    /** Tries fresh API fetch, falls back to Room cache. */
    private suspend fun fetchOrUseCached(): ScheduledPolicyResponse? {
        val fetchResult = policyRepository.fetchScheduledPolicies()
        if (fetchResult.isSuccess) return fetchResult.getOrNull()

        Log.w(TAG, "API fetch failed, falling back to cache: ${fetchResult.exceptionOrNull()?.message}")
        return policyRepository.getCachedPolicies()
    }

    /** Updates the foreground service notification with current enforcement status. */
    internal fun updateNotification(displayName: String?, endTime: String?, enforcing: Boolean, shieldedCount: Int) {
        val title = "Pawse"
        val text = when {
            !enforcing && displayName == null -> "Monitoring active"
            !enforcing && endTime != null -> "$displayName until $endTime — Shields down"
            !enforcing -> "$displayName — Shields down"
            endTime != null -> "$displayName until $endTime — $shieldedCount apps shielded"
            else -> "$displayName — $shieldedCount apps shielded"
        }

        val notification = NotificationHelper.buildForegroundNotification(context, title, text)
        val notificationManager = context.getSystemService(NotificationManager::class.java)
        notificationManager.notify(Constants.FOREGROUND_NOTIFICATION_ID, notification)
    }

    /** Writes current status data to SharedPreferences and triggers widget refresh. */
    private fun updateWidget(
        appState: com.pawseapp.student.data.model.AppState,
        endTime: String?,
        isRestricted: Boolean
    ) {
        val statusText = when (appState.restrictionStatus) {
            RestrictionStatus.RESTRICTED -> "Pawsed"
            RestrictionStatus.ALLOWED -> "No Active Shields"
            RestrictionStatus.EXCEPTION -> "Teacher Exception"
        }

        val contextText = when (appState.periodContext) {
            PeriodContext.CLASS_PERIOD -> "For ${appState.className ?: appState.currentPeriodName ?: ""}"
            PeriodContext.LUNCH -> "Lunch Break"
            PeriodContext.PASSING_TIME -> "Passing Time"
            PeriodContext.OFF_CAMPUS -> "Off Campus"
            PeriodContext.EMERGENCY_OVERRIDE -> "Emergency Override"
            PeriodContext.OUTSIDE_SCHOOL_HOURS -> if (appState.isNoSchool) "No School Today" else "Outside School Hours"
        }

        context.getSharedPreferences(Constants.WIDGET_PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(Constants.WIDGET_KEY_STATUS, statusText)
            .putString(Constants.WIDGET_KEY_CONTEXT, contextText)
            .putString(Constants.WIDGET_KEY_END_TIME, endTime ?: "")
            .putLong(Constants.WIDGET_KEY_REMAINING_SECONDS, appState.remainingSeconds)
            .putBoolean(Constants.WIDGET_KEY_IS_RESTRICTED, isRestricted)
            .putString(Constants.WIDGET_KEY_PERIOD_NAME, appState.currentPeriodName ?: "")
            .apply()

        managerScope.launch {
            try {
                PawseWidget.updateAll(context)
            } catch (e: Exception) {
                Log.w(TAG, "Failed to update widget", e)
            }
        }

        // Request Quick Settings tile update (API 33+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                TileService.requestListeningState(
                    context,
                    ComponentName(context, PawseQuickSettingsTile::class.java)
                )
            } catch (e: Exception) {
                Log.w(TAG, "Failed to request tile update", e)
            }
        }
    }

    /** Formats "HH:mm" period end time to display format like "2:30 PM". */
    private fun formatEndTime(endTime: String): String? {
        return try {
            val time = LocalTime.parse(endTime, DateTimeFormatter.ofPattern("HH:mm"))
            time.format(displayTimeFormatter)
        } catch (e: Exception) {
            null
        }
    }

    /**
     * Checks whether the current server-synced time falls within school operating hours.
     * Used to determine if ALWAYS_SHIELDED packages should be blocked regardless of
     * whether a restricted period is active.
     */
    private fun isWithinSchoolHours(schoolHours: com.pawseapp.student.data.model.SchoolHours): Boolean {
        return try {
            val zone = java.time.ZoneId.of(schoolHours.timezone)
            val now = if (timeRepository.isSynced)
                timeRepository.nowLocalTime(zone)
            else
                java.time.ZonedDateTime.now(zone).toLocalTime()
            val formatter = java.time.format.DateTimeFormatter.ofPattern("HH:mm")
            val start = java.time.LocalTime.parse(schoolHours.start, formatter)
            val end = java.time.LocalTime.parse(schoolHours.end, formatter)
            !now.isBefore(start) && now.isBefore(end)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to determine school hours — defaulting to outside", e)
            false
        }
    }
}

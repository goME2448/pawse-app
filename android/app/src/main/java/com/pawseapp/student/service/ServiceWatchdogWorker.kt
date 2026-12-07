/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ServiceWatchdogWorker.kt
 * @description Periodic WorkManager worker that checks foreground service and accessibility service health, restarting if needed
 * @module student/service
 */
package com.pawseapp.student.service

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.pawseapp.student.data.repository.PolicySyncManager
import com.pawseapp.student.util.Constants
import com.pawseapp.student.util.PermissionUtils
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent

/**
 * Periodic health-check worker that runs every 15 minutes via WorkManager.
 *
 * Checks:
 * 1. Whether the foreground service is still running (via [PawseForegroundService.isRunning])
 * 2. Whether the accessibility service is still enabled (via [PermissionUtils])
 *
 * If the foreground service has been killed (e.g. by OEM battery optimization),
 * restarts it and triggers a force sync to restore enforcement.
 */
class ServiceWatchdogWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    @EntryPoint
    @InstallIn(SingletonComponent::class)
    interface WatchdogEntryPoint {
        fun policySyncManager(): PolicySyncManager
        fun sharedPreferences(): SharedPreferences
    }

    companion object {
        private const val TAG = "ServiceWatchdog"
        const val UNIQUE_WORK_NAME = "pawse_service_watchdog"
    }

    override suspend fun doWork(): Result {
        val entryPoint = EntryPointAccessors.fromApplication(
            applicationContext,
            WatchdogEntryPoint::class.java
        )

        // Skip if setup not complete (reads from EncryptedSharedPreferences via Hilt)
        if (!entryPoint.sharedPreferences().getBoolean(Constants.KEY_SETUP_COMPLETE, false)) {
            Log.d(TAG, "Setup not complete — skipping watchdog check")
            return Result.success()
        }

        val accessibilityEnabled = PermissionUtils.isAccessibilityServiceEnabled(applicationContext)
        val foregroundRunning = PawseForegroundService.isRunning

        Log.d(TAG, "Watchdog check: foregroundService=$foregroundRunning, accessibility=$accessibilityEnabled")

        if (!foregroundRunning) {
            Log.w(TAG, "Foreground service not running — restarting")
            val serviceIntent = Intent(applicationContext, PawseForegroundService::class.java)
            try {
                ContextCompat.startForegroundService(applicationContext, serviceIntent)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to restart foreground service", e)
            }

            // Force sync after recovery to restore enforcement state
            try {
                entryPoint.policySyncManager().syncAndEnforce(force = true)
            } catch (e: Exception) {
                Log.e(TAG, "Post-recovery sync failed", e)
            }
        }

        if (!accessibilityEnabled) {
            Log.w(TAG, "Accessibility service disabled — cannot enforce (user action required)")
        }

        return Result.success()
    }
}

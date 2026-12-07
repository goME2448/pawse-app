/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TimeChangeReceiver.kt
 * @description BroadcastReceiver that triggers a heartbeat and sync when the system clock or timezone changes
 * @module student/service
 */
package com.pawseapp.student.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.util.Log
import com.pawseapp.student.data.repository.HeartbeatScheduler
import com.pawseapp.student.data.repository.PolicySyncManager
import com.pawseapp.student.util.Constants
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import dagger.hilt.EntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Detects system clock changes (manual time set, timezone change, auto-time corrections)
 * and triggers a heartbeat + policy sync. Prevents students from manipulating device
 * time to bypass period-based restrictions.
 *
 * Listens for:
 * - [Intent.ACTION_TIME_CHANGED] — manual clock adjustment
 * - [Intent.ACTION_TIMEZONE_CHANGED] — timezone change
 */
class TimeChangeReceiver : BroadcastReceiver() {

    @EntryPoint
    @dagger.hilt.InstallIn(SingletonComponent::class)
    interface TimeChangeEntryPoint {
        fun heartbeatScheduler(): HeartbeatScheduler
        fun policySyncManager(): PolicySyncManager
        fun sharedPreferences(): SharedPreferences
    }

    companion object {
        private const val TAG = "TimeChangeReceiver"
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED -> {
                Log.w(TAG, "System time/timezone changed (action=${intent.action}) — triggering sync")

                val entryPoint = EntryPointAccessors.fromApplication(
                    context.applicationContext,
                    TimeChangeEntryPoint::class.java
                )

                // Check setup status from EncryptedSharedPreferences via Hilt
                if (!entryPoint.sharedPreferences().getBoolean(Constants.KEY_SETUP_COMPLETE, false)) {
                    Log.d(TAG, "Setup not complete — skipping")
                    return
                }

                val pendingResult = goAsync()
                entryPoint.heartbeatScheduler().sendHeartbeatNow("time_changed")

                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        entryPoint.policySyncManager().syncAndEnforce(force = true)
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to sync after time change", e)
                    } finally {
                        pendingResult.finish()
                    }
                }
            }
        }
    }
}

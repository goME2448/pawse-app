/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file BootCompletedReceiver.kt
 * @description BroadcastReceiver that restarts enforcement after device reboot
 * @module student/service
 */
package com.pawseapp.student.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.util.Log
import androidx.core.content.ContextCompat
import com.pawseapp.student.data.repository.PolicySyncManager
import com.pawseapp.student.util.Constants
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import dagger.hilt.EntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

/**
 * Broadcast receiver that listens for BOOT_COMPLETED to restart
 * the [PawseForegroundService] and trigger a policy sync after the device reboots.
 *
 * Only starts the service if the user has completed the onboarding setup,
 * as indicated by the [Constants.KEY_SETUP_COMPLETE] flag in SharedPreferences.
 */
class BootCompletedReceiver : BroadcastReceiver() {

    /** Hilt entry point for accessing singletons from a non-injectable component. */
    @EntryPoint
    @dagger.hilt.InstallIn(SingletonComponent::class)
    interface BootReceiverEntryPoint {
        fun policySyncManager(): PolicySyncManager
        fun sharedPreferences(): SharedPreferences
    }

    companion object {
        private const val TAG = "BootReceiver"
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return

        Log.d(TAG, "Boot completed — checking if Pawse service should start")

        val entryPoint = EntryPointAccessors.fromApplication(
            context.applicationContext,
            BootReceiverEntryPoint::class.java
        )

        // Only start if the user has completed setup (reads from EncryptedSharedPreferences via Hilt)
        val setupComplete = entryPoint.sharedPreferences().getBoolean(Constants.KEY_SETUP_COMPLETE, false)

        if (setupComplete) {
            Log.i(TAG, "Setup complete — starting foreground service and triggering sync")
            val serviceIntent = Intent(context, PawseForegroundService::class.java)
            ContextCompat.startForegroundService(context, serviceIntent)

            // Trigger policy sync to restore enforcement from cached data
            val pendingResult = goAsync()
            val syncManager = entryPoint.policySyncManager()

            CoroutineScope(Dispatchers.IO).launch {
                try {
                    // BroadcastReceiver ANR limit is 10s; finish before that
                    withTimeout(9_000L) {
                        syncManager.syncAndEnforce(force = true)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to sync on boot", e)
                } finally {
                    pendingResult.finish()
                }
            }
        } else {
            Log.d(TAG, "Setup not complete — skipping service start")
        }
    }
}
